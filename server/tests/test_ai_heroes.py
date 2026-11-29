"""The AI founders: Sam Altman, Dario, Jensen Huang, Lisa Su."""
import pytest

from bots import SimpleBot, SmartBot
from content.standard import new_game
from engine import EquipSlot, Event, GameOver, Phase, Play, PlayRequest, Suit, Zone
from engine.driver import drive, play_game
from engine.view import view_for
from net.protocol import request_to_dict

from .helpers import L, R, S, Y, assert_cards_conserved, equip, give, give_where, level_lord, pass_all, stack_top
from .test_heroes import drawn, equip_where, hand_ids, heroes, script, skill_names, skill_option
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


def dario(battle=False):
    """Dario in seat 1; seat 0 (the Lord) is taking their turn."""
    g = level_lord(new_game(4, 0, [L, Y, R, S], heroes=[None, "dario", None, None], battle=battle))
    g.current = 0
    return g


def safety(play, asked=None):
    """Answer Dario's Safety offer with `play` (None = pass), recording the offer."""

    def answer(req):
        if isinstance(req, PlayRequest) and req.reason == "safety":
            if asked is not None:
                asked.append(req)
            return play
        return req.default()

    return answer


def test_safety_cancels_their_strike_and_dario_uses_his_own_on_targets_he_picks():
    g = dario()
    (theirs,) = give(g, 0, "strike")
    (mine,) = give(g, 1, "strike")
    asked = []
    drive(g.use_card(0, theirs, [2]), safety(Play(mine, (0,)), asked))
    (req,) = asked
    assert req.about == 0 and req.context["card"]["name"] == "strike" and req.context["targets"] == [2]
    assert set(req.options) == {mine} and set(req.options[mine].candidates) == {0, 2}  # his own range
    assert g.players[2].hp == 4  # theirs had no effect...
    assert g.players[0].hp == 3  # ...his hit the Lord instead
    assert g.players[0].strikes_used == 1  # (theirs still counts as used)
    assert g.players[1].strikes_used == 0  # (his doesn't count)
    kinds = [(e["type"], e.get("seat"), e.get("skill") or e.get("reason")) for e in g.log if e["type"] in ("use", "skill", "voided")]
    assert kinds == [("use", 0, None), ("skill", 1, "safety"), ("voided", 0, "safety"), ("use", 1, None)]
    assert g.cards[theirs] in g.discard_pile and g.cards[mine] in g.discard_pile
    assert_cards_conserved(g)


def test_safety_is_optional():
    g = dario()
    (theirs,) = give(g, 0, "strike")
    (mine,) = give(g, 1, "strike")
    drive(g.use_card(0, theirs, [2]), safety(None))
    assert g.players[2].hp == 3 and mine in hand_ids(g, 1)
    assert not any(e["type"] == "voided" for e in g.log)


def test_safety_needs_the_same_card_and_their_own_turn():
    g = dario()
    give(g, 1, "dodge", "peach")  # nothing named Strike
    asked = []
    drive(g.use_card(0, give(g, 0, "strike")[0], [3]), safety(None, asked))
    assert asked == []
    give(g, 1, "strike")
    g.current = 2  # not seat 0's turn: a Strike they use now isn't Safety's business
    drive(g.use_card(0, give(g, 0, "strike")[0], [3]), safety(None, asked))
    assert asked == []
    g.current = 1  # nor is Dario's own card
    drive(g.use_card(1, give(g, 1, "strike")[0], [2]), safety(None, asked))
    assert asked == []


def test_safety_matches_by_name_a_fire_strike_is_a_strike():
    g = dario(battle=True)
    fire = give_where(g, 0, lambda c: c.name == "strike" and c.nature == "fire")
    mine = give_where(g, 1, lambda c: c.name == "strike" and c.nature == "normal")
    drive(g.use_card(0, fire, [2]), safety(Play(mine, (2,))))
    dmg = [e for e in g.log if e["type"] == "damage"]
    assert [(d["source"], d["nature"]) for d in dmg] == [(1, "normal")]


