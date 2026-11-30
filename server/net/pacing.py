"""How long to pause the game so players can watch what just happened.

The browser plays the big table moments one at a time (a judgment, a death, a skill's emblem,
a Tariff stamp...). The server doesn't run on their clock, so before it asks anyone for their
next move it waits about as long as the moments it just sent take to play. The lengths below
mirror client/src/fx/*.ts (in ms at speed 1); TABLE_FX_SPEED mirrors client/src/fx/stage.ts.
"""
from __future__ import annotations

from typing import Any, Iterable

TABLE_FX_SPEED = 0.45  # = TABLE_FX_SPEED in client/src/fx/stage.ts
MAX_PAUSE = 8.0  # seconds: a busy moment never stalls the table longer than this

# Skills that strike an emblem on a card (client/src/fx/emblem.ts EMBLEMS).
EMBLEM_SKILLS = frozenset({
    "safety", "token_reset", "probabilistic_model", "leather_jacket", "honeypot", "supply_chain",
    "the_island", "fake_death", "gigafactory", "tax",
})
EMBLEM_MS = 1300
JUDGE_MS = 1500  # judgment.ts
KILL_MS = 1500 + 500  # killBlow.ts: the blow, then the fall lingers
STAMP_MS = 2000  # tariff.ts / babyOil.ts
LAUNCH_MS = 3000  # launch.ts
AURA_BIG_MS = 2400  # aura.ts
HAMMER_MS = 1100  # hammer.ts (Marks)


def moment_ms(e: dict[str, Any]) -> int:
    """How long (ms at speed 1) the table spends showing log entry `e` (0: no big moment)."""
    t = e.get("type")
    if t == "judge_result":
        return JUDGE_MS
    if t == "death":
        return KILL_MS
    if t == "token" and e.get("delta", 0) > 0 and e.get("token") in ("tariff", "slippery"):
        return STAMP_MS
    if t == "skill":
        s = e.get("skill")
        if s == "spacex":
            return LAUNCH_MS
        if s == "do_nothing_win":
            return AURA_BIG_MS
        if s in EMBLEM_SKILLS:
            return EMBLEM_MS
        if s in ("communism", "sharing"):
            return HAMMER_MS
    return 0


def pause_for(entries: Iterable[dict[str, Any]], scale: float = 1.0) -> float:
    """Seconds to wait for these new log entries' animations (they play one after another)."""
    if scale <= 0:
        return 0.0
    ms = sum(moment_ms(e) for e in entries)
    return min(MAX_PAUSE, ms / 1000 / TABLE_FX_SPEED) * scale
