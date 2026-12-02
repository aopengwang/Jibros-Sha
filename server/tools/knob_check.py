"""Do the bot's knobs (bots/settings.py) actually matter? A knob that never changes a game
can't be tuned: it's dead weight, or it sits on the wrong decision.

    python -m tools.knob_check --games 40
    python -m tools.knob_check --games 80 --only gan_ning,huang_gai

For each knob, plays the same games with the knob at its default, its lowest and its highest
value. A hero's knob is tested in games that hero is always dealt (the change applies to their
seat only); a general knob in ordinary games (for every seat). It reports how many of the games
came out differently at each end, and how the knob's hero (or the seats, for a general knob)
did: their wins at the low end / default / high end.
"""
from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from typing import Any

from bots.settings import KNOBS, Knob
from content.heroes import HEROES
from tools.balance import play_one

POOL = [h.id for h in HEROES]


def where(k: Knob) -> dict[str, Any]:
    """How to play games where knob `k` can matter: the hero to deal (and whose seat gets the
    settings: every seat for a general knob), the deck, the other settings it works with."""
    hero = None if k.group == "general" else k.group
    return {"force": hero or k.hero, "settings_hero": hero, "battle": k.battle, "needs": dict(k.needs)}


def _games(args: tuple) -> list[str]:
    """The games' records (as JSON text) with these settings."""
    seeds, players, w, settings = args
    full = {**w["needs"], **(settings or {})} or None
    return [json.dumps(play_one(s, players, "medium", 300, POOL, w["battle"], force=w["force"], settings=full,
                                settings_hero=w["settings_hero"]), sort_keys=True) for s in seeds]


def _wins(records: list[str], hero: str | None) -> tuple[int, int]:
    """(wins, games) of the hero's seat (or every seat for a general knob)."""
    wins = games = 0
    for text in records:
        rec = json.loads(text)
        for s in rec.get("seats", []):
            if hero is None or s["hero"] == hero:
                games += 1
                wins += s["won"]
    return wins, games


def check(knobs: list[Knob], games: int, players: int, workers: int | None) -> list[dict[str, Any]]:
    seeds = list(range(games))
    jobs = []
    for k in knobs:
        for value in (None, k.lo, k.hi):
            settings = None if value is None else {k.name: value}
            jobs.append((seeds, players, where(k), settings))
    with ProcessPoolExecutor(max_workers=workers) as ex:
        results = list(ex.map(_games, jobs))
    out = []
    for i, k in enumerate(knobs):
        base, lo, hi = results[3 * i: 3 * i + 3]
        hero = where(k)["force"]
        out.append({
            "knob": k.name, "default": k.default, "lo": k.lo, "hi": k.hi,
            "changed_lo": sum(a != b for a, b in zip(base, lo)),
            "changed_hi": sum(a != b for a, b in zip(base, hi)),
            "wins": [_wins(lo, hero), _wins(base, hero), _wins(hi, hero)],
        })
    return out


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--games", type=int, default=40)
    ap.add_argument("--players", type=int, default=5)
    ap.add_argument("--only", default="", help="comma-separated knob groups (heroes / general)")
    ap.add_argument("--workers", type=int, default=0)
    args = ap.parse_args()
    groups = {g.strip() for g in args.only.split(",") if g.strip()}
    knobs = [k for k in KNOBS if not groups or k.group in groups]
    rows = check(knobs, args.games, args.players, args.workers or None)
    print(f"{args.games} games per setting, {args.players} players. Changed: games that came out differently.")
    print(f"{'knob':36s} {'range':>11s} {'changed lo':>10s} {'changed hi':>10s}   wins lo / default / hi")
    dead = []
    for r in rows:
        rng = f"{r['lo']:g}..{r['hi']:g}"
        w = " / ".join(f"{a}/{b}" for a, b in r["wins"])
        flag = "  <- never changes a game" if not r["changed_lo"] and not r["changed_hi"] else ""
        print(f"{r['knob']:36s} {rng:>11s} {r['changed_lo']:>10d} {r['changed_hi']:>10d}   {w}{flag}")
        if flag:
            dead.append(r["knob"])
    if dead:
        print(f"\n{len(dead)} knob(s) never changed a game: " + ", ".join(dead))


if __name__ == "__main__":
    main()
