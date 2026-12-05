"""Hero roster: the 25 heroes of the standard set (Wei 7, Shu 7, Wu 8, Qun 3), plus the
modern parody heroes designed at our table, in our own factions (Red, Blue, Purple).

Each skill plays like its counterpart in the classic game, under our own name and rules
text (the docstring, sent to clients as-is; Chinese in content/i18n.py).
"""
from __future__ import annotations

from engine import (
    REFRESH,
    ActiveSkill,
    ArrangeRequest,
    CardType,
    ChooseCardRequest,
    ChooseOptionRequest,
    ChoosePlayerRequest,
    ConfirmRequest,
    DiscardRequest,
    EquipSlot,
    Event,
    Hero,
    Kingdom,
    Phase,
    PlayRequest,
    Simultaneous,
    Skill,
    Suit,
    ViewAs,
    Zone,
)
from engine.game import DRAW_PER_TURN
from engine.model import Gen

W, S, U, Q = Kingdom.WEI, Kingdom.SHU, Kingdom.WU, Kingdom.QUN
RED, BLUE, PURPLE = Kingdom.RED, Kingdom.BLUE, Kingdom.PURPLE  # (the custom heroes' factions)
DELAYED = ("indulgence", "lightning")


# ---------------------------------------------------------------- helpers


def _my_phase(game, owner, event, data, phase: Phase) -> bool:
    return event == Event.PHASE_START and data == phase and game.current == owner.seat


def _others(game, owner) -> list[int]:
    return [s for s in game.seats_from(owner.seat)[1:] if game.players[s].alive]


def _owned(p) -> list[int]:
    """Hand and equipment card ids."""
    return [c.id for c in [*p.hand, *p.equips]]


def _announce(game, owner, skill) -> None:
    """Log an optional skill as it fires (locked ones are logged by the engine)."""
    game._log("skill", seat=owner.seat, skill=skill.name)


def _announce_kept(game, owner, skill, card_ids: list[int]) -> None:
    """The judgment cards a run of judgments won, held up together for the table to see
    (one announcement at the end, not one per card: each already had its judgment)."""
    if card_ids:
        game._log("keep", seat=owner.seat, reason=skill.name, cards=[game.cards[i].to_dict() for i in card_ids])


def _ask_yes(game, owner, skill, about=None, context=None) -> Gen:
    return (yield from game.ask(ConfirmRequest(seat=owner.seat, reason=skill.name, about=about, context=context or {})))


def _give(game, giver: int, receiver: int, card_id: int, reason: str) -> Gen:
    game._log(
        "give", seat=giver, target=receiver, reason=reason,
        private=([giver, receiver], {"card": game.cards[card_id].to_dict()}),
    )
    yield from game.move_cards([card_id], Zone.HAND, receiver, reason=reason)


def _take(game, taker: int, target: int, card_id: int, reason: str) -> Gen:
    zone = game.location[card_id][0]
    card = game.cards[card_id].to_dict()
    if zone == Zone.HAND:
        game._log("take", seat=taker, target=target, zone=str(zone), reason=reason,
                  private=([taker, target], {"card": card}))
    else:
        game._log("take", seat=taker, target=target, zone=str(zone), reason=reason, card=card)
    yield from game.move_cards([card_id], Zone.HAND, taker, reason=reason)


def _take_loose(game, taker: int, card_ids: list[int], reason: str) -> Gen:
    """Take face-up cards that belong to nobody (being resolved, or just discarded)."""
    game._log("take", seat=taker, target=None, zone=str(game.location[card_ids[0]][0]), reason=reason,
              cards=[game.cards[i].to_dict() for i in card_ids])
    yield from game.move_cards(card_ids, Zone.HAND, taker, reason=reason)


def _dealt_by(game, dmg) -> list[int]:
    """The physical card(s) that dealt `dmg`, if they're still being resolved."""
    return [i for i in game.physical_cards(dmg.card) if game.location[i][0] == Zone.PROCESSING]


def _strike_targets(game, owner) -> list[int]:
    strike = game.ruleset.card_defs["strike"]
    return [s for s in strike.candidates(game, owner) if game.targetable(owner, s, "strike")]


class _Conversion(ViewAs):
    """Use/play one card matching `fits` (hand, plus equipment if `equipment`) as `as_name`."""

    equipment = False

    def fits(self, card) -> bool:
        return True

    def cards(self, game, owner):
        pool = [*owner.hand, *(owner.equips if self.equipment else [])]
        return [c.id for c in pool if self.fits(c)]


class _AskAllies(Skill):
    """Lord helper: when the owner needs `card`, other `kingdom` characters may play one for them."""

    kingdom = W
    card = "dodge"

    def _allies(self, game, owner) -> list[int]:
        return [s for s in _others(game, owner) if game.players[s].kingdom == self.kingdom]

    def assist(self, game, owner, card_name, reason, about) -> Gen:
        helpers = self._allies(game, owner)
        if not helpers:
            return None
        if not (yield from _ask_yes(game, owner, self, about=about)):
            return None
        for h in helpers:
            card = yield from game.respond(h, card_name, reason=self.name, about=owner.seat)
            if card is not None:
                return game.make_virtual(card_name, [])
        return None


# ================================================================= WEI


class ProfitFromLoss(Skill):
    """After you take damage, you may take the card(s) that dealt it into your hand."""

    name = "profit_from_loss"
    events = (Event.DAMAGED,)

    def can_trigger(self, game, owner, event, dmg):
        return dmg.target == owner.seat and bool(_dealt_by(game, dmg))

    def on_trigger(self, game, owner, event, dmg) -> Gen:
        if (yield from _ask_yes(game, owner, self, about=dmg.source)):
            _announce(game, owner, self)
            yield from _take_loose(game, owner.seat, _dealt_by(game, dmg), self.name)


class GuardTheThrone(_AskAllies):
    """Lord. When you need to play a Dodge, you may ask the other Wei characters, in seat
    order, to play one for you."""

    name = "guard_the_throne"
    lord = True
    assists = frozenset({"dodge"})


class TitForTat(Skill):
    """After you take damage from a player, you may take one of their cards (hand or
    equipment)."""

    name = "tit_for_tat"
    events = (Event.DAMAGED,)

    def can_trigger(self, game, owner, event, dmg):
        if dmg.target != owner.seat or dmg.source is None or dmg.source == owner.seat:
            return False
        src = game.players[dmg.source]
        return src.alive and bool(src.hand or src.equips)

    def on_trigger(self, game, owner, event, dmg) -> Gen:
        if not (yield from _ask_yes(game, owner, self, about=dmg.source)):
            return
        _announce(game, owner, self)
        cid = yield from game.choose_card_from(owner.seat, dmg.source, reason=self.name, include_judge=False)
        if cid is not None:
            yield from _take(game, owner.seat, dmg.source, cid, self.name)


class BendFate(Skill):
    """Before any judgment's result is decided, you may play a hand card to replace the
    judgment card."""

    name = "bend_fate"
    events = (Event.JUDGE_CARD,)

    def can_trigger(self, game, owner, event, j):
        return bool(owner.hand)

    def on_trigger(self, game, owner, event, j) -> Gen:
        cid = yield from game.ask(
            ChooseCardRequest(
                seat=owner.seat, reason=self.name, about=owner.seat, options=[c.id for c in owner.hand],
                optional=True,
                context={
                    "judge_reason": j.reason, "seat": j.seat, "card": j.card.to_dict(),
                    "would_hit": bool(j.hits and j.hits(j.card)),
                },
            )
        )
        if cid is None:
            return
        old = j.card
        game._log("rejudge", seat=owner.seat, old=old.to_dict(), card=game.cards[cid].to_dict(), via=self.name)
        yield from game.move_cards([cid], Zone.PROCESSING, reason=self.name)
        yield from game.move_cards([old.id], Zone.DISCARD_PILE, reason=self.name)
        j.card = game.cards[cid]


class BloodForBlood(Skill):
    """After you take damage from a player, you may judge: unless it's a Heart ♥, they must
    discard 2 hand cards or take 1 damage from you (their choice)."""

    name = "blood_for_blood"
    events = (Event.DAMAGED,)

    def can_trigger(self, game, owner, event, dmg):
        return (
            dmg.target == owner.seat and dmg.source is not None and dmg.source != owner.seat
            and game.players[dmg.source].alive
        )

    def on_trigger(self, game, owner, event, dmg) -> Gen:
        if not (yield from _ask_yes(game, owner, self, about=dmg.source)):
            return
        _announce(game, owner, self)
        j = yield from game.judge(owner.seat, self.name, lambda c: c.suit != Suit.HEART)
        src = game.players[dmg.source]
        if not j.hit or not src.alive:
            return
        choices = ["discard_two", "take_damage"] if len(src.hand) >= 2 else ["take_damage"]
        pick = yield from game.ask(ChooseOptionRequest(seat=src.seat, reason=self.name, about=owner.seat, choices=choices))
        if pick == "discard_two":
            ids = yield from game.ask(
                DiscardRequest(seat=src.seat, count=2, options=[c.id for c in src.hand], reason=self.name)
            )
            yield from game.discard(src.seat, list(ids), reason=self.name)
        else:
            yield from game.damage(owner.seat, src.seat, 1)


class NightRaid(Skill):
    """At the start of your draw phase, you may draw nothing and instead take a hand card
    from each of up to 2 other players."""

    name = "night_raid"
    events = (Event.DRAW_PHASE,)

    def _victims(self, game, owner, exclude=()) -> list[int]:
        return [s for s in _others(game, owner) if game.players[s].hand and s not in exclude]

    def can_trigger(self, game, owner, event, data):
        return data.seat == owner.seat and bool(self._victims(game, owner))

    def on_trigger(self, game, owner, event, data) -> Gen:
        chosen: list[int] = []
        for _ in range(2):
            options = self._victims(game, owner, chosen)
            if not options:
                break
            pick = yield from game.ask(
                ChoosePlayerRequest(seat=owner.seat, reason=self.name, options=options, optional=True)
            )
            if pick is None:
                break
            chosen.append(pick)
        if not chosen:
            return
        _announce(game, owner, self)
        data.count = 0
        for t in chosen:
            cid = yield from game.choose_card_from(
                owner.seat, t, reason=self.name, include_judge=False, include_equips=False
            )
            if cid is not None:
                yield from _take(game, owner.seat, t, cid, self.name)


