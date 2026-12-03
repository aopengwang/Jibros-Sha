"""The "hard" bot: the medium bot playing with trained settings.

Settings come from bots/tuned/<group>.json, written by the trainer (python -m tools.train):
`general.json` for play every hero shares, and one file per hero for that hero's skills. A
bot uses the general file plus its own hero's file; anything not tuned keeps the medium bot's
default. It sees exactly what the medium bot sees (no extra information): only its choices differ.
"""
from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path
from typing import Any

from engine import Game, Request, Role

from .settings import KNOB_MAP, resolve
from .smart import ENEMY, FRIEND, SmartBot

TUNED_DIR = Path(__file__).parent / "tuned"


def tuned(group: str) -> dict[str, float]:
    """The trained settings for `group` (a hero id, or "general"); {} if none yet. Settings no
    longer in the registry are ignored (a knob may have been removed since training). Read
    again whenever the file changes (a league round retrains heroes while others play them)."""
    path = TUNED_DIR / f"{group}.json"
    try:
        stamp = path.stat().st_mtime_ns
    except OSError:
        return {}
    return _read(path, stamp)


@lru_cache(maxsize=256)
def _read(path: Path, stamp: int) -> dict[str, float]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {k: v for k, v in data.get("settings", {}).items() if k in KNOB_MAP}


def settings_for(hero: str) -> dict[str, float]:
    return {**tuned("general"), **tuned(hero)}


class HardBot(SmartBot):
    def __init__(self, seed: int = 0):
        super().__init__(seed)
        self._for: tuple[int, str] | None = None  # (game, hero) the settings were loaded for

    def __call__(self, game: Game, req: Request) -> Any:
        hero = game.players[req.seat].hero
        if self._for != (id(game), hero):  # (a hero is known once picked; it can change in the test room)
            self._for = (id(game), hero)
            self.k = resolve(settings_for(hero))
        return super().__call__(game, req)

    # ------------------------------------------------------------ coalition play
    #
    # The Rebels and the Spy both lose if the Lord's side wins, so while the Lord's side is
    # ahead they are each other's best hope: the Spy only wins if the Rebels last long enough
    # to wear the Lord's side down, and a lone Rebel gains nothing by fighting the Spy. The
    # medium bot misses this (a lone Rebel attacks everyone; the Spy shields the Lord and lets
    # the Rebels fall), which is why the Lord's side wins most small games.

    def rel(self, game: Game, me: int, seat: int | None) -> float:
        base = super().rel(game, me, seat)
        if seat is None or seat == me or not game.players[seat].alive:
            return base
        role = game.players[me].role
        known = self._known_role(game, me, seat)
        if role == Role.REBEL and self._hidden_allies(game, me) == 0 and known is None and self._spy_alive(game, me):
            # A lone Rebel: of the unknown players, one may be the Spy. Whoever hasn't sided
            # with the Lord is left alone (the Lord stays the target); those who have, are fought.
            guess = math.tanh(self.score.get(seat, 0.0) / 2)
            return -0.9 if guess > FRIEND else -0.2
        if role == Role.SPY and self._rebels_left(game, me) > 0 and self._lord_side_ahead(game, me):
            # The Spy keeps the Rebels in the game while the Lord's side is ahead: helps (and
            # saves) them, and goes after the Loyalists instead of letting them win.
            guess = math.tanh(self.score.get(seat, 0.0) / 2)
            if known == Role.REBEL or (known is None and guess < ENEMY):
                return 0.6  # (above general.save_rel: worth a Peach to keep them in)
            if known == Role.LOYALIST or (known is None and guess > FRIEND):
                return -0.9
            if known == Role.LORD and game.players[seat].hp > 2:
                return 0.0  # no shield for a healthy Lord (a dying one is still saved: smart.py)
        return base

    def _spy_alive(self, game: Game, me: int) -> bool:
        dead = sum(1 for p in game.players if not p.alive and self._known_role(game, me, p.seat) == Role.SPY)
        return self._dealt(game, Role.SPY) > dead

    def _lord_side_ahead(self, game: Game, me: int) -> bool:
        """The Lord's side (the Lord and those who've acted for them) has more HP and players
        than the Rebels (those who've acted against them)."""
        others = [p for p in game.alive_players() if p.seat != me]
        lord = [p for p in others if self._stance(game, me, p.seat) > FRIEND]
        rebels = [p for p in others if self._stance(game, me, p.seat) < ENEMY]
        unknown_rebels = max(0, self._rebels_left(game, me) - len(rebels))  # (not shown yet)
        return sum(p.hp for p in lord) > sum(p.hp for p in rebels) + 2 * unknown_rebels or len(lord) > len(rebels) + unknown_rebels
