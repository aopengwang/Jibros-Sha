"""Our own cards (content/standard.py CUSTOM_SPEC): off by default, picked per room / run."""
import pytest

from content.names import content_info
from content.standard import CUSTOM_SPEC, STANDARD, build_deck, new_game
from engine import Role, Suit
from engine.driver import play_game
from bots import SimpleBot
from net.room import RoomError
from tools.balance import plan, play_one

from .helpers import equip
from .test_server import FakeClient, room_with, run

L, Y, R, S = Role.LORD, Role.LOYALIST, Role.REBEL, Role.SPY


def test_custom_cards_are_off_by_default_and_added_on_request():
    assert all(c.name not in CUSTOM_SPEC for c in build_deck(battle=True))
    deck = build_deck(custom=["tesla_roadster"])
    assert len(deck) == 109
    (tesla,) = [c for c in deck if c.name == "tesla_roadster"]
    assert (tesla.suit, tesla.rank) == (Suit.SPADE, 13)
    assert len(build_deck(battle=True, custom=["tesla_roadster"])) == 161
    with pytest.raises(ValueError, match="unknown custom card"):
        new_game(4, 0, custom_cards=["nope"])


def test_tesla_roadster_puts_you_one_from_everyone():
    g = new_game(8, 0, [L, Y, Y, R, R, R, R, S], custom_cards=["tesla_roadster"])
    assert g.distance(0, 4) == 4
    equip(g, 1, "plus_horse")  # (a +1 horse can't keep you away either: still 1)
    equip(g, 0, "tesla_roadster")
    assert [g.distance(0, s) for s in range(1, 8)] == [1] * 7
    assert g.distance(4, 0) == 4  # only your own distance to others


def test_bots_play_games_with_custom_cards():
    for seed in range(3):
        g = new_game(5, seed, custom_cards=["tesla_roadster"])
        play_game(g, [SimpleBot(seed * 10 + s) for s in range(5)])
    rec = play_one(1, 5, "medium", 300, [h for h in STANDARD.heroes][:10], False, custom_cards=["tesla_roadster"])
    assert "error" not in rec


def test_balance_runs_take_custom_cards():
    (batch, *_) = plan({"games": 2, "players": "4", "custom_cards": ["tesla_roadster"]})
    assert batch[-1] == ["tesla_roadster"]
    with pytest.raises(ValueError, match="unknown custom card"):
        plan({"games": 2, "players": "4", "custom_cards": ["nope"]})


def test_content_lists_custom_cards_in_both_languages():
    for lang in ("en", "zh"):
        info = content_info(STANDARD, lang)
        assert info["custom_cards"] == [{"name": "tesla_roadster", "copies": [{"suit": "spade", "rank": 13}]}]
        assert info["cards"]["tesla_roadster"]["custom"] is True
    assert content_info(STANDARD, "en")["cards"]["tesla_roadster"]["title"] == "Tesla Roadster"
    assert content_info(STANDARD, "zh")["cards"]["tesla_roadster"]["title"] == "特斯拉跑车"


def test_host_picks_custom_cards_in_the_lobby():
    async def main():
        room, (host, guest) = await room_with(2, 2)
        h = await FakeClient(room, host).connect()
        g = await FakeClient(room, guest).connect()
        info = h.of("room")[-1]
        assert info["custom_cards"] is False and info["disabled_cards"] == []
        assert room.custom_cards == []

        await room.handle(host, h.conn, {"type": "custom_cards", "on": True})
        assert g.of("room")[-1]["custom_cards"] is True
        assert room.custom_cards == ["tesla_roadster"]
        await room.handle(host, h.conn, {"type": "custom_cards", "disabled": ["tesla_roadster"]})
        assert room.custom_cards == [] and g.of("room")[-1]["disabled_cards"] == ["tesla_roadster"]
        await room.handle(host, h.conn, {"type": "custom_cards", "disabled": []})

        with pytest.raises(RoomError, match="only the host"):
            await room.handle(guest, g.conn, {"type": "custom_cards", "on": False})
        for msg, why in [({"on": "yes"}, "true or false"), ({"disabled": ["nope"]}, "unknown custom card")]:
            with pytest.raises(RoomError, match=why):
                await room.handle(host, h.conn, {"type": "custom_cards", **msg})

        await room.start(seed=3)
        assert any(c.name == "tesla_roadster" for c in room.game.cards.values())
        await room.close()

    run(main())