class RecklessFury(Skill):
    """In your draw phase you may draw 1 card fewer. If you do, your Strikes and Duels deal
    +1 damage for the rest of the turn."""

    name = "reckless_fury"
    events = (Event.DRAW_PHASE, Event.DAMAGE_CAUSED)

    def can_trigger(self, game, owner, event, data):
        if event == Event.DRAW_PHASE:
            return data.seat == owner.seat and data.count > 0
        return (
            data.source == owner.seat and bool(owner.turn_usage.get("_fury"))
            and data.card is not None and data.card.name in ("strike", "duel")
        )

    def on_trigger(self, game, owner, event, data) -> Gen:
        if event == Event.DAMAGE_CAUSED:
            data.amount += 1
            return
        if (yield from _ask_yes(game, owner, self)):
            _announce(game, owner, self)
            data.count -= 1
            owner.turn_usage["_fury"] = 1


class HeavensWill(Skill):
    """After a judgment of yours takes effect, you take the judgment card."""

    name = "heavens_will"
    events = (Event.JUDGE_RESULT,)

    def can_trigger(self, game, owner, event, j):
        return j.seat == owner.seat and game.location[j.card.id][0] == Zone.PROCESSING

    def on_trigger(self, game, owner, event, j) -> Gen:
        _announce(game, owner, self)
        yield from _take_loose(game, owner.seat, [j.card.id], self.name)


class FinalStratagem(Skill):
    """For each 1 damage you take, look at the top 2 cards of the deck and give them out as
    you like, one at a time, to any players (yourself included)."""

    name = "final_stratagem"
    events = (Event.DAMAGED,)

    def can_trigger(self, game, owner, event, dmg):
        return dmg.target == owner.seat

    def on_trigger(self, game, owner, event, dmg) -> Gen:
        for _ in range(dmg.amount):
            if not owner.alive:
                return
            _announce(game, owner, self)
            left = game._take_from_pile(2)
            game.held.update(left)  # no other draw takes these while they're being given out
            while left := [i for i in left if game.location[i][0] == Zone.DRAW_PILE]:
                cid = left[0] if len(left) == 1 else (yield from game.ask(
                    ChooseCardRequest(
                        seat=owner.seat, reason=self.name, about=owner.seat, options=list(left),
                        shown=[game.cards[i].to_dict() for i in left],
                    )
                ))
                to = yield from game.ask(
                    ChoosePlayerRequest(
                        seat=owner.seat, reason=self.name, about=owner.seat,
                        options=[owner.seat, *_others(game, owner)],
                    )
                )
                left.remove(cid)
                card = game.cards[cid].to_dict()
                if to == owner.seat:
                    game._log("draw", seat=owner.seat, count=1, reason=self.name, private=([owner.seat], {"cards": [card]}))
                else:
                    game._log("give", seat=owner.seat, target=to, reason=self.name, private=([owner.seat, to], {"card": card}))
                yield from game.move_cards([cid], Zone.HAND, to, reason=self.name)


class GracefulEvasion(_Conversion):
    """You may play any black hand card as a Dodge."""

    name = "graceful_evasion"
    as_name = "dodge"
    in_play = False

    def fits(self, card):
        return card.is_black


class RipplingSteps(Skill):
    """At the start of your start phase, you may judge again and again: each black judgment
    card goes into your hand; the first red one ends it (and you may stop at any time)."""

    name = "rippling_steps"
    events = (Event.PHASE_START,)

    def can_trigger(self, game, owner, event, data):
        return _my_phase(game, owner, event, data, Phase.START)

    def on_trigger(self, game, owner, event, data) -> Gen:
        if not (yield from _ask_yes(game, owner, self)):
            return
        _announce(game, owner, self)
        kept: list[int] = []
        while owner.alive:
            j = yield from game.judge(owner.seat, self.name, lambda c: c.is_black)
            if not j.hit:
                break
            if game.location[j.card.id][0] == Zone.DISCARD_PILE:
                yield from _take_loose(game, owner.seat, [j.card.id], self.name)
                kept.append(j.card.id)
            if not (yield from _ask_yes(game, owner, self, context={"again": True})):
                break
        _announce_kept(game, owner, self, kept)


# ================================================================= SHU


class OpenHand(ActiveSkill):
    """In your play phase, any number of times: give any number of hand cards to another
    player. The first time in a turn that you've given away 2 or more cards in all, recover
    1 HP."""

    name = "open_hand"
    harmful = False
    per_turn = None
    min_cards = 1
    max_cards = 99
    min_targets = max_targets = 1

    def can_activate(self, game, owner):
        return bool(owner.hand)

    def target_options(self, game, owner):
        return _others(game, owner)

    def activate(self, game, owner, cards, targets) -> Gen:
        (t,) = targets
        for cid in cards:
            yield from _give(game, owner.seat, t, cid, self.name)
        usage = owner.turn_usage
        usage["_given"] = usage.get("_given", 0) + len(cards)
        if usage["_given"] >= 2 and not usage.get("_open_hand_healed"):
            usage["_open_hand_healed"] = 1
            yield from game.recover(owner.seat, 1, source=owner.seat)


class CallToArms(ActiveSkill):
    """Lord. When you need to use or play a Strike, you may ask the other Shu characters, in
    seat order, to play one for you (in your play phase: pick the target first)."""

    name = "call_to_arms"
    lord = True
    per_turn = None
    min_targets = max_targets = 1
    assists = frozenset({"strike"})

    def _allies(self, game, owner) -> list[int]:
        return [s for s in _others(game, owner) if game.players[s].kingdom == S]

    def can_activate(self, game, owner):
        strike = game.ruleset.card_defs["strike"]
        return bool(self._allies(game, owner)) and strike.can_use(game, owner) and not owner.turn_usage.get("_rally_failed")

    def target_options(self, game, owner):
        return _strike_targets(game, owner)

    def _ask_allies(self, game, owner, about) -> Gen:
        for h in self._allies(game, owner):
            card = yield from game.respond(h, "strike", reason=self.name, about=owner.seat, context={"target": about})
            if card is not None:
                return True
        return False

    def activate(self, game, owner, cards, targets) -> Gen:
        if (yield from self._ask_allies(game, owner, targets[0])):
            yield from game.use_card(owner.seat, game.make_virtual("strike", []), targets, subcards=[])
        else:
            owner.turn_usage["_rally_failed"] = 1  # nobody answered: don't keep asking this turn

    def assist(self, game, owner, card_name, reason, about) -> Gen:
        if not self._allies(game, owner) or not (yield from _ask_yes(game, owner, self, about=about)):
            return None
        if (yield from self._ask_allies(game, owner, about)):
            return game.make_virtual("strike", [])
        return None


class CrimsonBlade(_Conversion):
    """You may use or play any red card (hand or equipment) as a Strike."""

    name = "crimson_blade"
    as_name = "strike"
    equipment = True

    def fits(self, card):
        return card.is_red


class EndlessOnslaught(Skill):
    """Locked. You may use any number of Strikes each turn."""

    name = "endless_onslaught"
    locked = True

    def extra_strikes(self, game, owner):
        return 999


class StarChart(Skill):
    """At the start of your start phase, look at the top X cards of the deck (X = living
    players, at most 5). Put any of them back on top in any order, and the rest on the bottom."""

    name = "star_chart"
    events = (Event.PHASE_START,)

    def can_trigger(self, game, owner, event, data):
        return _my_phase(game, owner, event, data, Phase.START)

    def on_trigger(self, game, owner, event, data) -> Gen:
        n = min(5, len(game.alive_players()))
        ids = game._take_from_pile(n)  # top card first; they stay in the deck
        top, bottom = yield from game.ask(
            ArrangeRequest(seat=owner.seat, reason=self.name, options=list(ids),
                           cards=[game.cards[i].to_dict() for i in ids])
        )
        moving = {*top, *bottom}
        rest = [c for c in game.draw_pile if c.id not in moving]
        game.draw_pile[:] = [*(game.cards[i] for i in reversed(bottom)), *rest, *(game.cards[i] for i in reversed(top))]
        _announce(game, owner, self)
        game._log("arrange", seat=owner.seat, top=len(top), bottom=len(bottom), reason=self.name)


class NothingToHide(Skill):
    """Locked. While you have no hand cards, you can't be targeted by Strike or Duel."""

    name = "nothing_to_hide"
    locked = True

    def can_be_targeted(self, game, owner, card_name, user):
        return bool(owner.hand) or card_name not in ("strike", "duel")


class UnwaveringSpear(ViewAs):
    """You may use or play a Strike as a Dodge, and a Dodge as a Strike."""

    name = "unwavering_spear"
    as_names = ("strike", "dodge")

    def cards_as(self, game, owner, as_name):
        want = "dodge" if as_name == "strike" else "strike"
        return [c.id for c in owner.hand if c.name == want]


class SwiftRider(Skill):
    """Locked. Your distance to other players is -1."""

    name = "swift_rider"
    locked = True

    def distance_out(self, game, owner):
        return -1


class HeadlongCharge(Skill):
    """After your Strike targets a player, you may judge: if it's red, they can't play a
    Dodge against it."""

    name = "headlong_charge"
    events = (Event.TARGET_CONFIRMED,)

    def can_trigger(self, game, owner, event, data):
        use, target = data
        return use.source == owner.seat and use.card.name == "strike" and target != owner.seat

    def on_trigger(self, game, owner, event, data) -> Gen:
        use, target = data
        if not (yield from _ask_yes(game, owner, self, about=target)):
            return
        _announce(game, owner, self)
        j = yield from game.judge(owner.seat, self.name, lambda c: c.is_red)
        if j.hit:
            use.data.setdefault("undodgeable", set()).add(target)


class Ingenuity(Skill):
    """Whenever you use a trick that isn't delayed, draw 1 card."""

    name = "ingenuity"
    events = (Event.CARD_USED,)

    def can_trigger(self, game, owner, event, use):
        d = game.card_def(use.card)
        return use.source == owner.seat and d.type == CardType.TRICK and use.card.name not in DELAYED

    def on_trigger(self, game, owner, event, use) -> Gen:
        _announce(game, owner, self)
        yield from game.draw(owner.seat, 1, reason=self.name)


