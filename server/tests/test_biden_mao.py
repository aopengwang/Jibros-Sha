"""Biden (Blue) and Mao (Red), and the table order Mao's Long March moves him round."""
from content.heroes import LongMarch
from bots import SmartBot
from content.standard import new_game
from engine import ConfirmRequest, Event, Phase, Play, PlayRequest, Suit, Zone
from engine.driver import drive, play_game
from engine.view import view_for

from .helpers import L, R, S, Y, assert_cards_conserved, equip, give, pass_all, stack_top
from .test_heroes import drawn, heroes, script


def _yes(req):
    return True if isinstance(req, ConfirmRequest) else req.default()


# ================================================================= Biden


def _dementia(g, seat, paid, answer):
    p = g.players[seat]
    skill = g.find_skill(p, "dementia")
    drive(skill.activate(g, p, [paid], []), answer)


def test_dementia_discards_a_card_and_uses_the_top_of_the_deck_on_the_spot():
    g = heroes("biden", None, None, None)
    (paid,) = give(g, 0, "peach")
    top = stack_top(g, lambda c: c.name == "strike")
    asked = []

    def answer(req):
        if isinstance(req, PlayRequest):
            asked.append((req.reason, sorted(req.options)))
            return Play(top, (1,))
        return req.default()

    _dementia(g, 0, paid, answer)
    assert asked == [("dementia", [top])]  # just the revealed card, nothing else
    assert g.location[paid][0] == Zone.DISCARD_PILE
    assert g.players[1].hp == g.players[1].max_hp - 1
    assert any(e["type"] == "draw" and e.get("shown") and e["reason"] == "dementia" for e in g.log)
    assert_cards_conserved(g)


def test_dementia_keeps_a_dodge_or_nullify_and_throws_away_a_card_he_chooses_not_to_use():
    for name in ("dodge", "nullify"):
        g = heroes("biden", None, None, None)
        (paid,) = give(g, 0, "strike")
        kept = stack_top(g, lambda c, name=name: c.name == name)
        asked = []
        _dementia(g, 0, paid, lambda r: asked.append(r.kind) or r.default())
        assert "play" not in asked and g.location[kept] == (Zone.HAND, 0)
        assert [c.id for c in g.players[0].hand] == [kept]
        assert_cards_conserved(g)
    g = heroes("biden", None, None, None)
    (paid,) = give(g, 0, "strike")
    top = stack_top(g, lambda c: c.name == "strike")
    _dementia(g, 0, paid, lambda r: None if isinstance(r, PlayRequest) else r.default())
    assert g.location[top][0] == Zone.DISCARD_PILE and g.players[0].hand == []
    assert all(p.hp == p.max_hp for p in g.players)
    assert_cards_conserved(g)


def test_sleepy_joe_falls_asleep_at_the_end_of_his_turn_and_dodges_area_attacks():
    g = heroes(None, "biden", None, None)
    b = g.players[1]
    drive(g.take_turn(1), pass_all)
    assert b.tokens == {"asleep": 1} and b.portrait == "sleep"
    for name in ("barbarians", "arrows"):
        d = g.ruleset.card_defs[name]
        assert 1 not in d.auto_targets(g, g.players[0])
        assert 2 in d.auto_targets(g, g.players[0])
    assert 1 in g.ruleset.card_defs["harvest"].auto_targets(g, g.players[0])  # (just those two)
    # awake: a target again
    g.set_token(1, "asleep", 0)
    assert 1 in g.ruleset.card_defs["arrows"].auto_targets(g, g.players[0])


def test_sleepy_joe_wakes_when_anyone_loses_hp():
    for hurt in (lambda g: g.damage(0, 2, 1), lambda g: g.lose_hp(3, 1), lambda g: g.damage(0, 1, 1)):
        g = heroes(None, "biden", None, None)
        g.set_token(1, "asleep", 1)
        g.set_portrait(1, "sleep")
        drive(hurt(g), pass_all)
        assert g.players[1].tokens == {} and g.players[1].portrait is None


def test_beauty_sleep_heals_him_after_a_whole_round_asleep():
    g = heroes(None, "biden", None, None)
    b = g.players[1]
    b.hp = 1
    g.set_token(1, "asleep", 1)
    drive(g.take_turn(1), pass_all)
    assert b.hp == 2 and any(e["type"] == "skill" and e["skill"] == "beauty_sleep" for e in g.log)
    assert any(e["type"] == "token" and e["token"] == "asleep" and e["delta"] < 0 for e in g.log)  # woke up
    assert b.tokens == {"asleep": 1}  # (and nodded off again as the turn ended)


