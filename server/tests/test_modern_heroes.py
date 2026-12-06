"""The six modern heroes designed at our table: Chairman, Marks, Donald, Diddy, Yilong Ma, Mr. Liang."""
import pytest

from bots import SimpleBot, SmartBot
from content.heroes import HEROES, MODERN
from content.names import content_info
from content.standard import STANDARD, new_game
from engine import Event, GameOver, Phase, Play, Suit, Zone
from engine.driver import drive, play_game
from engine.sandbox import set_tokens
from engine.view import view_for

from .helpers import L, R, S, Y, assert_cards_conserved, equip, give, give_where, pass_all, stack_top
from .test_heroes import drawn, hand_ids, heroes, script, skill_names, skill_option, start_phase

FIVE = (L, Y, R, R, S)


def active(g, seat):
    return [o.skill for o in g.active_options(g.players[seat])]


# ================================================================= The Chairman


def test_aura_farmer_gains_two_for_a_turn_without_cards_one_without_a_strike_up_to_four():
    g = heroes("chairman", None, None, None)
    for n in (2, 4, 4):  # no card at all: 2 a turn, at most 4
        drive(g.take_turn(0), pass_all)
        assert g.players[0].tokens.get("aura") == n
    assert view_for(g, 2)["players"][0]["tokens"] == {"aura": 4}  # everyone sees the tokens
    farmed = [e for e in g.log if e["type"] == "skill" and e["skill"] == "aura_farmer"]
    assert len(farmed) == 2  # (logged each time it fires: the client shows its aura; not when full)

    # a Strike used: nothing
    g = heroes("chairman", None, None, None)
    (s,) = give(g, 0, "strike")
    drive(g.take_turn(0), script(Play(s, (1,))))
    assert "aura" not in g.players[0].tokens

    # a card used, but no Strike (here a piece of equipment): 1
    g = heroes("chairman", None, None, None)
    (h,) = give(g, 0, "plus_horse")
    drive(g.take_turn(0), script(Play(h, ())))
    assert g.players[0].tokens.get("aura") == 1
    drive(g.take_turn(0), script(Play(give(g, 0, "minus_horse")[0], ())))
    assert g.players[0].tokens.get("aura") == 2


def test_do_nothing_win_spends_an_aura_token_to_keep_one_of_the_top_two():
    g = heroes("chairman", None, None, None)
    assert "do_nothing_win" not in active(g, 0)  # no tokens yet
    g.players[0].tokens["aura"] = 1
    a = stack_top(g, lambda c: c.name == "peach")
    b = stack_top(g, lambda c: c.name == "strike")  # b is now on top
    asked = []

    def pick(req):
        asked.append(req)
        return a

    drive(g.phase_play(g.players[0]), script(Play(skill="do_nothing_win"), choose_card=pick))
    (req,) = asked
    assert req.options == [b, a] and [c["id"] for c in req.shown] == [b, a]
    assert hand_ids(g, 0) == [a] and g.cards[b] in g.discard_pile
    assert "aura" not in g.players[0].tokens and "do_nothing_win" not in active(g, 0)
    assert_cards_conserved(g)


def test_whats_up_beijing_shows_the_hand_and_bends_distances_until_the_next_turn():
    g = heroes("chairman", None, None, None, None, roles=FIVE)
    give(g, 0, "dodge")
    assert g.distance(0, 2) == 2
    drive(g.phase_play(g.players[0]), script(Play(skill="whats_up_beijing")))
    shown = next(e for e in g.log if e["type"] == "show_hand")
    assert [c["name"] for c in shown["cards"]] == ["dodge"]
    assert g.distance(0, 2) == 1 and g.distance(2, 0) == 101 and g.distance(1, 0) == 100
    assert view_for(g, 1)["players"][0]["tokens"] == {"beijing": 1}
    assert "whats_up_beijing" in view_for(g, 1)["players"][0]["spent"]
    assert "whats_up_beijing" not in active(g, 0)  # once per game
    drive(g.trigger(Event.TURN_START, g.players[0]), pass_all)  # it wears off
    assert g.distance(0, 2) == 2 and g.players[0].tokens == {}


def test_whats_up_beijing_needs_a_card_free_turn_and_the_lord():
    g = heroes("chairman", None, None, None)
    assert "whats_up_beijing" in active(g, 0)
    g.players[0].turn_usage["_cards_used"] = 1
    assert "whats_up_beijing" not in active(g, 0)
    g = heroes(None, "chairman", None, None)
    assert "whats_up_beijing" not in skill_names(g, 1)


# ================================================================= Marks


def test_communism_draws_when_others_gain_cards_outside_their_draw_phase_up_to_his_hp():
    g = heroes(None, "marks", None, None)
    m = g.players[1]
    m.hp = m.max_hp = 5
    drive(g.draw(0, 2, reason="ex_nihilo"), pass_all)
    assert len(m.hand) == 1  # once per gain, however many cards it was
    drive(g.draw(2, 1, reason="probabilistic_model"), pass_all)
    drive(g.draw(0, 2), pass_all)  # (the draw phase's ordinary draw)
    drive(g.phase_draw(g.players[3]), pass_all)
    assert len(m.hand) == 2
    drive(g.draw(2, 3), pass_all)  # (a draw phase with a skill's extra card, e.g. Dashing)
    drive(g.draw(3, 1, reason="ex_nihilo"), pass_all)
    drive(g.draw(2, 1, reason="ex_nihilo"), pass_all)
    assert len(m.hand) == 5
    drive(g.draw(3, 1, reason="ex_nihilo"), pass_all)
    assert len(m.hand) == 5  # not below his HP any more
    assert [e for e in g.log if e["type"] == "skill" and e["skill"] == "communism"]
    assert_cards_conserved(g)


