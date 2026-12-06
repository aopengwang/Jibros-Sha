"""Bot-vs-bot games for balancing: play many games and record per-hero statistics.

    python -m tools.balance --games 2000 --players 4-8 --workers 8
    python -m tools.balance --games 500 --players 5 --out runs/mao-test --seed 1000

Each game deals random heroes (every hero gets about as many games as any other) and random
roles, and is played out by bots. One JSON line per game goes to <out>/games.jsonl:

    {"seed": 17, "players": 5, "side": "rebel", "turns": 41, "seats": [
        {"seat": 0, "hero": "mao", "role": "lord", "won": false, "alive": false,
         "died_turn": 38, "dealt": 6, "taken": 7, "kills": 1, "healed": 2,
         "cards_used": 19, "turns": 8, "hp": 0, "max_hp": 5, "skills": {"long_march": 4}},
        ...]}

A game that runs past --max-turns is recorded as side "draw" with "capped": true; one that
crashes is recorded with "error" (the traceback) so it can be replayed from its seed. At the
end it prints a summary: each hero's win rate, and its "edge": how far above or below the
average for the roles it played it won (Rebels and the Lord side win at different rates, so a
raw win rate would mostly measure which roles a hero was dealt).

Same seed + same code = the same game, so a balance change can be checked by running the same
seeds before and after it.
"""
from __future__ import annotations

import argparse
import json
import random
import sys
import time
import traceback
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any, Callable

from bots import make_bot
from content.heroes import HEROES
from content.standard import CUSTOM_SPEC, new_game
from engine import GameOver
from engine.requests import Beat, Simultaneous

ROLES = ("lord", "loyalist", "rebel", "spy")
LORD_SIDE = ("lord", "loyalist")


def parse_players(spec: str) -> list[int]:
    """"5" -> [5]; "4-8" -> [4, 5, 6, 7, 8]; "5,7" -> [5, 7]."""
    out: list[int] = []
    for part in spec.split(","):
        if "-" in part:
            a, b = part.split("-")
            out += range(int(a), int(b) + 1)
        else:
            out.append(int(part))
    return out


def play_one(
    seed: int, players: int, level: str, max_turns: int, pool: list[str], battle: bool,
    force: str | None = None, settings: dict[str, float] | None = None, settings_hero: str | None = None,
    settings_seat: int | None = None, levels: list[str] | None = None,
    wrap: Callable[[int, Any, str], Any] | None = None, others: str | None = None,
    custom_cards: list[str] | tuple[str, ...] = (),
) -> dict[str, Any]:
    """Play one game with random heroes and roles; return its record.

    `force`: this hero is always dealt (at a random seat). `settings`: medium-bot knobs for the
    bots (bots/settings.py): for the seat playing `settings_hero` only, or seat `settings_seat`
    only, if given, else all. `levels`: a bot level per seat (instead of `level` for all).
    `wrap(seat, bot, hero)`: may replace a seat's bot with one that wraps it (the trainer
    watches a seat's decisions this way). `others`: the level of the seats that don't get
    `settings` (the settings seat is then a medium bot with them: the trainer's league).
    `custom_cards`: our own cards to shuffle into the deck (content/standard.py CUSTOM_SPEC)."""
    rng = random.Random(seed)
    if force:
        heroes = rng.sample([h for h in pool if h != force], players - 1)
        heroes.insert(rng.randrange(players), force)
    else:
        heroes = rng.sample(pool, players)
    rec: dict[str, Any] = {"seed": seed, "players": players, "heroes": heroes}
    try:
        g = new_game(players, seed, heroes=heroes, battle=battle, custom_cards=custom_cards)
        def gets(s: int) -> bool:
            if settings_seat is not None:
                return s == settings_seat
            return settings_hero in (None, heroes[s])

        def level_of(s: int) -> str:
            if levels:
                return levels[s]
            if others and not gets(s):
                return others
            return level

        bots = [make_bot(level_of(s), seed * 31 + s, settings if gets(s) else None) for s in range(players)]
        if wrap is not None:
            bots = [wrap(s, b, heroes[s]) for s, b in enumerate(bots)]
        rec["levels"] = levels or [level] * players
        gen = g.run()
        reply: Any = None
        capped = False
        while True:
            try:
                req = gen.send(reply)
            except StopIteration:
                break
            if g.turn_number > max_turns:
                capped = True
                break
            if req.error:
                raise RuntimeError(f"seat {req.seat}: invalid answer ({req.error})")
            if isinstance(req, Beat):
                reply = None
            elif isinstance(req, Simultaneous):
                reply = {r.seat: bots[r.seat](g, r) for r in req.requests}
            else:
                reply = bots[req.seat](g, req)
    except GameOver as over:  # (raised outside run(): e.g. while dealing)
        g.result = over.result
    except Exception:
        rec["error"] = traceback.format_exc()
        return rec
    rec.update(summarise(g, capped))
    return rec


