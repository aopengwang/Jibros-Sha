"""Train the hard bot: tune the medium bot's settings (bots/settings.py) hero by hero.

    python -m tools.train                          # every hero with settings, then "general"
    python -m tools.train --groups gan_ning,mao    # just these
    python -m tools.train --opponents hard         # a league round: against hard bots
    python -m tools.train --evaluate 4000          # how much better hard plays than medium

How a hero is trained: games where that hero is always dealt and only their seat changes its
settings (everyone else is the ordinary medium bot). A candidate value plays the very same deals
as the current best, so the only difference between the two is that one choice: a paired
comparison, far less noisy than comparing win rates of different games.
- Screen: every candidate value of every setting, on a few hundred games; the best one that won
  more goes on to...
- Confirm: fresh games (never used before); it's kept only if it wins clearly more
  (one-sided 95%: z >= 1.65 on the paired difference).
- Repeat over the settings until a pass changes nothing.
- Check: on hold-out games the trainer never saw, tuned vs untuned, reported and saved.
The general settings are trained the same way, the changed seat being a random one each game.

Results go to bots/tuned/<group>.json, which the hard bot (bots/hard.py) plays by.
"""
from __future__ import annotations

import argparse
import json
import math
import random
import sys
import time
import zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

from bots import make_bot
from bots.hard import TUNED_DIR, settings_for
from bots.hard import tuned as tuned_file
from bots.settings import DEFAULTS, KNOBS, Knob, trainable_for
from content.heroes import HEROES
from tools.balance import play_one

POOL = [h.id for h in HEROES]
PLAYERS = (4, 5, 6, 7, 8)
# Seed ranges, kept apart: screening games, confirming games (each confirmation takes fresh
# ones), and hold-out games for the final check (never used for training).
SCREEN0, CONFIRM0, HOLDOUT0 = 100_000, 200_000, 900_000


# ---------------------------------------------------------------- one seat's results


def _game_kw(group: str, seed: int, players: int) -> dict[str, Any]:
    """Which seat a game's tuned settings go to: the hero's (always dealt), or a random seat."""
    if group == "general":
        return {"settings_seat": random.Random(seed * 7 + 1).randrange(players)}
    return {"force": group, "settings_hero": group}


def _seat_of(rec: dict[str, Any], group: str, seed: int) -> int | None:
    if group == "general":
        return random.Random(seed * 7 + 1).randrange(rec["players"])
    return next((s["seat"] for s in rec.get("seats", []) if s["hero"] == group), None)


def _won(rec: dict[str, Any], group: str, seed: int) -> int:
    seat = _seat_of(rec, group, seed)
    return 1 if seat is not None and "error" not in rec and rec["seats"][seat]["won"] else 0


def _play(seed: int, group: str, settings: dict[str, float], battle: bool, wrap=None,
          others: str | None = None) -> dict[str, Any]:
    """One game with the tuned seat playing by `settings` (a medium bot with them); everyone
    else is a medium bot, or `others` ("hard": a league round)."""
    players = PLAYERS[seed % len(PLAYERS)]
    return play_one(seed, players, "medium", 300, POOL, battle, settings=settings or None, wrap=wrap,
                    others=others, **_game_kw(group, seed, players))


class _Shadow:
    """The tuned seat's bot, with candidate bots looking over its shoulder: at each of its
    decisions every candidate is asked too (and told nothing else). One that would answer
    differently is set aside: its game would go another way, so it has to be played. Those
    that always agree would have played this very game (same deal, same decisions: the engine
    is deterministic), so their result is known without playing it."""

    def __init__(self, main, candidates: list):
        self.main = main
        self.watching = dict(enumerate(candidates))
        self.diverged: set[int] = set()

    def __call__(self, game, req):
        answer = self.main(game, req)
        for i, bot in list(self.watching.items()):
            try:
                theirs = bot(game, req)
            except Exception:  # (a candidate that can't answer this goes its own way)
                theirs = _Shadow
            if theirs != answer:
                self.diverged.add(i)
                del self.watching[i]
        return answer