def test_communism_counts_any_gain_but_not_the_deal_or_his_own():
    g = heroes(None, "marks", None, None)
    drive(g.draw(0, 4, reason="deal"), pass_all)
    assert g.players[1].hand == []  # the opening deal
    drive(g.draw(1, 1, reason="ex_nihilo"), pass_all)
    assert len(g.players[1].hand) == 1  # his own draw sets nothing off
    horse = equip(g, 2, "plus_horse")
    drive(g.move_cards([horse], Zone.HAND, 2, reason="test"), pass_all)
    assert len(g.players[1].hand) == 1  # taking back your own card isn't gaining one
    drive(g.move_cards([horse], Zone.HAND, 3, reason="test"), pass_all)
    assert len(g.players[1].hand) == 2  # taken from another player
    assert_cards_conserved(g)


def test_a_draw_set_off_by_deepseek_leaves_the_revealed_cards_alone():
    g = heroes("mr_liang", "marks", None, None)
    (c,) = give(g, 0, "dodge")
    a, b, d = (stack_top(g, lambda x, n=n: x.name == n) for n in ("peach", "strike", "duel"))
    drive(g.phase_play(g.players[0]), script(Play(skill="deepseek", cards=(c,)), choose_card=lambda r: b))
    assert hand_ids(g, 0) == [b] and len(g.players[1].hand) == 1
    assert {g.draw_pile[0].id, g.draw_pile[1].id} == {a, d} and not g.held
    assert_cards_conserved(g)


def _pick(*answers):
    """Answer each ChoosePlayerRequest in turn, recording what was offered."""
    left, offered = list(answers), []

    def pick(req):
        offered.append((req.about, req.options))
        return left.pop(0)

    return pick, offered


def test_sharing_at_the_start_of_the_turn_the_most_gives_the_fewest_until_caught_up():
    g = heroes("marks", None, None, None)
    give(g, 1, "strike", "dodge", "peach")
    give(g, 2, "strike")
    assert "sharing" not in active(g, 0)  # no longer a play-phase skill
    pick, offered = _pick(1, 3)
    drive(start_phase(g), script(choose_player=pick))
    # first the giver (only the most), then the taker (only the fewest: Marks or seat 3)
    assert offered == [(None, [1]), (1, [0, 3])]
    # 3 vs 0 -> 2 vs 1 -> 1 vs 2: the taker now has as many or more, so it stops
    assert len(g.players[1].hand) == 1 and len(g.players[3].hand) == 2
    assert len([e for e in g.log if e["type"] == "give" and e["reason"] == "sharing"]) == 2  # one card at a time
    assert any(e["type"] == "skill" and e["skill"] == "sharing" and e["targets"] == [1, 3] for e in g.log)

    g = heroes("marks", None, None, None)
    give(g, 1, "strike", "dodge", "peach", "strike", "dodge")
    give(g, 2, "strike", "dodge")
    give(g, 3, "strike")
    pick, _ = _pick(1, 0)
    drive(start_phase(g), script(choose_player=pick))
    assert [len(g.players[s].hand) for s in (1, 0)] == [2, 3]  # 5 vs 0 -> ... -> 2 vs 3


def test_sharing_is_optional_and_only_on_his_own_turn():
    g = heroes("marks", None, None, None)
    give(g, 1, "strike", "dodge")
    for answers in ((None,), (1, None)):  # skip at the giver, or back out at the taker
        pick, _ = _pick(*answers)
        drive(start_phase(g), script(choose_player=pick))
        assert len(g.players[1].hand) == 2 and not [e for e in g.log if e["type"] == "give"]
    g = heroes(None, "marks", None, None)  # seat 0's turn: Marks isn't asked
    give(g, 2, "strike", "dodge")
    asked = []
    drive(start_phase(g), script(choose_player=lambda r: asked.append(r)))
    assert asked == []
    g = heroes("marks", None, None, None)  # everyone even: nothing to share
    asked = []
    drive(start_phase(g), script(choose_player=lambda r: asked.append(r)))
    assert asked == []


# ================================================================= Donald


def _sanction(g, card, target=1):
    drive(g.phase_play(g.players[0]), script(Play(skill="total_sanctions", cards=(card,), targets=(target,))))


def _their_turn(g, seat=1):
    g.current = seat
    g.phase = Phase.PLAY


def _end_turn(g, seat=1):
    drive(g.trigger(Event.TURN_END, g.players[seat]), pass_all)


@pytest.mark.parametrize("cost, kind", [("strike", "strike"), ("duel", "trick"), ("crossbow", "equipment")])
def test_total_sanctions_costs_a_card_of_the_kind_it_bans(cost, kind):
    g = heroes("donald", None, None, None)
    (c,) = give(g, 0, cost)
    give(g, 0, "dodge", "peach")  # (other basics can't pay for it)
    assert set(skill_option(g, 0, "total_sanctions").cards) == {c}
    _sanction(g, c)
    assert g.players[1].tokens == {f"sanction_{kind}": 1} and g.cards[c] in g.discard_pile
    assert "total_sanctions" not in [o.skill for o in g.active_options(g.players[0])]  # once per turn
    assert_cards_conserved(g)


