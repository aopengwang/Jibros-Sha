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


def test_sleepy_joe_skips_the_play_phase_heals_draws_and_raises_the_hand_limit():
    g = heroes(None, "biden", None, None)
    b = g.players[1]
    b.hp = 2
    asked = []

    def answer(req):
        asked.append(req.kind)
        return _yes(req)

    drive(g.take_turn(1), answer)
    assert "play" not in asked  # the play phase was skipped
    assert b.hp == 3 and drawn(g, "sleepy_joe") == 2
    assert b.tokens == {"asleep": 1} and b.portrait == "sleep"
    assert g.hand_limit(b) == b.hp + 1
    assert any(e["type"] == "phase_skipped" and e["phase"] == "play" for e in g.log)


def test_dark_brandon_wakes_for_a_full_turn_with_an_extra_strike_and_no_nap():
    g = heroes(None, "biden", None, None)
    g.set_token(1, "asleep", 1)
    b = g.players[1]
    seen = []

    def answer(req):
        if isinstance(req, ConfirmRequest):
            seen.append(req.reason)
            return True
        if isinstance(req, PlayRequest):
            seen.append(("limit", g.strike_limit(b), dict(b.tokens)))
        return req.default()

    drive(g.take_turn(1), answer)
    assert ("limit", 2, {"dark_brandon": 1}) in seen  # played the turn, 2 Strikes allowed
    assert any(e["type"] == "portrait" and e["portrait"] == "awake" for e in g.log)
    assert "sleepy_joe" not in seen  # can't fall asleep as Dark Brandon
    assert b.tokens == {} and b.portrait is None and g.strike_limit(b) == 1
    assert g.hand_limit(b) == b.hp


def test_dementia_ignores_other_players_armor_and_horses():
    g = heroes("biden", None, None, None)
    equip(g, 1, "plus_horse")
    equip(g, 1, "benevolent_shield")
    equip(g, 0, "plus_horse")  # (his own horse is no help to anyone reaching him)
    assert g.distance(0, 1) == 1 and g.distance(2, 1) == 2
    assert g.distance(1, 0) == 2
    (s,) = give(g, 0, "strike")
    strike = g.cards[s]
    assert not g.armor_against(1, 0, strike) and g.armor_against(1, 2, strike)
    assert g.strike_blocked_by(1, 0, strike) is None


def test_dementia_goes_off_when_he_strikes_someone_wearing_armor_or_a_horse():
    def fired(g):
        return [e for e in g.log if e["type"] == "skill" and e["skill"] == "dementia"]

    g = heroes("biden", None, None, None)
    (s,) = give(g, 0, "strike")
    drive(g.use_card(0, s, [1]), pass_all)
    assert fired(g) == []  # nothing on them: nothing to forget
    g = heroes("biden", None, None, None)
    equip(g, 3, "minus_horse")
    (s,) = give(g, 0, "strike")
    drive(g.use_card(0, s, [3]), pass_all)
    assert len(fired(g)) == 1


def test_presidential_pardon_prevents_lethal_damage_to_a_blue_hero_once_a_round():
    g = heroes("biden", "donald", None, None)
    d = g.players[1]
    d.hp = 1
    give(g, 0, "dodge", "peach")
    drive(g.damage(2, 1, 1), _yes)
    assert d.hp == 1 and len(g.players[0].hand) == 0
    assert any(e["type"] == "prevented" and e["reason"] == "presidential_pardon" for e in g.log)
    assert g.players[0].marks.get("_pardon_used")
    # once a round: a new round starts with his turn
    drive(g.trigger(Event.TURN_START, g.players[0]), pass_all)
    assert not g.players[0].marks.get("_pardon_used")
    assert_cards_conserved(g)


def test_presidential_pardon_brings_a_dying_blue_hero_back_to_1_hp():
    g = heroes("biden", "yilong_ma", None, None)
    give(g, 0, "dodge")
    equip(g, 0, "plus_horse")  # (equipment pays too)
    drive(g.lose_hp(1, 4), _yes)
    assert g.players[1].alive and g.players[1].hp == 1
    assert g.players[0].hand == [] and g.players[0].equips == []


def test_presidential_pardon_declined_on_the_blow_isnt_asked_again_as_they_fall():
    g = heroes("biden", "donald", None, None)
    g.players[1].hp = 1
    give(g, 0, "dodge", "dodge")
    asked = []

    def answer(req):
        if isinstance(req, ConfirmRequest) and req.reason == "presidential_pardon":
            asked.append(req.context["step"])
            return False
        return req.default()

    drive(g.damage(2, 1, 1), answer)
    assert asked == ["damage"] and not g.players[1].alive


def test_presidential_pardon_is_only_for_blue_heroes_and_the_lord():
    g = heroes("biden", "kim", None, None)  # Kim is Red
    g.players[1].hp = 1
    give(g, 0, "dodge", "dodge")
    asked = []
    drive(g.damage(2, 1, 1), lambda r: asked.append(getattr(r, "reason", None)) or r.default())
    assert "presidential_pardon" not in asked
    g = heroes(None, "biden", None, None)
    assert "presidential_pardon" not in {s.name for s in g.skills_of(g.players[1])}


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
    _march(g)  # 3: Jinsha River: 2 places at once, and draw 1
    assert len(m.hand) == 1 and g.order == [3, 1, 0, 2] and g.pass_to == 1
    swaps = [e for e in g.log if e["type"] == "swap_places"]
    assert [(e["seat"], e["target"]) for e in swaps] == [(0, 3), (0, 2)]
    drive(g.trigger(Event.TURN_END, m), pass_all)
    assert g.order == [3, 1, 0, 2]  # (nothing more at the end of the turn)

    g = heroes("mao", None, None, None)
    m = g.players[0]
    m.tokens["li"] = 3
    give(g, 0, "dodge", "dodge")
    _march(g)  # 4: Snow Mountains, no armor: lose 1 HP
    assert m.hp == 3  # (4 HP: lost 1)
    equip(g, 0, "eight_trigrams")
    m.tokens["li"] = 3
    g.players[0].turn_usage.clear()
    _march(g, answer=script(confirm=True, discard=lambda r: [m.hand[0].id]))  # (paying with a hand card)
    assert m.hp == 3  # (wearing armor)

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
        (3, lambda g, m: m.hp == m.max_hp - 1),  # reaching 4: no armor, 1 HP lost
    ):
        g = heroes("mao", None, None, None)
        m = g.players[0]
        m.tokens["li"] = li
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
