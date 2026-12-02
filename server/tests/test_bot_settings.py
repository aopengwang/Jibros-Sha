"""The medium bot's tunable knobs (bots/settings.py), and the hard bot that plays by trained ones."""
import pytest

from bots import SmartBot
from bots.settings import DEFAULTS, KNOB_MAP, KNOBS, knobs_for, resolve
from content.heroes import HEROES
from engine import Play, PlayRequest
from tools.balance import play_one

from .helpers import give
from .test_heroes import heroes

POOL = [h.id for h in HEROES]


def test_the_registry_is_sound():
    names = [k.name for k in KNOBS]
    assert len(names) == len(set(names))
    hero_ids = {h.id for h in HEROES}
    for k in KNOBS:
        assert k.lo <= k.default <= k.hi, k.name
        assert k.group == "general" or k.group in hero_ids, k.name
        assert k.hero is None or k.hero in hero_ids, k.name
        assert all(n in KNOB_MAP for n, _ in k.needs), k.name
        assert k.doc.strip(), k.name
    assert {k.name for k in knobs_for("mao")} >= {"mao.famine_score", "mao.march_hp"}
    # a hero also trains their own copies of the main general settings
    from bots.settings import HERO_GENERAL, trainable_for
    names = [k.name for k in trainable_for("ma_chao")]
    assert names == list(HERO_GENERAL) and all(KNOB_MAP[n].group == "general" for n in names)


def test_resolve_keeps_values_in_range_and_rejects_unknown_names():
    s = resolve({"biden.dementia_max_value": 99, "general.aoe_worth": -9, "kim.nuke_my_hp": 2.6})
    assert s["biden.dementia_max_value"] == KNOB_MAP["biden.dementia_max_value"].hi
    assert s["general.aoe_worth"] == KNOB_MAP["general.aoe_worth"].lo
    assert s["kim.nuke_my_hp"] == 3  # (integers round)
    assert resolve(None) == DEFAULTS
    with pytest.raises(KeyError):
        resolve({"no.such_knob": 1})


def test_default_settings_play_exactly_like_no_settings():
    for seed in range(4):
        plain = play_one(seed, 5, "medium", 300, POOL, False)
        same = play_one(seed, 5, "medium", 300, POOL, False, settings=dict(DEFAULTS))
        assert plain == same


def test_a_hero_knob_changes_that_heros_games():
    # Gan Ning only raiding rich targets: some of his games must come out differently
    changed = 0
    for seed in range(8):
        base = play_one(seed, 5, "medium", 300, POOL, False, force="gan_ning")
        tuned = play_one(seed, 5, "medium", 300, POOL, False, force="gan_ning",
                         settings={"gan_ning.raid_min_target": 8}, settings_hero="gan_ning")
        assert base["heroes"] == tuned["heroes"] and "gan_ning" in base["heroes"]
        changed += base != tuned
    assert changed > 0


def test_the_hard_bot_plays_by_its_heros_trained_settings(tmp_path, monkeypatch):
    import json

    from bots import BOT_LEVELS, HardBot
    from bots import hard as hard_bot

    (tmp_path / "mao.json").write_text(json.dumps({"settings": {"mao.famine_score": 3.0, "gone.knob": 1}}))
    (tmp_path / "general.json").write_text(json.dumps({"settings": {"general.aoe_worth": 1.0}}))
    monkeypatch.setattr(hard_bot, "TUNED_DIR", tmp_path)
    assert BOT_LEVELS["hard"] is HardBot
    g = heroes("mao", "biden", None, None)
    bot, other = HardBot(0), HardBot(1)
    req = PlayRequest(seat=0, options={})
    bot(g, req)
    other(g, PlayRequest(seat=1, options={}))
    assert bot.k["mao.famine_score"] == 3.0 and bot.k["general.aoe_worth"] == 1.0
    assert other.k["mao.famine_score"] == DEFAULTS["mao.famine_score"]  # (not Mao: Mao's file isn't his)
    assert other.k["general.aoe_worth"] == 1.0
    # a retrained file is picked up by the next game (league rounds retrain while others play)
    import os
    import time
    path = tmp_path / "mao.json"
    path.write_text(json.dumps({"settings": {"mao.famine_score": 0.5}}))
    later_ns = time.time_ns() + 10_000_000_000
    os.utime(path, ns=(later_ns, later_ns))
    again = HardBot(2)
    again(heroes("mao", None, None, None), PlayRequest(seat=0, options={}))
    assert again.k["mao.famine_score"] == 0.5


def test_donald_can_choose_which_kind_of_card_to_ban():
    g = heroes(None, None, "donald", None)  # Donald is a Rebel: the Lord is his enemy
    strike, horse = give(g, 2, "strike", "plus_horse")
    p = g.players[2]
    req = PlayRequest(seat=2, options={}, skills=g.active_options(p))
    assert any(o.skill == "total_sanctions" for o in req.skills)

    def paid(settings):
        play = SmartBot(0, settings)._active(g, 2, next(o for o in req.skills if o.skill == "total_sanctions"))
        assert isinstance(play, Play) and play.targets == (0,)
        return play.cards[0]

    assert paid(None) == strike  # the cheapest card: a Strike ban, by accident
    assert paid({"donald.sanction_kind": 3}) == horse  # an equipment ban, on purpose