def summarise(g, capped: bool) -> dict[str, Any]:
    """Per-seat statistics, read from the game's log."""
    n = len(g.players)
    stat = [
        {"dealt": 0, "taken": 0, "kills": 0, "healed": 0, "cards_used": 0, "turns": 0, "died_turn": None,
         "avoided": 0, "drawn": 0, "given": 0, "skills": Counter()}
        for _ in range(n)
    ]
    turn = 0
    for e in g.log:
        t = e["type"]
        if t == "turn_start":
            turn = e["turn"]
            stat[e["seat"]]["turns"] += 1
        elif t == "damage":
            stat[e["target"]]["taken"] += e["amount"]
            if e.get("source") is not None:
                stat[e["source"]]["dealt"] += e["amount"]
        elif t == "recover":
            if e.get("source") is not None:
                stat[e["source"]]["healed"] += e["amount"]
        elif t == "death":
            stat[e["seat"]]["died_turn"] = turn
            k = e.get("killer")
            if k is not None and k != e["seat"]:
                stat[k]["kills"] += 1
        elif t == "use":
            stat[e["seat"]]["cards_used"] += 1
            if e.get("via"):
                stat[e["seat"]]["skills"][e["via"]] += 1  # (a conversion skill used to make it)
        elif t == "respond":
            if e.get("via"):
                stat[e["seat"]]["skills"][e["via"]] += 1
            if (e.get("card") or {}).get("name") == "dodge":
                stat[e["seat"]]["avoided"] += 1  # (a Strike or an arrow that missed them)
        elif t == "judge_result" and e.get("reason") == "eight_trigrams" and e.get("hit"):
            stat[e["seat"]]["avoided"] += 1  # (dodged by their armor)
        elif t in ("blocked", "prevented", "reduced"):  # armor / skills stopping harm to them
            who = e.get("target") if t == "prevented" else e.get("seat")
            if who is not None:
                stat[who]["avoided"] += 1
        elif t == "nullify" and e.get("cancelled") and e.get("seat") == e.get("target") and e.get("target") is not None:
            stat[e["seat"]]["avoided"] += 1  # (they Nullified a trick aimed at them)
        elif t == "draw" and e.get("reason") != "deal":
            stat[e["seat"]]["drawn"] += e.get("count", 0)
        elif t == "give" and e.get("target") != e.get("seat"):
            stat[e["seat"]]["given"] += 1
        elif t == "skill":
            stat[e["seat"]]["skills"][e["skill"]] += 1
    side = g.result.side if g.result else "draw"
    winners = set(g.result.winners) if g.result else set()
    seats = []
    for p in g.players:
        s = stat[p.seat]
        seats.append({
            "seat": p.seat, "hero": p.hero, "role": str(p.role), "won": p.seat in winners,
            "alive": p.alive, "hp": max(p.hp, 0), "max_hp": p.max_hp,
            **{k: v for k, v in s.items() if k != "skills"}, "skills": dict(s["skills"]),
        })
    out: dict[str, Any] = {"side": side, "turns": g.turn_number, "seats": seats}
    if capped:
        out["capped"] = True
    return out


def _play_batch(args: tuple) -> list[dict[str, Any]]:
    seeds, players_for, level, max_turns, pool, battle, *rest = args
    custom = rest[0] if rest else ()
    return [play_one(s, players_for[s], level, max_turns, pool, battle, custom_cards=custom) for s in seeds]


BATCH = 25  # games per task handed to a worker process


def plan(params: dict[str, Any]) -> list[tuple]:
    """A run's games, in batches for the worker processes. `params`: games, players (spec),
    seed, level, max_turns, heroes (list; empty = every hero), battle, custom_cards (list of our own cards to add)."""
    pool = list(params.get("heroes") or [h.id for h in HEROES])
    counts = parse_players(str(params.get("players", "4-8")))
    if max(counts) > len(pool):
        raise ValueError("the hero pool needs at least one hero per player")
    if min(counts) < 4 or max(counts) > 8:
        raise ValueError("tables have 4 to 8 players")
    custom = list(params.get("custom_cards") or [])
    unknown = set(custom) - set(CUSTOM_SPEC)
    if unknown:
        raise ValueError(f"unknown custom card {sorted(unknown)[0]!r}")
    seed0 = int(params.get("seed", 0))
    seeds = list(range(seed0, seed0 + int(params.get("games", 1000))))
    players_for = {s: counts[s % len(counts)] for s in seeds}
    args = (players_for, params.get("level", "medium"), int(params.get("max_turns", 300)), pool, bool(params.get("battle")), custom)
    return [(seeds[i:i + BATCH], *args) for i in range(0, len(seeds), BATCH)]


