"""The AI founders: Sam Altman, Dario, Jensen Huang."""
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


def test_ram_overflow_counts_every_weapon_on_the_table_up_to_three():
    g = heroes("sam_altman", None, None, None)
    me = g.players[0]
    assert g.hand_limit(me) == 3
    equip(g, 1, "crossbow")
    assert g.hand_limit(me) == 4  # anyone's weapons count
    equip(g, 2, "stone_axe")
    assert g.hand_limit(me) == 5
    equip(g, 0, "halberd")
    assert g.hand_limit(me) == 6
    equip(g, 3, "kirin_bow")
    assert g.hand_limit(me) == 6  # at most +3
    equip(g, 1, "plus_horse")  # (horses and armor don't)
    assert g.hand_limit(me) == 6



def test_ram_overflow_shows_a_ram_token_per_extra_card():
    g = heroes("sam_altman", None, None, None)
    me = g.players[0]
    axe = next(c.id for c in g.draw_pile if c.name == "stone_axe")
    bow = next(c.id for c in g.draw_pile if c.name == "kirin_bow")
    drive(g.move_cards([axe], Zone.EQUIP, 1, reason="equip"), lambda r: None)
    assert me.tokens.get("ram") == 1
    drive(g.move_cards([bow], Zone.EQUIP, 2, reason="equip"), lambda r: None)
    assert me.tokens.get("ram") == 2 == g.hand_limit(me) - me.hp
    drive(g.move_cards([axe], Zone.DISCARD_PILE, reason="discard"), lambda r: None)
    assert me.tokens.get("ram") == 1
    drive(g.move_cards([bow], Zone.DISCARD_PILE, reason="discard"), lambda r: None)
    assert "ram" not in me.tokens

def _stack(g, *preds):
    """Put cards matching `preds` on top of the deck, the first one on top."""
    ids = []
    for pred in reversed(preds):
        ids.append(stack_top(g, lambda c, pred=pred: pred(c) and c.id not in ids))
    return list(reversed(ids))


def _draw_phase(g, seat=0):
    """Sam's draw phase, start to finish (the extra card, the judgments, the usual 2)."""
    g.current = seat
    return g.phase_draw(g.players[seat])


def test_probabilistic_model_shows_an_extra_card_then_keeps_judgments_of_its_suit():
    g = heroes("sam_altman", None, None, None)
    shown, same, same2, other = _stack(
        g,
        lambda c: c.suit == Suit.HEART,
        lambda c: c.suit == Suit.HEART,
        lambda c: c.suit == Suit.HEART,
        lambda c: c.suit == Suit.SPADE,
    )
    asked = []
    drive(_draw_phase(g), lambda r: asked.append((r.reason, r.context.get("step"))) or True)
    hand = hand_ids(g, 0)
    assert hand[:3] == [shown, same, same2]  # the shown card, then each ♥ judgment after it
    assert g.cards[other] in g.discard_pile  # a ♠: the run ends
    assert len(hand) == 3 + 2  # ...and his usual 2 cards
    assert [e["hit"] for e in g.log if e["type"] == "judge_result"] == [True, True, False]
    draw = next(e for e in g.log if e["type"] == "draw" and e["reason"] == "probabilistic_model")
    assert draw["cards"][0]["id"] == shown  # face up for everyone
    # optional throughout: asked to draw, then before every judgment (always about ♥)
    assert asked == [("probabilistic_model", None)] + [("probabilistic_model", "judge")] * 3
    assert draw.get("shown") is True  # (the table announces it)
    (keep,) = [e for e in g.log if e["type"] == "keep"]  # ...and the judgment cards he won, together
    assert [c["id"] for c in keep["cards"]] == [same, same2]
    assert_cards_conserved(g)


def test_the_game_holds_after_a_judgment_until_the_table_has_shown_it():
    """With beats on (the live room), a failed judgment is shown before his usual 2 cards come:
    the game stops right after the result, and only then goes on."""
    from engine import Beat
    from net.pacing import is_moment

    g = heroes("sam_altman", None, None, None)
    _stack(g, lambda c: c.suit == Suit.HEART, lambda c: c.suit == Suit.SPADE)  # shown ♥, then a ♠: fails
    g.beat_on = is_moment
    gen, reply, beats = _draw_phase(g), None, []
    while True:
        try:
            req = gen.send(reply)
        except StopIteration:
            break
        if isinstance(req, Beat):
            beats.append([e["type"] for e in g.log])
            reply = None
        else:
            reply = True
    judged = next(b for b in beats if "judge_result" in b)
    assert judged[-1] in ("judge_result", "keep")  # held right after the result...
    usual = [e for e in g.log if e["type"] == "draw" and e.get("count") == 2]
    assert usual and g.log.index(usual[0]) >= len(judged)  # ...before his usual 2 cards are drawn
    assert any("draw" in b for b in beats)  # (and the face-up extra card was held for too)


def test_beats_are_off_unless_turned_on():
    g = heroes("sam_altman", None, None, None)
    assert g.beat_on is None
    drive(_draw_phase(g), lambda r: True)  # (drive would see a Beat as a question otherwise)