def test_total_sanctions_can_pay_with_worn_equipment():
    g = heroes("donald", None, None, None)
    horse = equip(g, 0, "plus_horse")
    _sanction(g, horse, target=2)
    assert g.players[0].equips == [] and g.players[2].tokens == {"sanction_equipment": 1}


def test_sanctioned_strikes_only_during_their_next_turn_then_it_goes():
    g = heroes("donald", None, None, None)
    _sanction(g, give(g, 0, "strike")[0])
    s, d = give(g, 1, "strike", "dodge")
    # before their turn (Donald's): nothing is banned yet
    assert not g.banned(g.players[1], "strike")
    _their_turn(g)
    opts = g.play_options(g.players[1])
    assert s not in opts and g.banned(g.players[1], "strike") and not g.banned(g.players[1], "dodge")
    # nor can a Strike answer anything on their turn (e.g. a Duel's back-and-forth)
    asked = []
    got = drive(g.respond(1, "strike", reason="duel", about=0), script(respond=lambda r: asked.append(r.options)))
    assert got is None and all(o == [] for o in asked)
    _end_turn(g)
    assert g.players[1].tokens == {} and s in g.play_options(g.players[1])


def test_sanctioned_tricks_include_nullify():
    g = heroes("donald", None, None, None)
    _sanction(g, give(g, 0, "duel")[0])
    nul, sn, st = give(g, 1, "nullify", "snatch", "strike")
    give(g, 2, "dodge")
    _their_turn(g)
    opts = g.play_options(g.players[1])
    assert sn not in opts and st in opts
    assert not g._could_respond(g.players[1], "nullify", "nullify", 2, None)


def test_sanctioned_equipment_cant_be_put_on():
    g = heroes("donald", None, None, None)
    _sanction(g, give(g, 0, "crossbow")[0])
    horse, st = give(g, 1, "plus_horse", "strike")
    _their_turn(g)
    opts = g.play_options(g.players[1])
    assert horse not in opts and st in opts


def test_tax_takes_a_hand_card_from_up_to_two_players_instead_of_drawing():
    g = heroes("donald", None, None, None)
    (a,) = give(g, 1, "peach")
    (b,) = give(g, 2, "dodge")
    picks = iter([1, 2])
    drive(g.phase_draw(g.players[0]), script(choose_player=lambda r: next(picks), choose_card="hand"))
    assert sorted(hand_ids(g, 0)) == sorted([a, b]) and not any(e["type"] == "draw" for e in g.log)
    assert any(e["type"] == "skill" and e["skill"] == "tax" for e in g.log)

def test_dodged_a_bullet_once_per_game_for_the_lord():
    g = heroes("donald", None, None, None)
    g.players[0].hp = 1
    drive(g.damage(1, 0, 2), script(confirm=True))
    assert g.players[0].alive and g.players[0].hp == 1 and drawn(g, "dodged_a_bullet") == 1
    # his hero card switches to the alternate portrait, for everyone
    assert view_for(g, 2)["players"][0]["portrait"] == "dodged_a_bullet"
    assert any(e["type"] == "portrait" and e["portrait"] == "dodged_a_bullet" for e in g.log)
    with pytest.raises(GameOver):  # spent: this time the Lord falls
        drive(g.damage(1, 0, 1), script(confirm=True))

    g = heroes(None, "donald", None, None)  # not the Lord: no lord skill
    g.players[1].hp = 1
    drive(g.damage(2, 1, 1), script(confirm=True))
    assert not g.players[1].alive


def test_a_new_hero_starts_with_its_usual_portrait():
    g = heroes("donald", None, None, None)
    g.set_portrait(0, "dodged_a_bullet")
    assert view_for(g, 0)["players"][0]["portrait"] == "dodged_a_bullet"
    g.assign_hero(0, "chairman")  # (e.g. the test room switching heroes)
    assert view_for(g, 0)["players"][0]["portrait"] is None


# ================================================================= Kim


def _nuke(g, kim_suit, their_suit, judged_suit, kim=0, target=1, **answers):
    """Kim threatens `target`; the judgment card is rigged to `judged_suit`."""
    stack_top(g, lambda c: c.suit == judged_suit)
    asked = []

    def name(req):
        asked.append(req)
        return str(kim_suit if req.seat == kim else their_suit)

    plays = [Play(skill="nuclear_threat", targets=(target,))]
    drive(g.phase_play(g.players[kim]), script(*plays, choose_option=name, **answers))
    return asked