class BoundlessWit(Skill):
    """Locked. Your tricks have no distance limit."""

    name = "boundless_wit"
    locked = True

    def unlimited_trick_reach(self, game, owner):
        return True


# ================================================================= WU


class WeighOptions(ActiveSkill):
    """Once per turn, in your play phase: discard any number of cards (hand or equipment),
    then draw that many."""

    name = "weigh_options"
    harmful = False
    min_cards = 1
    max_cards = 99

    def card_options(self, game, owner):
        return _owned(owner)

    def activate(self, game, owner, cards, targets) -> Gen:
        yield from game.discard(owner.seat, cards, reason=self.name)
        yield from game.draw(owner.seat, len(cards), reason=self.name)


class Kinship(Skill):
    """Lord, locked. When another Wu character saves you from dying with a Peach, you
    recover 1 extra HP."""

    name = "kinship"
    lord = locked = True

    def save_bonus(self, game, owner, helper):
        return 1 if helper != owner.seat and game.players[helper].kingdom == U else 0


class PiratesRaid(_Conversion):
    """You may use any black card (hand or equipment) as a Dismantle."""

    name = "pirates_raid"
    as_name = "dismantle"
    equipment = True
    in_response = False

    def fits(self, card):
        return card.is_black


class BideTime(Skill):
    """If you didn't use or play a Strike this turn, you skip your discard phase."""

    name = "bide_time"
    events = (Event.PHASE_END,)

    def can_trigger(self, game, owner, event, data):
        # checked as the play phase ends, or as the draw phase ends if the play phase will be skipped
        when = data == Phase.PLAY or (data == Phase.DRAW and Phase.PLAY in owner.skip_phases)
        return (
            when and game.current == owner.seat and not owner.turn_usage.get("_strikes")
            and len(owner.hand) > game.hand_limit(owner) and Phase.DISCARD not in owner.skip_phases
        )

    def on_trigger(self, game, owner, event, data) -> Gen:
        _announce(game, owner, self)
        owner.skip_phases.add(Phase.DISCARD)
        yield from ()


class BitterGambit(ActiveSkill):
    """In your play phase, any number of times: lose 1 HP, then draw 2 cards."""

    name = "bitter_gambit"
    harmful = False
    per_turn = None

    def can_activate(self, game, owner):
        return owner.hp > 0

    def activate(self, game, owner, cards, targets) -> Gen:
        yield from game.lose_hp(owner.seat, 1, reason=self.name)
        if owner.alive:
            yield from game.draw(owner.seat, 2, reason=self.name)


class Dashing(Skill):
    """Locked. You draw 1 extra card in your draw phase."""

    name = "dashing"
    locked = True
    events = (Event.DRAW_PHASE,)

    def can_trigger(self, game, owner, event, data):
        return data.seat == owner.seat

    def on_trigger(self, game, owner, event, data) -> Gen:
        data.count += 1
        yield from ()


SUITS = [str(s) for s in (Suit.SPADE, Suit.HEART, Suit.CLUB, Suit.DIAMOND)]


class FalseLetter(ActiveSkill):
    """Once per turn, in your play phase, if you have hand cards: choose another player. They
    name a suit, then you choose one of your hand cards and give it to them, face up. If it
    isn't the suit they named, they take 1 damage from you."""

    name = "false_letter"
    min_targets = max_targets = 1

    def can_activate(self, game, owner):
        return bool(owner.hand)

    def target_options(self, game, owner):
        return _others(game, owner)

    def activate(self, game, owner, cards, targets) -> Gen:
        (t,) = targets
        suit = yield from game.ask(ChooseOptionRequest(seat=t, reason=self.name, about=owner.seat, choices=SUITS))
        game._log("named_suit", seat=t, suit=suit, reason=self.name)
        if not owner.hand:
            return
        (cid,) = yield from game.ask(
            DiscardRequest(
                seat=owner.seat, count=1, options=[c.id for c in owner.hand], reason=self.name,
                about=t, context={"suit": suit},
            )
        )
        card = game.cards[cid]
        game._log("give", seat=owner.seat, target=t, reason=self.name, card=card.to_dict())  # shown face up
        yield from game.move_cards([cid], Zone.HAND, t, reason=self.name)
        if str(card.suit) != suit:
            yield from game.damage(owner.seat, t, 1)


class NuclearThreat(ActiveSkill):
    """In your play phase, any number of times: choose another player. You and they each
    secretly name a suit, then you judge. If exactly one of you named the judgment card's
    suit, it goes off: the other takes 3 damage from them. If you both named it, or neither
    did, nothing happens."""

    name = "nuclear_threat"
    per_turn = None  # (no limit, and it's never used up)
    min_targets = max_targets = 1

    def target_options(self, game, owner):
        return _others(game, owner)

    def activate(self, game, owner, cards, targets) -> Gen:
        (t,) = targets
        picks = yield from game.ask(Simultaneous(requests=[
            ChooseOptionRequest(seat=owner.seat, reason=self.name, about=t, choices=SUITS),
            ChooseOptionRequest(seat=t, reason=self.name, about=owner.seat, choices=SUITS),
        ]))
        for seat in (owner.seat, t):  # both revealed together, once both have chosen
            game._log("named_suit", seat=seat, suit=picks[seat], reason=self.name)
        j = yield from game.judge(owner.seat, self.name, lambda c: str(c.suit) == picks[owner.seat])
        suit = str(j.card.suit)
        kim_right, their_right = picks[owner.seat] == suit, picks[t] == suit
        winner = None if kim_right == their_right else owner.seat if kim_right else t
        # the result of the stand-off, for the table's panel: both suits, the card, who won
        game._log("nuke_result", seat=owner.seat, target=t, card=j.card.to_dict(),
                  suits={str(owner.seat): picks[owner.seat], str(t): picks[t]}, winner=winner)
        yield from game.hold()  # (the panel plays out before the blast)
        if winner is not None:
            loser = t if winner == owner.seat else owner.seat
            yield from game.damage(winner, loser, 3)
        # (a stand-off: nothing happens)


class HereditaryRule(Skill):
    """When you die, you may give all your cards (hand and equipment) to another player."""

    name = "hereditary_rule"
    events = (Event.DEATH,)

    def can_trigger(self, game, owner, event, data):
        seat, _ = data
        return seat == owner.seat and bool(owner.hand or owner.equips) and bool(_others(game, owner))

    def on_trigger(self, game, owner, event, data) -> Gen:
        heir = yield from game.ask(
            ChoosePlayerRequest(seat=owner.seat, reason=self.name, options=_others(game, owner), optional=True)
        )
        if heir is None:
            return
        _announce(game, owner, self)
        for c in list(owner.equips):  # (face up: everyone sees the equipment go)
            game._log("give", seat=owner.seat, target=heir, reason=self.name, card=c.to_dict())
            yield from game.move_cards([c.id], Zone.HAND, heir, reason=self.name)
        for c in list(owner.hand):
            yield from _give(game, owner.seat, heir, c.id, self.name)


class ClosedBorders(Skill):
    """Locked. While you are at 1 HP, you can't be targeted by Strike or Duel."""

    name = "closed_borders"
    locked = True

    def can_be_targeted(self, game, owner, card_name, user):
        return owner.hp != 1 or card_name not in ("strike", "duel")


class Captivate(_Conversion):
    """You may use any Diamond ♦ card (hand or equipment) as an Indulgence."""

    name = "captivate"
    as_name = "indulgence"
    equipment = True
    in_response = False

    def fits(self, card):
        return card.suit == Suit.DIAMOND


class Deflect(Skill):
    """When you become the target of a Strike, you may discard a card (hand or equipment) to
    pass the Strike to another player in your attack range (not the one who used it)."""

    name = "deflect"
    events = (Event.BECOME_TARGET,)

    def _onto(self, game, owner, use) -> list[int]:
        user = game.players[use.source]
        return [
            s for s in _others(game, owner)
            if s != use.source and s not in use.targets and game.in_attack_range(owner.seat, s)
            and game.targetable(user, s, "strike")
        ]

    def can_trigger(self, game, owner, event, data):
        use, target = data
        return (
            target == owner.seat and use.card.name == "strike" and use.source != owner.seat
            and bool(_owned(owner)) and bool(self._onto(game, owner, use))
        )

    def on_trigger(self, game, owner, event, data) -> Gen:
        use, _ = data
        to = yield from game.ask(
            ChoosePlayerRequest(seat=owner.seat, reason=self.name, about=use.source, options=self._onto(game, owner, use), optional=True)
        )
        if to is None:
            return
        _announce(game, owner, self)
        ids = yield from game.ask(DiscardRequest(seat=owner.seat, count=1, options=_owned(owner), reason=self.name))
        yield from game.discard(owner.seat, list(ids), reason=self.name)
        use.data["redirect"] = to


class LowProfile(Skill):
    """Locked. You can't be targeted by Snatch or Indulgence."""

    name = "low_profile"
    locked = True

    def can_be_targeted(self, game, owner, card_name, user):
        return card_name not in ("snatch", "indulgence")


class EndlessSupply(Skill):
    """Whenever you lose your last hand card, draw 1 card."""

    name = "endless_supply"
    events = (Event.CARDS_MOVED,)

    def can_trigger(self, game, owner, event, moved):
        return not owner.hand and bool(moved.left(Zone.HAND, owner.seat))

    def on_trigger(self, game, owner, event, moved) -> Gen:
        _announce(game, owner, self)
        yield from game.draw(owner.seat, 1, reason=self.name)


class WeddingVow(ActiveSkill):
    """Once per turn, in your play phase: discard 2 hand cards and choose a wounded male
    character. You and they each recover 1 HP."""

    name = "wedding_vow"
    harmful = False
    min_cards = max_cards = 2
    min_targets = max_targets = 1

    def card_options(self, game, owner):
        return [c.id for c in owner.hand]

    def target_options(self, game, owner):
        return [s for s in _others(game, owner) if game.players[s].gender == "male" and game.players[s].is_wounded]

    def activate(self, game, owner, cards, targets) -> Gen:
        yield from game.discard(owner.seat, cards, reason=self.name)
        yield from game.recover(owner.seat, 1, source=owner.seat)
        yield from game.recover(targets[0], 1, source=owner.seat)


