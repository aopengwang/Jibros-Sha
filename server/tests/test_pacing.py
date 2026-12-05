"""The game pauses while the table plays its big animations (net/pacing.py)."""
import re
from pathlib import Path

import pytest

from net.pacing import EMBLEM_SKILLS, MAX_PAUSE, REVEAL_BASE_S, REVEAL_PER_CARD_S, TABLE_FX_SPEED, pause_for

CLIENT_FX = Path(__file__).resolve().parents[2] / "client" / "src" / "fx"


def test_big_moments_pause_for_their_animation_at_table_speed():
    assert pause_for([{"type": "draw", "seat": 0, "count": 2}]) == 0  # (small things don't wait)
    assert pause_for([{"type": "skill", "seat": 0, "skill": "the_island"}]) == pytest.approx(1.3 / TABLE_FX_SPEED)
    two = [{"type": "death", "seat": 2}, {"type": "skill", "seat": 1, "skill": "tax"}]
    assert pause_for(two) == pytest.approx((2.0 + 1.3) / TABLE_FX_SPEED)  # they play one after another
    # a judgment is announced like a one-card reveal: 2.5s to read, not sped up
    assert pause_for([{"type": "judge_result", "hit": True}]) == pytest.approx(2.5)
    assert pause_for([{"type": "token", "token": "sanction_trick", "delta": 1}]) > 0
    assert pause_for([{"type": "token", "token": "sanction_trick", "delta": -1}]) == 0  # (removing it: no stamp)


def test_cards_shown_to_everyone_pause_two_seconds_plus_half_a_second_each():
    assert pause_for([{"type": "show", "seat": 1, "card": {}}]) == pytest.approx(2.5)  # Fire Attack: 1 card
    hand = [{}, {}, {}, {}]
    assert pause_for([{"type": "show_hand", "seat": 0, "cards": hand}]) == pytest.approx(4.0)
    assert pause_for([{"type": "show_hand", "seat": 0, "cards": []}]) == pytest.approx(2.0)  # (an empty hand)
    assert pause_for([{"type": "reveal", "cards": [{}, {}, {}]}]) == pytest.approx(3.5)  # the top of the deck
    shown = {"type": "draw", "seat": 0, "count": 1, "cards": [{}], "shown": True}
    assert pause_for([shown]) == pytest.approx(2.5)  # drawn face up (Probabilistic Model)
    assert pause_for([{**shown, "shown": False}]) == 0  # your own draw (only you see it): no pause
    keep = {"type": "keep", "seat": 0, "reason": "rippling_steps", "cards": [{}, {}, {}]}
    assert pause_for([keep]) == pytest.approx(3.5)  # the judgment cards a run won, together
    # on top of the animations, never capped with them, and switched off with them
    both = [{"type": "skill", "skill": "the_island"}, {"type": "reveal", "cards": [{}]}]
    assert pause_for(both) == pytest.approx(1.3 / TABLE_FX_SPEED + 2.5)
    assert pause_for(both, scale=0) == 0


def test_whole_games_run_with_beats_on():
    """The live room's pause points after big moments never stall or break a game."""
    from bots import SmartBot
    from content.standard import new_game
    from engine import Beat
    from net.pacing import is_moment

    for seed in range(4):
        g = new_game(5, 300 + seed, draft=True)
        g.beat_on = is_moment
        bots = [SmartBot(seed * 10 + i) for i in range(5)]
        gen, reply, beats = g.run(), None, 0
        for _ in range(200_000):
            try:
                req = gen.send(reply)
            except StopIteration:
                break
            if isinstance(req, Beat):
                beats, reply = beats + 1, None
            elif hasattr(req, "requests"):  # (the simultaneous hero pick)
                reply = {r.seat: bots[r.seat](g, r) for r in req.requests}
            else:
                reply = bots[req.seat](g, req)
        assert g.result is not None and beats > 0


def test_pauses_are_capped_and_can_be_switched_off():
    deaths = [{"type": "death", "seat": s} for s in range(6)]
    assert pause_for(deaths) == MAX_PAUSE
    assert pause_for(deaths, scale=0) == 0
    assert pause_for([{"type": "skill", "skill": "the_island"}], scale=0.5) == pytest.approx(1.3 / TABLE_FX_SPEED / 2)


def test_the_room_waits_for_each_new_batch_of_moments(monkeypatch):
    """Before each question the room pauses for the entries logged since the last one."""
    import asyncio

    import net.room as room_mod
    from .test_server import FakeClient, room_with

    seen: list[tuple[int, float]] = []  # (how many entries, scale)
    slept: list[float] = []

    def fake_pause(entries, scale=1.0):
        entries = list(entries)
        seen.append((len(entries), scale))
        return 0.01 if entries else 0.0

    monkeypatch.setattr(room_mod, "pause_for", fake_pause)
    real_sleep = asyncio.sleep

    async def spy_sleep(t, *a, **k):
        if t:
            slept.append(t)
        return await real_sleep(0)

    monkeypatch.setattr(room_mod.asyncio, "sleep", spy_sleep)

    async def main():
        room, (host,) = await room_with(1, 3, anim_pause=1.0)
        await FakeClient(room, host).connect()
        await room.start(seed=3)
        for _ in range(400):
            if len(seen) >= 6:
                break
            await real_sleep(0.01)
        await room.close()

    asyncio.run(asyncio.wait_for(main(), timeout=30))
    assert len(seen) >= 6 and all(scale == 1.0 for _, scale in seen)
    assert sum(n for n, _ in seen) > 0  # each batch only once (never the whole log again)
    assert 0.01 in slept


def test_matches_the_client():
    """The server's speed and emblem list must match the browser's (or it waits wrongly)."""
    stage = (CLIENT_FX / "stage.ts").read_text(encoding="utf-8")
    assert float(re.search(r"TABLE_FX_SPEED = ([\d.]+)", stage).group(1)) == TABLE_FX_SPEED
    emblem = (CLIENT_FX / "emblem.ts").read_text(encoding="utf-8")
    body = emblem[emblem.index("EMBLEMS: Record"):]
    client_skills = set(re.findall(r"^  (\w+): \{$", body, flags=re.M))
    assert client_skills == EMBLEM_SKILLS
    # ...and the announcement of shown cards stays up as long as the server waits for it
    effects = (CLIENT_FX.parent / "components" / "Effects.tsx").read_text(encoding="utf-8")
    assert int(re.search(r"REVEAL_BASE_MS = (\d+)", effects).group(1)) == REVEAL_BASE_S * 1000
    assert int(re.search(r"REVEAL_PER_CARD_MS = (\d+)", effects).group(1)) == REVEAL_PER_CARD_S * 1000