def test_beauty_sleep_needs_an_uninterrupted_round_and_more_than_2_players():
    g = heroes(None, "biden", None, None)
    b = g.players[1]
    b.hp = 1
    drive(g.take_turn(1), pass_all)  # asleep
    drive(g.lose_hp(2, 1), pass_all)  # woken
    drive(g.take_turn(1), pass_all)
    assert b.hp == 1
    g = heroes(None, "biden", None, None)
    b = g.players[1]
    b.hp = 1
    g.set_token(1, "asleep", 1)
    g.players[2].alive = g.players[3].alive = False  # (just the two of them left)
    drive(g.take_turn(1), pass_all)
    assert b.hp == 1


# ================================================================= Mao


def _march(g, seat=0, answer=_yes):
    g.current = seat
    drive(g.trigger(Event.PHASE_START, Phase.PLAY), answer)


def test_long_march_pays_a_card_gains_li_and_moves_clockwise():
    g = heroes("mao", None, None, None)  # 4 HP
    give(g, 0, "dodge")
    _march(g)
    m = g.players[0]
    # clockwise = against turn order: he swaps with the player before him (seat 3)
    assert m.tokens == {"li": 1} and g.order == [3, 1, 2, 0]
    # Xiang River: 1 maximum HP lost (4 -> 3), and that's all (no cards)
    assert (m.hp, m.max_hp) == (3, 3) and drawn(g, "long_march") == 0
    assert g.seats_from(0) == [0, 3, 1, 2] and g.next_alive(0) == 3
    assert g.distance(0, 3) == 1 and g.distance(0, 1) == 2 and g.distance(3, 1) == 1
    assert view_for(g, 2)["order"] == [3, 1, 2, 0]
    assert any(e["type"] == "swap_places" for e in g.log)
    assert g.pass_to == 1  # whoever was on his right as he moved still plays next


def test_the_player_on_his_right_when_he_moved_takes_the_next_turn():
    g = heroes("mao", None, None, None)
    give(g, 0, "dodge")
    gen = g.run()
    req = next(gen)
    marched = False
    turns: list[int] = []
    while len(turns) < 5:
        if isinstance(req, ConfirmRequest):  # (he marches once, on his first turn)
            answer, marched = (req.reason == "long_march" and not marched), marched or req.reason == "long_march"
        else:
            answer = req.default()
        req = gen.send(answer)
        turns = [e["seat"] for e in g.log if e["type"] == "turn_start"]
    # then on round the new seating [3, 1, 2, 0]: nobody loses a turn
    assert turns[:5] == [0, 1, 2, 0, 3]


def test_with_seven_or_more_alive_a_march_moves_two_places_and_the_jinsha_three():
    g = new_game(7, 0, [L, Y, Y, R, R, R, S], heroes=["mao", None, None, None, None, None, None])
    m = g.players[0]
    give(g, 0, "dodge", "dodge")
    _march(g)
    assert g.order == [6, 1, 2, 3, 4, 0, 5]  # past 6, then 5
    assert g.pass_to == 1
    m.tokens["li"] = 2
    m.turn_usage.clear()
    _march(g)  # the Jinsha River: 3 places, past 4, 3 and 2
    assert g.order == [6, 1, 0, 2, 3, 4, 5]
    # once someone dies (6 alive), it's back to 1 place
    g = new_game(7, 0, [L, Y, Y, R, R, R, S], heroes=["mao", None, None, None, None, None, None])
    g.players[3].alive = False
    give(g, 0, "dodge")
    _march(g)
    assert g.order == [6, 1, 2, 3, 4, 5, 0]


def test_long_march_costs_one_card_even_after_someone_has_died():
    g = heroes("mao", None, None, None)
    give(g, 0, "dodge")
    g.players[3].alive = False
    _march(g)
    assert g.players[0].tokens == {"li": 1} and g.players[0].hand == []  # (the one card paid)
    # the dead player's place is passed over: he swaps with the living player before him
    assert g.order == [2, 1, 0, 3]


def test_he_just_keeps_moving_round_the_table_no_laps():
    g = heroes("mao", None, None, None)
    m = g.players[0]
    for _ in range(4):
        drive(LongMarch.move(g, m), pass_all)
    assert g.order == [0, 3, 1, 2]  # (past where he started: still a plain move)
    assert g.pass_to == 1  # (the first move's right-hand neighbour)


