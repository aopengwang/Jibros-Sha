"""HTTP + WebSocket entry point.

    uvicorn net.app:app --host 0.0.0.0 --port 8000

Flow: POST /api/rooms (host) or POST /api/rooms/{code}/join -> {code, token} (a room
with a password needs {"password": ...} to join; GET /api/rooms/{code} says "locked").
The client stores the token and opens WS /ws/{code}?token=...; reconnecting
with the same token takes the seat back (a bot plays for you meanwhile).

Env vars: SGS_PLAY_TIMEOUT, SGS_RESPONSE_TIMEOUT, SGS_BOT_DELAY (seconds).
"""
from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from content.i18n import LANGS
from content.names import content_info
from content.standard import STANDARD

from .balance import RUNS_DIR, BalanceRuns
from .balance import router as balance_router
from .room import RoomError, RoomManager, Settings

STATIC = Path(__file__).parent / "static"
CLIENT_DIST = Path(__file__).resolve().parents[2] / "client" / "dist"
# Card / hero images, served straight from the source folder: drop a file in and refresh,
# no rebuild. Anything missing falls back to the built-in ink illustrations.
ART_DIR = Path(os.environ.get("SGS_ART_DIR") or Path(__file__).resolve().parents[2] / "client" / "public" / "art")
# (SGS_ART_DIR: the browser tests point this at an empty folder, so their screenshots
# show the built-in art whatever images you've added.)
ART_EXTS = (".png", ".webp", ".jpg", ".jpeg")
# Background music, the same way: drop a file in and players can pick it in Settings.
MUSIC_DIR = Path(os.environ.get("SGS_MUSIC_DIR") or Path(__file__).resolve().parents[2] / "client" / "public" / "music")
MUSIC_EXTS = (".mp3", ".ogg", ".opus", ".m4a", ".aac", ".wav", ".flac")
# Sound effects for skills, named after the skill (whats_up_beijing.mp3); a skill without
# one keeps its built-in sound.
SFX_DIR = Path(os.environ.get("SGS_SFX_DIR") or Path(__file__).resolve().parents[2] / "client" / "public" / "sfx")


def art_manifest(art_dir: Path) -> dict[str, dict[str, str]]:
    """{"cards": {id: url}, "heroes": {id: url}, "fx": {name: url}} for every image present
    (fx: images an animation uses in place of its built-in drawing, e.g. fx/whale.png). The url
    carries the file's modification time, so a replaced image isn't served stale from cache."""
    out: dict[str, dict[str, str]] = {"cards": {}, "heroes": {}, "fx": {}}
    for kind in out:
        folder = art_dir / kind
        if not folder.is_dir():
            continue
        for f in sorted(folder.iterdir()):
            if f.suffix.lower() in ART_EXTS and f.stem not in out[kind]:
                out[kind][f.stem] = f"/art/{kind}/{f.name}?v={int(f.stat().st_mtime)}"
    return out


def music_manifest(music_dir: Path) -> list[dict[str, str]]:
    """[{"id", "name", "url"}] for every audio file present, by file name. The name shown to
    players is the file name without its extension ("_" reads as a space)."""
    if not music_dir.is_dir():
        return []
    files = (f for f in music_dir.iterdir() if f.is_file() and f.suffix.lower() in MUSIC_EXTS)
    return [
        {
            "id": f.name,
            "name": f.stem.replace("_", " ").strip() or f.name,
            "url": f"/music/{quote(f.name)}?v={int(f.stat().st_mtime)}",
        }
        for f in sorted(files, key=lambda f: f.name.lower())
    ]


def sfx_manifest(sfx_dir: Path) -> dict[str, str]:
    """{name: url} for every sound effect present, keyed by file name without extension."""
    if not sfx_dir.is_dir():
        return {}
    out: dict[str, str] = {}
    for f in sorted(sfx_dir.iterdir(), key=lambda f: f.name.lower()):
        if f.is_file() and f.suffix.lower() in MUSIC_EXTS and f.stem not in out:
            out[f.stem] = f"/sfx/{quote(f.name)}?v={int(f.stat().st_mtime)}"
    return out


