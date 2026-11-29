"""The AI founders: Sam Altman, Dario, Jensen Huang, Lisa Su."""
from engine import Event, Phase, Play, Suit
from engine.driver import drive

from .helpers import assert_cards_conserved, equip, give, give_where, pass_all, stack_top
from .test_heroes import drawn, hand_ids, heroes, script, skill_names
from .test_modern_heroes import active


def end_phase(g):
    return g.trigger(Event.PHASE_START, Phase.END)


# ================================================================= Sam Altman


def test_burn_rate_loses_hp_then_draws_more_the_lower_he_is():
    g = heroes("sam_altman", None, None, None)
    me = g.players[0]
    drive(g.phase_play(me), script(Play(skill="burn_rate")))
    assert me.hp == 3 and len(me.hand) == 2
    assert "burn_rate" not in active(g, 0)  # once per turn
    me.turn_usage.clear()
    me.hp = 2
    drive(g.phase_play(me), script(Play(skill="burn_rate")))
    assert me.hp == 1 and len(me.hand) == 2 + 4  # 1 + 3 missing
    assert_cards_conserved(g)


def test_funding_round_trades_a_card_for_healing_and_a_draw():
    g = heroes("sam_altman", None, None, None)
    g.players[0].hp = 2
    (c,) = give(g, 2, "dodge")
    drive(end_phase(g), script(choose_player=2, choose_card=c))
    assert g.players[0].hp == 3 and hand_ids(g, 0) == [c]
    assert len(g.players[2].hand) == 1 and drawn(g, "funding_round") == 1
    assert_cards_conserved(g)


def test_funding_round_can_be_refused_and_needs_low_hp():
    g = heroes("sam_altman", None, None, None)
    (c,) = give(g, 2, "dodge")
    asked = []
    drive(end_phase(g), script(choose_player=lambda r: asked.append(r) or 2))
    assert asked == []  # 4 HP: nobody to ask yet
    g.players[0].hp = 1
    drive(end_phase(g), script(choose_player=2, choose_card=lambda r: None))
    assert g.players[0].hp == 1 and hand_ids(g, 2) == [c]


# ================================================================= Dario


def test_alignment_changes_the_judgment_suit():
    g = heroes("dario", None, None, None)
    heart = give_where(g, 0, lambda c: c.suit == Suit.HEART)
    top = stack_top(g, lambda c: c.suit == Suit.SPADE)
    asked = []

    def choose(req):
        asked.append(req)
        return heart

    out = []

    def run():
        out.append((yield from g.judge(1, "indulgence", lambda c: c.suit != Suit.HEART)))

    drive(run(), script(choose_card=choose))
    (j,) = out
    assert asked[0].context["would_hit"] and "heart" not in asked[0].context["hit_suits"]
    assert j.card.suit == Suit.HEART and j.card.id == top and not j.hit
    assert g.cards[top].suit == Suit.SPADE  # the card itself is unchanged afterwards
    assert g.cards[heart] in g.discard_pile and g.cards[top] in g.discard_pile
    assert_cards_conserved(g)


def test_alignment_is_once_per_turn_and_optional():
    g = heroes("dario", None, None, None)
    give_where(g, 0, lambda c: c.suit == Suit.HEART)
    stack_top(g, lambda c: c.suit == Suit.SPADE)
    drive(g.judge(1, "indulgence", lambda c: True), pass_all)
    assert len(g.players[0].hand) == 1 and "alignment" not in g.players[0].turn_usage


def test_guardrails_discards_two_to_reduce_anothers_damage_once_per_turn():
    g = heroes("dario", None, None, None)
    ids = give(g, 0, "dodge", "dodge", "strike", "strike")
    drive(g.damage(2, 1, 2), script(confirm=True, discard=ids[:2]))
    assert g.players[1].hp == 3 and hand_ids(g, 0) == ids[2:]
    drive(g.damage(2, 1, 1), script(confirm=True, discard=ids[2:]))
    assert g.players[1].hp == 2  # already used this turn
    assert_cards_conserved(g)