def test_milestones_two_three_four_and_five():
    g = heroes("mao", None, None, None)
    m = g.players[0]
    m.tokens["li"] = 1
    give(g, 0, "dodge", "peach", "strike")
    _march(g)  # 2: Chishui River, the hand goes at the end of the turn
    assert m.tokens["li"] == 2 and len(m.hand) == 2
    drive(g.trigger(Event.TURN_END, m), pass_all)
    assert m.hand == []

    g = heroes("mao", None, None, None)
    m = g.players[0]
    m.tokens["li"] = 2
    give(g, 0, "dodge")
    _march(g)  # 3: Jinsha River: 2 places at once (no card drawn)
    assert len(m.hand) == 0 and g.order == [3, 1, 0, 2] and g.pass_to == 1
    swaps = [e for e in g.log if e["type"] == "swap_places"]
    assert [(e["seat"], e["target"]) for e in swaps] == [(0, 3), (0, 2)]
    drive(g.trigger(Event.TURN_END, m), pass_all)
    assert g.order == [3, 1, 0, 2]  # (nothing more at the end of the turn)

    g = heroes("mao", None, None, None)
    m = g.players[0]
    m.tokens["li"] = 3
    m.hp = 2
    give(g, 0, "dodge", "dodge")
    armor = equip(g, 0, "eight_trigrams")
    horse = equip(g, 0, "plus_horse")
    _march(g, answer=script(confirm=True, discard=lambda r: [m.hand[0].id]))  # 4: Snow Mountains (paying with a hand card)
    assert m.equips == [] and g.location[armor][0] == g.location[horse][0] == Zone.DISCARD_PILE
    assert m.hp == 3  # (all the gear gone, then 1 HP back)
    assert_cards_conserved(g)

    g = heroes("mao", None, None, None)
    m = g.players[0]
    m.tokens["li"] = 4
    m.hp = 2
    give(g, 0, "dodge", "peach", "strike")
    m.max_hp = 3  # (as the Xiang River left him)
    _march(g)  # 5: Grand Reunion: healed to full (3), then +1 empty maximum HP
    assert (m.hp, m.max_hp) == (3, 4) and len(m.hand) == 5 and m.tokens["li"] == 5
    assert m.portrait == "25000li"
    asked = []
    _march(g, answer=lambda r: asked.append(r.kind) or r.default())
    assert asked == []  # 5 is as far as it goes
    assert_cards_conserved(g)


def test_the_middle_milestones_work_over_a_whole_turn():
    """2, 3 and 4 played through a real turn (not just the triggers on their own)."""
    for li, check in (
        (1, lambda g, m: m.hand == []),  # reaching 2: no hand left once the turn is over
        (2, lambda g, m: g.order == [3, 1, 0, 2]),  # reaching 3: moved twice
        (3, lambda g, m: m.equips == [] and m.hp == m.max_hp),  # reaching 4: gear gone, 1 HP back (to full)
    ):
        g = heroes("mao", None, None, None)
        m = g.players[0]
        m.tokens["li"] = li
        if li == 3:
            m.hp -= 1  # (hurt, and wearing armor: the Snow Mountains take it and heal him)
            equip(g, 0, "eight_trigrams")
        give(g, 0, "dodge", "peach", "strike", "dodge")
        drive(g.take_turn(0), _yes)
        assert m.tokens["li"] == li + 1 and check(g, m), li


def test_at_the_chishui_river_the_discard_phase_is_one_button_for_the_whole_hand():
    g = heroes("mao", None, None, None)
    m = g.players[0]
    m.tokens["li"] = 1
    give(g, 0, "dodge", "peach", "strike", "dodge", "peach", "dodge")
    asked = []

    def answer(req):
        asked.append((req.kind, getattr(req, "reason", None)))
        return _yes(req)

    drive(g.take_turn(0), answer)
    assert ("discard", "discard_phase") not in asked  # no picking what to keep
    assert ("choose_option", "long_march") in asked
    assert m.hand == [] and m.tokens["li"] == 2


def test_twenty_five_thousand_li_draws_two_more():
    g = heroes("mao", None, None, None)
    g.players[0].tokens["li"] = 5
    drive(g.phase_draw(g.players[0]), pass_all)
    assert len(g.players[0].hand) == 4


def test_great_famine_puts_a_supply_shortage_on_everyone_else_once():
    g = heroes("mao", None, None, None)
    (cid,) = give(g, 2, "dodge")  # (the standard deck has no Supply Shortage: one judged as it)
    g.judge_as[cid] = "supply_shortage"
    g._raw_move(cid, Zone.JUDGE, 2)
    drive(g.phase_play(g.players[0]), script(Play(skill="great_famine")))
    for s in (1, 3):
        (c,) = g.players[s].judge
        assert g.judge_name(c) == "supply_shortage"
    assert len(g.players[2].judge) == 1  # already had one: skipped
    assert "great_famine" in view_for(g, 1)["players"][0]["spent"]
    stack_top(g, lambda c: c.suit != Suit.CLUB)
    drive(g.phase_judge(g.players[1]), pass_all)
    assert Phase.DRAW in g.players[1].skip_phases
    assert_cards_conserved(g)


def test_bot_games_with_biden_and_mao_finish():
    for seed in range(6):
        for lineup in (["mao", "biden", "donald", "kim", "yilong_ma"], ["biden", "mao", "donald", "kim", "yilong_ma"]):
            g = new_game(5, seed, [L, Y, R, R, S], heroes=lineup)
            assert play_game(g, [SmartBot(seed + i) for i in range(5)]) is not None
            assert_cards_conserved(g)
