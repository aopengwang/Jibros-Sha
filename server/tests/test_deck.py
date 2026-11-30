"""The deck running low: the discard pile is shuffled back in, and the game carries on."""
import pytest

from engine import GameOver, Zone
from engine.driver import drive

from .helpers import assert_cards_conserved, game4, pass_all


def _shrink_deck(g, keep: int, discard: int) -> list[int]:
    """Leave `keep` cards in the deck (returned, top first) and put `discard` in the discard
    pile; the rest go to seat 3's hand, out of the way."""
    while len(g.draw_pile) > keep + discard:
        g._raw_move(g.draw_pile[0].id, Zone.HAND, 3)
    for _ in range(discard):
        g._raw_move(g.draw_pile[0].id, Zone.DISCARD_PILE)
    return [c.id for c in reversed(g.draw_pile)]


def test_drawing_more_than_the_deck_shuffles_the_discard_pile_in_underneath():
    g = game4()
    left = _shrink_deck(g, keep=1, discard=10)
    discarded = {c.id for c in g.discard_pile}
    drive(g.draw(0, 3), pass_all)
    hand = [c.id for c in g.players[0].hand]
    assert len(hand) == 3
    assert hand[0] == left[0]  # the card that was left is dealt first...
    assert set(hand[1:]) <= discarded  # ...then the shuffled discards make up the rest
    assert g.discard_pile == [] and len(g.draw_pile) == 10 - 2
    assert {c.id for c in g.draw_pile} <= discarded
    assert [e["draw_pile"] for e in g.log if e["type"] == "reshuffle"] == [11]  # (1 left + 10 back)
    assert_cards_conserved(g)


def test_no_reshuffle_while_the_deck_has_enough():
    g = game4()
    left = _shrink_deck(g, keep=3, discard=10)
    drive(g.draw(0, 3), pass_all)
    assert [c.id for c in g.players[0].hand] == left
    assert len(g.discard_pile) == 10 and not any(e["type"] == "reshuffle" for e in g.log)


def test_a_judgment_on_an_empty_deck_reshuffles_too():
    g = game4()
    _shrink_deck(g, keep=0, discard=5)
    out = []

    def run():
        out.append((yield from g.judge(0, "indulgence", lambda c: True)))

    drive(run(), pass_all)
    assert out and any(e["type"] == "reshuffle" for e in g.log)
    assert len(g.discard_pile) == 1  # (just the judgment card, back on the pile afterwards)
    assert_cards_conserved(g)


def test_reshuffles_keep_happening_over_a_long_game():
    g = game4()
    _shrink_deck(g, keep=2, discard=4)
    for _ in range(3):  # draw, discard, draw again: each time the discards come back
        drive(g.draw(0, 4), pass_all)
        drive(g.discard(0, [c.id for c in g.players[0].hand]), pass_all)
    assert sum(1 for e in g.log if e["type"] == "reshuffle") >= 2
    assert_cards_conserved(g)


def test_when_even_the_discard_pile_cannot_cover_it_the_game_is_a_draw():
    """(the official rule: with no cards left anywhere to draw, nobody wins)"""
    g = game4()
    _shrink_deck(g, keep=1, discard=1)
    with pytest.raises(GameOver) as over:
        drive(g.draw(0, 3), pass_all)
    assert over.value.result.side == "draw"