def _outcomes_set(args: tuple) -> tuple[list[list[int]], int]:
    """1/0 per seed for each of `variants` (did the tuned seat win with those settings), and
    how many games that took. The first variant's game is played; each other variant is played
    only if its bot would have decided something differently in it."""
    group, variants, seeds, battle, others = args
    out: list[list[int]] = [[] for _ in variants]
    played = 0
    for seed in seeds:
        players = PLAYERS[seed % len(PLAYERS)]
        kw = _game_kw(group, seed, players)
        shadows: list[_Shadow] = []

        def wrap(s, bot, hero, seed=seed, kw=kw):
            mine = s == kw["settings_seat"] if "settings_seat" in kw else hero == group
            if not mine or len(variants) == 1:
                return bot
            cands = [make_bot("medium", seed * 31 + s, v or None) for v in variants[1:]]
            shadow = _Shadow(bot, cands)
            shadows.append(shadow)
            return shadow

        rec = _play(seed, group, variants[0], battle, wrap, others)
        played += 1
        base = _won(rec, group, seed)
        out[0].append(base)
        diverged = shadows[0].diverged if shadows else set(range(len(variants) - 1))
        if "error" in rec:
            diverged = set(range(len(variants) - 1))  # (play them all for real)
        for i, v in enumerate(variants[1:]):
            if i in diverged:
                out[i + 1].append(_won(_play(seed, group, v, battle, others=others), group, seed))
                played += 1
            else:
                out[i + 1].append(base)
    return out, played


class Runner:
    """Plays batches of games on all cores (only the games that can turn out differently)."""

    def __init__(self, workers: int | None, others: str | None = None):
        self.ex = ProcessPoolExecutor(max_workers=workers)
        self.others = others  # the other seats' level ("hard": a league round; None: medium)
        self.games = 0  # games actually played
        self.covered = 0  # results obtained (played or known to be the same)

    def outcomes(self, group: str, settings: dict[str, float], seeds: list[int], battle: bool = False) -> list[int]:
        return self.many(group, [settings], seeds, battle)[0]

    def many(self, group: str, variants: list[dict[str, float]], seeds: list[int], battle: bool = False) -> list[list[int]]:
        """Outcomes for several settings on the same deals."""
        chunk = 10
        jobs = [(group, variants, seeds[i:i + chunk], battle, self.others) for i in range(0, len(seeds), chunk)]
        out: list[list[int]] = [[] for _ in variants]
        for part, played in self.ex.map(_outcomes_set, jobs):
            for i, xs in enumerate(part):
                out[i] += xs
            self.games += played
        self.covered += len(seeds) * len(variants)
        return out


def paired(a: list[int], b: list[int]) -> tuple[float, float]:
    """Mean of (b - a) per game, and its z score (0 when they never differ)."""
    d = [y - x for x, y in zip(a, b)]
    n = len(d)
    mean = sum(d) / n
    var = sum((x - mean) ** 2 for x in d) / max(1, n - 1)
    return mean, (mean / math.sqrt(var / n) if var > 0 else 0.0)


def candidates(k: Knob, current: float) -> list[float]:
    """The values to try for knob `k` (not the current one)."""
    if k.integer:
        vals = list(range(int(k.lo), int(k.hi) + 1))
    else:
        vals = [round(k.lo + (k.hi - k.lo) * i / 6, 4) for i in range(7)]
    return [v for v in vals if v != current]


# ---------------------------------------------------------------- training


ROUND = 60  # games per racing round


def _mean_se(a: list[int], b: list[int]) -> tuple[float, float]:
    """The paired gain of b over a and its standard error. A setting that hasn't changed a
    game yet isn't known to be useless: the spread is floored at what one changed game in
    every n would give, so a rarely-used setting gets a fair number of games before it's
    dropped."""
    d = [y - x for x, y in zip(a, b)]
    n = len(d)
    mean = sum(d) / n
    var = max(sum((x - mean) ** 2 for x in d) / max(1, n - 1), 1.0 / n)
    return mean, math.sqrt(var / n)