def test_guardrails_never_protects_dario():
    g = heroes("dario", None, None, None)
    give(g, 0, "dodge", "dodge")
    drive(g.damage(2, 0, 1), script(confirm=True))
    assert g.players[0].hp == 2 and len(g.players[0].hand) == 2


# ================================================================= Jensen Huang


def test_keynote_equips_anyone_and_draws():
    g = heroes("jensen_huang", None, None, None)
    old = equip(g, 1, "crossbow")
    (new,) = give(g, 0, "stone_axe")
    drive(g.phase_play(g.players[0]), script(Play(skill="keynote", cards=(new,), targets=(1,))))
    assert [c.id for c in g.players[1].equips] == [new] and g.cards[old] in g.discard_pile
    assert drawn(g, "keynote") == 1 and drawn(g, "shovel_seller") == 1
    assert "keynote" not in active(g, 0)
    assert_cards_conserved(g)


def test_shovel_seller_ignores_his_own_equipment():
    g = heroes("jensen_huang", None, None, None)
    (mine,) = give(g, 0, "crossbow")
    drive(g.use_card(0, mine, []), pass_all)
    assert g.players[0].hand == []
    (theirs,) = give(g, 2, "plus_horse")
    drive(g.use_card(2, theirs, []), pass_all)
    assert len(g.players[0].hand) == 1


# ================================================================= Lisa Su


def _duel_cards(g):
    high = give_where(g, 0, lambda c: c.rank == 13)
    low = give_where(g, 1, lambda c: c.rank == 2)
    spare = give_where(g, 1, lambda c: c.rank == 5)
    return high, low, spare


def test_benchmark_winner_takes_a_card():
    g = heroes("lisa_su", None, None, None)
    high, low, spare = _duel_cards(g)
    drive(
        g.phase_play(g.players[0]),
        script(
            Play(skill="benchmark", targets=(1,)),
            discard=lambda r: [high] if r.seat == 0 else [low],
            choose_card="hand",
        ),
    )
    assert hand_ids(g, 0) == [spare] and g.players[1].hand == []
    assert g.cards[high] in g.discard_pile and g.cards[low] in g.discard_pile
    assert "benchmark" not in active(g, 0)
    assert_cards_conserved(g)


def test_benchmark_loser_or_tie_gives_them_a_draw():
    g = heroes("lisa_su", None, None, None)
    mine = give_where(g, 0, lambda c: c.rank == 7)
    theirs = give_where(g, 1, lambda c: c.rank == 7)
    drive(
        g.phase_play(g.players[0]),
        script(Play(skill="benchmark", targets=(1,)), discard=lambda r: [mine] if r.seat == 0 else [theirs]),
    )
    assert drawn(g, "benchmark") == 1 and len(g.players[1].hand) == 1 and g.players[0].hand == []
    assert_cards_conserved(g)


def test_turnaround_awakens_once_and_grants_an_extra_draw():
    g = heroes("lisa_su", None, None, None)
    me = g.players[0]
    me.hp = 2
    drive(g.trigger(Event.PHASE_START, Phase.START), pass_all)
    assert (me.max_hp, me.hp) == (3, 3) and drawn(g, "turnaround") == 2
    assert "on_top" in skill_names(g, 0)
    me.hp = 1
    drive(g.trigger(Event.PHASE_START, Phase.START), pass_all)
    assert (me.max_hp, me.hp) == (3, 1)  # once per game
    before = len(me.hand)
    drive(g.phase_draw(me), pass_all)
    assert len(me.hand) == before + 3


def test_turnaround_waits_until_she_is_lowest():
    g = heroes("lisa_su", None, None, None)
    g.players[0].hp = 2
    g.players[1].hp = 1
    drive(g.trigger(Event.PHASE_START, Phase.START), pass_all)
    assert g.players[0].max_hp == 4 and "on_top" not in skill_names(g, 0)
