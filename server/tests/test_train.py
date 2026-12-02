"""The trainer's shortcut (tools/train.py): a candidate that would decide the same way as the
played bot isn't played, its result is taken from the game played. It must give exactly what
playing every game would."""
from tools.train import _outcomes_set, _play, _won, paired


def _brute(group, variants, seeds):
    return [[_won(_play(s, group, v, False), group, s) for s in seeds] for v in variants]


def test_shadowed_candidates_get_exactly_the_results_of_playing_them():
    seeds = list(range(500, 530))
    for group, variants in (
        ("huang_gai", [{}, {"huang_gai.gambit_hp": 4}, {"huang_gai.gambit_hp": 1}, {"huang_gai.gambit_hand_over": 0}]),
        ("general", [{}, {"general.aoe_worth": 2.0}, {"general.save_rel": 0.0}]),
    ):
        fast, played = _outcomes_set((group, variants, seeds, False, None))
        assert fast == _brute(group, variants, seeds), group
        assert played < len(seeds) * len(variants)  # (some games weren't needed)


def test_paired_difference():
    assert paired([0, 0, 1, 1], [0, 1, 1, 1]) == (0.25, paired([0, 0, 1, 1], [0, 1, 1, 1])[1])
    assert paired([1, 0], [1, 0]) == (0.0, 0.0)
