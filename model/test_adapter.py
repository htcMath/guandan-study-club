"""Small offline checks for the JavaScript-to-DanKS boundary."""
import math
import unittest
from unittest.mock import patch

import torch

from .adapter import _candidate, _card, _features, choose, load_model, policy


def single(card, rank):
    return {"type": "single", "rank": rank, "cards": [card], "as": [rank]}


class ModelTest(unittest.TestCase):
    def test_face_labels(self):
        self.assertEqual([_card(c) for c in [0, 12, 13, 26, 39, 52, 53, 54, 106, 107]],
                         ["S2", "SA", "H2", "C2", "D2", "BJ", "RJ", "S2", "BJ", "RJ"])
        self.assertEqual([_card(c) for c in range(54)], [_card(c) for c in range(54, 108)])

    def test_declared_rank_and_physical_wild(self):
        straight = {"type": "straight", "rank": 5, "cards": [12, 0, 1, 20, 3],
                    "as": [14, 2, 3, 4, 5]}
        action = _candidate(straight, 3)
        self.assertEqual(action.cards, ("SA", "S2", "S3", "H9", "S5"))
        self.assertEqual((action.index, action.kind, action.rank), (3, "Straight", "5"))

    def test_pass_and_exit(self):
        target = single(66, 14)
        moves = [{"type": "bomb", "rank": 13, "cards": [24, 50, 11, 78], "as": [13]*4}]
        view = dict(hand=moves[0]["cards"], seat=2, owner=0, history=[], target=target, legal=moves)
        self.assertIs(choose(view), moves[0])
        self.assertIsNone(choose({**view, "legal": []}))

    def test_network_uses_public_view(self):
        hand = [0, 13, 12, 53]
        view = dict(hand=hand, seat=0, counts=[4, 3, 4, 3], level=2, owner=None, target=None,
                    history=[{"seat": 1, "move": single(1, 3)}, {"seat": 2, "move": None}],
                    legal=[single(c, r) for c, r in zip(hand, [2, 2, 14, 16])])
        model = load_model()
        with patch.object(model, "policy_forward", wraps=model.policy_forward) as score:
            first = choose(view)
            second = choose({**view, "hands": [None]*4, "other_hands": [[107]]*3})
            self.assertEqual(score.call_count, 2)
            self.assertEqual([tuple(x.shape) for x in score.call_args.args],
                             [(1, 444), (1, 10, 121), (1, 10), (1, 15, 61)])
        self.assertIn(first, view["legal"])
        self.assertIs(first, second)

    def test_forced_pass_and_only_lead_still_have_a_value_in_review(self):
        model = load_model()
        for target, move in [(None, single(1, 3)), (single(12, 14), None)]:
            view = dict(hand=[1], seat=2, counts=[10, 6, 1, 3], level=2, owner=1 if target else None,
                        history=[{"seat": 1, "move": target}] if target else [],
                        target=target, legal=[move] if move else [])
            with patch("model.adapter.load_model", side_effect=AssertionError):
                self.assertIs(choose(view), move)
            with patch.object(model, "policy_forward", side_effect=AssertionError):
                result = policy(view)
            _, inputs = _features(view, [_candidate(move, 0)])
            with torch.inference_mode():
                value = model.value_forward(*inputs).item()
            self.assertEqual(result, {"move": move, "reason": "forced", "value": value, "choices": []})

    def test_finish_override_preserves_the_networks_preference_for_passing(self):
        # This checkpoint would yield to the partner's ace with only a bomb left.
        target = single(66, 14)
        bomb = {"type": "bomb", "rank": 13, "cards": [24, 50, 11, 78], "as": [13]*4}
        view = dict(hand=bomb["cards"], seat=2, owner=0, target=target, legal=[bomb], level=2,
                    counts=[3, 9, 4, 5], history=[{"seat": 0, "move": target}, {"seat": 1, "move": None}])
        with patch("model.adapter.load_model", side_effect=AssertionError):
            self.assertIs(choose(view), bomb)
        result = policy(view)
        self.assertIs(result["move"], bomb)
        self.assertEqual(result["reason"], "finish")
        self.assertEqual([entry["move"] for entry in result["choices"]], [None, bomb])
        self.assertGreater(result["choices"][0]["probability"], 0.9)
        self.assertEqual(result["choices"][0]["score"], 0)
        self.assertLess(result["choices"][1]["score"], 0)
        self.assertGreater(result["value"], 1)  # raw, not clipped to [0, 1]
        self.assertEqual(view["legal"], [bomb])

    def test_policy_matches_only_valid_logits_and_the_raw_public_value(self):
        model = load_model()
        for count in (4, 13):
            hand = list(range(count))
            legal = [single(c, c + 2) for c in hand]
            view = dict(hand=hand, seat=0, counts=[count]*4, level=2, owner=None,
                        target=None, history=[], legal=legal)
            ranked, inputs = _features(view, [_candidate(m, i) for i, m in enumerate(legal)])
            with torch.inference_mode():
                raw = model.value_forward(*inputs).item()
                logits = model.policy_forward(*inputs)[0, :len(ranked)]
                weights = torch.softmax(logits.double(), 0).tolist()
                gaps = (logits.double() - logits.max()).tolist()
            expected = {id(legal[r.action.index]): p for r, p in zip(ranked, weights)}
            with patch.object(model, "value_forward", wraps=model.value_forward) as value:
                move = choose(view)
                value.assert_not_called()
                out = policy(view)
                value.assert_called_once()
            self.assertEqual(out["reason"], "model")
            self.assertEqual(out["value"], raw)
            self.assertTrue(math.isfinite(raw))
            self.assertIs(out["move"], move)
            self.assertIs(out["choices"][0]["move"], move)
            self.assertEqual(len(out["choices"]), min(count, 10))
            self.assertEqual({id(x["move"]): x["probability"] for x in out["choices"]}, expected)
            self.assertEqual({id(x["move"]): x["score"] for x in out["choices"]},
                             {id(legal[r.action.index]): gap for r, gap in zip(ranked, gaps)})
            self.assertEqual(out["choices"][0]["score"], 0)
            probs = [x["probability"] for x in out["choices"]]
            self.assertEqual(probs, sorted(probs, reverse=True))
            self.assertAlmostEqual(sum(probs), 1)
            self.assertEqual(policy({**view, "hands": object(), "initial": object(), "record": object()}), out)

    def test_relative_scores_are_not_clipped_when_softmax_underflows(self):
        view = dict(hand=[1,2,3], seat=0, counts=[3]*4, level=2, owner=None, target=None,
                    history=[], legal=[single(i, i + 2) for i in (1, 2, 3)])
        logits = torch.tensor([[-1200., 10., -1000.] + [9999.] * 7])
        with patch.object(load_model(), "policy_forward", return_value=logits):
            out = policy(view)
        self.assertEqual([x["score"] for x in out["choices"]], [0., -1010., -1210.])
        self.assertEqual([x["probability"] for x in out["choices"]], [1., 0., 0.])

    def test_invalid_value_cannot_affect_play_or_escape_as_json(self):
        view = dict(hand=[1,2], seat=0, counts=[2]*4, level=2, owner=None, target=None,
                    history=[], legal=[single(1, 3), single(2, 4)])
        with patch.object(load_model(), "value_forward", return_value=torch.tensor([float("nan")])):
            self.assertIn(choose(view), view["legal"])
            with self.assertRaises(RuntimeError):
                policy(view)
