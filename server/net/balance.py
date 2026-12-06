"""Hero balance runs for the /?balance page: bot-only games played in worker processes.

The page starts a run (POST /api/balance/runs), watches its progress and statistics
(GET /api/balance/runs/{name}) and can stop or delete it. Each run is a folder in the runs
directory, the same as `python -m tools.balance` makes: meta.json (its settings),
games.jsonl (one record per game) and, once finished, summary.txt. Runs made from the command
line show up on the page too.

These games are heavy work for the machine, so the endpoints only answer requests from the
machine itself (localhost), unless SGS_BALANCE=1 opens them to everyone. SGS_BALANCE=0
turns them off altogether: the Docker image does that, because behind a proxy that forwards
client addresses (Render) "localhost" can't be told apart from a forged header.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import time
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from tools.balance import _play_batch, aggregate, load_records, plan, summary, write_meta

RUNS_DIR = Path(os.environ.get("SGS_RUNS_DIR") or Path(__file__).resolve().parents[1] / "runs")
NAME = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
MAX_GAMES = 20000
LOCAL = {"127.0.0.1", "::1", "localhost", "testclient"}


@dataclass
class Job:
    name: str
    total: int
    done: int = 0
    status: str = "running"  # running | done | stopped | failed
    records: list[dict[str, Any]] = field(default_factory=list)
    futures: list[asyncio.Future] = field(default_factory=list)
    task: asyncio.Task | None = None
    error: str | None = None


class RunBody(BaseModel):
    name: str = ""
    games: int = 1000
    players: str = "4-8"
    seed: int = 0
    level: str = "medium"
    battle: bool = False
    custom_cards: list[str] = []
    max_turns: int = 300
    heroes: list[str] = []


class BalanceRuns:
    def __init__(self, runs_dir: Path = RUNS_DIR, workers: int | None = None):
        self.dir = runs_dir
        self.jobs: dict[str, Job] = {}
        self.workers = workers or max(1, (os.cpu_count() or 2) - 1)  # (one core left for the game server)
        self.pool: ProcessPoolExecutor | None = None
        self._cache: dict[tuple[str, int | None], tuple[float, dict[str, Any]]] = {}

    def folder(self, name: str) -> Path:
        if not NAME.match(name) or name in (".", ".."):
            raise HTTPException(400, "bad run name")
        return self.dir / name

    def list(self) -> list[dict[str, Any]]:
        out = []
        if self.dir.is_dir():
            for f in self.dir.iterdir():
                if not f.is_dir() or not NAME.match(f.name):
                    continue
                meta = _read_json(f / "meta.json")
                job = self.jobs.get(f.name)
                done = job.done if job else _count_lines(f / "games.jsonl")
                status = job.status if job else ("done" if (f / "summary.txt").exists() else "stopped")
                out.append({"name": f.name, "params": meta, "started": meta.get("started", ""),
                            "games": meta.get("games", done), "done": done, "status": status})
        out.sort(key=lambda r: r["started"], reverse=True)
        return out

    async def start(self, body: RunBody) -> str:
        if any(j.status == "running" for j in self.jobs.values()):
            raise HTTPException(409, "a run is already going: stop it or wait for it")
        if not 1 <= body.games <= MAX_GAMES:
            raise HTTPException(400, f"games must be 1 to {MAX_GAMES}")
        if body.level not in ("easy", "medium", "hard"):
            raise HTTPException(400, "level must be easy, medium or hard")
        params = body.model_dump(exclude={"name"})
        try:
            batches = plan(params)
        except ValueError as e:
            raise HTTPException(400, str(e))
        name = body.name.strip() or time.strftime("%Y%m%d-%H%M%S")
        folder = self.folder(name)
        if folder.exists():
            raise HTTPException(409, f"there is already a run called {name}")
        folder.mkdir(parents=True)
        write_meta(folder, params)
        job = Job(name, body.games)
        self.jobs[name] = job
        job.task = asyncio.create_task(self._run(job, folder, batches))
        return name

    async def _run(self, job: Job, folder: Path, batches: list[tuple]) -> None:
        loop = asyncio.get_running_loop()
        if self.pool is None:
            self.pool = ProcessPoolExecutor(max_workers=self.workers)
        job.futures = [loop.run_in_executor(self.pool, _play_batch, b) for b in batches]
        try:
            with (folder / "games.jsonl").open("w", encoding="utf-8") as f:
                for fut in asyncio.as_completed(job.futures):
                    try:
                        batch = await fut
                    except asyncio.CancelledError:
                        continue
                    for rec in batch:
                        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
                    f.flush()
                    job.records += batch
                    job.done += len(batch)
                    if job.status != "running":
                        break
            if job.status == "running":
                job.status = "done"
                (folder / "summary.txt").write_text(summary(job.records) + "\n", encoding="utf-8")
        except Exception as e:  # (a worker died, the disk is full...)
            job.status, job.error = "failed", repr(e)

    def stop(self, name: str) -> None:
        job = self.jobs.get(name)
        if job is None or job.status != "running":
            raise HTTPException(409, "that run isn't going")
        job.status = "stopped"
        for fut in job.futures:
            fut.cancel()  # (batches already being played finish; the rest never start)

    def delete(self, name: str) -> None:
        folder = self.folder(name)
        job = self.jobs.get(name)
        if job is not None and job.status == "running":
            self.stop(name)
        if not folder.is_dir():
            raise HTTPException(404, "no such run")
        shutil.rmtree(folder)
        self.jobs.pop(name, None)
        self._cache = {k: v for k, v in self._cache.items() if k[0] != name}

    def stats(self, name: str, players: int | None) -> dict[str, Any]:
        folder = self.folder(name)
        if not folder.is_dir():
            raise HTTPException(404, "no such run")
        meta = _read_json(folder / "meta.json")
        job = self.jobs.get(name)
        if job is not None and job.status == "running":
            records = list(job.records)
            stats = aggregate(records, players) if records else None
            return {"name": name, "params": meta, "status": job.status, "done": job.done, "games": job.total, "stats": stats}
        path = folder / "games.jsonl"
        stamp = path.stat().st_mtime if path.exists() else 0.0
        hit = self._cache.get((name, players))
        if hit is None or hit[0] != stamp:
            records = load_records(folder)
            hit = (stamp, aggregate(records, players) if records else None)
            self._cache[(name, players)] = hit
        done = hit[1]["games"] if hit[1] and players is None else _count_lines(path)
        status = job.status if job else ("done" if (folder / "summary.txt").exists() else "stopped")
        return {"name": name, "params": meta, "status": status, "done": done,
                "games": meta.get("games", done), "stats": hit[1], "error": job.error if job else None}

    def shutdown(self) -> None:
        for job in self.jobs.values():
            if job.status == "running":
                job.status = "stopped"
                for fut in job.futures:
                    fut.cancel()
        if self.pool is not None:
            self.pool.shutdown(wait=False, cancel_futures=True)


def _read_json(path: Path) -> dict[str, Any]:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _count_lines(path: Path) -> int:
    try:
        with path.open("rb") as f:
            return sum(1 for line in f if line.strip())
    except OSError:
        return 0


def router(runs: BalanceRuns) -> APIRouter:
    r = APIRouter(prefix="/api/balance")

    def local_only(request: Request) -> None:
        if os.environ.get("SGS_BALANCE") == "0":
            raise HTTPException(403, "balance runs are turned off on this server")
        host = request.client.host if request.client else ""
        if host not in LOCAL and os.environ.get("SGS_BALANCE") != "1":
            raise HTTPException(403, "balance runs are only available on the machine running the server")

    @r.get("/runs")
    async def list_runs(request: Request) -> list:
        local_only(request)
        return runs.list()

    @r.post("/runs")
    async def start_run(request: Request, body: RunBody) -> dict:
        local_only(request)
        return {"name": await runs.start(body)}

    @r.get("/runs/{name}")
    async def get_run(request: Request, name: str, players: int | None = None) -> dict:
        local_only(request)
        return runs.stats(name, players)

    @r.post("/runs/{name}/stop")
    async def stop_run(request: Request, name: str) -> dict:
        local_only(request)
        runs.stop(name)
        return {"ok": True}

    @r.delete("/runs/{name}")
    async def delete_run(request: Request, name: str) -> dict:
        local_only(request)
        runs.delete(name)
        return {"ok": True}

    return r