def test_probabilistic_model_compares_with_the_shown_card_every_time():
    g = heroes("sam_altman", None, None, None)
    shown, same, near = _stack(
        g, lambda c: c.suit == Suit.CLUB, lambda c: c.suit == Suit.CLUB, lambda c: c.suit == Suit.SPADE
    )
    drive(_draw_phase(g), lambda r: True)
    assert hand_ids(g, 0)[:2] == [shown, same]
    assert g.cards[near] in g.discard_pile  # ♠ isn't ♣ (same colour isn't enough)


def test_probabilistic_model_is_optional_at_every_step():
    g = heroes("sam_altman", None, None, None)
    drive(_draw_phase(g), script(confirm=False))  # no: just his usual 2 cards
    assert len(hand_ids(g, 0)) == 2
    assert not [e for e in g.log if e.get("reason") == "probabilistic_model"]

    g = heroes("sam_altman", None, None, None)
    (shown,) = _stack(g, lambda c: True)
    answers = iter([True, False])  # draw the extra card, but don't judge
    drive(_draw_phase(g), lambda r: next(answers) if r.kind == "confirm" else r.default())
    assert hand_ids(g, 0)[0] == shown and len(hand_ids(g, 0)) == 3
    assert not [e for e in g.log if e["type"] == "judge_result"]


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


def test_safety_strikes_once_a_round_other_cards_without_limit():
    g = dario()
    g.players[1].strikes_used = 1  # spent his own Strike already: Safety's don't count
    mine = give(g, 1, "strike", "strike")
    asked = []
    for _ in range(2):
        (theirs,) = give(g, 0, "strike")
        drive(g.use_card(0, theirs, [2]), safety(Play(mine[0], (2,)), asked))
    assert len(asked) == 1 and g.players[2].hp == 2  # the second Strike went through
    nihil = give(g, 1, "ex_nihilo", "ex_nihilo")
    for i in range(2):
        drive(g.use_card(0, give(g, 0, "ex_nihilo")[0], []), safety(Play(nihil[i])))
    assert sum(1 for e in g.log if e["type"] == "voided" and e["reason"] == "safety") == 3
    drive(g.trigger(Event.TURN_START, g.players[1]), pass_all)  # his turn: a new round
    drive(g.use_card(0, give(g, 0, "strike")[0], [2]), safety(Play(mine[1], (2,)), asked))
    assert len(asked) == 2


def test_safety_offer_is_sent_to_clients_with_its_reason():
    g = dario()
    (theirs,) = give(g, 0, "strike")
    give(g, 1, "strike")
    seen = []
    drive(g.use_card(0, theirs, [2]), safety(None, seen))
    d = request_to_dict(seen[0])
    assert (d["kind"], d["reason"], d["about"]) == ("play", "safety", 0) and d["context"]["card"]["name"] == "strike"


def test_token_reset_draws_one_at_the_start_of_his_end_phase_if_he_wants():
    g = dario()
    g.current = 1
    drive(end_phase(g), script(confirm=True))
    assert drawn(g, "token_reset") == 1 and len(g.players[1].hand) == 1
    assert any(e["type"] == "skill" and e["skill"] == "token_reset" for e in g.log)
    drive(end_phase(g), script(confirm=False))
    assert drawn(g, "token_reset") == 1  # declined
    g.current = 0  # someone else's end phase: nothing
    asked = []
    drive(end_phase(g), lambda r: asked.append(r) or r.default())
    assert asked == [] and drawn(g, "token_reset") == 1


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


# ---- Supply Chain


def test_supply_chain_takes_a_black_judgment_card_when_others_put_on_equipment():
    g = jensen()
    (bow,) = give(g, 2, "crossbow")
    top = stack_top(g, lambda c: c.is_black)
    drive(g.use_card(2, bow, []), pass_all)
    assert hand_ids(g, 0) == [top]  # the judgment card...
    assert [c.id for c in g.players[2].equips] == [bow]  # ...the equipment stays on
    assert any(e["type"] == "judge_result" and e["reason"] == "supply_chain" and e["hit"] for e in g.log)
    assert_cards_conserved(g)


def test_supply_chain_red_judgment_gives_nothing():
    g = jensen()
    (horse,) = give(g, 1, "plus_horse")
    top = stack_top(g, lambda c: c.is_red)
    drive(g.use_card(1, horse, []), pass_all)
    assert [c.id for c in g.players[1].equips] == [horse] and g.players[0].hand == []
    assert g.cards[top] in g.discard_pile


def test_supply_chain_not_on_his_own_equipment():
    g = jensen()
    (bow,) = give(g, 0, "crossbow")
    drive(g.use_card(0, bow, []), pass_all)
    assert [c.id for c in g.players[0].equips] == [bow]
    assert not any(e["type"] == "judge" for e in g.log)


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
    others = ["sima_yi", "zhou_yu", "gan_ning", "diddy", "donald", "chairman"]
    ids = ["jensen_huang", *[others[(seed + i) % len(others)] for i in range(4)]]
    ids = ids[seed % 5:] + ids[: seed % 5]
    g = new_game(5, seed, heroes=ids, battle=battle)
    bots = [SmartBot(seed + i) if (i + seed) % 3 else SimpleBot(seed + i) for i in range(5)]
    result = play_game(g, bots)
    assert result.side in ("lord", "rebel", "spy", "draw")
    assert_cards_conserved(g)
    assert all(g.location[cid][0] == Zone.EQUIP for cid in g.equip_as)  # nothing stays converted off the table