class SpareArms(Skill):
    """Whenever you lose a card from your equipment area, draw 2 cards."""

    name = "spare_arms"
    events = (Event.CARDS_MOVED,)

    def can_trigger(self, game, owner, event, moved):
        return bool(moved.left(Zone.EQUIP, owner.seat))

    def on_trigger(self, game, owner, event, moved) -> Gen:
        _announce(game, owner, self)
        yield from game.draw(owner.seat, 2 * len(moved.left(Zone.EQUIP, owner.seat)), reason=self.name)


# ================================================================= QUN


class EmergencyCure(_Conversion):
    """Outside your turn, you may play any red card (hand or equipment) as a Peach."""

    name = "emergency_cure"
    as_name = "peach"
    equipment = True
    in_play = False

    def enabled(self, game, owner):
        return game.current != owner.seat

    def fits(self, card):
        return card.is_red


class HealingHerbs(ActiveSkill):
    """Once per turn, in your play phase: discard a hand card to have a wounded character
    (you too) recover 1 HP."""

    name = "healing_herbs"
    harmful = False
    min_cards = max_cards = 1
    min_targets = max_targets = 1

    def target_options(self, game, owner):
        return [p.seat for p in game.alive_players() if p.is_wounded]

    def activate(self, game, owner, cards, targets) -> Gen:
        yield from game.discard(owner.seat, cards, reason=self.name)
        yield from game.recover(targets[0], 1, source=owner.seat)


class UnmatchedMight(Skill):
    """Locked. Your Strikes take 2 Dodges to cancel. In a Duel with you, the other side must
    play 2 Strikes each time."""

    name = "unmatched_might"
    locked = True

    def demands_double(self, game, owner):
        return True


class Rivalry(ActiveSkill):
    """Once per turn, in your play phase: discard a card (hand or equipment) and choose two
    male characters. The first uses a Duel on the second; it can't be Nullified."""

    name = "rivalry"
    min_cards = max_cards = 1
    min_targets = max_targets = 2

    def card_options(self, game, owner):
        return _owned(owner)

    def target_options(self, game, owner):
        return [s for s in _others(game, owner) if game.players[s].gender == "male"]

    def check(self, game, owner, cards, targets):
        if len(targets) != 2:
            return None  # (the request itself checks the count)
        first, second = targets
        if not game.targetable(game.players[first], second, "duel"):
            return "that player can't be challenged to a Duel"
        return None

    def activate(self, game, owner, cards, targets) -> Gen:
        yield from game.discard(owner.seat, cards, reason=self.name)
        first, second = targets
        if game.players[first].alive and game.players[second].alive:
            duel = game.make_virtual("duel", [])
            yield from game.use_card(first, duel, [second], subcards=[], data={"unnullifiable": True, "via": self.name})


class EveningGrace(Skill):
    """Locked. At the start of your end phase, draw 1 card."""

    name = "evening_grace"
    locked = True
    events = (Event.PHASE_START,)

    def can_trigger(self, game, owner, event, data):
        return _my_phase(game, owner, event, data, Phase.END)

    def on_trigger(self, game, owner, event, data) -> Gen:
        yield from game.draw(owner.seat, 1, reason=self.name)


# ================================================================= modern heroes (designed at our table)


AURA_MAX = 4


class AuraFarmer(Skill):
    """Locked. When your turn ends, if you didn't use or play a Strike this turn, gain 1 Aura
    token; if you didn't use any card at all, gain 2 instead (at most 4 in all)."""

    name = "aura_farmer"
    locked = True
    events = (Event.TURN_END,)

    @staticmethod
    def _earned(owner) -> int:
        if not owner.turn_usage.get("_cards_used"):
            return 2
        return 0 if owner.turn_usage.get("_strikes") else 1

    def can_trigger(self, game, owner, event, p):
        return p is owner and self._earned(owner) > 0 and owner.tokens.get("aura", 0) < AURA_MAX

    def on_trigger(self, game, owner, event, p) -> Gen:
        game.set_token(owner.seat, "aura", min(AURA_MAX, owner.tokens.get("aura", 0) + self._earned(owner)))
        yield from ()


class DoNothingWin(ActiveSkill):
    """In your play phase, any number of times: spend 1 Aura token to look at the top 2 cards
    of the deck. Take 1 of them into your hand and discard the other."""

    name = "do_nothing_win"
    harmful = False
    per_turn = None

    def can_activate(self, game, owner):
        return owner.tokens.get("aura", 0) > 0

    def activate(self, game, owner, cards, targets) -> Gen:
        game.set_token(owner.seat, "aura", owner.tokens.get("aura", 0) - 1)
        ids = game._take_from_pile(2)
        game.held.update(ids)  # (a draw set off by taking one must not take the other)
        cid = yield from game.ask(
            ChooseCardRequest(seat=owner.seat, reason=self.name, options=list(ids),
                              shown=[game.cards[i].to_dict() for i in ids])
        )
        game._log("draw", seat=owner.seat, count=1, reason=self.name,
                  private=([owner.seat], {"cards": [game.cards[cid].to_dict()]}))
        yield from game.move_cards([cid], Zone.HAND, owner.seat, reason=self.name)
        rest = [i for i in ids if i != cid and game.location[i][0] == Zone.DRAW_PILE]
        if rest:
            yield from game.discard(owner.seat, rest, reason=self.name)


class WhatsUpBeijing(ActiveSkill, Skill):
    """Lord, limited. In your play phase, if you haven't used a card yet this turn: show your
    whole hand. Until your next turn starts, your distance to every other player is 1, and
    everyone else's distance to you is +99."""

    name = "whats_up_beijing"
    lord = limited = True
    harmful = False
    events = (Event.TURN_START,)

    def can_activate(self, game, owner):
        return not owner.turn_usage.get("_cards_used")

    def activate(self, game, owner, cards, targets) -> Gen:
        game._log("show_hand", seat=owner.seat, cards=[c.to_dict() for c in owner.hand], reason=self.name)
        game.set_token(owner.seat, "beijing", 1)
        yield from ()

    def can_trigger(self, game, owner, event, p):  # it wears off as your next turn starts
        return p is owner and bool(owner.tokens.get("beijing"))

    def on_trigger(self, game, owner, event, p) -> Gen:
        game.set_token(owner.seat, "beijing", 0)
        yield from ()

    def distance_out(self, game, owner):
        return -999 if owner.tokens.get("beijing") else 0  # (distances never go below 1)

    def distance_in(self, game, owner):
        return 99 if owner.tokens.get("beijing") else 0


class Communism(Skill):
    """Locked. Whenever another player gains cards other than by their draw phase's ordinary
    draw (a trick such as Something from Nothing, a skill that grants cards, taking a card
    from someone...), if you have fewer hand cards than your HP, draw 1 card."""

    name = "communism"
    locked = True
    events = (Event.CARDS_MOVED,)

    def can_trigger(self, game, owner, event, moved):
        return (
            moved.to == Zone.HAND and moved.owner != owner.seat and moved.reason != "deal"
            # (the draw phase's own 2 cards don't count; a skill's extra cards in it do: drawn
            # on their own (Probabilistic Model) or added to that draw (Dashing, 25,000 li))
            and (moved.reason != "draw" or len(moved.card_ids) > DRAW_PER_TURN)
            # (taking back a card of their own, e.g. their equipment, isn't gaining one)
            and any(seat != moved.owner for _, seat in moved.sources)
            and len(owner.hand) < owner.hp  # (up to his HP in hand)
        )

    def on_trigger(self, game, owner, event, moved) -> Gen:
        yield from game.draw(owner.seat, 1, reason=self.name)


class Sharing(Skill):
    """At the start of your turn, you may choose a player with the most hand cards, then a
    player with the fewest (you may be either). The first gives the second random hand cards,
    one at a time, until the second has as many as the first, or more."""

    name = "sharing"
    events = (Event.PHASE_START,)

    @staticmethod
    def _with(game, count: int, exclude: int | None = None) -> list[int]:
        return [p.seat for p in game.alive_players() if len(p.hand) == count and p.seat != exclude]

    @staticmethod
    def _extremes(game) -> tuple[int, int]:
        counts = [len(p.hand) for p in game.alive_players()]
        return max(counts), min(counts)

    def can_trigger(self, game, owner, event, data):
        if not _my_phase(game, owner, event, data, Phase.START):
            return False
        hi, lo = self._extremes(game)
        return hi > lo

    def on_trigger(self, game, owner, event, data) -> Gen:
        hi, lo = self._extremes(game)
        g = yield from game.ask(
            ChoosePlayerRequest(seat=owner.seat, reason=self.name, options=self._with(game, hi), optional=True)
        )
        if g is None:
            return
        t = yield from game.ask(
            ChoosePlayerRequest(seat=owner.seat, reason=self.name, about=g, options=self._with(game, lo, g), optional=True)
        )
        if t is None:
            return
        game._log("skill", seat=owner.seat, skill=self.name, targets=[g, t], cards=0)
        giver, taker = game.players[g], game.players[t]
        # one random card at a time until the taker has caught up (as many as the giver, or more)
        while giver.alive and taker.alive and giver.hand and len(taker.hand) < len(giver.hand):
            yield from _give(game, giver.seat, taker.seat, game.rng.choice(giver.hand).id, self.name)


class Tax(NightRaid):
    """At the start of your draw phase, you may draw nothing and instead take a hand card from
    each of up to 2 other players."""

    name = "tax"


SANCTION_KINDS = ("strike", "trick", "equipment")


def sanction_kind(game, card_name: str) -> str | None:
    """Which kind of card Total Sanctions sees `card_name` as: any Strike (fire and thunder
    too), any trick (Nullify too), any equipment; None for the other basic cards."""
    if card_name == "strike":
        return "strike"
    d = game.ruleset.card_defs.get(card_name)
    if d is None:
        return None
    return {CardType.TRICK: "trick", CardType.EQUIPMENT: "equipment"}.get(d.type)