def write_meta(folder: Path, params: dict[str, Any]) -> None:
    """The run's settings (and when it was started), beside its records."""
    meta = {**params, "started": time.strftime("%Y-%m-%d %H:%M:%S")}
    (folder / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")


def load_records(folder: Path) -> list[dict[str, Any]]:
    path = folder / "games.jsonl"
    if not path.exists():
        return []
    with path.open(encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


# Per seat, for the heroes' power charts: dodges and other harm avoided, cards drawn (not the
# opening hand), cards given to others, turns taken (rounds survived). With kills and healed.
POWER = ("avoided", "drawn", "given", "turns")


def aggregate(records: list[dict[str, Any]], players: int | None = None) -> dict[str, Any]:
    """The statistics of a set of game records (just the `players`-seat games if given).

    {"games", "sides": {side: count}, "errors": [seed], "capped",
     "players": {n: games}  (every table size in the records, whatever the filter),
     "roles": {role: {"games", "wins", "rate"}},
     "heroes": [{"id", "games", "wins", "win_rate", "edge", "edge_ci", "by_role": {role:
        {"games", "wins"}}, "dealt", "taken", "kills", "healed", "survived", "died_turn",
        "skills": {skill: uses per game}}]}  (sorted by edge, best first)

    Edge: the hero's win rate above the average for the roles they played (each game counts
    won - that role's win rate). edge_ci: its 95% margin (± that much)."""
    sizes = Counter(r["players"] for r in records)
    if players is not None:
        records = [r for r in records if r["players"] == players]
    errors = [r["seed"] for r in records if "error" in r]
    played = [r for r in records if "error" not in r and r.get("side") != "draw"]
    role_games: Counter = Counter()
    role_wins: Counter = Counter()
    for r in played:
        for s in r["seats"]:
            role_games[s["role"]] += 1
            role_wins[s["role"]] += s["won"]
    base = {role: role_wins[role] / role_games[role] for role in role_games}

    own = {h.id: [s.name for s in h.skills] for h in HEROES}
    acc: dict[str, dict[str, Any]] = defaultdict(lambda: {
        "games": 0, "wins": 0, "edge": 0.0, "var": 0.0, "by_role": defaultdict(lambda: {"games": 0, "wins": 0}),
        "dealt": 0, "taken": 0, "kills": 0, "healed": 0, "survived": 0, "died": 0, "died_turn": 0, "skills": Counter(),
        "avoided": 0, "drawn": 0, "given": 0, "turns": 0,
    })
    for r in played:
        for s in r["seats"]:
            h = acc[s["hero"]]
            b = base[s["role"]]
            h["games"] += 1
            h["wins"] += s["won"]
            h["edge"] += s["won"] - b
            h["var"] += b * (1 - b)  # (each game: a coin with that role's odds)
            h["by_role"][s["role"]]["games"] += 1
            h["by_role"][s["role"]]["wins"] += s["won"]
            for k in ("dealt", "taken", "kills", "healed"):
                h[k] += s[k]
            for k in POWER:  # (records from before these were kept count 0)
                h[k] += s.get(k, 0)
            h["survived"] += s["alive"]
            if s["died_turn"] is not None:
                h["died"] += 1
                h["died_turn"] += s["died_turn"]
            h["skills"].update(s["skills"])
    heroes = []
    for hid, h in acc.items():
        n = h["games"]
        heroes.append({
            "id": hid, "games": n, "wins": h["wins"], "win_rate": h["wins"] / n,
            "edge": h["edge"] / n, "edge_ci": 1.96 * (h["var"] ** 0.5) / n,
            "by_role": {role: dict(v) for role, v in h["by_role"].items()},
            **{k: h[k] / n for k in ("dealt", "taken", "kills", "healed", *POWER)},
            "survived": h["survived"] / n,
            "died_turn": h["died_turn"] / h["died"] if h["died"] else None,
            # (their own skills only, every one of them, used or not: gear and markers aside)
            "skills": {k: h["skills"][k] / n for k in own.get(hid, [])},
        })
    heroes.sort(key=lambda h: -h["edge"])
    return {
        "games": len(records),
        "sides": dict(Counter("error" if "error" in r else r.get("side", "draw") for r in records)),
        "errors": errors,
        "capped": sum(1 for r in records if r.get("capped")),
        "players": {str(k): v for k, v in sorted(sizes.items())},
        "roles": {role: {"games": role_games[role], "wins": role_wins[role], "rate": base[role]}
                  for role in ROLES if role in base},
        "heroes": heroes,
    }


def summary(records: list[dict[str, Any]]) -> str:
    """Each hero's games, win rate and edge (wins above the average for the roles played)."""
    a = aggregate(records)
    total = a["games"]
    lines = [f"{total} games: " + ", ".join(f"{k} {100 * v / total:.1f}%" for k, v in Counter(a["sides"]).most_common())]
    lines.append("Role win rates: " + ", ".join(f"{role} {100 * v['rate']:.1f}%" for role, v in a["roles"].items()))
    lines.append("")
    head = f"{'hero':16s} {'games':>5s} {'win%':>6s} {'edge':>13s}  {'lord':>11s} {'loyalist':>11s} {'rebel':>11s} {'spy':>11s}  {'dmg':>5s} {'taken':>5s} {'kills':>5s}  skills/game"
    lines.append(head)
    lines.append("-" * len(head))

    def cell(h, role):
        r = h["by_role"].get(role)
        return f"{100 * r['wins'] / r['games']:5.1f}% ({r['games']:>3d})" if r else f"{'-':>11s}"

    for h in a["heroes"]:
        skills = ", ".join(f"{k} {v:.1f}" for k, v in h["skills"].items())
        lines.append(
            f"{h['id']:16s} {h['games']:5d} {100 * h['win_rate']:5.1f}% {100 * h['edge']:+5.1f}% ±{100 * h['edge_ci']:4.1f}%  "
            f"{cell(h, 'lord')} {cell(h, 'loyalist')} {cell(h, 'rebel')} {cell(h, 'spy')}  "
            f"{h['dealt']:5.2f} {h['taken']:5.2f} {h['kills']:5.2f}  {skills}"
        )
    if a["errors"]:
        lines.append("")
        lines.append(f"{len(a['errors'])} game(s) crashed; replay with --seed <seed> --games 1. First seeds: "
                     + ", ".join(str(s) for s in a["errors"][:10]))
    return "\n".join(lines)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--games", type=int, default=1000)
    ap.add_argument("--players", default="4-8", help='a count ("5"), a range ("4-8") or a list ("5,7")')
    ap.add_argument("--seed", type=int, default=0, help="first seed (games use seed, seed+1, ...)")
    ap.add_argument("--level", choices=["easy", "medium", "hard"], default="medium")
    ap.add_argument("--workers", type=int, default=0, help="processes (0: one per CPU core)")
    ap.add_argument("--max-turns", type=int, default=300)
    ap.add_argument("--heroes", default="", help="comma-separated hero pool (default: every hero)")
    ap.add_argument("--battle", action="store_true", help="add the Battle expansion's cards to the deck")
    ap.add_argument("--custom", default="", help="comma-separated custom cards to add (e.g. tesla_roadster)")
    ap.add_argument("--out", default="", help="output folder (default: runs/<date-time>)")
    args = ap.parse_args()

    params = {
        "games": args.games, "players": args.players, "seed": args.seed, "level": args.level,
        "max_turns": args.max_turns, "battle": args.battle,
        "heroes": [h.strip() for h in args.heroes.split(",") if h.strip()],
        "custom_cards": [c.strip() for c in args.custom.split(",") if c.strip()],
    }
    try:
        batches = plan(params)
    except ValueError as e:
        ap.error(str(e))
    out = Path(args.out or f"runs/{time.strftime('%Y%m%d-%H%M%S')}")
    out.mkdir(parents=True, exist_ok=True)
    write_meta(out, params)

    t0 = time.time()
    records: list[dict[str, Any]] = []
    with (out / "games.jsonl").open("w", encoding="utf-8") as f, ProcessPoolExecutor(max_workers=args.workers or None) as ex:
        for batch in ex.map(_play_batch, batches):
            for rec in batch:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            records += batch
            print(f"\r{len(records)}/{args.games} games ({time.time() - t0:.0f}s)", end="", file=sys.stderr, flush=True)
    print(file=sys.stderr)
    text = summary(records)
    (out / "summary.txt").write_text(text + "\n", encoding="utf-8")
    print(text)
    print(f"\nRecords: {out / 'games.jsonl'}  Summary: {out / 'summary.txt'}")


if __name__ == "__main__":
    main()
