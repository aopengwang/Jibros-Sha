"""The "hard" bot: the medium bot playing with trained settings.

Settings come from bots/tuned/<group>.json, written by the trainer (python -m tools.train):
`general.json` for play every hero shares, and one file per hero for that hero's skills. A
bot uses the general file plus its own hero's file; anything not tuned keeps the medium bot's
default. It sees exactly what the medium bot sees (no extra information): only its choices differ.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from engine import Game, Request

from .settings import KNOB_MAP, resolve
from .smart import SmartBot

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
