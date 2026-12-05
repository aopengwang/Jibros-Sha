"""The game state machine.

Design rules:
- No I/O here. Anything that may need a player decision is a generator; it
  `yield`s a Request and receives the answer. Compose with `yield from`.
- All randomness goes through `self.rng` (seeded) so seed + answers = replay.
- All card movement goes through `move_cards` (or `_raw_move` for internal
  bookkeeping), so the location map stays consistent and skills can react.
"""
from __future__ import annotations

import random
import sys
from dataclasses import dataclass, field
from typing import Any, Callable, Collection, Iterable

from .equipment import EquipDef
from .events import ActiveSkill, Event, Skill, SkillBase, ViewAs
from .model import (
    OWNED_ZONES,
    Card,
    CardDef,
    CardUse,
    Damage,
    EquipSlot,
    GameOver,
    GameResult,
    Gen,
    Judgment,
    Phase,
    Role,
    Suit,
    Zone,
)
from .requests import (
    HAND,
    REFRESH,
    Beat,
    ChooseCardRequest,
    ChooseHeroRequest,
    Convert,
    ConvertOption,
    DiscardRequest,
    PlayOption,
    PlayRequest,
    Request,
    RespondRequest,
    Simultaneous,
    SkillOption,
)
from .ruleset import Ruleset

L, Y, R, S = Role.LORD, Role.LOYALIST, Role.REBEL, Role.SPY
ROLE_TABLE: dict[int, tuple[Role, ...]] = {
    4: (L, Y, R, R),  # house rule: two Rebels and no Spy
    5: (L, Y, R, R, S),
    6: (L, Y, R, R, R, S),
    7: (L, Y, Y, R, R, R, S),
    8: (L, Y, Y, R, R, R, R, S),
}

STARTING_HAND = 4
DRAW_PER_TURN = 2
REBEL_KILL_REWARD = 3
# Responses where saying nothing means taking damage: a player is asked even with no card to
# play, so they see the attack and choose to take it (card name, reason).
UNDER_ATTACK = frozenset({("dodge", "strike"), ("dodge", "arrows"), ("strike", "duel"), ("strike", "barbarians")})


@dataclass(eq=False)
class Player:
    seat: int
    role: Role
    hero: str = "blank"
    kingdom: str = ""
    gender: str = "male"  # set by the hero; matters for e.g. twin swords
    max_hp: int = 4
    hp: int = 4
    alive: bool = True
    chained: bool = False  # Iron Chain: fire/thunder damage to one chained player reaches all
    hand: list[Card] = field(default_factory=list)
    equips: list[Card] = field(default_factory=list)
    judge: list[Card] = field(default_factory=list)
    skills: list[SkillBase] = field(default_factory=list)  # hero skills (equipment adds more)
    strikes_used: int = 0
    skip_phases: set[Phase] = field(default_factory=set)
    turn_usage: dict[str, int] = field(default_factory=dict)  # reset at the start of every turn
    marks: dict[str, Any] = field(default_factory=dict)  # whole-game state: limited used, awakened...
    # An alternate portrait the hero has switched to (art: heroes/<hero>@<portrait>.png), or
    # None for the usual one. Set by skills through Game.set_portrait.
    portrait: str | None = None
    # Public counters and markers on the player (aura tokens, a Tariff...), shown at the
    # seat. A token the ruleset lists in `statuses` brings that status skill with it.
    tokens: dict[str, int] = field(default_factory=dict)

    @property
    def is_wounded(self) -> bool:
        return self.hp < self.max_hp

    def all_cards(self) -> list[Card]:
        return [*self.hand, *self.equips, *self.judge]


@dataclass
class DrawCount:
    seat: int
    count: int


@dataclass
class CardsMoved:
    card_ids: list[int]
    to: Zone
    owner: int | None
    reason: str
    sources: list[tuple[Zone, int | None]] = field(default_factory=list)  # where each card was

    def left(self, zone: Zone, seat: int) -> list[int]:
        """Cards of this move that came out of `seat`'s `zone`."""
        return [c for c, src in zip(self.card_ids, self.sources) if src == (zone, seat) and (self.to, self.owner) != src]