class TotalSanctions(ActiveSkill):
    """Once per turn, in your play phase: discard a Strike, a trick or an equipment card (from
    your hand or equipment area) and choose another player. During their next turn they can't
    use or play any card of that kind: no Strikes, no tricks (Nullify included), or no
    equipment."""

    name = "total_sanctions"
    min_cards = max_cards = 1
    min_targets = max_targets = 1

    def card_options(self, game, owner):
        return [c.id for c in [*owner.hand, *owner.equips] if sanction_kind(game, game.card_def(c).name)]

    def target_options(self, game, owner):
        return _others(game, owner)

    def activate(self, game, owner, cards, targets) -> Gen:
        (t,) = targets
        kind = sanction_kind(game, game.card_def(game.cards[cards[0]]).name)
        yield from game.discard(owner.seat, list(cards), reason=self.name)
        if game.players[t].alive and kind:
            game.set_token(t, f"sanction_{kind}", 1)


class Sanctioned(Skill):
    """Sanctioned: during your next turn, you can't use or play any card of this kind. The
    marker goes at the end of that turn."""

    events = (Event.TURN_END,)

    def __init__(self, kind: str):
        self.kind = kind
        self.name = f"sanction_{kind}"

    def bans(self, game, owner, card_name):
        return (
            game.current == owner.seat and bool(owner.tokens.get(self.name))
            and sanction_kind(game, card_name) == self.kind
        )

    def can_trigger(self, game, owner, event, data):
        return data is owner and bool(owner.tokens.get(self.name))

    def on_trigger(self, game, owner, event, data) -> Gen:
        game.set_token(owner.seat, self.name, 0)
        yield from ()

class DodgedABullet(Skill):
    """Lord, limited. When you are dying and nobody saves you, you may go back to 1 HP and draw
    1 card."""

    name = "dodged_a_bullet"
    lord = limited = True
    events = (Event.UNSAVED,)

    def can_trigger(self, game, owner, event, seat):
        return seat == owner.seat and game.skill_ready(owner, self)

    def on_trigger(self, game, owner, event, seat) -> Gen:
        if not (yield from _ask_yes(game, owner, self)):
            return
        game.note_skill_used(owner, self)
        _announce(game, owner, self)
        yield from game.recover(owner.seat, 1 - owner.hp, source=owner.seat)
        game.set_portrait(owner.seat, self.name)  # his hero card changes: heroes/donald@dodged_a_bullet.png
        yield from game.draw(owner.seat, 1, reason=self.name)


class BabyOil(ActiveSkill, Skill):
    """Once per turn, in your play phase: discard a black card (hand or equipment) to put a Slippery
    marker on another player, or Golden Baby Oil on yourself (your Strikes deal 1 extra damage
    until the end of this turn). After you take damage, you may also put a Slippery marker on
    the player who dealt it (at most 1 marker per player). Slippery: whenever the marked player
    uses a card during their turn, they must judge. If it's black, that card has no effect (it
    goes to the discard pile) and the marker is removed. Otherwise, the marker is removed at
    the end of their turn."""

    name = "baby_oil"
    min_cards = max_cards = 1
    min_targets = max_targets = 1
    events = (Event.DAMAGED,)

    def card_options(self, game, owner):
        return [c for c in _owned(owner) if game.cards[c].is_black]

    def target_options(self, game, owner):
        mine = [] if owner.tokens.get("golden_oil") else [owner.seat]
        return mine + [s for s in _others(game, owner) if not game.players[s].tokens.get("slippery")]

    def activate(self, game, owner, cards, targets) -> Gen:
        yield from game.discard(owner.seat, cards, reason=self.name)
        if targets[0] == owner.seat:
            if owner.alive:
                game.set_token(owner.seat, "golden_oil", 1)
        elif game.players[targets[0]].alive:
            game.set_token(targets[0], "slippery", 1)

    def can_trigger(self, game, owner, event, dmg):
        if dmg.target != owner.seat or dmg.source is None or dmg.source == owner.seat:
            return False
        src = game.players[dmg.source]
        return src.alive and not src.tokens.get("slippery")

    def on_trigger(self, game, owner, event, dmg) -> Gen:
        if (yield from _ask_yes(game, owner, self, about=dmg.source)):
            _announce(game, owner, self)
            game.set_token(dmg.source, "slippery", 1)


class Slippery(Skill):
    """Whenever you use a card during your turn, judge: if it's black, the card has no effect
    (it goes to the discard pile) and you're no longer Slippery. Otherwise it wears off when
    your turn ends."""

    name = "slippery"
    events = (Event.CARD_USED, Event.TURN_END)

    def can_trigger(self, game, owner, event, data):
        if not owner.tokens.get("slippery"):
            return False
        if event == Event.TURN_END:
            return data is owner
        return data.source == owner.seat and game.current == owner.seat and not data.data.get("void")

    def on_trigger(self, game, owner, event, data) -> Gen:
        if event == Event.TURN_END:
            game.set_token(owner.seat, "slippery", 0)
            return
        _announce(game, owner, self)
        j = yield from game.judge(owner.seat, self.name, lambda c: c.is_black)
        if j.hit:
            data.data["void"] = self.name
            if data.card.name == "strike" and not data.data.get("free"):
                owner.strikes_used += 1  # a Strike that slipped still counts as used
            game.set_token(owner.seat, "slippery", 0)


class GoldenOil(Skill):
    """Locked. Your Strikes deal 1 extra damage. It wears off when your turn ends."""

    name = "golden_oil"
    locked = True
    events = (Event.DAMAGE_CAUSED, Event.TURN_END)

    def can_trigger(self, game, owner, event, data):
        if not owner.tokens.get("golden_oil"):
            return False
        if event == Event.TURN_END:
            return data is owner
        return data.source == owner.seat and data.card is not None and data.card.name == "strike"

    def on_trigger(self, game, owner, event, data) -> Gen:
        if event == Event.TURN_END:
            game.set_token(owner.seat, "golden_oil", 0)
        else:
            data.amount += 1
        yield from ()


class LiveByTheSword(_Conversion):
    """You may discard a weapon card (in your hand or equipped) to use it as a Peach or a
    Duel."""

    name = "live_by_the_sword"
    as_names = ("peach", "duel")
    equipment = True

    def cards(self, game, owner):
        hand = [c.id for c in owner.hand if getattr(game.card_def(c), "slot", None) == EquipSlot.WEAPON]
        # equipped: what it's worn as (a card worn as armor is armor, whatever it really is)
        return hand + [c.id for c, d in game.equip_defs(owner) if d.slot == EquipSlot.WEAPON]


class SpaceX(Skill):
    """Once per turn, at the start of your play phase, you may discard all your equipment (at
    least 2 cards) to Launch: draw that many cards, and for the rest of this play phase your
    Strike limit is raised by the number of cards you discarded (2 to 4)."""

    name = "spacex"
    per_turn = 1
    events = (Event.PHASE_START, Event.PHASE_END)

    def can_trigger(self, game, owner, event, data):
        launched = owner.turn_usage.get("_launch") == 1
        if event == Event.PHASE_START:
            return _my_phase(game, owner, event, data, Phase.PLAY) and game.skill_ready(owner, self) and len(owner.equips) >= 2
        if event == Event.PHASE_END:
            return data == Phase.PLAY and game.current == owner.seat and launched
        return False

    def on_trigger(self, game, owner, event, data) -> Gen:
        if event == Event.PHASE_END:  # touchdown: the play phase is over
            owner.turn_usage["_launch"] = 2
            game.set_token(owner.seat, "launch", 0)
            return
        if not (yield from _ask_yes(game, owner, self)):
            return
        game.note_skill_used(owner, self)
        _announce(game, owner, self)
        gear = owner.turn_usage["_launch_gear"] = len(owner.equips)
        yield from game.discard(owner.seat, [c.id for c in owner.equips], reason=self.name)
        yield from game.draw(owner.seat, gear, reason=self.name)  # fuel for the flight
        owner.turn_usage["_launch"] = 1  # launched, from here to the end of this play phase
        game.set_token(owner.seat, "launch", 1)

    def extra_strikes(self, game, owner):
        # Strikes used earlier in the turn still count against the raised limit.
        return owner.turn_usage.get("_launch_gear", 0) if owner.turn_usage.get("_launch") == 1 else 0


class Gigafactory(ActiveSkill):
    """In your play phase, any number of times: put a Club card from your hand into your
    equipment area as a +1 horse or a -1 horse (your choice). It replaces the horse in that
    slot, and it is that horse for as long as it stays equipped."""

    name = "gigafactory"
    per_turn = None
    harmful = False
    min_cards = max_cards = 1

    def card_options(self, game, owner):
        return [c.id for c in owner.hand if c.suit == Suit.CLUB]

    def activate(self, game, owner, cards, targets) -> Gen:
        (cid,) = cards
        horse = yield from game.ask(
            ChooseOptionRequest(seat=owner.seat, reason=self.name, choices=["minus_horse", "plus_horse"])
        )
        if owner.alive and game.location[cid] == (Zone.HAND, owner.seat):
            yield from game.put_equip(owner.seat, cid, as_name=horse, via=self.name)


class DeepSeek(ActiveSkill):
    """Once per turn, in your play phase: discard a card (hand or equipment) to reveal the top
    3 cards of the deck. Take 1 of them into your hand and put the rest on the bottom of the
    deck."""

    name = "deepseek"
    harmful = False
    min_cards = max_cards = 1

    def card_options(self, game, owner):
        return _owned(owner)

    def activate(self, game, owner, cards, targets) -> Gen:
        yield from game.discard(owner.seat, cards, reason=self.name)
        ids = game._take_from_pile(3)
        game.held.update(ids)  # (a draw set off by taking one must not take the others)
        faces = [game.cards[i].to_dict() for i in ids]
        game._log("reveal", reason=self.name, cards=faces)
        cid = yield from game.ask(ChooseCardRequest(seat=owner.seat, reason=self.name, options=list(ids), shown=faces))
        game._log("pick", seat=owner.seat, card=game.cards[cid].to_dict())
        yield from game.move_cards([cid], Zone.HAND, owner.seat, reason=self.name)
        rest = [i for i in ids if i != cid and game.location[i][0] == Zone.DRAW_PILE]
        moving = set(rest)
        game.draw_pile[:] = [*(game.cards[i] for i in rest), *(c for c in game.draw_pile if c.id not in moving)]
        game.held.difference_update(ids)
        game._log("arrange", seat=owner.seat, top=0, bottom=len(rest), reason=self.name)


