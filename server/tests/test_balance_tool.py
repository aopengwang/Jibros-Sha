"""The balance runner (python -m tools.balance): games play out and are recorded."""
from content.heroes import HEROES
from tools.balance import parse_players, play_one, summary


def test_parse_players():
    assert parse_players("5") == [5]
    assert parse_players("4-6") == [4, 5, 6]
    assert parse_players("5,7") == [5, 7]


def test_games_are_recorded_and_summarised():
    pool = [h.id for h in HEROES]
    recs = [play_one(seed, 5, "medium", 300, pool, False) for seed in range(6)]
    assert all("error" not in r for r in recs), [r.get("error") for r in recs]
    r = recs[0]
    assert r["players"] == 5 and len(r["seats"]) == 5 and r["side"] in ("lord", "rebel", "spy", "draw")
    assert {s["hero"] for s in r["seats"]} == set(r["heroes"])
    assert all(s["role"] in ("lord", "loyalist", "rebel", "spy") for s in r["seats"])
    if r["side"] != "draw":
        assert any(s["won"] for s in r["seats"])
    # the same seed plays the same game
    assert play_one(0, 5, "medium", 300, pool, False) == r
    text = summary(recs)
    assert "Role win rates" in text and r["heroes"][0] in text


def test_power_chart_stats_are_recorded_per_seat_and_averaged_per_hero():
    from content.heroes import HEROES
    from tools.balance import POWER, aggregate

    pool = [h.id for h in HEROES]
    recs = [play_one(seed, 5, "medium", 300, pool, False) for seed in range(8)]
    seats = [s for r in recs for s in r["seats"]]
    for k in ("avoided", "drawn", "given", "turns", "kills", "healed"):
        assert all(isinstance(s[k], int) and s[k] >= 0 for s in seats), k
    assert sum(s["drawn"] for s in seats) > 0 and sum(s["avoided"] for s in seats) > 0
    a = aggregate(recs)
    assert all(k in h for h in a["heroes"] for k in POWER)
    # (old records without them still aggregate: as 0)
    old = [{**r, "seats": [{k: v for k, v in s.items() if k not in POWER} for s in r["seats"]]} for r in recs]
    assert all(h["drawn"] == 0 for h in aggregate(old)["heroes"])