def settings_from_env() -> Settings:
    s = Settings()
    for attr, env in [
        ("play_timeout", "SGS_PLAY_TIMEOUT"),
        ("response_timeout", "SGS_RESPONSE_TIMEOUT"),
        ("bot_delay", "SGS_BOT_DELAY"),
        ("anim_pause", "SGS_ANIM_PAUSE"),
    ]:
        if os.environ.get(env):
            setattr(s, attr, float(os.environ[env]))
    return s


class NameBody(BaseModel):
    name: str = ""
    password: str | None = None  # joining a room that has one


def create_app(
    settings: Settings | None = None,
    client_dist: Path = CLIENT_DIST,
    art_dir: Path = ART_DIR,
    music_dir: Path = MUSIC_DIR,
    sfx_dir: Path = SFX_DIR,
    runs_dir: Path = RUNS_DIR,
) -> FastAPI:
    # hero balance runs (the /?balance page; localhost only): their worker processes stop
    # with the server
    balance = BalanceRuns(runs_dir)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield
        balance.shutdown()

    app = FastAPI(title="Cardgame server", lifespan=lifespan)
    manager = RoomManager(settings or settings_from_env())
    app.state.rooms = manager
    app.state.balance = balance
    app.include_router(balance_router(balance))
    content = {lang: content_info(STANDARD, lang) for lang in LANGS}

    @app.get("/debug")
    async def debug_client() -> FileResponse:
        return FileResponse(STATIC / "index.html")

    @app.get("/api/content")
    async def get_content(lang: str = "en") -> dict:
        return content.get(lang, content["en"])

    @app.get("/api/art")
    async def get_art() -> dict:
        return art_manifest(art_dir)

    @app.get("/api/music")
    async def get_music() -> list:
        return music_manifest(music_dir)

    @app.get("/api/sfx")
    async def get_sfx() -> dict:
        return sfx_manifest(sfx_dir)

    @app.post("/api/rooms")
    async def create_room(body: NameBody) -> dict:
        room = await manager.create()
        m = room.add_human(body.name)
        return {"code": room.code, "token": m.token, "seat": room.seat_of(m)}

    @app.post("/api/rooms/{code}/join")
    async def join_room(code: str, body: NameBody) -> dict:
        room = manager.get(code)
        if room is None:
            raise HTTPException(404, "no such room")
        try:
            room.check_password(body.password)
        except RoomError as e:
            raise HTTPException(429 if "too many" in str(e) else 403, str(e))
        try:
            m = room.add_human(body.name)
        except RoomError as e:
            raise HTTPException(409, str(e))
        await room.broadcast_room()
        return {"code": room.code, "token": m.token, "seat": room.seat_of(m)}

    @app.get("/api/rooms/{code}")
    async def room_info(code: str) -> dict:
        room = manager.get(code)
        if room is None:
            raise HTTPException(404, "no such room")
        return room.room_info(None)

    @app.websocket("/ws/{code}")
    async def ws_endpoint(ws: WebSocket, code: str, token: str = "") -> None:
        await ws.accept()
        room = manager.get(code)
        member = room.by_token(token) if room is not None and token else None
        if room is None or member is None:
            await ws.send_text(json.dumps({"type": "error", "message": "unknown room or token", "fatal": True}))
            await ws.close(code=4404)
            return
        conn = await room.connect(member, ws)
        try:
            while True:
                text = await ws.receive_text()
                try:
                    msg = json.loads(text)
                    if member not in room.members:  # kicked
                        break
                    await room.handle(member, conn, msg)
                except (json.JSONDecodeError, RoomError) as e:
                    await conn.send({"type": "error", "message": str(e) or "bad message"})
        except WebSocketDisconnect:
            pass
        finally:
            await room.disconnect(member, conn)

    if art_dir.is_dir():
        app.mount("/art", StaticFiles(directory=art_dir), name="art")
    if music_dir.is_dir():
        app.mount("/music", StaticFiles(directory=music_dir), name="music")
    if sfx_dir.is_dir():
        app.mount("/sfx", StaticFiles(directory=sfx_dir), name="sfx")

    # The real client (client/dist from `npm run build`) at "/"; without a build, the
    # plain test client stands in. Mounted last so /api and /ws routes win.
    if (client_dist / "index.html").exists():
        app.mount("/", StaticFiles(directory=client_dist, html=True), name="client")
    else:

        @app.get("/")
        async def index() -> FileResponse:
            return FileResponse(STATIC / "index.html")

    return app


app = create_app()