class Distillation(Skill):
    """Once per turn, after another player uses a trick in their play phase, you may discard
    any card (hand or equipment) to use a copy of that trick yourself (you choose its targets)."""

    name = "distillation"
    per_turn = 1
    events = (Event.CARD_FINISHED,)

    def _spec(self, game, owner, use):
        d = game.card_def(use.card)
        if d.type != CardType.TRICK or use.card.name == "nullify":
            return None
        return game._target_spec(owner, d, whole_hand=False)

    def can_trigger(self, game, owner, event, use):
        return (
            use.source != owner.seat and game.current == use.source and game.phase == Phase.PLAY
            and game.skill_ready(owner, self) and len(_owned(owner)) >= 1
            and self._spec(game, owner, use) is not None
        )

    def on_trigger(self, game, owner, event, use) -> Gen:
        name = use.card.name
        context = {"card": name, "source": use.source}
        # One pop-up: every card he could pay with (hand and equipment, face up), or none.
        cid = yield from game.ask(
            ChooseCardRequest(seat=owner.seat, reason=self.name, about=owner.seat, options=_owned(owner),
                              optional=True, context=context)
        )
        if cid is None:
            return
        paid = [cid]
        spec = self._spec(game, owner, use)
        if spec is None:
            return
        most, least, cands = spec
        targets: list[int] = []
        need = 0 if not most else max(1, most if least is None else least)
        while len(targets) < most:
            left = [s for s in cands if s not in targets]
            if not left:
                break
            pick = yield from game.ask(
                ChoosePlayerRequest(seat=owner.seat, reason=self.name, about=use.source, options=left,
                                    optional=len(targets) >= need)
            )
            if pick is None:
                break
            targets.append(pick)
        game.note_skill_used(owner, self)
        # (the table: his whale dives into their card and brings the trick back to him)
        game._log("skill", seat=owner.seat, skill=self.name, of=use.source, trick=name)
        card = game.make_virtual(name, paid, use.card.nature)
        game._virtual_via[card.id] = self.name
        yield from game.use_card(owner.seat, card, targets, subcards=paid)


# ----------------------------------------------------------------- the AI founders


class RamOverflow(Skill):
    """Locked. Your hand limit is +1 for each weapon in play on the table (anyone's), at most
    +3."""

    name = "ram_overflow"
    locked = True
    # (shown as RAM sticks on his card: the "ram" token, one per +1, kept in step as weapons
    # come and go)
    events = (Event.CARDS_MOVED,)

    def hand_limit_bonus(self, game, owner):
        weapons = sum(1 for p in game.alive_players() if game.equip_in(p, EquipSlot.WEAPON) is not None)
        return min(3, weapons)

    def can_trigger(self, game, owner, event, moved):
        touches_gear = moved.to == Zone.EQUIP or any(z == Zone.EQUIP for z, _ in moved.sources)
        return touches_gear and owner.tokens.get("ram", 0) != self.hand_limit_bonus(game, owner)

    def on_trigger(self, game, owner, event, moved) -> Gen:
        game.set_token(owner.seat, "ram", self.hand_limit_bonus(game, owner))
        return
        yield


class ProbabilisticModel(Skill):
    """In your draw phase, you may draw 1 extra card and show it to everyone. Then you may
    judge: if the judgment card is the same suit as the card you showed, you take it and may
    judge again (always against the suit of the card you showed), until a judgment isn't."""

    name = "probabilistic_model"
    events = (Event.DRAW_PHASE,)

    def can_trigger(self, game, owner, event, data):
        return data.seat == owner.seat and owner.alive

    def on_trigger(self, game, owner, event, data) -> Gen:
        if not (yield from _ask_yes(game, owner, self)):
            return
        _announce(game, owner, self)
        (cid,) = game._take_from_pile(1)
        shown = game.cards[cid]
        # face up, for everyone (shown: the table announces it, like a reveal)
        game._log("draw", seat=owner.seat, count=1, reason=self.name, cards=[shown.to_dict()], shown=True)
        yield from game.move_cards([cid], Zone.HAND, owner.seat, reason=self.name)
        suit = shown.suit
        kept: list[int] = []
        # judge (each time only if he wants to) while the judgment matches the shown card's suit
        while owner.alive and (yield from _ask_yes(game, owner, self, context={"step": "judge", "suit": str(suit)})):
            j = yield from game.judge(owner.seat, self.name, lambda c, s=suit: c.suit == s)
            if not j.hit or game.location[j.card.id][0] != Zone.DISCARD_PILE:
                break
            yield from _take_loose(game, owner.seat, [j.card.id], self.name)
            kept.append(j.card.id)
        _announce_kept(game, owner, self, kept)

class Safety(Skill):
    """Whenever another player uses a basic card or a trick (not a delayed one) during their
    turn, if you have a card of the same name in your hand, you may cancel theirs (it has no
    effect) and use yours instead, choosing your own targets. Strikes only once per round (from
    the start of your turn to the start of your next); other cards any number of times. A
    Strike you use this way doesn't count towards your Strike limit."""

    name = "safety"
    events = (Event.CARD_USED, Event.CARD_FINISHED, Event.TURN_START)

    @staticmethod
    def answerable(game, use) -> bool:
        d = game.ruleset.card_defs.get(use.card.name)
        return d is not None and (d.type == CardType.BASIC or (d.type == CardType.TRICK and not hasattr(d, "resolve_delayed")))

    @staticmethod
    def options(game, owner, name: str):
        return game.play_options(owner, only=lambda c: c.name == name, free=True)

    def can_trigger(self, game, owner, event, use):
        if event == Event.TURN_START:  # a new round: his Strike answer is ready again
            return use is owner and bool(owner.marks.get("_safety_strike"))
        if event == Event.CARD_FINISHED:
            return use.data.get("safety_by") == owner.seat
        if use.card.name == "strike" and owner.marks.get("_safety_strike"):
            return False  # already answered a Strike this round
        return (
            use.source != owner.seat and game.current == use.source and not use.data.get("void")
            and self.answerable(game, use) and bool(self.options(game, owner, use.card.name))
        )

    def on_trigger(self, game, owner, event, use) -> Gen:
        if event == Event.TURN_START:
            owner.marks.pop("_safety_strike", None)
            return
        if event == Event.CARD_FINISHED:  # theirs is done (and gone): now ours
            cid, targets = use.data.pop("safety_play")
            opt = self.options(game, owner, use.card.name).get(cid)
            if opt is None or any(t not in opt.candidates for t in targets):
                return  # (it can't be used any more)
            if game.card_def(game.cards[cid]).recastable and not targets:
                yield from game.recast(owner.seat, cid)
            else:
                yield from game.use_card(owner.seat, cid, targets, data={"free": True})
            return
        req = PlayRequest(
            seat=owner.seat, options=self.options(game, owner, use.card.name), reason=self.name,
            about=use.source, context={"card": use.card.to_dict(), "targets": list(use.targets)},
        )
        answer = yield from game.ask(req)
        if answer is None or answer is REFRESH:
            return
        use.data["void"] = self.name
        use.data["safety_by"] = owner.seat
        use.data["safety_play"] = (answer.card_id, list(answer.targets))
        if use.card.name == "strike":
            owner.marks["_safety_strike"] = True  # (once per round for Strikes)
            if not use.data.get("free"):
                game.players[use.source].strikes_used += 1  # a cancelled Strike still counts as used
        game._log("skill", seat=owner.seat, skill=self.name, targets=[use.source])


class TokenReset(Skill):
    """At the start of your end phase, you may draw 1 card."""

    name = "token_reset"
    events = (Event.PHASE_START,)

    def can_trigger(self, game, owner, event, data):
        return _my_phase(game, owner, event, data, Phase.END)

    def on_trigger(self, game, owner, event, data) -> Gen:
        if (yield from _ask_yes(game, owner, self)):
            _announce(game, owner, self)
            yield from game.draw(owner.seat, 1, reason=self.name)


_SKIP_TURN = (Phase.JUDGE, Phase.DRAW, Phase.PLAY, Phase.DISCARD)


class TheIsland(ActiveSkill):
    """Once per turn, in your play phase: invite another player to the island (they get an
    Island marker). You can't send the same player twice in a row. At the start of their next
    turn they choose: recover 1 HP but skip that turn (and you recover 1 HP too), or stay away:
    until the start of their following turn, their distance to everyone and everyone's distance
    to them is +99."""

    name = "the_island"
    min_targets = max_targets = 1

    def target_options(self, game, owner):
        last = owner.marks.get("_island_last")
        return [s for s in _others(game, owner) if s != last and not game.players[s].tokens.get("island")]

    def activate(self, game, owner, cards, targets) -> Gen:
        (t,) = targets
        owner.marks["_island_last"] = t
        game.players[t].marks["_island_by"] = owner.seat  # (who sent them: they heal too)
        game.set_token(t, "island", 1)
        yield from ()


class OnTheIsland(Skill):
    """Island marker. At the start of your turn, choose: recover 1 HP but skip this turn (the
    player who sent you recovers 1 HP too), or stay away: until the start of your next turn, your distance to everyone and everyone's
    distance to you is +99."""

    name = "island"
    events = (Event.TURN_START,)

    def can_trigger(self, game, owner, event, p):
        return p is owner and bool(owner.tokens.get("island"))

    def on_trigger(self, game, owner, event, p) -> Gen:
        game.set_token(owner.seat, "island", 0)
        pick = yield from game.ask(ChooseOptionRequest(seat=owner.seat, reason=self.name, choices=["island_away", "island_rest"]))
        game._log("chose", seat=owner.seat, choice=pick, reason=self.name)
        host = owner.marks.pop("_island_by", None)
        if pick == "island_rest":
            yield from game.recover(owner.seat, 1, source=owner.seat)
            owner.skip_phases.update(_SKIP_TURN)
            if host is not None and game.players[host].alive:
                yield from game.recover(host, 1, source=host)  # the host rests easy too
        else:
            game.set_token(owner.seat, "island_away", 1)