def test_safety_answers_tricks_with_targets_of_his_choosing():
    g = dario()
    (theirs,) = give(g, 0, "ex_nihilo")
    (mine,) = give(g, 1, "ex_nihilo")
    drive(g.use_card(0, theirs, []), safety(Play(mine)))
    assert drawn(g, "ex_nihilo") == 2 and len(g.players[0].hand) == 0 and len(g.players[1].hand) == 2
    g = dario()
    victim = equip(g, 2, "crossbow")
    target = equip(g, 3, "eight_trigrams")
    (theirs,) = give(g, 0, "dismantle")
    (mine,) = give(g, 1, "dismantle")
    drive(g.use_card(0, theirs, [2]), lambda r: Play(mine, (3,)) if isinstance(r, PlayRequest) else target if r.kind == "choose_card" else r.default())
    assert victim in [c.id for c in g.players[2].equips] and g.cards[target] in g.discard_pile


def test_safety_never_answers_equipment_or_delayed_tricks():
    g = dario()
    give(g, 1, "crossbow", "indulgence")
    asked = []
    drive(g.use_card(0, give(g, 0, "crossbow")[0], []), safety(None, asked))
    drive(g.use_card(0, give(g, 0, "indulgence")[0], [2]), safety(None, asked))
    assert asked == []


def test_safety_has_no_limit_and_his_strikes_are_free():
    g = dario()
    g.players[1].strikes_used = 1  # spent his own Strike already: Safety's don't count
    mine = give(g, 1, "strike", "strike")
    for i in range(2):
        (theirs,) = give(g, 0, "strike")
        drive(g.use_card(0, theirs, [2]), safety(Play(mine[i], (2,))))
    assert g.players[2].hp == 2 and g.players[1].hand == []
    assert sum(1 for e in g.log if e["type"] == "voided" and e["reason"] == "safety") == 2


def test_safety_offer_is_sent_to_clients_with_its_reason():
    g = dario()
    (theirs,) = give(g, 0, "strike")
    give(g, 1, "strike")
    seen = []
    drive(g.use_card(0, theirs, [2]), safety(None, seen))
    d = request_to_dict(seen[0])
    assert (d["kind"], d["reason"], d["about"]) == ("play", "safety", 0) and d["context"]["card"]["name"] == "strike"


def test_token_set_draws_one_at_the_start_of_his_end_phase_if_he_wants():
    g = dario()
    g.current = 1
    drive(end_phase(g), script(confirm=True))
    assert drawn(g, "token_set") == 1 and len(g.players[1].hand) == 1
    assert any(e["type"] == "skill" and e["skill"] == "token_set" for e in g.log)
    drive(end_phase(g), script(confirm=False))
    assert drawn(g, "token_set") == 1  # declined
    g.current = 0  # someone else's end phase: nothing
    asked = []
    drive(end_phase(g), lambda r: asked.append(r) or r.default())
    assert asked == [] and drawn(g, "token_set") == 1


def test_bots_use_safety_on_enemies_only():
    g = dario()  # Dario is the Loyalist: the Lord is a friend, the Rebel an enemy
    (mine,) = give(g, 1, "strike")
    (theirs,) = give(g, 0, "strike")
    drive(g.use_card(0, theirs, [2]), lambda r: SmartBot(0)(g, r))
    assert not any(e["type"] == "voided" for e in g.log) and mine in hand_ids(g, 1)
    g.current = 2  # the Rebel's turn: their Strike at the Lord gets cancelled
    (rebels,) = give(g, 2, "strike")
    drive(g.use_card(2, rebels, [1]), lambda r: SmartBot(0)(g, r))
    assert any(e["type"] == "voided" and e["reason"] == "safety" for e in g.log)
    assert mine not in hand_ids(g, 1)