def race(run: Runner, group: str, base: dict[str, float], variants: list[dict[str, float]],
         seeds: list[int], battle: bool) -> tuple[int | None, float, int]:
    """Screening by racing: every candidate plays the same deals as `base`, a round at a time.
    After each round, a candidate whose best case (mean + 2 SE of its paired gain) can no
    longer beat the base, or the leader's worst case, is dropped. Stops when one candidate is
    clearly ahead of the base (worst case > 0), when none is left, or when `seeds` run out.
    Returns (index of the leader or None, its mean gain, games played per candidate at most)."""
    alive = list(range(len(variants)))
    base_out: list[int] = []
    outs: list[list[int]] = [[] for _ in variants]
    used = 0
    while alive and used < len(seeds):
        batch = seeds[used:used + ROUND]
        used += len(batch)
        res = run.many(group, [base] + [variants[i] for i in alive], batch, battle)
        base_out += res[0]
        for j, i in enumerate(alive):
            outs[i] += res[j + 1]
        stats = {i: _mean_se(base_out, outs[i]) for i in alive}
        lead = max(alive, key=lambda i: stats[i][0])
        lead_low = stats[lead][0] - 2 * stats[lead][1]
        alive = [i for i in alive if stats[i][0] + 2 * stats[i][1] > max(0.0, lead_low) or i == lead]
        if stats[lead][0] + 2 * stats[lead][1] <= 0:
            return None, stats[lead][0], used  # nothing can beat the base
        if lead_low > 0:
            return lead, stats[lead][0], used  # clearly ahead already
    if not alive:
        return None, 0.0, used
    lead = max(alive, key=lambda i: paired(base_out, outs[i])[0])
    gain = paired(base_out, outs[lead])[0]
    return (lead if gain > 0 else None), gain, used


def confirm_change(run: Runner, group: str, old: dict[str, float], new: dict[str, float], seeds: list[int],
                   battle: bool) -> tuple[bool, float, float, int]:
    """Confirm on fresh deals, a round of 300 at a time: stop early once clearly better
    (z >= 2.5) or clearly not (it can't reach z 1.65 even at the last round: z <= 0 after half);
    otherwise decide at the end on z >= 1.65. Returns (kept, gain, z, games per side)."""
    a: list[int] = []
    b: list[int] = []
    step = 300
    for i in range(0, len(seeds), step):
        x, y = run.many(group, [old, new], seeds[i:i + step], battle)
        a += x
        b += y
        diff, z = paired(a, b)
        if z >= 2.5:
            return True, diff, z, len(a)
        if len(a) >= len(seeds) // 2 and z <= 0:
            return False, diff, z, len(a)
    diff, z = paired(a, b)
    return diff > 0 and z >= 1.65, diff, z, len(a)