class AwayOnTheIsland(Skill):
    """Away on the island: until the start of your next turn, your distance to everyone and
    everyone's distance to you is +99."""

    name = "island_away"
    events = (Event.TURN_START,)

    def can_trigger(self, game, owner, event, p):
        return p is owner and bool(owner.tokens.get("island_away"))

    def on_trigger(self, game, owner, event, p) -> Gen:
        game.set_token(owner.seat, "island_away", 0)  # back from the island
        yield from ()

    def distance_out(self, game, owner):
        return 99 if owner.tokens.get("island_away") else 0

    def distance_in(self, game, owner):
        return 99 if owner.tokens.get("island_away") else 0


class FakeDeath(Skill):
    """At the start of your turn, you may fake your death: skip your draw phase this turn (you
    still play your turn, but draw no cards). Until the start of your next turn, whenever you
    would take damage, judge: if it's red, prevent that damage and draw 2 cards."""

    name = "fake_death"
    events = (Event.TURN_START,)

    def can_trigger(self, game, owner, event, p):
        return p is owner

    def on_trigger(self, game, owner, event, p) -> Gen:
        game.set_token(owner.seat, "playing_dead", 0)  # last round's act is over
        if not (yield from _ask_yes(game, owner, self)):
            return
        _announce(game, owner, self)
        owner.skip_phases.add(Phase.DRAW)  # no cards drawn; the rest of the turn is played as usual
        game.set_token(owner.seat, "playing_dead", 1)


class PlayingDead(Skill):
    """Playing dead: whenever you would take damage, judge: if it's red, prevent that damage and
    draw 2 cards."""

    name = "playing_dead"
    events = (Event.DAMAGE_INFLICTED,)

    def can_trigger(self, game, owner, event, dmg):
        return dmg.target == owner.seat and dmg.amount > 0 and not dmg.prevented and bool(owner.tokens.get("playing_dead"))

    def on_trigger(self, game, owner, event, dmg) -> Gen:
        j = yield from game.judge(owner.seat, self.name, lambda c: c.is_red)
        if j.hit:
            dmg.prevented = True
            game._log("prevented", seat=owner.seat, target=owner.seat, reason=self.name)
            if owner.alive:
                yield from game.draw(owner.seat, 2, reason=self.name)


def jacket_armors(game) -> list[str]:
    """The armors Leather Jacket can make: Rattan Armor only with the Battle expansion."""
    return ["eight_trigrams", "benevolent_shield", *(["rattan_armor"] if game.ruleset.name == "battle" else [])]


class LeatherJacket(ActiveSkill):
    """In your play phase, any number of times: put a black card from your hand into your armor
    slot as Eight Trigrams, Benevolent Shield or (with the Battle expansion) Rattan Armor, your
    choice each time. It replaces your current armor, and it is that armor for as long as it
    stays equipped."""

    name = "leather_jacket"
    per_turn = None
    harmful = False
    min_cards = max_cards = 1

    def card_options(self, game, owner):
        return [c.id for c in owner.hand if c.is_black]

    def activate(self, game, owner, cards, targets) -> Gen:
        (cid,) = cards
        armor = yield from game.ask(ChooseOptionRequest(seat=owner.seat, reason=self.name, choices=jacket_armors(game)))
        if owner.alive and game.location[cid] == (Zone.HAND, owner.seat):
            yield from game.put_equip(owner.seat, cid, as_name=armor, via=self.name)


class Honeypot(Skill):
    """Locked. An Indulgence in your judgment area takes effect without a judgment, and it can't
    be Nullified (it can still be removed before your turn)."""

    name = "honeypot"
    locked = True

    def unjudged(self, game, owner, trick):
        return trick == "indulgence"


class SupplyChain(Skill):
    """Locked. Whenever another player puts a card into their equipment area, judge: if it's
    black, you take the judgment card into your hand."""

    name = "supply_chain"
    locked = True
    events = (Event.CARDS_MOVED,)

    def can_trigger(self, game, owner, event, moved):
        return (
            owner.alive and moved.to == Zone.EQUIP and moved.reason == "equip"
            and moved.owner is not None and moved.owner != owner.seat
        )

    def on_trigger(self, game, owner, event, moved) -> Gen:
        for cid in moved.card_ids:
            if not owner.alive:
                return
            j = yield from game.judge(owner.seat, self.name, lambda c: c.is_black)
            if j.hit and game.location[j.card.id][0] == Zone.DISCARD_PILE:
                yield from _take_loose(game, owner.seat, [j.card.id], self.name)


# ----------------------------------------------------------------- Biden


class Dementia(ActiveSkill):
    """In your play phase, any number of times: discard a card from your hand, then reveal the
    top card of the deck and use it straight away (you choose its targets). A Dodge or a Nullify
    goes into your hand instead. Any other card you can't use right now (or choose not to) is
    discarded."""

    name = "dementia"
    harmful = False
    per_turn = None  # (no limit)
    min_cards = max_cards = 1
    KEEP = ("dodge", "nullify")  # (cards for others' turns: saved for later)

    def activate(self, game, owner, cards, targets) -> Gen:
        yield from game.discard(owner.seat, list(cards), reason=self.name)
        if not owner.alive:
            return
        (cid,) = game._take_from_pile(1)
        card = game.cards[cid]
        # face up, for everyone: what he "remembered" he was holding
        game._log("draw", seat=owner.seat, count=1, reason=self.name, cards=[card.to_dict()], shown=True)
        yield from game.move_cards([cid], Zone.HAND, owner.seat, reason=self.name)
        if card.name in self.KEEP:
            return  # it stays in his hand
        opts = game.play_options(owner, only=lambda c: c.id == cid)
        answer = None
        if opts and owner.alive:
            answer = yield from game.ask(
                PlayRequest(seat=owner.seat, options=opts, reason=self.name, context={"card": card.to_dict()})
            )
        if answer is None or answer is REFRESH or answer.card_id != cid:
            if game.location[cid] == (Zone.HAND, owner.seat):
                yield from game.discard(owner.seat, [cid], reason=self.name)
            return
        if game.card_def(card).recastable and not answer.targets:
            yield from game.recast(owner.seat, cid)
        else:
            yield from game.use_card(owner.seat, cid, list(answer.targets))


class SleepyJoe(Skill):
    """Locked. At the end of your turn you fall asleep (your hero card turns face down). While
    asleep, Barbarians and Arrows can't target you. You wake up as soon as anyone loses HP, or
    at the start of your next turn."""

    name = "sleepy_joe"
    events = (Event.TURN_END, Event.HP_LOST, Event.PHASE_START)
    AREA = ("barbarians", "arrows")

    @staticmethod
    def wake(game, owner) -> None:
        game.set_token(owner.seat, "asleep", 0)
        game.set_portrait(owner.seat, None)

    def can_trigger(self, game, owner, event, data):
        if event == Event.TURN_END:
            return data is owner and owner.alive and not owner.tokens.get("asleep")
        if event == Event.PHASE_START:  # his own turn: up he gets (Beauty Sleep has had its look)
            return _my_phase(game, owner, event, data, Phase.START) and bool(owner.tokens.get("asleep"))
        return bool(owner.tokens.get("asleep"))  # someone lost HP: the noise wakes him

    def on_trigger(self, game, owner, event, data) -> Gen:
        if event == Event.TURN_END:
            game.set_token(owner.seat, "asleep", 1)
            game.set_portrait(owner.seat, "sleep")  # heroes/biden@sleep.png
        else:
            self.wake(game, owner)
        yield from ()

    def can_be_targeted(self, game, owner, card_name, user):
        return not (owner.tokens.get("asleep") and card_name in self.AREA)


class BeautySleep(Skill):
    """At the start of your turn, if you slept through the whole round (nobody lost HP since
    the end of your last turn) and more than 2 players are alive, recover 1 HP."""

    name = "beauty_sleep"
    events = (Event.TURN_START,)

    def can_trigger(self, game, owner, event, data):
        return (
            data is owner and bool(owner.tokens.get("asleep"))
            and len(game.alive_players()) > 2 and owner.hp < owner.max_hp
        )

    def on_trigger(self, game, owner, event, data) -> Gen:
        _announce(game, owner, self)
        yield from game.recover(owner.seat, 1, source=owner.seat)


# ----------------------------------------------------------------- Mao


LI_MAX = 5