def test_nuclear_threat_hits_whoever_guessed_wrong_when_the_other_guessed_right():
    g = heroes("kim", None, None, None)
    hp0, hp1 = g.players[0].hp, g.players[1].hp
    asked = _nuke(g, Suit.SPADE, Suit.HEART, Suit.SPADE)
    # both asked at once, each about the other, out of the four suits
    assert sorted((r.seat, r.about) for r in asked) == [(0, 1), (1, 0)]
    assert all(r.choices == ["spade", "heart", "club", "diamond"] for r in asked)
    assert g.players[1].hp == hp1 - 3 and g.players[0].hp == hp0
    dmg = next(e for e in g.log if e["type"] == "damage")
    assert dmg["source"] == 0 and dmg["target"] == 1 and dmg["amount"] == 3
    assert [e["suit"] for e in g.log if e["type"] == "named_suit"] == ["spade", "heart"]
    # the result for the table's panel: both suits, the card, the winner (before the damage)
    res = next(e for e in g.log if e["type"] == "nuke_result")
    assert res["seat"] == 0 and res["target"] == 1 and res["winner"] == 0
    assert res["suits"] == {"0": "spade", "1": "heart"} and res["card"]["suit"] == "spade"
    assert g.log.index(res) < g.log.index(dmg)
    assert "nuclear_threat" not in active(g, 0)  # once per turn

    g = heroes("kim", None, None, None)
    g.players[0].max_hp = g.players[0].hp = 4  # (at his usual 3 HP the backfire would end the game)
    hp0 = g.players[0].hp
    _nuke(g, Suit.SPADE, Suit.HEART, Suit.HEART)  # they guessed it, Kim didn't: Kim is hit
    dmg = next(e for e in g.log if e["type"] == "damage")
    assert dmg["source"] == 1 and dmg["target"] == 0 and g.players[0].hp == hp0 - 3
    assert_cards_conserved(g)


def test_nuclear_threat_is_once_per_turn_and_back_next_turn():
    g = heroes("kim", None, None, None)
    _nuke(g, Suit.SPADE, Suit.HEART, Suit.CLUB)  # (a stand-off still uses it up)
    assert "nuclear_threat" not in active(g, 0)
    g.players[0].turn_usage.clear()  # (a new turn)
    assert "nuclear_threat" in active(g, 0)


@pytest.mark.parametrize("kim, them, judged", [
    (Suit.SPADE, Suit.SPADE, Suit.SPADE),  # both right
    (Suit.SPADE, Suit.HEART, Suit.CLUB),  # both wrong
])
def test_nuclear_threat_stand_off_does_nothing(kim, them, judged):
    g = heroes("kim", None, None, None)
    hp = [p.hp for p in g.players]
    _nuke(g, kim, them, judged)
    assert [p.hp for p in g.players] == hp and not [e for e in g.log if e["type"] == "damage"]
    assert "nuclear_threat" not in active(g, 0)  # (once per turn, whatever happened)


def _kim_blown_up(choose_player, cards=True):
    """Kim (seat 2, a rebel; another is left) at 3 HP loses his own Nuclear Threat to seat 3."""
    g = heroes(None, None, "kim", None, None, roles=FIVE)
    g.players[2].hp = 3
    kept = []
    if cards:
        kept = [*give(g, 2, "strike", "dodge"), equip(g, 2, "plus_horse")]
    # nobody saves him (no Peach / Wine in the script's answers): he dies of it
    _nuke(g, Suit.SPADE, Suit.HEART, Suit.HEART, kim=2, target=3, choose_player=choose_player)
    assert not g.players[2].alive
    return g, kept


def test_hereditary_rule_hands_all_of_kims_cards_to_an_heir_when_his_own_threat_kills_him():
    offered = []

    def heir(req):
        offered.append(req)
        return 4

    g, kept = _kim_blown_up(heir)
    (req,) = offered
    assert req.reason == "hereditary_rule" and req.optional and 2 not in req.options
    assert set(kept) <= set(hand_ids(g, 4))  # the equipment comes too, into the hand
    assert not g.players[2].hand and not g.players[2].equips
    assert any(e["type"] == "skill" and e["skill"] == "hereditary_rule" for e in g.log)
    assert_cards_conserved(g)


def test_hereditary_rule_is_optional():
    g, kept = _kim_blown_up(None)
    assert all(g.cards[c] in g.discard_pile for c in kept)  # declined: discarded as usual
    asked = []
    _kim_blown_up(lambda r: asked.append(r), cards=False)  # no cards: not asked
    assert asked == []


def test_closed_borders_keeps_strike_and_duel_off_kim_at_1_hp():
    g = heroes(None, "kim", None, None)
    s, du, sn = give(g, 0, "strike", "duel", "snatch")
    give(g, 1, "dodge")  # (something for the Snatch to take)
    opts = g.play_options(g.players[0])
    assert 1 in opts[s].candidates and 1 in opts[du].candidates  # (full health: fair game)
    g.players[1].hp = 1
    opts = g.play_options(g.players[0])
    assert 1 not in opts[s].candidates and 1 not in opts[du].candidates
    assert 1 in opts[sn].candidates  # other cards still reach him


def test_hereditary_rule_works_however_kim_dies():
    g = heroes(None, None, "kim", None, None, roles=FIVE)
    hand = give(g, 2, "strike")
    drive(g.die(2, None), script(choose_player=4))
    assert hand[0] in hand_ids(g, 4)


# ================================================================= Diddy


