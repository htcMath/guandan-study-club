"""Run the public DanKS V3 selector using this seat's hand and the public log."""

from __future__ import annotations

import hashlib
import io
import math
from functools import lru_cache
from pathlib import Path
from threading import Lock

import torch

from .DanKS.retrieval import StructuralCandidateRanker, build_context
from .DanKS.retrieval.models import ActionCandidate
from .DanKS.retrieval.partitioner import FullSearchPartitioner
from .DanKS.training.featurizer import featurize_topk, history_features
from .DanKS.training.model import build_selector_from_checkpoint
from .DanKS.training.schema import TOPK

WEIGHT = Path(__file__).with_name("top10_selector_v3_online.pt")
SHA256 = "91356edfd46ccfd54d03d5ce8bf181d3b31326d5650897a5a3d0c29e1bcedb08"
_FACES = ("", "A", *"23456789TJQKA", "BJ", "RJ")
_LABELS = tuple(s + r for s in "SHCD" for r in "23456789TJQKA") + ("BJ", "RJ")
_KIND = {
    "single": "Single", "pair": "Pair", "triple": "Triple", "full": "TriplePlus",
    "straight": "Straight", "pairs": "StraightPair", "plate": "StraightTriple",
    "bomb": "Bomb", "flush": "StraightFlush", "kings": "FourKings",
}
_LOCK = Lock()


@lru_cache(maxsize=1)
def load_model():
    raw = WEIGHT.read_bytes()
    if hashlib.sha256(raw).hexdigest() != SHA256:
        raise RuntimeError("DanKS-Train v0.1.1 权重校验失败")
    # One table has tiny batches. Avoid a thread pool for every linear layer.
    torch.set_num_threads(1)
    payload = torch.load(io.BytesIO(raw), weights_only=True, map_location="cpu")
    return build_selector_from_checkpoint(payload, device="cpu").eval()


def _card(card: int) -> str:
    if type(card) is not int or not 0 <= card < 108:
        raise ValueError("Invalid card ID")
    return _LABELS[card % 54]


def _candidate(move: dict | None, index: int) -> ActionCandidate:
    if move is None:
        return ActionCandidate(index, "PASS", (), "PASS")
    return ActionCandidate(index, _KIND[move["type"]], tuple(map(_card, move["cards"])),
                           _FACES[move["rank"]])


def _features(view: dict, actions: list[ActionCandidate]):
    seat, level = view["seat"], view["level"]
    hand = list(map(_card, view["hand"]))
    history = []
    played = []
    for row in view["history"]:
        action = _candidate(row["move"], -1)
        history.append({"pos": row["seat"], "kind": action.kind, "rank": action.rank,
                        "cards": action.cards})
        played.extend(action.cards)
    target = _candidate(view["target"], -1) if view["target"] else None
    context = build_context({
        "my_seat": seat,
        "curRank": _FACES[level],
        "public_counts": view["counts"],
        "current_kind": target.kind if target else "Lead",
        "current_rank": target.rank if target else None,
        "current_size": target.size if target else 0,
        "last_player": view["owner"] if target else None,
        "played_cards": played,
        "history": history,
        "known_hand_cards": {str(seat): hand},
    })
    ranker = StructuralCandidateRanker(
        partitioner=FullSearchPartitioner(exhaustive_top_threshold=9, beam_width=12),
    )
    ranked = ranker.rank(hand, actions, context, top_k=TOPK)
    state, candidates, mask = featurize_topk(hand, context, ranked, top_k=TOPK)
    recent = history_features(history, my_seat=seat)
    return ranked, tuple(torch.from_numpy(x).unsqueeze(0) for x in (state, candidates, mask, recent))


def _decision(view: dict, *, explain: bool) -> dict:
    """Use the same retrieval, logits and finish override for play and review."""
    if (not isinstance(view, dict) or not isinstance(view.get("legal"), list)
            or any(not isinstance(m, dict) for m in view["legal"])):
        raise ValueError("Invalid decision view")
    legal = list(view["legal"])
    if view["target"] is not None:
        legal.append(None)
    if not legal or len(legal) > 2048 or len(view["history"]) > 432 or len(view["hand"]) > 27:
        raise ValueError("Invalid decision view")
    forced = len(legal) == 1
    if forced and not explain:
        return {"move": legal[0]}
    # Training sometimes learned to pass over our partner even with the
    # entire hand playable. In review still show the unmodified network output.
    finish = next((m for m in legal if m and len(m["cards"]) == len(view["hand"])), None)
    if finish is not None and not explain:
        return {"move": finish}
    actions = [_candidate(move, i) for i, move in enumerate(legal)]
    with _LOCK:
        model = load_model()
        ranked, inputs = _features(view, actions)
        with torch.inference_mode():
            if not ranked:
                raise RuntimeError("No DanKS candidates")
            if explain:
                # One pre-action value for the observed position, including
                # positions with only a forced play or a forced pass.
                value = float(model.value_forward(*inputs).item())
                if not math.isfinite(value):
                    raise RuntimeError("Invalid DanKS value")
                if forced:
                    return {"move": legal[0], "reason": "forced", "value": value, "choices": []}
            logits = model.policy_forward(*inputs)[0]
            scores = logits[:len(ranked)]
            if not torch.isfinite(scores).all():
                raise RuntimeError("Invalid DanKS predictions")
            slot = int(scores.argmax().item())
            move = finish if finish is not None else legal[ranked[slot].action.index]
            if not explain:
                return {"move": move}
            # Relative logits remain informative even when softmax underflows.
            scores = scores.double()
            gaps = (scores - scores[slot]).tolist()
            probs = torch.softmax(scores, dim=0).tolist()
    choices = [{"move": legal[item.action.index], "probability": p, "score": gap}
               for item, p, gap in zip(ranked, probs, gaps)]
    choices.sort(key=lambda entry: entry["score"], reverse=True)
    return {"move": move, "reason": "finish" if finish is not None else "model",
            "value": value, "choices": choices}


def choose(view: dict) -> dict | None:
    """Return the original legal move, keeping its exact IDs and wildcard reading."""
    return _decision(view, explain=False)["move"]


def policy(view: dict) -> dict:
    """Read the public critic and policy without modifying the move used in play."""
    return _decision(view, explain=True)