class Game:
    def __init__(
        self,
        ruleset: Ruleset,
        num_players: int,
        seed: int,
        roles: list[Role] | None = None,
        heroes: list[str | None] | None = None,
        draft: bool = False,
        hero_pool: Collection[str] | None = None,
    ):
        """`heroes` assigns fixed heroes by seat (None = blank); `draft=True` lets players pick
        heroes at the start of run(), from `hero_pool` if given (else every hero). With
        neither, everyone is a skill-less 4 HP "blank" hero."""
        if num_players not in ROLE_TABLE:
            raise ValueError(f"unsupported player count: {num_players}")
        if hero_pool is not None:
            unknown = set(hero_pool) - set(ruleset.heroes)
            if unknown:
                raise ValueError(f"unknown heroes: {', '.join(sorted(unknown))}")
            if len(set(hero_pool)) < num_players:
                raise ValueError("the hero pool needs at least one hero per player")
        self.hero_pool = sorted(set(hero_pool)) if hero_pool is not None else None
        self.ruleset = ruleset
        self.seed = seed
        self.rng = random.Random(seed)

        deck = ruleset.build_deck()
        self.cards: dict[int, Card] = {c.id: c for c in deck}
        self.draw_pile: list[Card] = list(deck)  # top of pile = end of list
        self.rng.shuffle(self.draw_pile)
        self.discard_pile: list[Card] = []
        self.processing: list[Card] = []
        self.location: dict[int, tuple[Zone, int | None]] = {
            c.id: (Zone.DRAW_PILE, None) for c in self.draw_pile
        }

        if roles is None:
            roles = list(ROLE_TABLE[num_players])
            self.rng.shuffle(roles)
        if len(roles) != num_players or roles.count(Role.LORD) != 1:
            raise ValueError("roles must have one lord and match the player count")
        self.players = [Player(seat=i, role=r) for i, r in enumerate(roles)]
        self.lord_seat = roles.index(Role.LORD)

        self.current = self.lord_seat  # the lord takes the first turn
        # Where everyone sits, going round the table in turn order: seats by position. A seat
        # number is who a player is; this is only where they sit (a skill may swap places).
        self.order: list[int] = list(range(num_players))
        # Who plays after this turn, if not simply the next seat round the table (Long March:
        # whoever was next when the marcher moved keeps their turn). Cleared once used.
        self.pass_to: int | None = None
        # The damage that put the player now dying there (None: HP lost some other way).
        self.dying_cause: Damage | None = None
        self.phase: Phase | None = None
        self.turn_number = 0
        self.turn_over = False
        self._phases: list[Phase] = []  # what's left of the current turn (add_phase can extend it)
        self.result: GameResult | None = None
        self.log: list[dict[str, Any]] = []
        self._virtual_seq = 0
        self._virtual_subcards: dict[int, list[int]] = {}
        # Virtual card id -> the skill (or equipment) that converted it: logged as "via", so
        # players see (and hear) which skill was used.
        self._virtual_via: dict[int, str] = {}
        # A physical card placed in a judgment area *as* a delayed trick (e.g. a Diamond used
        # as Indulgence) acts as that trick while it stays there: card id -> trick name.
        self.judge_as: dict[int, str] = {}
        # Likewise a physical card put into an equipment area *as* a piece of equipment (e.g.
        # a black hand card worn as Eight Trigrams): card id -> equipment name, while it stays.
        self.equip_as: dict[int, str] = {}
        self.equip_via: dict[int, str] = {}  # ...and the skill that put it there
        # Cards a skill is looking at on top of the draw pile: draws pass over them.
        self.held: set[int] = set()
        self.draft = draft
        # Beats (the live room only; see requests.Beat): which log entries are big moments the
        # table must finish showing before the game goes on, and how far the log was checked.
        self.beat_on: Callable[[dict[str, Any]], bool] | None = None
        self.beat_mark = 0

        if heroes is not None:
            if len(heroes) != num_players:
                raise ValueError("need one hero per seat")
            for seat, hero_id in enumerate(heroes):
                if hero_id is not None:
                    self.assign_hero(seat, hero_id)
            if heroes[self.lord_seat] is None:
                self._apply_lord_bonus()
        elif not draft:
            self._apply_lord_bonus()

    # ------------------------------------------------------------------ heroes

    def _apply_lord_bonus(self) -> None:
        """The Lord has 1 extra HP, except at 4 players (house rule: the Lord's side is strong
        enough there with one Rebel against them)."""
        if len(self.players) == 4:
            return
        lord = self.players[self.lord_seat]
        lord.max_hp += 1
        lord.hp = lord.max_hp

    def assign_hero(self, seat: int, hero_id: str) -> None:
        hero = self.ruleset.heroes[hero_id]
        p = self.players[seat]
        p.hero, p.kingdom, p.gender = hero.id, str(hero.kingdom), hero.gender
        p.portrait = None  # (a new hero starts with its usual art)
        p.max_hp = p.hp = hero.max_hp
        p.skills = list(hero.skills)
        if seat == self.lord_seat:
            self._apply_lord_bonus()

    def choose_heroes(self, options_each: int = 3) -> Gen:
        """The Lord picks first (from every lord hero in the pool plus 2 others, at least
        `options_each` in all) and is revealed to everyone. Then everyone else picks at the
        same time, each from their own `options_each` heroes dealt from what's left (no two
        players are offered the same hero, so the picks can't clash). If the pool is too small
        for that, it's shared out evenly (at least 1 each)."""
        pool = self.hero_pool if self.hero_pool is not None else sorted(self.ruleset.heroes)
        lords = [h for h in pool if self.ruleset.heroes[h].has_lord_skill]
        others = [h for h in pool if h not in lords]
        self.rng.shuffle(others)
        lord_opts = lords + others[: max(2, options_each - len(lords))]
        pick = yield from self.ask(ChooseHeroRequest(seat=self.lord_seat, options=lord_opts))
        self.assign_hero(self.lord_seat, pick)
        self._log("hero_chosen", seat=self.lord_seat, hero=pick)
        rest = self.seats_from(self.lord_seat)[1:]
        free = [h for h in pool if h != pick]
        self.rng.shuffle(free)
        each = max(1, min(options_each, len(free) // len(rest)))  # (too few: an even share)
        asks = [ChooseHeroRequest(seat=s, options=free[i * each:(i + 1) * each]) for i, s in enumerate(rest)]
        picks = yield from self.ask(Simultaneous(requests=asks))
        for seat in rest:
            self.assign_hero(seat, picks[seat])
        self._log("heroes_revealed", heroes=[p.hero for p in self.players])

    def skills_of(self, p: Player) -> list[SkillBase]:
        """Working skills: hero skills (lord skills only for the Lord) + equipment skills."""
        own = [s for s in p.skills if not s.lord or p.role == Role.LORD]
        for _, d in self.equip_defs(p):
            own += [s for s in (d.skill, d.view_as) if s is not None]
        own += [self.ruleset.statuses[k] for k, n in p.tokens.items() if n and k in self.ruleset.statuses]
        return own

    def set_token(self, seat: int, token: str, count: int) -> None:
        """Set a player's `token` counter (0 removes it); logged publicly."""
        p = self.players[seat]
        old = p.tokens.get(token, 0)
        if count == old:
            return
        if count > 0:
            p.tokens[token] = count
        else:
            p.tokens.pop(token, None)
        self._log("token", seat=seat, token=token, count=max(count, 0), delta=max(count, 0) - old)

    def set_portrait(self, seat: int, variant: str | None) -> None:
        """Switch seat's hero card to an alternate portrait (None: back to the usual one).
        Clients show heroes/<hero>@<variant>.png if that image exists, else the usual art."""
        p = self.players[seat]
        if p.portrait != variant:
            p.portrait = variant
            self._log("portrait", seat=seat, hero=p.hero, portrait=variant)

    def has_skill(self, p: Player, name: str) -> bool:
        return any(s.name == name for s in self.skills_of(p))

    def add_skill(self, p: Player, skill: SkillBase) -> None:
        p.skills.append(skill)
        self._log("skill_gained", seat=p.seat, skill=skill.name)

    def skill_ready(self, p: Player, s: SkillBase) -> bool:
        """Per-turn / once-per-game limits."""
        if s.limited and p.marks.get(s.name):
            return False
        return s.per_turn is None or p.turn_usage.get(s.name, 0) < s.per_turn

    def note_skill_used(self, p: Player, s: SkillBase) -> None:
        p.turn_usage[s.name] = p.turn_usage.get(s.name, 0) + 1
        if s.limited or s.awakening:
            p.marks[s.name] = True

    def change_max_hp(self, seat: int, delta: int) -> Gen:
        p = self.players[seat]
        p.max_hp += delta
        p.hp = min(p.hp, p.max_hp)
        self._log("max_hp", seat=seat, delta=delta, max_hp=p.max_hp, hp=p.hp)
        if p.max_hp <= 0:
            yield from self.die(seat, None)

    # ------------------------------------------------------------------ queries

    def card_def(self, card: Card) -> CardDef:
        return self.ruleset.card_defs[card.name]

    def alive_players(self) -> list[Player]:
        return [p for p in self.players if p.alive]

    def seats_from(self, start: int) -> list[int]:
        """Every seat, going round the table in turn order from `start`'s place."""
        i = self.order.index(start)
        return self.order[i:] + self.order[:i]

    def swap_places(self, a: int, b: int) -> None:
        """`a` and `b` change places at the table (logged with the new seating)."""
        i, j = self.order.index(a), self.order.index(b)
        self.order[i], self.order[j] = b, a
        self._log("swap_places", seat=a, target=b, order=list(self.order))

    def next_alive(self, seat: int) -> int:
        for s in self.seats_from(seat)[1:]:
            if self.players[s].alive:
                return s
        return seat

    def prev_alive(self, seat: int) -> int:
        """The living player whose turn comes just before `seat`'s."""
        for s in reversed(self.seats_from(seat)[1:]):
            if self.players[s].alive:
                return s
        return seat

    # equipment

    def equip_name(self, card: Card) -> str:
        """What an equipped card is: the equipment it was put in as, or its own name."""
        return self.equip_as.get(card.id, card.name)

    def equip_def(self, card: Card) -> EquipDef:
        return self.ruleset.card_defs[self.equip_name(card)]  # type: ignore[return-value]

    def equip_view(self, card: Card) -> dict[str, Any]:
        """How an equipped card shows: as the equipment it acts as (its real name in `real`)."""
        d = card.to_dict()
        if card.id in self.equip_as:
            d["name"], d["real"] = self.equip_as[card.id], card.name
            if card.id in self.equip_via:
                d["via"] = self.equip_via[card.id]
        return d

    def equip_defs(self, p: Player) -> list[tuple[Card, EquipDef]]:
        return [(c, self.equip_def(c)) for c in p.equips]

    def equip_in(self, p: Player, slot: EquipSlot) -> Card | None:
        return next((c for c, d in self.equip_defs(p) if d.slot == slot), None)

    def weapon_def(self, p: Player) -> EquipDef | None:
        w = self.equip_in(p, EquipSlot.WEAPON)
        return self.equip_def(w) if w is not None else None

    def put_equip(self, seat: int, card_id: int, as_name: str | None = None, via: str | None = None) -> Gen:
        """Put a card into `seat`'s equipment area, replacing whatever is in that slot. With
        `as_name` the card goes in as that equipment (it acts as it while it stays there)."""
        p, card = self.players[seat], self.cards[card_id]
        d: EquipDef = self.ruleset.card_defs[as_name or card.name]  # type: ignore[assignment]
        was = self.location[card_id]
        old = self.equip_in(p, d.slot)
        if old is not None:
            yield from self.discard(seat, [old.id], reason="replace_equip")
        if not p.alive or self.location[card_id] != was:
            return
        if as_name is not None and as_name != card.name:
            self.equip_as[card_id] = as_name
            if via is not None:
                self.equip_via[card_id] = via
        self._log("equip", seat=seat, card=self.equip_view(card), slot=str(d.slot))
        yield from self.move_cards([card_id], Zone.EQUIP, seat, reason="equip")

    def armor_active(self, seat: int, use: CardUse | None = None) -> bool:
        """Does `seat`'s armor work against `use` (None = not caused by a card use)?"""
        return self.armor_against(seat, use.source if use else None, use.card if use else None)

    def armor_against(self, seat: int, source: int | None, card: Card | None) -> bool:
        """Does `seat`'s armor work against `card` from `source` (a Strike from a weapon
        that ignores armor gets through)?"""
        if self.equip_in(self.players[seat], EquipSlot.ARMOR) is None:
            return False
        if card is not None and source is not None and source != seat:
            src = self.players[source]
            if any(s.ignores_armor(self, src) for s in self.skills_of(src)):
                return False  # (Dementia: their cards don't notice anyone's armor)
        if card is not None and card.name == "strike" and source is not None:
            w = self.weapon_def(self.players[source])
            if w is not None and w.ignores_armor:
                return False
        return True

    def strike_blocked_by(self, target: int, source: int, card: Card) -> str | None:
        """The armor that would stop this Strike on `target` outright (it'd be wasted), or None:
        Benevolent Shield stops black Strikes, Rattan Armor ordinary ones (fire gets through)."""
        armor = self.equip_in(self.players[target], EquipSlot.ARMOR)
        if armor is None or not self.armor_against(target, source, card):
            return None
        name = self.equip_name(armor)
        if name == "benevolent_shield" and card.is_black:
            return name
        if name == "rattan_armor" and card.nature in (None, "", "normal"):
            return name
        return None

    def banned(self, p: Player, card_name: str) -> bool:
        """Can `p` not use or play a `card_name` at all right now (Total Sanctions)?"""
        return any(s.bans(self, p, card_name) for s in self.skills_of(p))

    def conversions(self, p: Player) -> list[ViewAs]:
        return [
            s for s in self.skills_of(p)
            if isinstance(s, ViewAs) and s.enabled(self, p) and self.skill_ready(p, s)
        ]

    # distance / range / limits (equipment + skill modifiers)

    def distance(self, a: int, b: int) -> int:
        """Seats between two living players the short way round, adjusted by horses and
        skills (min 1)."""
        if a == b:
            return 0
        alive = [s for s in self.order if self.players[s].alive]
        d = abs(alive.index(a) - alive.index(b))
        d = min(d, len(alive) - d)
        pa, pb = self.players[a], self.players[b]
        if not any(s.ignores_horses(self, pa) for s in self.skills_of(pa)):
            d += sum(e.distance_in for _, e in self.equip_defs(pb))
        d += sum(e.distance_out for _, e in self.equip_defs(pa))
        d += sum(s.distance_in(self, pb) for s in self.skills_of(pb))
        d += sum(s.distance_out(self, pa) for s in self.skills_of(pa))
        return max(d, 1)

    def in_attack_range(self, a: int, b: int) -> bool:
        return a != b and self.distance(a, b) <= self.attack_range(self.players[a])

    def attack_range(self, p: Player) -> int:
        w = self.weapon_def(p)
        base = w.attack_range if w is not None and w.attack_range is not None else 1
        return base + sum(s.attack_range_bonus(self, p) for s in self.skills_of(p))

    def strike_limit(self, p: Player) -> int:
        if any(d.unlimited_strikes for _, d in self.equip_defs(p)):
            return sys.maxsize
        return 1 + sum(s.extra_strikes(self, p) for s in self.skills_of(p))

    def trick_reach(self, p: Player) -> int:
        """Distance limit for Snatch-like tricks."""
        if any(s.unlimited_trick_reach(self, p) for s in self.skills_of(p)):
            return sys.maxsize
        return 1

    def doubled(self, seat: int) -> bool:
        """Does `seat` demand double responses (2 Dodges per Strike, 2 Strikes per Duel round)?"""
        p = self.players[seat]
        return any(s.demands_double(self, p) for s in self.skills_of(p))

    # judgment areas (a card may sit there *as* a delayed trick)

    def judge_name(self, card: Card) -> str:
        return self.judge_as.get(card.id, card.name)

    def judge_def(self, card: Card) -> CardDef:
        return self.ruleset.card_defs[self.judge_name(card)]

    def judge_view(self, card: Card) -> dict[str, Any]:
        """How a judgment-area card shows: as the trick it acts as."""
        d = card.to_dict()
        if card.id in self.judge_as:
            d["name"], d["real"] = self.judge_as[card.id], card.name
        return d

    def has_in_judge(self, p: Player, name: str) -> bool:
        return any(self.judge_name(c) == name for c in p.judge)

    def place_delayed(self, card: Card, subcards: list[int], owner: int, reason: str = "place") -> Gen:
        """Put a delayed trick into `owner`'s judgment area (a converted one goes in as its
        physical card, remembered as the trick)."""
        if card.is_virtual:
            cid = subcards[0]  # (the first stays; any others spent on it are discarded)
            self.judge_as[cid] = card.name
        else:
            cid = card.id
        yield from self.move_cards([cid], Zone.JUDGE, owner, reason=reason)

    def hand_limit(self, p: Player) -> int:
        return max(p.hp, 0) + sum(s.hand_limit_bonus(self, p) for s in self.skills_of(p))

    def targetable(self, user: Player, seat: int, card_name: str) -> bool:
        t = self.players[seat]
        return all(s.can_be_targeted(self, t, card_name, user) for s in self.skills_of(t))

    def extra_targets(self, p: Player, card_name: str, whole_hand: bool) -> int:
        return sum(d.extra_targets(self, p, card_name, whole_hand) for _, d in self.equip_defs(p))

    def _target_spec(
        self, p: Player, d: CardDef, whole_hand: bool, free: bool = False
    ) -> tuple[int, int | None, tuple[int, ...]] | None:
        """(max targets, min targets or None, candidates) for using `d`, or None if impossible.
        `free`: a Strike used outside the per-turn limit (its limit is its only use rule)."""
        if not (free and d.name == "strike") and not d.can_use(self, p):
            return None
        if self.banned(p, d.name):
            return None
        if not d.target_count:
            return 0, None, ()
        cands = tuple(s for s in d.candidates(self, p) if self.targetable(p, s, d.name))
        if len(cands) < (d.target_count if d.min_targets is None else d.min_targets):
            return None
        extra = self.extra_targets(p, d.name, whole_hand)
        if extra:
            return min(d.target_count + extra, len(cands)), d.target_count, cands
        if d.min_targets is not None:
            return min(d.target_count, len(cands)), d.min_targets, cands
        return d.target_count, None, cands

    def play_options(self, p: Player, only: Callable[[Card], bool] | None = None, free: bool = False) -> dict[int, PlayOption]:
        """Hand cards `p` could use now (just those matching `only`; `free`: see _target_spec)."""
        opts: dict[int, PlayOption] = {}
        for c in p.hand:
            if only is not None and not only(c):
                continue
            spec = self._target_spec(p, self.card_def(c), whole_hand=len(p.hand) == 1, free=free)
            if spec is not None:
                # a Strike some targets' armor would stop outright: say so (the player is warned)
                futile = tuple(
                    (t, armor) for t in spec[2] if (armor := self.strike_blocked_by(t, p.seat, c)) is not None
                ) if c.name == "strike" else ()
                opts[c.id] = PlayOption(c.id, spec[0], spec[2], min_targets=spec[1], futile=futile)
        return opts

    def play_conversions(self, p: Player) -> list[ConvertOption]:
        out = []
        hand_ids = {c.id for c in p.hand}
        for v in self.conversions(p):
            if not v.in_play:
                continue
            for as_name in v.names():  # one option per card it can become right now
                cards = v.cards_as(self, p, as_name)
                if len(cards) < v.count:
                    continue
                whole_hand = v.count == len(hand_ids) and set(cards) == hand_ids
                spec = self._target_spec(p, self.ruleset.card_defs[as_name], whole_hand)
                if spec is not None:
                    out.append(ConvertOption(v.name, as_name, v.count, tuple(cards), spec[0], spec[2], spec[1]))
        return out

    def response_conversions(self, p: Player, card_name: str) -> list[ConvertOption]:
        out = []
        for v in self.conversions(p):
            if not v.in_response or card_name not in v.names():
                continue
            cards = v.cards_as(self, p, card_name)
            if len(cards) >= v.count:
                out.append(ConvertOption(v.name, card_name, v.count, tuple(cards)))
        return out

    def active_options(self, p: Player) -> list[SkillOption]:
        out = []
        for s in self.skills_of(p):
            if not isinstance(s, ActiveSkill) or not self.skill_ready(p, s) or not s.can_activate(self, p):
                continue
            cards = tuple(s.card_options(self, p)) if s.max_cards else ()
            cands = tuple(s.target_options(self, p)) if s.max_targets else ()
            if len(cards) < s.min_cards or len(cands) < s.min_targets:
                continue
            out.append(
                SkillOption(
                    s.name, s.min_cards, min(s.max_cards, len(cards)), cards,
                    s.min_targets, min(s.max_targets, len(cands)), cands,
                )
            )
        return out

    def find_skill(self, p: Player, name: str) -> SkillBase | None:
        return next((s for s in self.skills_of(p) if s.name == name), None)

    def check_skill_use(self, p: Player, name: str, cards: list[int], targets: list[int]) -> str | None:
        """Skill-specific rules beyond what the request itself validates (bots use this too)."""
        s = self.find_skill(p, name)
        if isinstance(s, ViewAs):
            return s.check(self, p, cards)
        if isinstance(s, ActiveSkill):
            return s.check(self, p, cards, targets)
        return None

    def physical_cards(self, card: Card | None) -> list[int]:
        """The physical card ids behind `card` (itself, or a virtual card's subcards)."""
        if card is None:
            return []
        return list(self._virtual_subcards.get(card.id, [])) if card.is_virtual else [card.id]

    def make_virtual(self, name: str, subcard_ids: list[int], nature: str = "normal") -> Card:
        """A virtual card named `name` (dealing `nature` damage) built from the given physical cards."""
        subs = [self.cards[i] for i in subcard_ids]
        suits = {c.suit for c in subs}
        colors = {"red" if c.is_red else "black" for c in subs}
        ranks = {c.rank for c in subs}
        self._virtual_seq -= 1
        self._virtual_subcards[self._virtual_seq] = list(subcard_ids)
        return Card(
            id=self._virtual_seq,
            name=name,
            suit=suits.pop() if len(suits) == 1 else Suit.NONE,
            rank=ranks.pop() if len(ranks) == 1 else 0,
            virtual_color=colors.pop() if len(colors) == 1 else "none",
            nature=nature,
        )

    # ------------------------------------------------------------------ log

    def _log(
        self, type_: str, private: tuple[Iterable[int], dict[str, Any]] | None = None, **data: Any
    ) -> None:
        """Public event; `private=(seats, extra)` adds details only those seats may see."""
        entry: dict[str, Any] = {"type": type_, **data}
        if private is not None:
            entry["private"] = {"seats": sorted(set(private[0])), "data": private[1]}
        self.log.append(entry)

    # ------------------------------------------------------------------ zones

    def _zone_list(self, zone: Zone, owner: int | None) -> list[Card]:
        match zone:
            case Zone.DRAW_PILE:
                return self.draw_pile
            case Zone.DISCARD_PILE:
                return self.discard_pile
            case Zone.PROCESSING:
                return self.processing
            case Zone.HAND:
                return self.players[owner].hand  # type: ignore[index]
            case Zone.EQUIP:
                return self.players[owner].equips  # type: ignore[index]
            case Zone.JUDGE:
                return self.players[owner].judge  # type: ignore[index]
        raise ValueError(zone)

    def _raw_move(self, card_id: int, to: Zone, owner: int | None = None) -> None:
        if to in OWNED_ZONES and owner is None:
            raise ValueError(f"{to} needs an owner")
        card = self.cards[card_id]
        frm, frm_owner = self.location[card_id]
        self._zone_list(frm, frm_owner).remove(card)
        self._zone_list(to, owner).append(card)
        self.location[card_id] = (to, owner if to in OWNED_ZONES else None)
        if to != Zone.DRAW_PILE:
            self.held.discard(card_id)
        if frm == Zone.JUDGE and to != Zone.JUDGE:
            self.judge_as.pop(card_id, None)  # out of the judgment area: an ordinary card again
        if frm == Zone.EQUIP and (to, owner) != (frm, frm_owner):
            self.equip_as.pop(card_id, None)  # out of the equipment area: likewise
            self.equip_via.pop(card_id, None)

    def move_cards(self, card_ids: Iterable[int], to: Zone, owner: int | None = None, reason: str = "") -> Gen:
        ids = list(card_ids)
        if not ids:
            return
        sources = [self.location[cid] for cid in ids]
        # what each equipped card was *as* equipment (a card worn as another piece of armor
        # leaves as that armor: its leaving effect is that armor's, not its own card's)
        worn = [self.equip_name(self.cards[cid]) for cid in ids]
        for cid in ids:
            self._raw_move(cid, to, owner)
        yield from self.trigger(Event.CARDS_MOVED, CardsMoved(ids, to, owner, reason, sources))
        for cid, (zone, seat), name in zip(ids, sources, worn):
            if zone == Zone.EQUIP and (to, owner) != (zone, seat):
                d = self.ruleset.card_defs[name]
                if isinstance(d, EquipDef):
                    yield from d.on_unequip(self, self.players[seat], cid)  # type: ignore[index]

    def recast(self, seat: int, card_id: int) -> Gen:
        """Recast a card: put it in the discard pile and draw 1 (it isn't *used*)."""
        self._log("recast", seat=seat, card=self.cards[card_id].to_dict())
        yield from self.move_cards([card_id], Zone.DISCARD_PILE, reason="recast")
        yield from self.draw(seat, 1, reason="recast")

    def _take_from_pile(self, n: int) -> list[int]:
        if len(self.draw_pile) - len(self.held) < n:
            remaining = list(self.draw_pile)
            refill = list(self.discard_pile)
            self.rng.shuffle(refill)
            for c in refill:
                self._raw_move(c.id, Zone.DRAW_PILE)
            self.draw_pile[:] = refill + remaining  # old cards stay on top
            self._log("reshuffle", draw_pile=len(self.draw_pile))
        top = [c.id for c in reversed(self.draw_pile) if c.id not in self.held]
        if len(top) < n:
            raise GameOver(GameResult("draw", []))
        return top[:n]

    def draw(self, seat: int, n: int, reason: str = "draw") -> Gen:
        ids = self._take_from_pile(n)
        self._log(
            "draw",
            seat=seat,
            count=n,
            reason=reason,
            private=([seat], {"cards": [self.cards[i].to_dict() for i in ids]}),
        )
        yield from self.move_cards(ids, Zone.HAND, seat, reason)

    def discard(self, seat: int, card_ids: list[int], reason: str = "discard") -> Gen:
        self._log("discard", seat=seat, cards=[self.cards[i].to_dict() for i in card_ids], reason=reason)
        yield from self.move_cards(card_ids, Zone.DISCARD_PILE, reason=reason)

    def _flush_processing(self, *cards: Card) -> Gen:
        ids = [c.id for c in cards if self.location[c.id][0] == Zone.PROCESSING]
        yield from self.move_cards(ids, Zone.DISCARD_PILE, reason="settle")

    # ------------------------------------------------------------------ plumbing

    def ask(self, req: Request, check: Callable[[Any], str | None] | None = None) -> Gen:
        """Yield `req` until a valid answer comes back. `check` adds game-aware validation
        on top of the request's own."""
        while True:
            answer = yield req
            if answer is REFRESH and isinstance(req, PlayRequest):
                return answer  # phase_play builds a fresh request
            err = req.validate(answer)
            if err is None and check is not None:
                err = check(answer)
            if err is None:
                req.error = None
                return answer
            req.error = err

    def hold(self) -> Gen:
        """If a big moment was logged since the last hold, wait for the table to show it (a
        Beat; live rooms only). Skills call this to keep what follows a moment from showing
        while it plays (Long March: the map first, then what the milestone does)."""
        if self.beat_on is not None and len(self.log) > self.beat_mark:
            new = self.log[self.beat_mark :]
            self.beat_mark = len(self.log)
            if any(self.beat_on(e) for e in new):
                yield Beat()

    def trigger(self, event: Event, data: Any = None) -> Gen:
        """Fire `event` for every living player's skills (hero skills, then equipment),
        in seat order from the current player."""
        # Nearly everything that happens passes through here, so this is where the game holds
        # for a big moment just logged (a judgment's result, a death, an emblem, a reveal):
        # whatever this event sets off waits until the table has shown it.
        yield from self.hold()
        for seat in self.seats_from(self.current):
            p = self.players[seat]
            # (the one exception for the dead: their own skills that go off as they die)
            last_words = event == Event.DEATH and data[0] == seat
            if not p.alive and not last_words:
                continue
            for skill in self.skills_of(p):
                if not isinstance(skill, Skill) or event not in skill.events:
                    continue
                if skill.awakening and p.marks.get(skill.name):
                    continue
                if (not p.alive and not last_words) or not skill.can_trigger(self, p, event, data):
                    continue
                if skill.awakening or skill.locked:
                    self._log("skill", seat=seat, skill=skill.name)
                if skill.awakening:
                    self.note_skill_used(p, skill)
                yield from skill.on_trigger(self, p, event, data)

    # ------------------------------------------------------------------ actions

    def use_card(
        self,
        seat: int,
        card: int | Card,
        targets: list[int],
        subcards: list[int] | None = None,
        data: dict[str, Any] | None = None,
    ) -> Gen:
        """Use a card (a physical card id, or a virtual Card plus the `subcards` spent on it)."""
        if isinstance(card, int):
            card = self.cards[card]
        if subcards is None:
            subcards = [] if card.is_virtual else [card.id]
        d = self.card_def(card)
        if d.target_count == 0:
            targets = d.auto_targets(self, self.players[seat])
        use = CardUse(card=card, source=seat, targets=list(targets), subcards=list(subcards), data=dict(data or {}))
        usage = self.players[seat].turn_usage
        usage["_cards_used"] = usage.get("_cards_used", 0) + 1
        if card.name == "strike":
            usage["_strikes"] = usage.get("_strikes", 0) + 1  # used or played, this turn
        extra: dict[str, Any] = {"subcards": [self.cards[i].to_dict() for i in subcards]} if card.is_virtual else {}
        if card.id in self._virtual_via:
            extra["via"] = self._virtual_via[card.id]
        self._log("use", seat=seat, card=card.to_dict(), targets=list(targets), **extra)
        yield from self.move_cards(subcards, Zone.PROCESSING, reason="use")
        yield from self.trigger(Event.CARD_USED, use)
        if use.data.get("void"):  # a skill took its effect away: it just goes to the discard pile
            self._log("voided", seat=seat, card=card.to_dict(), reason=use.data["void"])
        else:
            yield from d.on_use(self, use)
        yield from self._flush_processing(*(self.cards[i] for i in subcards))
        yield from self.trigger(Event.CARD_FINISHED, use)
        return use

    def become_target(self, use: CardUse, target: int) -> Gen:
        """`target` is about to be confirmed as a target of `use`; a skill may hand it on to
        someone else. Returns the seat that ends up as the target."""
        yield from self.trigger(Event.BECOME_TARGET, (use, target))
        new = use.data.pop("redirect", None)
        if new is None or new == target:
            return target
        self._log("redirect", seat=target, target=new, source=use.source, card=use.card.to_dict())
        use.targets = [new if t == target else t for t in use.targets]
        return new

    def use_strike(self, seat: int, target: int, reason: str, context: dict[str, Any] | None = None) -> Gen:
        """Ask `seat` to use a Strike on `target` outside their play phase (doesn't count
        towards the per-turn limit). Returns the CardUse, or None if they decline."""
        picked = yield from self._ask_card(seat, "strike", reason, about=target, context=context)
        if picked is None:
            return None
        card, subs = picked
        return (yield from self.use_card(seat, card, [target], subcards=subs, data={"free": True}))

    def nullified(self, card: Card, source: int | None, target: int) -> Gen:
        """Nullify window for `card`'s effect on `target`. Returns True if cancelled.

        Everyone (in seat order from the current player) may nullify; a nullify
        can itself be nullified, so each one played flips the outcome and opens
        a fresh window.
        """
        cancelled = False
        chain = 0
        while True:
            context = {
                "card": card.to_dict(),
                "source": source,
                "target": target,
                "cancelled": cancelled,
                "chain": chain,
            }
            played_by = None
            for seat in self.seats_from(self.current):
                c = yield from self.respond(seat, "nullify", reason="nullify", about=target, context=context)
                if c is not None:
                    played_by = seat
                    break
            if played_by is None:
                return cancelled
            cancelled = not cancelled
            chain += 1
            self._log("nullify", seat=played_by, card=card.to_dict(), target=target, cancelled=cancelled)

    def judge(self, seat: int, reason: str, hits: Callable[[Card], bool]) -> Gen:
        """Flip the top card of the deck; skills may replace it before the result."""
        (cid,) = self._take_from_pile(1)
        j = Judgment(seat=seat, reason=reason, card=self.cards[cid], hits=hits)
        yield from self.move_cards([cid], Zone.PROCESSING, reason="judge")
        self._log("judge", seat=seat, reason=reason, card=j.card.to_dict())
        yield from self.trigger(Event.JUDGE_CARD, j)
        j.hit = hits(j.card)
        self._log("judge_result", seat=seat, reason=reason, card=j.card.to_dict(), hit=j.hit)
        yield from self.trigger(Event.JUDGE_RESULT, j)
        yield from self._flush_processing(j.card)
        return j

    def choose_card_from(
        self,
        chooser: int,
        target: int,
        reason: str,
        include_judge: bool = True,
        optional: bool = False,
        include_equips: bool = True,
    ) -> Gen:
        """`chooser` picks one of `target`'s cards (hand cards face down). Returns card id or None."""
        t = self.players[target]
        visible = [c.id for c in [*(t.equips if include_equips else []), *(t.judge if include_judge else [])]]
        if not visible and not t.hand:
            return None
        ans = yield from self.ask(
            ChooseCardRequest(
                seat=chooser,
                reason=reason,
                about=target,
                options=visible,
                hidden_count=len(t.hand),
                optional=optional,
            )
        )
        if ans == HAND:
            return self.rng.choice(t.hand).id
        return ans

    def _ask_card(
        self,
        seat: int,
        card_name: str,
        reason: str,
        about: int | None = None,
        context: dict[str, Any] | None = None,
    ) -> Gen:
        """Ask `seat` for a `card_name` (real or converted) without moving anything.

        Returns (Card, subcard ids) or None. Players with no possible card are skipped
        without asking, except when they're under attack (a Strike to Dodge, a Duel...): they
        still get the question, to answer with "take the damage" (which also keeps their hand
        a secret: an instant skip would show they had nothing).
        """
        p = self.players[seat]
        if not p.alive:
            return None
        # Saving someone who is dying (yourself or anyone else), a Wine works just like a Peach.
        fits = {card_name, "wine"} if card_name == "peach" and reason == "save" else {card_name}
        options = [c.id for c in p.hand if c.name in fits and not self.banned(p, c.name)]
        convs = [] if self.banned(p, card_name) else self.response_conversions(p, card_name)
        if not options and not convs and (card_name, reason) not in UNDER_ATTACK:
            return None
        answer = yield from self.ask(
            RespondRequest(
                seat=seat,
                card_name=card_name,
                reason=reason,
                about=about,
                options=options,
                conversions=convs,
                context=context or {},
            ),
            check=lambda a: self.check_skill_use(p, a.skill, list(a.cards), []) if isinstance(a, Convert) else None,
        )
        if answer is None:
            return None
        if isinstance(answer, Convert):
            subs = list(answer.cards)
            skill = self.find_skill(p, answer.skill)
            self.note_skill_used(p, skill)  # type: ignore[arg-type]
            card = self.make_virtual(card_name, subs, getattr(skill, "as_nature", "normal"))
            self._virtual_via[card.id] = answer.skill
            return card, subs
        return self.cards[answer], [answer]

    def respond(
        self,
        seat: int,
        card_name: str,
        reason: str,
        about: int | None = None,
        context: dict[str, Any] | None = None,
        use: CardUse | None = None,
    ) -> Gen:
        """Ask `seat` to play a `card_name` (e.g. Dodge against `use`). Returns the Card or None.

        Equipment that can stand in for the card (armor providing a Dodge) is
        offered first; then a real or converted card is asked for. A skill may demand several
        copies for the one response (a Tariff: 2); then all must be played, or it fails.
        """
        p = self.players[seat]
        if not p.alive:
            return None
        need = max((s.copies_needed(self, p, card_name) for s in self.skills_of(p)), default=1)
        if need <= 1:
            return (yield from self._respond_once(seat, card_name, reason, about, context, use))
        # (if they could have answered with one, the extra cost has done its job by now, paid or not)
        could = self._could_respond(p, card_name, reason, about, use)
        card = None
        for got in range(need):
            ctx = {**(context or {}), "need": need, "got": got, "copies": True}
            card = yield from self._respond_once(seat, card_name, reason, about, ctx, use)
            if got == 0 and (card is not None or could):
                for s in self.skills_of(p):
                    s.copies_paid(self, p, card_name)
            if card is None:
                return None
        return card

    def _could_respond(self, p: Player, card_name: str, reason: str, about: int | None, use: CardUse | None) -> bool:
        """Has `p` anything that could answer with one `card_name` (a card, a conversion, gear)?"""
        if self.banned(p, card_name):
            return False
        if any(c.name == card_name for c in p.hand) or self.response_conversions(p, card_name):
            return True
        if any(card_name in eq.assists and (eq.slot != EquipSlot.ARMOR or self.armor_active(p.seat, use))
               for _, eq in self.equip_defs(p)):
            return True
        return any(card_name in s.assists for s in self.skills_of(p))

    def _respond_once(
        self,
        seat: int,
        card_name: str,
        reason: str,
        about: int | None,
        context: dict[str, Any] | None,
        use: CardUse | None,
    ) -> Gen:
        p = self.players[seat]
        if not p.alive:
            return None
        helpers: list[Any] = [
            eq for _, eq in self.equip_defs(p)
            if card_name in eq.assists and (eq.slot != EquipSlot.ARMOR or self.armor_active(seat, use))
        ]
        helpers += [s for s in self.skills_of(p) if card_name in s.assists]
        if self.banned(p, card_name):
            helpers = []  # (not even gear may provide it)
        for h in helpers:
            got = yield from h.assist(self, p, card_name, reason, about)
            if got is not None:
                self._log("respond", seat=seat, card=got.to_dict(), reason=reason, via=h.name)
                yield from self.trigger(Event.CARD_RESPONDED, (seat, got))
                return got
        picked = yield from self._ask_card(seat, card_name, reason, about, context)
        if picked is None:
            return None
        card, subs = picked
        if card.name == "strike":
            p.turn_usage["_strikes"] = p.turn_usage.get("_strikes", 0) + 1
        extra: dict[str, Any] = {"subcards": [self.cards[i].to_dict() for i in subs]} if card.is_virtual else {}
        if card.id in self._virtual_via:
            extra["via"] = self._virtual_via[card.id]
        self._log("respond", seat=seat, card=card.to_dict(), reason=reason, **extra)
        yield from self.move_cards(subs, Zone.PROCESSING, reason="respond")
        yield from self.trigger(Event.CARD_RESPONDED, (seat, card))
        yield from self._flush_processing(*(self.cards[i] for i in subs))
        return card

    def damage(
        self,
        source: int | None,
        target: int,
        amount: int,
        card: Card | None = None,
        nature: str = "normal",
        chained: bool = False,
    ) -> Gen:
        t = self.players[target]
        if not t.alive:
            return
        dmg = Damage(source=source, target=target, amount=amount, card=card, nature=nature, chained=chained)
        yield from self.trigger(Event.DAMAGE_CAUSED, dmg)
        if dmg.prevented or dmg.amount <= 0:
            return
        yield from self.trigger(Event.DAMAGE_INFLICTED, dmg)
        if dmg.prevented or dmg.amount <= 0:
            return
        t.hp -= dmg.amount
        t.turn_usage["_damage_taken"] = t.turn_usage.get("_damage_taken", 0) + dmg.amount
        extra: dict[str, Any] = {"chained": True} if chained else {}
        if dmg.card is not None:  # what hit them (clients: e.g. a launched Strike's missile)
            extra["card"] = dmg.card.to_dict()
        self._log("damage", source=source, target=target, amount=dmg.amount, nature=nature, hp=t.hp, **extra)
        # Fire/thunder damage to a chained player breaks their chain and, once it has played
        # out, reaches every other chained player (same source, nature and amount).
        spread = nature != "normal" and t.chained
        if spread:
            t.chained = False
            self._log("chain", seat=target, chained=False)
        yield from self.trigger(Event.HP_LOST, (target, dmg.amount))
        if t.hp <= 0:
            yield from self.dying(target, dmg)
        if t.alive:
            yield from self.trigger(Event.DAMAGED, dmg)
        if spread and not chained:
            for s in self.seats_from(self.current):
                p = self.players[s]
                if s != target and p.alive and p.chained:
                    yield from self.damage(source, s, dmg.amount, card=card, nature=nature, chained=True)

    def lose_hp(self, seat: int, amount: int, reason: str = "") -> Gen:
        """Lose HP directly: not damage, so nothing that reacts to damage fires."""
        p = self.players[seat]
        if not p.alive or amount <= 0:
            return
        p.hp -= amount
        self._log("lose_hp", seat=seat, amount=amount, hp=p.hp, reason=reason)
        yield from self.trigger(Event.HP_LOST, (seat, amount))
        if p.hp <= 0:
            yield from self.dying(seat, None)

    def recover(self, seat: int, amount: int, source: int | None = None) -> Gen:
        p = self.players[seat]
        healed = min(amount, p.max_hp - p.hp)
        if not p.alive or healed <= 0:
            return
        p.hp += healed
        self._log("recover", seat=seat, amount=healed, hp=p.hp, source=source)
        yield from self.trigger(Event.RECOVERED, (seat, healed))

    def dying(self, seat: int, cause: Damage | None) -> Gen:
        p = self.players[seat]
        self._log("dying", seat=seat, hp=p.hp)
        outer, self.dying_cause = self.dying_cause, cause
        try:
            yield from self.trigger(Event.DYING, seat)
        finally:
            self.dying_cause = outer
        for helper in self.seats_from(self.current):
            if p.hp > 0:
                break
            if not self.players[helper].alive:
                continue
            while p.hp <= 0:
                peach = yield from self.respond(helper, "peach", reason="save", about=seat)
                if peach is None:
                    break
                bonus = sum(s.save_bonus(self, p, helper) for s in self.skills_of(p))
                yield from self.recover(seat, 1 + bonus, source=helper)
        if p.hp <= 0 and p.alive:
            yield from self.trigger(Event.UNSAVED, seat)  # nobody saved them: a last resort
        if p.hp <= 0:
            yield from self.die(seat, cause)

    def die(self, seat: int, cause: Damage | None) -> Gen:
        p = self.players[seat]
        p.alive = False
        killer = cause.source if cause else None
        self._log("death", seat=seat, role=str(p.role), killer=killer)
        yield from self.trigger(Event.DEATH, (seat, cause))
        leftovers = [c.id for c in p.all_cards()]
        if leftovers:
            yield from self.discard(seat, leftovers, reason="death")
        self.check_game_over()
        if seat == self.current:
            self.turn_over = True

        if killer is None or killer == seat or not self.players[killer].alive:
            return
        if p.role == Role.REBEL:
            yield from self.draw(killer, REBEL_KILL_REWARD, reason="kill_reward")
        elif p.role == Role.LOYALIST and killer == self.lord_seat:
            lord = self.players[killer]
            lost = [c.id for c in [*lord.hand, *lord.equips]]
            if lost:
                yield from self.discard(killer, lost, reason="kill_penalty")

    def check_game_over(self) -> None:
        alive = self.alive_players()
        if not self.players[self.lord_seat].alive:
            if len(alive) == 1 and alive[0].role == Role.SPY:
                raise GameOver(GameResult("spy", [alive[0].seat]))
            raise GameOver(GameResult("rebel", [p.seat for p in self.players if p.role == Role.REBEL]))
        if not any(p.role in (Role.REBEL, Role.SPY) for p in alive):
            raise GameOver(
                GameResult("lord", [p.seat for p in self.players if p.role in (Role.LORD, Role.LOYALIST)])
            )

    # ------------------------------------------------------------------ flow

    def run(self) -> Gen:
        """Play a whole game. Returns the GameResult (as the generator's return value)."""
        try:
            if self.draft:
                yield from self.choose_heroes()
            self._log(
                "game_start",
                players=len(self.players),
                lord=self.lord_seat,
                lord_hp=self.players[self.lord_seat].max_hp,
                heroes=[p.hero for p in self.players],
            )
            for seat in self.seats_from(self.lord_seat):
                yield from self.draw(seat, STARTING_HAND, reason="deal")
            while True:
                seat = self.current
                yield from self.take_turn(seat)
                after, self.pass_to = self.pass_to, None
                if after is None:
                    self.current = self.next_alive(seat)
                else:  # (if they've died since, the turn goes on round from their place)
                    self.current = after if self.players[after].alive else self.next_alive(after)
        except GameOver as over:
            self.result = over.result
            self.phase = None
            self._log(
                "game_over",
                side=over.result.side,
                winners=over.result.winners,
                roles=[str(p.role) for p in self.players],
            )
            return over.result

    def take_turn(self, seat: int) -> Gen:
        p = self.players[seat]
        self.current = seat
        self.turn_number += 1
        self.turn_over = False
        self._passed_at: int | None = None
        p.strikes_used = 0
        for q in self.players:
            q.turn_usage.clear()  # "once per turn" means per anyone's turn
        self._log("turn_start", seat=seat, turn=self.turn_number)
        yield from self.trigger(Event.TURN_START, p)
        self._phases = list(Phase)
        while self._phases:
            phase = self._phases.pop(0)
            if not p.alive or self.turn_over:
                break
            if phase in p.skip_phases:
                p.skip_phases.discard(phase)
                self._log("phase_skipped", seat=seat, phase=str(phase))
                continue
            self.phase = phase
            self._log("phase", seat=seat, phase=str(phase))
            yield from self.trigger(Event.PHASE_START, phase)
            if phase in p.skip_phases:  # a skill skipped it just as it began (Sleepy Joe)
                p.skip_phases.discard(phase)
                self._log("phase_skipped", seat=seat, phase=str(phase))
            elif p.alive and not self.turn_over:
                yield from getattr(self, f"phase_{phase.value}")(p)
            yield from self.trigger(Event.PHASE_END, phase)
        self.phase = None
        if p.alive:
            yield from self.trigger(Event.TURN_END, p)

    def add_phase(self, phase: Phase) -> None:
        """Give the current player an extra `phase`, straight after the one in progress."""
        self._phases.insert(0, phase)
        self._log("extra_phase", seat=self.current, phase=str(phase))

    def phase_start(self, p: Player) -> Gen:
        yield from ()

    def phase_judge(self, p: Player) -> Gen:
        """Resolve delayed tricks, last placed first. Each def implements `resolve_delayed`."""
        for card in list(reversed(p.judge)):
            if not p.alive or self.turn_over:
                return
            if card in p.judge:
                yield from self.judge_def(card).resolve_delayed(self, p, card)  # type: ignore[attr-defined]

    def phase_draw(self, p: Player) -> Gen:
        data = DrawCount(p.seat, DRAW_PER_TURN)
        yield from self.trigger(Event.DRAW_PHASE, data)
        if data.count > 0:
            yield from self.draw(p.seat, data.count)

    def phase_play(self, p: Player) -> Gen:
        while p.alive and not self.turn_over:
            req = PlayRequest(
                seat=p.seat,
                options=self.play_options(p),
                conversions=self.play_conversions(p),
                skills=self.active_options(p),
            )
            answer = yield from self.ask(
                req,
                check=lambda a: (
                    self.check_skill_use(p, a.skill, list(a.cards), list(a.targets))
                    if a is not None and a.skill is not None
                    else None
                ),
            )
            if answer is None:
                self._passed_at = len(self.log)  # (for "back to play" from the discard phase)
                return
            if answer is REFRESH:
                continue
            cards, targets = list(answer.cards), list(answer.targets)
            if answer.skill is None:
                cid: int = answer.card_id  # type: ignore[assignment]
                if self.card_def(self.cards[cid]).recastable and not targets:
                    yield from self.recast(p.seat, cid)
                else:
                    yield from self.use_card(p.seat, cid, targets)
                continue
            skill = self.find_skill(p, answer.skill)
            self.note_skill_used(p, skill)  # type: ignore[arg-type]
            conv = req.conversion(answer.skill, answer.as_name)
            if conv is not None:
                card = self.make_virtual(conv.as_name, cards, getattr(skill, "as_nature", "normal"))
                self._virtual_via[card.id] = answer.skill
                yield from self.use_card(p.seat, card, targets, subcards=cards, data={"skill": answer.skill})
            else:
                self._log(
                    "skill", seat=p.seat, skill=answer.skill, targets=targets,
                    cards=len(cards),
                )
                yield from skill.activate(self, p, cards, targets)  # type: ignore[union-attr]

    def phase_discard(self, p: Player) -> Gen:
        while p.alive and not self.turn_over:
            excess = len(p.hand) - self.hand_limit(p)
            if excess <= 0:
                return
            # Ended the play phase by mistake? If nothing has happened since (only the phase
            # changing: no skill went off, nothing moved), they may go back to it.
            passed = getattr(self, "_passed_at", None)
            undo = passed is not None and all(e.get("type") == "phase" for e in self.log[passed:])
            ids = yield from self.ask(
                DiscardRequest(seat=p.seat, count=excess, options=[c.id for c in p.hand], can_undo=undo)
            )
            if ids == "back" and undo:
                self._passed_at = None
                self.phase = Phase.PLAY
                self._log("phase", seat=p.seat, phase=str(Phase.PLAY), back=True)
                yield from self.phase_play(p)
                if not p.alive or self.turn_over:
                    return
                self.phase = Phase.DISCARD
                self._log("phase", seat=p.seat, phase=str(Phase.DISCARD))
                continue
            yield from self.discard(p.seat, list(ids), reason="discard_phase")
            return

    def phase_end(self, p: Player) -> Gen:
        yield from ()