def test_baby_oil_makes_a_player_slippery_and_a_black_judgment_voids_their_card():
    g = heroes("diddy", None, None, None)
    c = give_where(g, 0, lambda c: c.is_black)
    drive(g.phase_play(g.players[0]), script(Play(skill="baby_oil", cards=(c,), targets=(1,))))
    assert g.players[1].tokens == {"slippery": 1} and "slippery" in skill_names(g, 1)
    g.current = 1  # seat 1's turn: their Strike slips
    (s,) = give(g, 1, "strike")
    stack_top(g, lambda c: c.is_black)
    drive(g.use_card(1, s, [2]), pass_all)
    assert g.players[2].hp == 4 and g.cards[s] in g.discard_pile
    assert g.players[1].tokens == {} and g.players[1].strikes_used == 1
    assert any(e["type"] == "voided" and e["reason"] == "slippery" for e in g.log)
    assert_cards_conserved(g)


def test_baby_oil_costs_a_black_card():
    g = heroes("diddy", None, None, None)
    for c in list(g.players[0].hand):
        g._raw_move(c.id, Zone.DISCARD, None)
    give(g, 0, "dodge", "peach")  # red only: nothing to pay with
    assert "baby_oil" not in active(g, 0)
    black = give_where(g, 0, lambda c: c.is_black)
    assert skill_option(g, 0, "baby_oil").cards == (black,)


def test_slippery_red_judgment_keeps_the_marker_until_the_turn_ends():
    g = heroes("diddy", None, None, None)
    g.players[1].tokens["slippery"] = 1
    (x,) = give(g, 1, "ex_nihilo")
    g.current = 0  # not their turn: no judgment
    drive(g.use_card(1, x, []), pass_all)
    assert drawn(g, "ex_nihilo") == 2 and not any(e["type"] == "judge" for e in g.log)
    g.current = 1
    (x,) = give(g, 1, "ex_nihilo")
    stack_top(g, lambda c: c.is_red)
    drive(g.use_card(1, x, []), pass_all)
    assert drawn(g, "ex_nihilo") == 4 and g.players[1].tokens == {"slippery": 1}
    drive(g.trigger(Event.TURN_END, g.players[1]), pass_all)
    assert g.players[1].tokens == {}


def test_baby_oil_marks_whoever_hurts_diddy():
    g = heroes(None, "diddy", None, None)
    (s,) = give(g, 0, "strike")
    drive(g.use_card(0, s, [1]), script(confirm=True))
    assert g.players[0].tokens == {"slippery": 1}


def test_golden_baby_oil_on_himself_makes_his_strikes_hit_harder_this_turn():
    g = heroes("diddy", None, None, None)
    give_where(g, 0, lambda c: c.is_black)
    assert 0 in skill_option(g, 0, "baby_oil").candidates
    c = give_where(g, 0, lambda c: c.is_black and c.name != "strike")
    (s,) = give(g, 0, "strike")
    drive(g.phase_play(g.players[0]), script(Play(skill="baby_oil", cards=(c,), targets=(0,)), Play(s, (1,))))
    assert g.players[0].tokens == {"golden_oil": 1} and "golden_oil" in skill_names(g, 0)
    assert g.players[1].hp == g.players[1].max_hp - 2  # 1 + 1 extra
    assert not any(e["type"] == "judge" for e in g.log)  # (not Slippery: no judgments)
    drive(g.trigger(Event.TURN_END, g.players[0]), pass_all)
    assert g.players[0].tokens == {}
    assert_cards_conserved(g)


# ================================================================= Yilong Ma


def _gigafactory(g, cid, horse):
    asked = []
    drive(
        g.phase_play(g.players[0]),
        script(Play(skill="gigafactory", cards=(cid,)), choose_option=lambda r: asked.append(r) or horse),
    )
    return asked


def test_gigafactory_equips_a_club_as_the_chosen_horse():
    g = heroes("yilong_ma", None, None, None)
    give_where(g, 0, lambda c: c.suit == Suit.HEART)
    assert "gigafactory" not in [o.skill for o in g.active_options(g.players[0])]  # Clubs only
    d1 = give_where(g, 0, lambda c: c.suit == Suit.CLUB and c.name != "minus_horse")
    (req,) = _gigafactory(g, d1, "minus_horse")
    assert req.choices == ["minus_horse", "plus_horse"]
    assert g.equip_name(g.cards[d1]) == "minus_horse" and g.distance(0, 2) == 1  # 2 seats, -1
    seen = view_for(g, 1)["players"][0]["equips"]
    assert [(e["name"], e["real"], e["via"]) for e in seen] == [("minus_horse", g.cards[d1].name, "gigafactory")]
    d2 = give_where(g, 0, lambda c: c.suit == Suit.CLUB and c.name != "plus_horse")
    _gigafactory(g, d2, "plus_horse")  # again the same turn: the other slot
    assert g.distance(1, 0) == 2 and len(g.players[0].equips) == 2
    d3 = give_where(g, 0, lambda c: c.suit == Suit.CLUB)
    _gigafactory(g, d3, "minus_horse")  # replaces the first: discarded, its own card again
    assert g.cards[d1] in g.discard_pile and d1 not in g.equip_as and d1 not in g.equip_via
    assert_cards_conserved(g)