# ================================================================= Jensen Huang


def jensen(*others, battle=False, seed=0):
    """Jensen in seat 0 (the Lord), the given heroes after him."""
    ids = ["jensen_huang", *others, *[None] * (3 - len(others))]
    return level_lord(new_game(4, seed, [L, Y, R, S], heroes=ids, battle=battle))


def black(g, seat, name="strike"):
    return give_where(g, seat, lambda c: c.name == name and c.is_black and c.nature == "normal")


def wear(g, cid, armor, seat=0):
    """Jensen uses Leather Jacket: `cid` from his hand, worn as `armor`."""
    asked = []

    def pick(req):
        asked.append(req)
        return armor

    drive(g.phase_play(g.players[seat]), script(Play(skill="leather_jacket", cards=(cid,)), choose_option=pick))
    return asked


def armor_of(g, seat=0):
    return g.equip_in(g.players[seat], EquipSlot.ARMOR)


# ---- Leather Jacket


def test_leather_jacket_wears_a_black_hand_card_as_the_chosen_armor():
    g = jensen()
    s = black(g, 0)
    wear(g, s, "benevolent_shield")
    card = armor_of(g)
    assert card.id == s and g.equip_name(card) == "benevolent_shield"
    assert g.weapon_def(g.players[0]) is None and dict(g.equip_defs(g.players[0]))[card].name == "benevolent_shield"
    # everyone sees the armor; the real card underneath is named too
    seen = view_for(g, 2)["players"][0]["equips"]
    assert [(e["name"], e["real"]) for e in seen] == [("benevolent_shield", "strike")]
    logged = next(e for e in g.log if e["type"] == "equip")
    assert (logged["card"]["name"], logged["card"]["real"], logged["slot"]) == ("benevolent_shield", "strike", "armor")
    assert any(e["type"] == "skill" and e["skill"] == "leather_jacket" for e in g.log)
    # ...and it works as that armor: a black Strike does nothing to him
    hit = black(g, 2)
    drive(g.use_card(2, hit, [0]), pass_all)
    assert g.players[0].hp == 4
    assert any(e["type"] == "blocked" and e["reason"] == "benevolent_shield" for e in g.log)
    assert_cards_conserved(g)


def test_leather_jacket_only_takes_black_hand_cards_and_has_no_turn_limit():
    g = jensen()
    give_where(g, 0, lambda c: c.is_red)
    assert "leather_jacket" not in active(g, 0)  # red only
    equipped = equip_where(g, 0, lambda c: c.is_black)
    a, b = black(g, 0), black(g, 0)
    opt = skill_option(g, 0, "leather_jacket")
    assert set(opt.cards) == {a, b} and equipped not in opt.cards  # black hand cards only
    wear(g, a, "eight_trigrams")
    assert "leather_jacket" in active(g, 0)  # again, the same turn
    wear(g, b, "benevolent_shield")  # replaces the first: it's discarded, a Strike again
    assert armor_of(g).id == b and g.equip_name(armor_of(g)) == "benevolent_shield"
    assert g.cards[a] in g.discard_pile and a not in g.equip_as
    assert_cards_conserved(g)


def test_leather_jacket_choices_rattan_only_in_battle_never_silver_lion():
    g = jensen()
    (req,) = wear(g, black(g, 0), "eight_trigrams")
    assert req.choices == ["eight_trigrams", "benevolent_shield"]
    g = jensen(battle=True)
    (req,) = wear(g, black(g, 0), "rattan_armor")
    assert req.choices == ["eight_trigrams", "benevolent_shield", "rattan_armor"]
    assert "silver_lion" not in req.choices
    # rattan: an ordinary Strike does nothing, a red one included
    red = give_where(g, 2, lambda c: c.name == "strike" and c.is_red and c.nature == "normal")
    drive(g.use_card(2, red, [0]), pass_all)
    assert g.players[0].hp == 4