class LongMarch(Skill):
    """At the start of your play phase, you may discard 1 card to march 5,000 li: gain a Li
    token (at most 5), then move 1 place clockwise (2 with 7 or more players alive), changing
    places with the player on your left (the one whose turn comes before yours) each time. The
    player who was on your right when you moved still takes the next turn. As you reach each
    number of Li tokens:
    • 1, Xiang River: lose 1 maximum HP.
    • 2, Chishui River: discard your whole hand this turn.
    • 3, Jinsha River: this march moves you 1 more place.
    • 4, Snow Mountains: discard all your equipment, then recover 1 HP.
    • 5, Grand Reunion: recover to full, then gain 1 (empty) maximum HP; discard your whole hand
      and draw 5 cards."""

    name = "long_march"
    events = (Event.PHASE_START, Event.TURN_END)

    @staticmethod
    def stride(game) -> int:
        """Places a march moves: 2 with 7 or more players alive, else 1."""
        return 2 if len(game.alive_players()) >= 7 else 1

    def can_trigger(self, game, owner, event, data):
        if event == Event.TURN_END:
            return data is owner and "_march_purge" in owner.turn_usage
        if _my_phase(game, owner, event, data, Phase.DISCARD):
            return "_march_purge" in owner.turn_usage
        return (
            _my_phase(game, owner, event, data, Phase.PLAY)
            and owner.tokens.get("li", 0) < LI_MAX and len(_owned(owner)) >= 1
        )

    def on_trigger(self, game, owner, event, data) -> Gen:
        if event == Event.PHASE_START and data == Phase.DISCARD:
            # The Chishui River: the whole hand goes, so no picking what to keep: this discard
            # phase is just that (one button), and nothing is left for the end of the turn.
            owner.turn_usage.pop("_march_purge", None)
            owner.skip_phases.add(Phase.DISCARD)
            if owner.hand:
                yield from game.ask(ChooseOptionRequest(seat=owner.seat, reason=self.name, choices=["march_purge"]))
                if owner.hand:
                    yield from game.discard(owner.seat, [c.id for c in owner.hand], reason=self.name)
            return
        if event == Event.TURN_END:
            if owner.turn_usage.pop("_march_purge", None) and owner.hand:
                yield from game.discard(owner.seat, [c.id for c in owner.hand], reason=self.name)
            return
        if not (yield from _ask_yes(game, owner, self)):
            return
        cards = yield from game.ask(DiscardRequest(seat=owner.seat, count=1, options=_owned(owner), reason=self.name))
        _announce(game, owner, self)
        yield from game.discard(owner.seat, list(cards), reason=self.name)
        li = owner.tokens.get("li", 0) + 1
        game.set_token(owner.seat, "li", li)
        # a big table (7+ alive) marches 2 places at a time; the Jinsha River adds 1 more
        yield from self.move(game, owner, self.stride(game) + (1 if li == 3 else 0))
        if owner.alive:
            yield from self.milestone(game, owner, li)

    @staticmethod
    def move(game, owner, places: int = 1) -> Gen:
        """`places` places clockwise (against turn order: swapping with the player before him
        each time). The player who was next in turn order when he first moved this turn still
        plays next."""
        for _ in range(places):
            prev = game.prev_alive(owner.seat)
            if prev == owner.seat:
                break
            if game.current == owner.seat and game.pass_to is None:
                game.pass_to = game.next_alive(owner.seat)
            game.swap_places(owner.seat, prev)
        yield from game.hold()  # the table shows the seats changing (all at once) before the march goes on

    def milestone(self, game, owner, li: int) -> Gen:
        game._log("milestone", seat=owner.seat, skill=self.name, n=li)
        yield from game.hold()  # the map plays out (the line reaches its mark) before any of this
        if li == 1:  # the Xiang River: 1 maximum HP lost
            yield from game.change_max_hp(owner.seat, -1)
        elif li == 2:  # the Chishui River
            owner.turn_usage["_march_purge"] = True
        # (3, the Jinsha River: the extra place was the whole of it, moved above)
        elif li == 4:  # the Snow Mountains: all the gear is left behind, and he recovers 1
            if owner.equips:
                yield from game.discard(owner.seat, [c.id for c in owner.equips], reason=self.name)
            if owner.alive:
                yield from game.recover(owner.seat, 1, source=owner.seat)
        elif li == 5:  # the Grand Reunion
            game.set_portrait(owner.seat, "25000li")  # his second hero card: heroes/mao@25000li.png
            # healed to full first; then 1 more maximum HP, still to be filled
            yield from game.recover(owner.seat, owner.max_hp - owner.hp, source=owner.seat)
            yield from game.change_max_hp(owner.seat, 1)
            if owner.hand:
                yield from game.discard(owner.seat, [c.id for c in owner.hand], reason=self.name)
            yield from game.draw(owner.seat, 5, reason=self.name)


class TwentyFiveThousandLi(Skill):
    """Locked. While you have 5 Li tokens, you draw 2 more cards in your draw phase."""

    name = "twenty_five_thousand_li"
    locked = True
    events = (Event.DRAW_PHASE,)

    def can_trigger(self, game, owner, event, data):
        return data.seat == owner.seat and owner.tokens.get("li", 0) >= LI_MAX

    def on_trigger(self, game, owner, event, data) -> Gen:
        data.count += 2
        yield from ()


class GreatFamine(ActiveSkill):
    """Lord, limited. In your play phase: every other player who has no Supply Shortage in
    their judgment area gets one, whatever the distance (the top card of the deck goes there,
    face up, as a Supply Shortage)."""

    name = "great_famine"
    lord = limited = True

    @staticmethod
    def _hungry(game, owner) -> list[int]:
        return [s for s in _others(game, owner) if not game.has_in_judge(game.players[s], "supply_shortage")]

    def can_activate(self, game, owner):
        return bool(self._hungry(game, owner))

    def activate(self, game, owner, cards, targets) -> Gen:
        hungry = self._hungry(game, owner)
        ids = game._take_from_pile(len(hungry))
        game.held.update(ids)  # (anything set off as one lands must not draw the others)
        for cid in ids:
            game.judge_as[cid] = "supply_shortage"
        # one entry for the whole drought, before anything lands (the table's animation)
        game._log("famine", seat=owner.seat, targets=hungry, cards=[game.judge_view(game.cards[i]) for i in ids])
        for s, cid in zip(hungry, ids):
            game.held.discard(cid)
            if game.players[s].alive and game.location[cid][0] == Zone.DRAW_PILE:
                yield from game.move_cards([cid], Zone.JUDGE, s, reason=self.name)
            else:
                game.judge_as.pop(cid, None)


# ================================================================= roster


HEROES: list[Hero] = [
    # Wei
    Hero("cao_cao", "Cao Cao", W, 4, "male", (ProfitFromLoss(), GuardTheThrone())),
    Hero("sima_yi", "Sima Yi", W, 3, "male", (TitForTat(), BendFate())),
    Hero("xiahou_dun", "Xiahou Dun", W, 4, "male", (BloodForBlood(),)),
    Hero("zhang_liao", "Zhang Liao", W, 4, "male", (NightRaid(),)),
    Hero("xu_chu", "Xu Chu", W, 4, "male", (RecklessFury(),)),
    Hero("guo_jia", "Guo Jia", W, 3, "male", (HeavensWill(), FinalStratagem())),
    Hero("zhen_ji", "Zhen Ji", W, 3, "female", (GracefulEvasion(), RipplingSteps())),
    # Shu
    Hero("liu_bei", "Liu Bei", S, 4, "male", (OpenHand(), CallToArms())),
    Hero("guan_yu", "Guan Yu", S, 4, "male", (CrimsonBlade(),)),
    Hero("zhang_fei", "Zhang Fei", S, 4, "male", (EndlessOnslaught(),)),
    Hero("zhuge_liang", "Zhuge Liang", S, 3, "male", (StarChart(), NothingToHide())),
    Hero("zhao_yun", "Zhao Yun", S, 4, "male", (UnwaveringSpear(),)),
    Hero("ma_chao", "Ma Chao", S, 4, "male", (SwiftRider(), HeadlongCharge())),
    Hero("huang_yueying", "Huang Yueying", S, 3, "female", (Ingenuity(), BoundlessWit())),
    # Wu
    Hero("sun_quan", "Sun Quan", U, 4, "male", (WeighOptions(), Kinship())),
    Hero("gan_ning", "Gan Ning", U, 4, "male", (PiratesRaid(),)),
    Hero("lu_meng", "Lü Meng", U, 4, "male", (BideTime(),)),
    Hero("huang_gai", "Huang Gai", U, 4, "male", (BitterGambit(),)),
    Hero("zhou_yu", "Zhou Yu", U, 3, "male", (Dashing(), FalseLetter())),
    Hero("da_qiao", "Da Qiao", U, 3, "female", (Captivate(), Deflect())),
    Hero("lu_xun", "Lu Xun", U, 3, "male", (LowProfile(), EndlessSupply())),
    Hero("sun_shangxiang", "Sun Shangxiang", U, 3, "female", (WeddingVow(), SpareArms())),
    # Qun
    Hero("hua_tuo", "Hua Tuo", Q, 3, "male", (EmergencyCure(), HealingHerbs())),
    Hero("lu_bu", "Lü Bu", Q, 4, "male", (UnmatchedMight(),)),
    Hero("diaochan", "Diaochan", Q, 3, "female", (Rivalry(), EveningGrace())),
    # modern heroes: designed at our table
    # (Red)
    Hero("chairman", "The Chairman", RED, 4, "male", (AuraFarmer(), DoNothingWin(), WhatsUpBeijing()), custom=True),
    Hero("marks", "Marks", RED, 3, "male", (Communism(), Sharing()), custom=True),
    Hero("mr_liang", "Mr. Liang", RED, 4, "male", (DeepSeek(), Distillation()), custom=True),
    Hero("kim", "Kim", RED, 3, "male", (NuclearThreat(), HereditaryRule(), ClosedBorders()), custom=True),
    Hero("mao", "Mao", RED, 4, "male", (LongMarch(), TwentyFiveThousandLi(), GreatFamine()), custom=True),
    # (Blue)
    Hero("donald", "Donald", BLUE, 4, "male", (Tax(), TotalSanctions(), DodgedABullet()), custom=True),
    Hero("biden", "Biden", BLUE, 3, "male", (Dementia(), SleepyJoe(), BeautySleep()), custom=True),
    Hero("diddy", "Diddy", PURPLE, 4, "male", (BabyOil(),), custom=True),
    Hero("yilong_ma", "Yilong Ma", BLUE, 4, "male", (LiveByTheSword(), SpaceX(), Gigafactory()), custom=True),
    Hero("jensen_huang", "Jensen Huang", BLUE, 4, "male", (LeatherJacket(), Honeypot(), SupplyChain()), custom=True),
    # (Purple)
    Hero("sam_altman", "Sam Altman", PURPLE, 3, "male", (RamOverflow(), ProbabilisticModel()), custom=True),
    Hero("dario", "Dario", PURPLE, 3, "male", (Safety(), TokenReset()), custom=True),
    Hero("jeffery", "Jeffery", PURPLE, 4, "male", (TheIsland(), FakeDeath()), custom=True),
]

HERO_MAP: dict[str, Hero] = {h.id: h for h in HEROES}
MODERN = (  # by faction: Red, Blue, Purple
    "chairman", "marks", "mr_liang", "kim", "mao",
    "donald", "biden", "yilong_ma", "jensen_huang",
    "sam_altman", "dario", "jeffery", "diddy",
)

# Status skills that come with a token on a player (Baby Oil's "slippery" marker).
STATUSES = {
    "slippery": Slippery(),
    "golden_oil": GoldenOil(),
    **{f"sanction_{k}": Sanctioned(k) for k in SANCTION_KINDS},
    "island": OnTheIsland(),
    "island_away": AwayOnTheIsland(),
    "playing_dead": PlayingDead(),
}

# Skills a hero can gain during play (not on any starting kit), listed for clients.
GAINED_SKILLS: list = [*STATUSES.values()]