def test_live_by_the_sword_turns_weapons_into_peaches_and_duels():
    g = heroes("yilong_ma", None, None, None)
    sword = equip(g, 0, "crossbow")
    (spare,) = give(g, 0, "stone_axe")
    give(g, 0, "dodge")  # not a weapon
    me = g.players[0]
    offered = [(c.as_name, set(c.cards)) for c in g.play_conversions(me) if c.skill == "live_by_the_sword"]
    assert offered == [("duel", {sword, spare})]  # at full HP there's no Peach to use
    me.hp -= 1
    offered = [c.as_name for c in g.play_conversions(me) if c.skill == "live_by_the_sword"]
    assert offered == ["peach", "duel"]
    drive(
        g.phase_play(me),
        script(
            Play(skill="live_by_the_sword", cards=(spare,), as_name="peach"),
            Play(skill="live_by_the_sword", cards=(sword,), targets=(1,), as_name="duel"),
        ),
    )
    uses = [(e["card"]["name"], e["via"]) for e in g.log if e["type"] == "use"]
    assert uses == [("peach", "live_by_the_sword"), ("duel", "live_by_the_sword")]
    assert me.hp == me.max_hp and g.players[1].hp == 3 and me.equips == []
    assert_cards_conserved(g)


def test_live_by_the_sword_saves_the_dying():
    g = heroes("yilong_ma", None, None, None)
    (w,) = give(g, 0, "crossbow")
    assert [c.cards for c in g.response_conversions(g.players[0], "peach")] == [(w,)]
    assert g.response_conversions(g.players[0], "strike") == []


def test_spacex_launches_straight_away_for_the_rest_of_the_play_phase():
    g = heroes("yilong_ma", None, None, None)
    equip(g, 0, "plus_horse")
    equip(g, 0, "eight_trigrams")
    s1, s2, s3 = give(g, 0, "strike", "strike", "strike")
    g.players[1].max_hp = g.players[1].hp = 10
    launched = []
    plays = script(Play(s1, (1,)), Play(s2, (1,)), Play(s3, (1,)), None, confirm=True)

    def answer(req):
        if req.kind == "play":
            launched.append(g.players[0].tokens.get("launch"))
        return plays(req)

    drive(g.take_turn(0), answer)
    hits = [e["amount"] for e in g.log if e["type"] == "damage"]
    assert hits == [1, 1, 1]  # a raised Strike limit (no extra damage), in the same play phase
    assert launched and all(n == 1 for n in launched)  # marked Launched the whole phase
    assert g.players[0].equips == [] and "spacex" not in g.players[0].marks  # not once per game
    assert sum(1 for e in g.log if e["type"] == "phase" and e["phase"] == "play") == 1  # no extra phase
    assert g.players[0].tokens == {}  # touched down at the end of the phase
    assert_cards_conserved(g)


@pytest.mark.parametrize("gear", [2, 3, 4])
def test_spacex_raises_the_strike_limit_by_the_equipment_discarded(gear):
    g = heroes("yilong_ma", None, None, None)
    for name in ("plus_horse", "eight_trigrams", "minus_horse", "crossbow")[:gear]:
        equip(g, 0, name)
    strikes = give(g, 0, *["strike"] * 6)
    g.players[1].max_hp = g.players[1].hp = 30
    used = []

    def play(req):  # strike for as long as the game lets us
        s = next((i for i in req.options if i in strikes), None)
        if s is None:
            return None
        used.append(s)
        return Play(s, (1,))

    def answer(req):
        if req.kind == "play":
            return play(req)
        return True if req.kind == "confirm" else req.default()

    drive(g.take_turn(0), answer)
    assert len(used) == 1 + gear  # the usual 1, plus one per card discarded
    assert [e["count"] for e in g.log if e["type"] == "draw" and e["reason"] == "spacex"] == [gear]  # and drew as many


def test_spacex_once_per_turn_and_again_on_a_later_turn():
    g = heroes("yilong_ma", None, None, None)
    equip(g, 0, "plus_horse")
    equip(g, 0, "eight_trigrams")
    asked = []

    def answer(req):
        if req.kind == "confirm" and req.reason == "spacex":
            asked.append(g.turn_number)
            return True
        if req.kind == "play" and not g.players[0].equips and g.players[0].turn_usage.get("_launch") == 1:
            equip(g, 0, "crossbow")  # re-equipped while launched...
            equip(g, 0, "minus_horse")
        return req.default()

    drive(g.take_turn(0), answer)
    assert asked == [1]  # ...which doesn't allow a second launch this turn
    drive(g.take_turn(0), answer)
    assert asked == [1, 2]  # but the next turn does


def test_spacex_needs_two_pieces_of_equipment():
    g = heroes("yilong_ma", None, None, None)
    equip(g, 0, "plus_horse")
    asked = []
    drive(g.trigger(Event.PHASE_START, Phase.PLAY), script(confirm=lambda r: asked.append(r) or True))
    assert asked == []


# ================================================================= Mr. Liang


def test_deepseek_reveals_three_keeps_one_and_buries_the_rest():
    g = heroes("mr_liang", None, None, None)
    (c,) = give(g, 0, "dodge")
    a, b, d = (stack_top(g, lambda x, n=n: x.name == n) for n in ("peach", "strike", "duel"))
    drive(g.phase_play(g.players[0]), script(Play(skill="deepseek", cards=(c,)), choose_card=lambda r: b))
    assert hand_ids(g, 0) == [b]
    assert {g.draw_pile[0].id, g.draw_pile[1].id} == {a, d}  # on the bottom
    reveal = next(e for e in g.log if e["type"] == "reveal")
    assert {x["id"] for x in reveal["cards"]} == {a, b, d}  # shown to everyone
    assert "deepseek" not in active(g, 0)
    assert_cards_conserved(g)


