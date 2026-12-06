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
    "the_island", "fake_death", "gigafactory", "tax",
})
EMBLEM_MS = 1300
KILL_MS = 1500 + 500  # killBlow.ts: the blow, then the fall lingers
STAMP_MS = 2000  # tariff.ts (Total Sanctions' stamp) / babyOil.ts
LAUNCH_MS = 3000  # launch.ts
AURA_BIG_MS = 1700  # aura.ts
HAMMER_MS = 1100  # hammer.ts (Marks)
HUH_MS = 1300  # huh.ts: Biden's Dementia, question marks over his card
WHALE_MS = 1500  # whale.ts: Mr. Liang's DeepSeek, a whale diving into the draw pile
DISTILL_MS = 1700  # distill.ts: Mr. Liang's Distillation, the whale fetches the trick
JACKET_MS = 1300  # jensen.ts: Leather Jacket, the jacket put on his card
HONEYPOT_MS = 2000  # jensen.ts: Honeypot, the spy takes three GPUs
GPU_FLY_MS = 1000  # jensen.ts: Supply Chain came up black, a GPU flies into the deck
SAFETY_MS = 1800  # claude.ts: Dario's Safety, the pixel buddy jails the target's card
RESET_MS = 1600  # claude.ts: Token Reset, the buddy smiles under a rain of tokens
RAM_MS = 1200  # ramSpill.ts: RAM Overflow gains a token, RAM sticks spill off his card
SPIN_MS = 900  # probSpin.ts: Sam's Probabilistic Model, his picture spinning on the draw pile
NUKE_RESULT_MS = 2000  # nukeResult.ts: Kim's Nuclear Threat, both suits, the card, who won
NUKE_STRIKE_MS = 1500  # nukeStrike.ts: it went off, the warhead's flight and the mushroom cloud
NAP_MS = 1400  # nap.ts: Biden falls asleep (zzz) / wakes up
FAMINE_MS = 2600
SWAP_MS = 1800  # seats.ts: the seating circle, two players changing places  # famine.ts (Mao's Great Famine: drought cracks the table)
MARCH_MS = 3200  # longMarch.ts: the map, the route marched a fifth further
# longMarch.ts: the last fifth, the other two armies arrive, the rays; then the big aura
# bursts on his card (aura.ts)
REUNION_MS = 4400 + AURA_BIG_MS


def moment_ms(e: dict[str, Any]) -> int:
    """How long (ms at speed 1) the table spends showing log entry `e` (0: no big moment)."""
    t = e.get("type")
    if t == "death":
        return KILL_MS
    if t == "famine":
        return FAMINE_MS
    if t == "nuke_result":  # (then, if someone won, the strike on the loser)
        return NUKE_RESULT_MS + (NUKE_STRIKE_MS if e.get("winner") is not None else 0)
    if t == "judge_result" and e.get("reason") == "supply_chain" and e.get("hit"):
        return GPU_FLY_MS
    if t == "swap_places":
        return SWAP_MS
    if t == "milestone":
        return REUNION_MS if e.get("n") == 5 else MARCH_MS
    tok = str(e.get("token", ""))
    if t == "token" and e.get("delta", 0) > 0 and (tok in ("slippery", "golden_oil") or tok.startswith("sanction_")):
        return STAMP_MS
    if t == "token" and e.get("delta", 0) > 0 and tok == "ram":
        return RAM_MS
    if t == "token" and e.get("delta", 0) != 0 and tok == "asleep":
        return NAP_MS  # Sleepy Joe nods off / wakes up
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
        if s == "dementia":
            return HUH_MS
        if s == "deepseek":
            return WHALE_MS
        if s == "safety":
            return SAFETY_MS
        if s == "token_reset":
            return RESET_MS
        if s == "leather_jacket":
            return JACKET_MS
        if s == "honeypot":
            return HONEYPOT_MS
        if s == "distillation":
            return DISTILL_MS
        if s == "probabilistic_model":
            return SPIN_MS
    return 0


# Cards shown to the whole table are announced (held up in the middle, client Effects.tsx
# revealMsFor): information to read, so a fixed time, longer the more cards there are.
REVEAL_BASE_S = 2.0
REVEAL_PER_CARD_S = 0.5


def revealed_cards(e: dict[str, Any]) -> int | None:
    """How many cards log entry `e` shows the whole table (None: it isn't a reveal)."""
    t = e.get("type")
    if t == "judge_result" and e.get("reason") == "nuclear_threat":
        return None  # (Kim's Nuclear Threat: its own result panel reveals the card: nuke_result)
    if t in ("show", "judge_result"):  # one card (Fire Attack; a judgment, announced in a panel too)
        return 1
    if t in ("show_hand", "reveal"):  # a hand (What's up Beijing!), the top of the deck (Harvest, DeepSeek)
        return len(e.get("cards") or [])
    if t == "draw" and e.get("shown"):  # drawn face up and kept (Probabilistic Model)
        return len(e.get("cards") or [])
    if t == "keep":  # the cards a run of judgments won (Rippling Steps, Probabilistic Model)
        return len(e.get("cards") or [])
    return None


def reveal_s(e: dict[str, Any]) -> float:
    """Seconds the table announces the cards entry `e` shows (2 + 0.5 per card), or 0."""
    n = revealed_cards(e)
    return 0.0 if n is None else REVEAL_BASE_S + REVEAL_PER_CARD_S * n


def is_moment(e: dict[str, Any]) -> bool:
    """Is log entry `e` a big moment the table must finish showing before the game goes on?
    (The room hands this to the game as `beat_on`: see engine Beat.)"""
    return moment_ms(e) > 0 or revealed_cards(e) is not None


def pause_for(entries: Iterable[dict[str, Any]], scale: float = 1.0) -> float:
    """Seconds to wait for these new log entries' animations (they play one after another),
    plus the time the table holds up any cards shown to everyone (not sped up or capped:
    those are for reading)."""
    if scale <= 0:
        return 0.0
    entries = list(entries)
    ms = sum(moment_ms(e) for e in entries)
    return (min(MAX_PAUSE, ms / 1000 / TABLE_FX_SPEED) + sum(reveal_s(e) for e in entries)) * scale
