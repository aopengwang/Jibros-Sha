from .hard import HardBot
from .simple import SimpleBot
from .smart import SmartBot

BOT_LEVELS = {"easy": SimpleBot, "medium": SmartBot, "hard": HardBot}


def make_bot(level: str, seed: int = 0, settings=None):
    """A bot of `level` (easy / medium / hard); `settings` change a medium bot's knobs
    (bots/settings.py)."""
    if settings and level == "medium":
        return SmartBot(seed, settings)
    return BOT_LEVELS[level](seed)


__all__ = ["BOT_LEVELS", "HardBot", "SimpleBot", "SmartBot", "make_bot"]