def test_leather_jacket_replaces_real_armor():
    g = jensen()
    real = equip(g, 0, "eight_trigrams")
    wear(g, black(g, 0), "benevolent_shield")
    assert g.cards[real] in g.discard_pile and len(g.players[0].equips) == 1


def test_a_worn_card_acts_as_eight_trigrams():
    g = jensen()
    wear(g, black(g, 0), "eight_trigrams")
    stack_top(g, lambda c: c.is_red)
    drive(g.use_card(2, black(g, 2), [0]), script(confirm=True))
    assert g.players[0].hp == 4
    assert any(e["type"] == "judge_result" and e["reason"] == "eight_trigrams" and e["hit"] for e in g.log)


def test_silver_lion_worn_as_other_armor_neither_reduces_nor_heals():
    g = jensen(battle=True)
    lion = give_where(g, 0, lambda c: c.name == "silver_lion")
    assert g.cards[lion].is_black
    wear(g, lion, "benevolent_shield")
    drive(g.damage(2, 0, 2), pass_all)
    assert g.players[0].hp == 2  # no Silver Lion: 2 damage stays 2
    wear(g, black(g, 0), "eight_trigrams")  # the Lion leaves as a Benevolent Shield
    assert g.players[0].hp == 2 and g.cards[lion] in g.discard_pile
    assert not any(e["type"] == "recover" for e in g.log)
    # (a real Silver Lion still heals when it leaves)
    g2 = jensen(battle=True)
    equip(g2, 0, "silver_lion")
    g2.players[0].hp = 2
    wear(g2, black(g2, 0), "eight_trigrams")
    assert g2.players[0].hp == 3


def test_a_worn_card_is_its_real_card_again_once_it_leaves():
    g = jensen()
    s = black(g, 0)
    wear(g, s, "eight_trigrams")
    snatch = give(g, 1, "snatch")[0]
    drive(g.use_card(1, snatch, [0]), script(choose_card=s))
    assert s in hand_ids(g, 1) and s not in g.equip_as
    assert s in g.play_options(g.players[1])  # a Strike in their hand, usable as one
    assert view_for(g, 1)["hand"][-1]["name"] == "strike" and "real" not in view_for(g, 1)["hand"][-1]


# ---- Honeypot


def _indulge(g, seat=0, converted=False):
    if converted:  # a Diamond placed as Indulgence
        cid = give_where(g, 2, lambda c: c.suit == Suit.DIAMOND)
        g._raw_move(cid, Zone.JUDGE, seat)
        g.judge_as[cid] = "indulgence"
    else:
        (cid,) = give(g, 2, "indulgence")
        g._raw_move(cid, Zone.JUDGE, seat)
    return cid


@pytest.mark.parametrize("converted", [False, True])
def test_honeypot_indulgence_takes_effect_without_a_judgment(converted):
    g = jensen("sima_yi")  # Sima Yi's Bend Fate never gets a judgment to change
    give(g, 1, "peach")  # (a card he could change one with)
    stack_top(g, lambda c: c.suit == Suit.HEART)  # a judgment would have saved him
    _indulge(g, converted=converted)
    asked = []
    drive(g.phase_judge(g.players[0]), lambda r: asked.append(r) or r.default())
    assert Phase.PLAY in g.players[0].skip_phases
    assert not any(e["type"] in ("judge", "judge_result") for e in g.log)
    assert any(e["type"] == "skill" and e["skill"] == "honeypot" for e in g.log)
    assert asked == []  # no judgment to change, no Nullify window
    assert_cards_conserved(g)