def train_group(run: Runner, group: str, screen: int, confirm: int, holdout: int, passes: int, log,
                from_tuned: bool = False) -> dict[str, Any]:
    knobs = [k for k in KNOBS if k.group == "general"] if group == "general" else trainable_for(group)
    # From scratch (the defaults), or from what's saved (a league round goes on from there);
    # saved settings not being trained this time come along unchanged.
    saved = (tuned_file(group) if group == "general" else settings_for(group)) if from_tuned else {}
    best = {k.name: saved.get(k.name, k.default) for k in knobs}
    fixed = {n: v for n, v in saved.items() if n not in best}
    start = dict(best)
    t0 = time.time()
    games0 = run.games
    covered0 = run.covered
    screen_seeds = list(range(SCREEN0, SCREEN0 + screen))
    confirm_next = CONFIRM0 + (zlib.crc32(group.encode()) % 1000) * 100_000  # (fresh seeds per group)
    history: list[dict[str, Any]] = []

    def note(msg: str) -> None:
        log(f"  [{time.time() - t0:5.0f}s, {run.games - games0:6d} games] {msg}")

    for pass_no in range(1, passes + 1):
        changed = False
        for n, k in enumerate(knobs, 1):
            ctx = dict(k.needs)
            cands = candidates(k, best[k.name])
            current = {**ctx, **fixed, **_full(best, knobs)}
            variants = [{**current, k.name: v} for v in cands]
            lead, gain, used = race(run, group, current, variants, screen_seeds, k.battle)
            tag = f"[{n}/{len(knobs)}] {k.name}"
            if lead is None:
                note(f"{tag}: keeps {best[k.name]:g} (nothing beat it; {used} games each)")
                continue
            value = cands[lead]
            seeds = list(range(confirm_next, confirm_next + confirm))
            confirm_next += confirm
            ok, diff, z, games = confirm_change(run, group, current, variants[lead], seeds, k.battle)
            note(f"{tag}: {best[k.name]:g} -> {value:g}? screen {100 * gain:+.1f}% ({used} games), "
                 f"confirm {100 * diff:+.1f}% (z {z:.2f}, {games} games): {'KEPT' if ok else 'rejected'}")
            history.append({"pass": pass_no, "knob": k.name, "from": best[k.name], "to": value,
                            "screen": gain, "confirm": diff, "z": z, "kept": ok})
            if ok:
                best[k.name] = value
                changed = True
        if not changed:
            break
    tuned = {**{n: v for n, v in fixed.items() if v != DEFAULTS.get(n)}, **{n: v for n, v in best.items() if v != DEFAULTS[n]}}
    started = {**{n: v for n, v in fixed.items() if v != DEFAULTS.get(n)}, **{n: v for n, v in start.items() if v != DEFAULTS[n]}}
    # the honest check: hold-out games, where we started (untuned, or the saved settings) vs now
    hseeds = list(range(HOLDOUT0, HOLDOUT0 + holdout))
    before, after = run.many(group, [started, tuned], hseeds) if tuned != started else (None, None)
    report: dict[str, Any] = {"group": group, "settings": tuned, "history": history,
                              "games": run.games - games0, "results": run.covered - covered0,
                              "seconds": round(time.time() - t0),
                              "opponents": run.others or "medium", "from": "saved settings" if from_tuned else "defaults"}
    if before is not None:
        diff, z = paired(before, after)
        report["holdout"] = {"games": holdout, "before": sum(before) / holdout, "after": sum(after) / holdout,
                             "gain": diff, "z": z}
    return report


def _full(best: dict[str, float], knobs: list[Knob]) -> dict[str, float]:
    """Only the settings that differ from the defaults (fewer to pass around)."""
    return {n: v for n, v in best.items() if v != DEFAULTS[n]}


def save(report: dict[str, Any]) -> Path:
    TUNED_DIR.mkdir(exist_ok=True)
    path = TUNED_DIR / f"{report['group']}.json"
    data = {**report, "trained": time.strftime("%Y-%m-%d %H:%M:%S")}
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return path


# ---------------------------------------------------------------- evaluation: hard vs medium