def test_distillation_copies_another_players_trick_for_any_card():
    g = heroes(None, "mr_liang", None, None)
    (a,) = give(g, 1, "nullify")
    horse = equip(g, 1, "plus_horse")
    (x,) = give(g, 0, "ex_nihilo")
    g.phase = Phase.PLAY
    drive(g.use_card(0, x, []), script(choose_card=horse))
    assert drawn(g, "ex_nihilo") == 4 and len(g.players[1].hand) == 3 and g.players[1].equips == []
    assert a in hand_ids(g, 1)  # (one card paid: the Nullify is kept)
    copy = [e for e in g.log if e["type"] == "use"][1]
    assert copy["seat"] == 1 and copy["card"]["name"] == "ex_nihilo" and copy["via"] == "distillation"
    # (the table's whale: it fetches the trick from the player who used it)
    fetch = next(e for e in g.log if e["type"] == "skill" and e["skill"] == "distillation")
    assert fetch["seat"] == 1 and fetch["of"] == 0 and fetch["trick"] == "ex_nihilo"
    (x,) = give(g, 0, "ex_nihilo")  # once per turn
    asked = []
    drive(g.use_card(0, x, []), script(choose_card=lambda r: asked.append(r)))
    assert asked == []
    assert_cards_conserved(g)


def test_distillation_asks_in_one_pop_up_with_equipment_and_can_be_declined():
    g = heroes(None, "mr_liang", None, None)
    horse = equip(g, 1, "plus_horse")  # (no hand cards: only his equipment to pay with)
    (x,) = give(g, 0, "ex_nihilo")
    g.phase = Phase.PLAY
    asked = []
    drive(g.use_card(0, x, []), script(choose_card=lambda r: asked.append(r)))  # (None: declines)
    (req,) = asked
    assert req.reason == "distillation" and req.optional and req.options == [horse]
    assert req.about == 1 and req.context["card"] == "ex_nihilo"
    assert [c.id for c in g.players[1].equips] == [horse] and drawn(g, "ex_nihilo") == 2  # nothing paid or copied
    assert "distillation" not in g.players[1].turn_usage  # (declined: still ready this turn)


def test_distillation_needs_a_card():
    g = heroes(None, "mr_liang", None, None)
    (x,) = give(g, 0, "ex_nihilo")
    g.phase = Phase.PLAY
    asked = []
    drive(g.use_card(0, x, []), script(choose_card=lambda r: asked.append(r)))
    assert asked == []  # nothing to pay with
    give(g, 1, "dodge")
    (x,) = give(g, 0, "ex_nihilo")
    drive(g.use_card(0, x, []), script(choose_card=lambda r: asked.append(r)))
    assert len(asked) == 1  # one card is enough


def test_distillation_of_a_delayed_trick_places_the_paid_card():
    g = heroes(None, "mr_liang", None, None)
    a, b = give(g, 1, "dodge", "strike")
    (x,) = give(g, 0, "indulgence")
    g.phase = Phase.PLAY
    drive(g.use_card(0, x, [2]), script(choose_card=a, choose_player=lambda r: 3))
    assert [c.id for c in g.players[3].judge] == [a] and g.judge_name(g.cards[a]) == "indulgence"
    assert hand_ids(g, 1) == [b]
    assert_cards_conserved(g)


def test_distillation_picks_its_own_targets():
    g = heroes(None, "mr_liang", None, None)
    a, b = give(g, 1, "strike", "strike")
    give(g, 3, "peach")
    (d,) = give(g, 2, "dodge")
    (sn,) = give(g, 0, "snatch")
    g.phase = Phase.PLAY
    players = []

    def player(req):
        players.append(req.options)
        return 2

    drive(g.use_card(0, sn, [3]), script(choose_card=lambda r: a if r.reason == "distillation" else r.default(), choose_player=player))
    assert players == [[2, 0]]  # within Liang's own reach (seat 3 has nothing left)
    assert hand_ids(g, 1) == [b, d] and g.players[2].hand == []


def test_distillation_only_in_the_users_play_phase():
    g = heroes(None, "mr_liang", None, None)
    give(g, 1, "dodge", "strike")
    (x,) = give(g, 0, "ex_nihilo")
    g.phase = Phase.DISCARD
    asked = []
    drive(g.use_card(0, x, []), script(choose_card=lambda r: asked.append(r)))
    assert asked == []


# ================================================================= Jeffery


def _island(g, target):
    drive(g.phase_play(g.players[0]), script(Play(skill="the_island", targets=(target,))))


def test_the_island_rest_heals_the_guest_and_jeffery_and_skips_their_turn():
    g = heroes("jeffery", None, None, None)
    g.players[0].hp = 2
    _island(g, 1)
    assert g.players[1].tokens == {"island": 1}
    g.players[1].hp = 2
    drive(g.trigger(Event.TURN_START, g.players[1]), script(choose_option="island_rest"))
    assert g.players[1].hp == 3 and g.players[0].hp == 3  # both heal
    assert g.players[1].skip_phases == {Phase.JUDGE, Phase.DRAW, Phase.PLAY, Phase.DISCARD}
    assert g.players[1].tokens == {}