def test_honeypot_indulgence_cannot_be_nullified():
    g = jensen()
    (nul,) = give(g, 1, "nullify")
    (own,) = give(g, 0, "nullify")
    _indulge(g)
    asked = []
    drive(g.phase_judge(g.players[0]), lambda r: asked.append(r) or (r.options[0] if r.options else r.default()))
    assert asked == []  # nobody is even offered the chance
    assert Phase.PLAY in g.players[0].skip_phases
    assert nul in hand_ids(g, 1) and own in hand_ids(g, 0)
    assert any(e["type"] == "skill" and e["skill"] == "honeypot" for e in g.log)


def test_honeypot_indulgence_can_be_dismantled_first():
    g = jensen()
    ind = _indulge(g)
    (dis,) = give(g, 1, "dismantle")
    drive(g.use_card(1, dis, [0]), script(choose_card=ind))
    drive(g.phase_judge(g.players[0]), pass_all)
    assert Phase.PLAY not in g.players[0].skip_phases


def test_honeypot_leaves_other_delayed_tricks_to_the_judgment():
    g = jensen(battle=True)
    (ss,) = give(g, 2, "supply_shortage")
    g._raw_move(ss, Zone.JUDGE, 0)
    stack_top(g, lambda c: c.suit == Suit.CLUB)
    drive(g.phase_judge(g.players[0]), pass_all)
    assert Phase.DRAW not in g.players[0].skip_phases
    assert any(e["type"] == "judge_result" and e["reason"] == "supply_shortage" for e in g.log)


# ---- Shovel Seller


def test_shovel_seller_draws_when_his_equipment_is_dismantled_or_snatched():
    g = jensen()
    armor, horse = equip(g, 0, "eight_trigrams"), equip(g, 0, "plus_horse")
    (dis,) = give(g, 2, "dismantle")
    drive(g.use_card(2, dis, [0]), script(choose_card=armor))
    assert drawn(g, "shovel_seller") == 1
    (sn,) = give(g, 1, "snatch")
    drive(g.use_card(1, sn, [0]), script(choose_card=horse))
    assert drawn(g, "shovel_seller") == 2 and horse in hand_ids(g, 1)
    assert_cards_conserved(g)


def test_shovel_seller_borrowed_sword_takes_his_weapon():
    g = jensen()
    sword = equip(g, 0, "crossbow")
    (bs,) = give(g, 1, "borrowed_sword")
    drive(g.use_card(1, bs, [0]), script(choose_player=1))  # he has no Strike: hands it over
    assert sword in hand_ids(g, 1) and drawn(g, "shovel_seller") == 1


def test_shovel_seller_frost_blade_and_kirin_bow():
    g = jensen()
    a, b = equip(g, 0, "plus_horse"), equip(g, 0, "minus_horse")
    equip(g, 1, "frost_blade")
    drive(g.use_card(1, give(g, 1, "strike")[0], [0]), script(confirm=True, choose_card=lambda r: r.options[0]))
    assert g.players[0].equips == [] and drawn(g, "shovel_seller") == 2  # one per card
    g = jensen()
    horse = equip(g, 0, "plus_horse")
    equip(g, 2, "kirin_bow")
    drive(g.use_card(2, give(g, 2, "strike")[0], [0]), script(choose_card=horse))
    assert g.cards[horse] in g.discard_pile and drawn(g, "shovel_seller") == 1


def test_shovel_seller_tit_for_tat_and_benchmark_take_his_equipment():
    g = jensen("sima_yi")
    armor = equip(g, 0, "eight_trigrams")
    drive(g.damage(0, 1, 1), script(confirm=True, choose_card=armor))
    assert armor in hand_ids(g, 1) and drawn(g, "shovel_seller") == 1
    g = jensen("lisa_su")
    horse = equip(g, 0, "plus_horse")
    high = give_where(g, 1, lambda c: c.rank == 13)
    low = give_where(g, 0, lambda c: c.rank == 2)
    drive(
        g.phase_play(g.players[1]),
        script(Play(skill="benchmark", targets=(0,)), discard=lambda r: [high] if r.seat == 1 else [low], choose_card=horse),
    )
    assert horse in hand_ids(g, 1) and drawn(g, "shovel_seller") == 1