def _mixed(args: tuple) -> list[dict[str, Any]]:
    """Each seed twice: half the seats hard bots (the rest medium), then the other way round."""
    seeds, = args
    out = []
    for seed in seeds:
        players = PLAYERS[seed % len(PLAYERS)]
        rng = random.Random(seed * 13 + 5)
        trained = set(rng.sample(range(players), players // 2))
        for flip in (False, True):
            levels = ["hard" if (s in trained) != flip else "medium" for s in range(players)]
            rec = play_one(seed, players, "medium", 300, POOL, False, levels=levels)
            if "error" in rec or rec.get("side") == "draw":
                continue
            for s in rec["seats"]:
                out.append({"seed": seed, "flip": flip, "hero": s["hero"], "role": s["role"],
                            "hard": levels[s["seat"]] == "hard", "won": s["won"]})
    return out


def evaluate(run: Runner, games: int, seed0: int = HOLDOUT0 + 500_000) -> dict[str, Any]:
    seeds = list(range(seed0, seed0 + games))
    chunk = 20
    rows = [r for part in run.ex.map(_mixed, [(seeds[i:i + chunk],) for i in range(0, len(seeds), chunk)]) for r in part]
    run.games += 2 * games
    # Each (seed, seat) was played once hard and once medium: same deal, same role, same hero.
    by_key: dict[tuple, dict[bool, int]] = {}
    for r in rows:
        key = (r["seed"], r["hero"])
        by_key.setdefault(key, {})[r["hard"]] = int(r["won"])
    pairs = [(v[False], v[True]) for v in by_key.values() if len(v) == 2]
    medium = [a for a, _ in pairs]
    hard = [b for _, b in pairs]
    diff, z = paired(medium, hard)
    per_hero: dict[str, list[tuple[int, int]]] = {}
    for (seed, hero), v in by_key.items():
        if len(v) == 2:
            per_hero.setdefault(hero, []).append((v[False], v[True]))
    heroes = {}
    for hero, ps in per_hero.items():
        d, zz = paired([a for a, _ in ps], [b for _, b in ps])
        heroes[hero] = {"seats": len(ps), "medium": sum(a for a, _ in ps) / len(ps), "hard": sum(b for _, b in ps) / len(ps),
                        "gain": d, "z": zz}
    return {"games": 2 * games, "seats": len(pairs), "medium": sum(medium) / len(pairs), "hard": sum(hard) / len(pairs),
            "gain": diff, "z": z, "heroes": heroes}


# ---------------------------------------------------------------- command line


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--groups", default="", help="comma-separated heroes (and/or general); default: all with settings")
    ap.add_argument("--screen", type=int, default=600,
                    help="most games per candidate in screening (racing usually stops far sooner)")
    ap.add_argument("--confirm", type=int, default=1500, help="fresh games to confirm a change")
    ap.add_argument("--holdout", type=int, default=1000,
                    help="hold-out games for each hero's final check (a batch is best judged together: --evaluate)")
    ap.add_argument("--passes", type=int, default=2)
    ap.add_argument("--workers", type=int, default=0)
    ap.add_argument("--evaluate", type=int, default=0, help="only evaluate hard bots vs medium ones on this many deals")
    ap.add_argument("--opponents", choices=["medium", "hard"], default="medium",
                    help="who the other seats are: medium bots, or hard ones (a league round)")
    ap.add_argument("--from-tuned", action="store_true",
                    help="start from the saved settings instead of the defaults (on by default against hard)")
    args = ap.parse_args()
    run = Runner(args.workers or None, None if args.opponents == "medium" else args.opponents)
    from_tuned = args.from_tuned or args.opponents == "hard"

    def log(msg: str) -> None:
        print(msg, flush=True)

    if args.evaluate:
        r = evaluate(run, args.evaluate)
        log(f"Hard vs medium: {r['seats']} seats, each played both ways on the same deal ({r['games']} games)")
        log(f"  win rate: medium {100 * r['medium']:.1f}%, hard {100 * r['hard']:.1f}%, "
            f"gain {100 * r['gain']:+.2f} points (z {r['z']:.2f})")
        for hero, h in sorted(r["heroes"].items(), key=lambda kv: -kv[1]["gain"]):
            if h["gain"] or h["z"]:
                log(f"  {hero:16s} {h['seats']:5d} seats  medium {100 * h['medium']:5.1f}%  hard {100 * h['hard']:5.1f}%  "
                    f"{100 * h['gain']:+5.1f} (z {h['z']:.2f})")
        return

    groups = [g.strip() for g in args.groups.split(",") if g.strip()]
    if not groups:
        groups = [g for g in dict.fromkeys(k.group for k in KNOBS) if g != "general"] + ["general"]
    for group in groups:
        log(f"\n== {group}" + (f" (against {args.opponents} bots, from its saved settings)" if from_tuned else ""))
        report = train_group(run, group, args.screen, args.confirm, args.holdout, args.passes, log, from_tuned)
        path = save(report)
        h = report.get("holdout")
        if h:
            log(f"  hold-out ({h['games']} games): {100 * h['before']:.1f}% -> {100 * h['after']:.1f}% "
                f"({100 * h['gain']:+.1f} points, z {h['z']:.2f})")
        else:
            log("  nothing changed" + (": keeps its saved settings" if from_tuned else ": plays like the medium bot"))
        log(f"  {report['games']} games played for {report['results']} results, {report['seconds']}s; saved {path}")


if __name__ == "__main__":
    main()