def test_the_island_away_is_far_both_ways_until_their_next_turn():
    g = heroes("jeffery", None, None, None)
    g.players[0].hp = 2
    _island(g, 1)
    drive(g.trigger(Event.TURN_START, g.players[1]), script(choose_option="island_away"))
    assert g.distance(0, 1) == 100 and g.distance(1, 0) == 100 and g.distance(0, 2) == 2
    assert g.players[0].hp == 2  # (no healing for Jeffery this way)
    drive(g.trigger(Event.TURN_START, g.players[1]), pass_all)  # back next turn
    assert g.players[1].tokens == {} and g.distance(0, 1) == 1


def test_the_island_never_the_same_guest_twice_in_a_row():
    g = heroes("jeffery", None, None, None)
    _island(g, 1)
    g.players[1].tokens.clear()
    g.players[0].turn_usage.clear()  # a later turn
    assert skill_option(g, 0, "the_island").candidates == (2, 3)


def test_fake_death_skips_only_the_draw_phase_and_judges_damage():
    g = heroes("jeffery", None, None, None)
    asked = []

    def answer(req):
        asked.append(req.kind)
        return True if req.kind == "confirm" else req.default()

    drive(g.take_turn(0), answer)
    assert "play" in asked  # he still plays his turn...
    assert g.players[0].hand == []  # ...but draws nothing
    assert [e["phase"] for e in g.log if e["type"] == "phase_skipped"] == ["draw"]
    assert g.players[0].tokens == {"playing_dead": 1}
    g.current = 1
    stack_top(g, lambda c: c.is_red)
    drive(g.damage(1, 0, 1), pass_all)
    assert g.players[0].hp == 4  # red: prevented...
    assert len(g.players[0].hand) == 2 and drawn(g, "playing_dead") == 2  # ...and he draws 2 cards
    stack_top(g, lambda c: c.is_black)
    drive(g.damage(1, 0, 1), pass_all)
    assert g.players[0].hp == 3 and drawn(g, "playing_dead") == 2  # (black: hurt, no cards)


# ================================================================= content, test room, whole games


def test_custom_heroes_belong_to_our_own_factions():
    by_id = {h.id: str(h.kingdom) for h in HEROES}
    assert {h: by_id[h] for h in MODERN} == {
        "chairman": "red", "marks": "red", "mr_liang": "red", "kim": "red", "mao": "red",
        "donald": "blue", "biden": "blue", "diddy": "purple", "yilong_ma": "blue", "jensen_huang": "blue",
        "dario": "purple", "sam_altman": "purple", "jeffery": "purple",
    }
    assert {by_id[h.id] for h in HEROES if not h.custom} <= {"wei", "shu", "wu", "qun"}  # (classics unchanged)


def test_modern_heroes_have_names_in_both_languages():
    en, zh = content_info(STANDARD, "en"), content_info(STANDARD, "zh")
    names = {h["id"]: h["name"] for h in zh["heroes"]}
    assert [names[h] for h in MODERN] == [
        "主习", "马克思", "梁武锋", "金三胖", "毛", "川建国", "败登", "马一龙", "黄仁勋", "奥特曼", "达里奥", "杰弗里", "滴滴",
    ]
    assert en["skills"]["whats_up_beijing"]["title"] == "What's up Beijing!"
    assert en["skills"]["whats_up_beijing"]["tags"] == ["lord", "limited"]
    assert zh["skills"]["slippery"]["title"] == "润滑"  # the status a Baby Oil marker gives
    # The Chairman: Aura Farmer earns the aura tokens, Do Nothing, Win spends them.
    assert [s["id"] for s in {h["id"]: h for h in en["heroes"]}["chairman"]["skills"]] == [
        "aura_farmer", "do_nothing_win", "whats_up_beijing",
    ]
    assert en["skills"]["aura_farmer"]["title"] == "Aura Farmer" and en["skills"]["do_nothing_win"]["title"] == "Do Nothing, Win"
    assert zh["skills"]["aura_farmer"]["title"] == "刷气场" and zh["skills"]["do_nothing_win"]["title"] == "躺赢"
    assert "气场" in zh["skills"]["do_nothing_win"]["text"] and "Aura" in en["skills"]["do_nothing_win"]["text"]
    assert "top 2 cards" in en["skills"]["do_nothing_win"]["text"] and "牌堆顶的两张牌" in zh["skills"]["do_nothing_win"]["text"]


def test_test_room_sets_aura_tokens():
    g = heroes("chairman", None, None, None)
    set_tokens(g, 0, "aura", 3)
    assert g.players[0].tokens == {"aura": 3}
    set_tokens(g, 0, "aura", 0)
    assert g.players[0].tokens == {}
    with pytest.raises(ValueError):
        set_tokens(g, 0, "aura", 5)
    with pytest.raises(ValueError):
        set_tokens(g, 0, "chill", 1)  # (the old name)
    with pytest.raises(ValueError):
        set_tokens(g, 0, "sanction_strike", 1)


@pytest.mark.parametrize("seed", range(40))
def test_whole_games_with_the_modern_heroes(seed):
    start = seed % len(MODERN)
    heroes_ = [*MODERN[start:], *MODERN[:start]][:5]
    g = new_game(5, seed, heroes=heroes_, battle=seed % 2 == 1)
    bots = [SmartBot(seed + i) if (i + seed) % 3 else SimpleBot(seed + i) for i in range(5)]
    result = play_game(g, bots)
    assert result.side in ("lord", "rebel", "spy", "draw")
    assert_cards_conserved(g)
