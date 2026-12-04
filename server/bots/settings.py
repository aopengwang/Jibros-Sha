"""The numbers behind the medium bot's decisions, as settings that can be tuned (the hard bot
is the medium bot playing with trained ones).

Every threshold the bot plays by is a Knob here: its default (how the "medium" bot plays), the
range a trainer may try, and what it means. A knob's name starts with the hero whose skills it
governs (`mao.famine_score`), or `general` for play every hero shares (card values, when to
heal, when an area attack is worth it).

    SmartBot(seed)                                  # every knob at its default: "medium"
    SmartBot(seed, settings={"biden.nap_hp": 1})    # some knobs changed

The defaults must reproduce the hand-written bot exactly: tests/test_bot_settings.py plays a
batch of games with them and checks the result hasn't changed.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping


@dataclass(frozen=True)
class Knob:
    name: str
    default: float
    lo: float
    hi: float
    step: float  # how far a trainer nudges it at a time
    doc: str
    integer: bool = False
    # Where it can matter, for testing and training it: the Battle expansion's cards (it's
    # about one of them), a hero who must be at the table, other settings it only works with.
    battle: bool = False
    hero: str | None = None
    needs: tuple[tuple[str, float], ...] = ()

    @property
    def group(self) -> str:
        """The hero this knob belongs to, or "general"."""
        return self.name.split(".", 1)[0]


def _int(name: str, default: int, lo: int, hi: int, doc: str, **where) -> Knob:
    return Knob(name, default, lo, hi, 1, doc, integer=True, **where)


def _flag(name: str, default: bool, doc: str, **where) -> Knob:
    return Knob(name, 1 if default else 0, 0, 1, 1, doc, integer=True, **where)


KNOBS: list[Knob] = [
    # ---- every hero
    Knob("general.aoe_worth", 0.6, -0.5, 3.0, 0.2,
         "Use Barbarians / Arrows (or copy one) when the harm to enemies beats the harm to friends by this much."),
    _int("general.peach_hp", 2, 1, 4,
         "On our turn, eat a Peach when wounded and at this HP or lower (also with spare Peaches or too many cards)."),
    _int("general.convert_max_value", 7, 3, 10,
         "One-card conversions (a card used as another) only spend cards worth less than this."),
    Knob("general.save_rel", 0.5, 0.0, 1.0, 0.1,
         "Spend a Peach to save a dying player we rate at least this friendly (-1 enemy .. +1 friend)."),
    Knob("general.harvest_worth", 0.5, -1.0, 3.0, 0.25,
         "Use Bountiful Harvest when the table leans our way by at least this much."),
    Knob("general.garden_worth", 0.5, -1.0, 3.0, 0.25,
         "Use Peach Garden when the wounded lean our way by at least this much."),
    _int("general.wine_hp", 1, 0, 3, "Drink a Wine before a Strike only above this HP.", battle=True),
    _int("general.duel_strike_ratio", 2, 1, 4,
         "Duel an enemy holding at most this many cards per Strike of ours (+1)."),
    _int("general.island_rest_hp", 2, 0, 4,
         "Invited to Jeffery's island: rest (skip the turn, heal 1) at this HP or lower, else stay away."),
    _flag("general.island_rest_for_friend", False,
          "Invited to the island by a friend: rest whenever wounded (the friend who invited us heals too).",
          hero="jeffery", needs=(("jeffery.island_heal_hp", 4),)),
    # ---- Gan Ning. Pirate's Raid turns any black card (hand or worn) into a Dismantle. Every
    # Dodge and Peach is red, so what he can lose is his black Strikes (most of them), tricks
    # that do more as themselves (Snatch, Duel) and his own equipment: which cards he gives up,
    # when (before or after attacking), and whether the target is worth a card is what matters.
    _int("gan_ning.raid_max_value", 7, 3, 10,
         "Pirate's Raid: turn a black card into a Dismantle only if it's worth less than this."),
    _flag("gan_ning.raid_keep_strikes", False,
          "Pirate's Raid: don't spend a Strike we could still use this turn on it."),
    _flag("gan_ning.raid_keep_tricks", False,
          "Pirate's Raid: don't spend a Snatch or a Duel on it (they do more as themselves)."),
    _flag("gan_ning.raid_keep_worn", False, "Pirate's Raid: don't spend our own equipment on it."),
    _flag("gan_ning.raid_after_strike", False,
          "Pirate's Raid: attack with a Strike first when we can; raid with what's left."),
    _int("gan_ning.raid_min_target", 0, 0, 8,
         "Pirate's Raid: only on an enemy worth at least this (2 per equipment + 1 per hand card)."),
    # ---- Huang Gai. Bitter Gambit (lose 1 HP, draw 2) has no limit: what matters is how low
    # he lets himself go, and whether the cards would be any use (not just discarded).
    # (Nothing about Peaches in hand: at 2 HP or less he eats one before he'd gamble.)
    _int("huang_gai.gambit_hp", 3, 1, 5, "Bitter Gambit: lose 1 HP for 2 cards at this HP or higher."),
    _int("huang_gai.gambit_per_turn", 0, 0, 3, "Bitter Gambit: at most this many times a turn (0: no limit)."),
    _int("huang_gai.gambit_hand_over", -1, -1, 6,
         "Bitter Gambit: stop once the hand is this many cards over the hand limit, as they'd be "
         "discarded (-1: never stop for that)."),
    # ---- Diddy. Baby Oil voids about half the cards the marked player uses: worth a cheap card
    # on an enemy who will use cards.
    _int("diddy.oil_max_value", 4, 1, 8, "Baby Oil: pay a card worth at most this to make an enemy Slippery."),
    _int("diddy.oil_min_hand", 0, 0, 5, "Baby Oil: only on an enemy holding at least this many cards."),
    _flag("diddy.oil_back", True, "Baby Oil: mark whoever hurt us (unless they're a friend)."),
    _int("diddy.golden_strikes", 1, 0, 3,
         "Golden Baby Oil (on ourselves, Strikes +1 damage): only with this many Strikes ready to use (0: never)."),
    # ---- Jeffery. The Island: an enemy usually stays away (out of reach for a round); a
    # wounded friend can rest, and then Jeffery heals too.
    _int("jeffery.fake_death_hp", 2, 0, 4, "Fake Death: play dead (skip the draw phase) at this HP or lower."),
    _flag("jeffery.island", True, "The Island: invite the enemy holding the most cards."),
    _int("jeffery.island_heal_hp", 0, 0, 4,
         "The Island: at this HP or lower, invite a wounded friend instead (they rest: both heal)."),
    # ---- Mao
    _int("mao.march_first_hp", 1, 0, 4, "Long March to the 1st token (lose 1 max HP) only above this HP."),
    _int("mao.march_snow_gear", 6, 0, 16, "Long March to the 4th token (all equipment discarded, recover 1 HP) only with equipment worth at most this in all."),
    _int("mao.march_hp", 1, 0, 4, "Long March to the other tokens only above this HP (the 5th: always)."),
    _int("mao.march_max_cost", 13, 3, 13, "Long March: only pay a card worth at most this (13: anything)."),
    Knob("mao.famine_score", 1.5, -1.0, 4.0, 0.25,
         "Great Famine: when the players it hurts lean against us by at least this much."),
    # ---- Biden. Dementia trades a hand card for a blind use of the top of the deck (a Dodge,
    # or anything he can't use, is lost): which card he pays decides whether it's worth it.
    _int("biden.dementia_max_value", 3, 0, 8, "Dementia: pay a card worth at most this (0: never use it)."),
    _flag("biden.dementia_keep_dodge", True, "Dementia: never pay with our last Dodge."),
    # ---- Kim
    _int("kim.nuke_my_hp", 3, 0, 5, "Nuclear Threat: only above this HP of ours (a backfire costs 3)."),
    _int("kim.nuke_their_hp", 3, 1, 6, "Nuclear Threat: only on an enemy at this HP or lower."),
    # ---- Donald. Total Sanctions bans the kind of card paid for it: which kind is the choice.
    _int("donald.sanction_max_value", 5, 2, 9, "Total Sanctions: pay a card worth at most this."),
    _int("donald.sanction_kind", 0, 0, 3,
         "Total Sanctions: 0 pay the cheapest card (any ban); prefer banning 1 Strikes, 2 tricks, 3 equipment."),
    # ---- The Chairman
    _int("chairman.beijing_hp", 2, 0, 5, "What's up Beijing!: hide at this HP or lower."),
    # ---- Lü Meng. Bide Time: a turn without a Strike keeps the whole hand (no discard phase),
    # so every Strike he uses costs him the cards over his hand limit: strike only for a kill?
    _int("lu_meng.strike_max_hp", 9, 1, 9,
         "Bide Time: only use a Strike on an enemy at this HP or lower (9: any), to keep the hand."),
    # ---- Xu Chu. Reckless Fury: 1 card fewer for +1 damage on this turn's Strikes and Duels.
    _int("xu_chu.fury_attacks", 1, 1, 3, "Reckless Fury: only with at least this many Strikes and Duels in hand."),
    _flag("xu_chu.fury_in_reach", False, "Reckless Fury: only with an enemy in Strike range."),
    _int("xu_chu.fury_kill_hp", 9, 1, 9, "Reckless Fury: only with an enemy in reach at this HP or lower (9: any)."),
    # ---- Zhuge Liang. Star Chart: which of the top cards he keeps on top for his draw.
    _int("zhuge_liang.keep_value", 4, 1, 8, "Star Chart: keep a card on top only if it's worth at least this."),
    # ---- Sun Quan. Weigh Options: swap junk for fresh cards.
    _int("sun_quan.weigh_max_value", 3, 1, 6, "Weigh Options: swap hand cards worth at most this."),
    # ---- Da Qiao. Captivate (a Diamond as Indulgence) and Deflect (a card to pass a Strike on).
    _int("da_qiao.captivate_max_value", 7, 3, 10,
         "Captivate: turn a Diamond into an Indulgence only if it's worth less than this."),
    _int("da_qiao.deflect_max_value", 13, 1, 13,
         "Deflect: only pay a card worth at most this to pass a Strike on (13: any)."),
    _flag("da_qiao.deflect_with_dodge", True, "Deflect: even while holding a Dodge (else just Dodge)."),
    # ---- Marks. Sharing (start of turn): the player with the most hand cards gives cards to the
    # one with the fewest. Whom he makes give.
    _flag("marks.share_neutral", False,
          "Sharing: also make an unknown player (not just a known enemy) give, when a friend or we could take."),
    # ---- Mr. Liang. DeepSeek (a card for the best of the top 3) and Distillation (a card to
    # copy someone's trick): what he'll pay.
    _int("mr_liang.deepseek_max_value", 4, 1, 8, "DeepSeek: pay a card worth at most this."),
    _int("mr_liang.distill_max_value", 5, 1, 9, "Distillation: pay a card worth at most this to copy a trick."),
    # ---- Yilong Ma. SpaceX (all his equipment, 2+, for cards and Strikes) and Gigafactory
    # (a Club as a horse).
    _int("yilong_ma.launch_strikes", 2, 0, 4, "SpaceX: launch holding at least this many Strikes."),
    _int("yilong_ma.gigafactory_max_value", 5, 1, 8, "Gigafactory: wear a Club worth at most this as a horse."),
    # ---- Jensen Huang. Leather Jacket: a black hand card as armor.
    _int("jensen_huang.jacket_max_value", 5, 1, 8, "Leather Jacket: wear a black card worth at most this as armor."),
    # ---- Dario. Safety: cancel another player's card and use his own copy instead.
    _flag("dario.safety_neutral", False, "Safety: also cancel the cards of players not known to be friends."),
    _int("dario.safety_max_value", 6, 1, 9,
         "Safety: when his own copy has no use of its own, still spend it if worth at most this."),
]

# General settings a hero may also tune for themselves (their file overrides the general one
# for that hero only): play style, for heroes whose skills leave little to decide.
HERO_GENERAL = (
    "general.aoe_worth", "general.peach_hp", "general.convert_max_value", "general.save_rel",
    "general.duel_strike_ratio", "general.harvest_worth",
)

KNOB_MAP: dict[str, Knob] = {k.name: k for k in KNOBS}
DEFAULTS: dict[str, float] = {k.name: k.default for k in KNOBS}


def resolve(settings: Mapping[str, float] | None) -> dict[str, float]:
    """The full settings: defaults, overridden by `settings` (unknown names are an error;
    values are kept in range, integers rounded)."""
    out = dict(DEFAULTS)
    for name, value in (settings or {}).items():
        knob = KNOB_MAP.get(name)
        if knob is None:
            raise KeyError(f"unknown bot setting: {name}")
        v = min(knob.hi, max(knob.lo, float(value)))
        out[name] = round(v) if knob.integer else v
    return out


def knobs_for(hero: str) -> list[Knob]:
    """The knobs governing `hero`'s own skills."""
    return [k for k in KNOBS if k.group == hero]


def trainable_for(hero: str) -> list[Knob]:
    """What the trainer tunes for `hero`: their own knobs, then their own copies of the main
    general ones (play style)."""
    return knobs_for(hero) + [KNOB_MAP[n] for n in HERO_GENERAL]