def test_shovel_seller_ignores_his_own_replacements_discards_and_costs():
    g = jensen()
    old = equip(g, 0, "crossbow")
    (new,) = give(g, 0, "stone_axe")
    drive(g.use_card(0, new, []), pass_all)  # replaces his own weapon
    wear(g, black(g, 0), "eight_trigrams")
    wear(g, black(g, 0), "benevolent_shield")  # replaces his own (worn) armor
    horse = equip(g, 0, "plus_horse")
    drive(g.discard(0, [horse], reason="tariff_penalty"), pass_all)  # a discard he makes himself
    assert g.cards[old] in g.discard_pile and drawn(g, "shovel_seller") == 0
    # other players losing their equipment isn't his business either
    theirs = equip(g, 2, "eight_trigrams")
    (dis,) = give(g, 1, "dismantle")
    drive(g.use_card(1, dis, [2]), script(choose_card=theirs))
    assert drawn(g, "shovel_seller") == 0


def test_shovel_seller_not_on_death():
    g = jensen()
    equip(g, 0, "crossbow")
    equip(g, 0, "plus_horse")
    g.players[0].hp = 1
    with pytest.raises(GameOver):
        drive(g.damage(2, 0, 1), pass_all)  # the Lord falls: his equipment goes with him
    assert drawn(g, "shovel_seller") == 0


# ---- bots


def test_smart_bot_reads_the_worn_armor():
    g = jensen()
    wear(g, black(g, 0), "benevolent_shield")
    bot = SmartBot(0)
    assert bot._blocked(g, 2, black(g, 2), 0)  # a black Strike: the worn shield stops it
    red = give_where(g, 2, lambda c: c.name == "strike" and c.is_red)
    assert not bot._blocked(g, 2, red, 0)


def test_smart_bot_wears_one_armor_and_does_not_keep_swapping():
    g = jensen()
    for _ in range(5):
        black(g, 0)
    bot = SmartBot(0)
    drive(g.phase_play(g.players[0]), lambda r: bot(g, r))
    equips = [e for e in g.log if e["type"] == "equip"]
    assert len(equips) == 1 and g.equip_name(armor_of(g)) == "eight_trigrams"
    # next turn, already in its best armor: no swapping at all
    g.turn_number += 1
    g.players[0].turn_usage.clear()
    drive(g.phase_play(g.players[0]), lambda r: bot(g, r))
    assert len([e for e in g.log if e["type"] == "equip"]) == 1


def test_smart_bot_swaps_at_most_once_a_turn_for_a_better_armor():
    g = jensen()
    equip(g, 0, "benevolent_shield")
    for _ in range(5):
        black(g, 0)
    bot = SmartBot(0)
    drive(g.phase_play(g.players[0]), lambda r: bot(g, r))
    assert len([e for e in g.log if e["type"] == "equip"]) == 1  # Eight Trigrams beats the shield, once
    assert g.equip_name(armor_of(g)) == "eight_trigrams"


@pytest.mark.parametrize("battle", [False, True])
@pytest.mark.parametrize("seed", range(12))
def test_whole_bot_games_with_jensen(seed, battle):
    others = ["sima_yi", "lisa_su", "gan_ning", "diddy", "donald", "chairman"]
    ids = ["jensen_huang", *[others[(seed + i) % len(others)] for i in range(4)]]
    ids = ids[seed % 5:] + ids[: seed % 5]
    g = new_game(5, seed, heroes=ids, battle=battle)
    bots = [SmartBot(seed + i) if (i + seed) % 3 else SimpleBot(seed + i) for i in range(5)]
    result = play_game(g, bots)
    assert result.side in ("lord", "rebel", "spy", "draw")
    assert_cards_conserved(g)
    assert all(g.location[cid][0] == Zone.EQUIP for cid in g.equip_as)  # nothing stays converted off the table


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
