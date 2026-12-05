"""qwen_wdb/codec.py — action codec (qwen-wdb/action-v1, 36 masks, single Categorical).

Mirror of sim/features.mjs action helpers. Sanitize illegal bits, map mask<->index.
"""
from __future__ import annotations
import json
from pathlib import Path

_ROOT = Path(__file__).resolve().parent.parent
_ACTDOC = json.loads((_ROOT / "contracts" / "action_table.json").read_text())
ACTION_TABLE = list(_ACTDOC["actionTable"])
N_ACTIONS = len(ACTION_TABLE)
LEFT, RIGHT, UP, DOWN, HEAVY, GRAPPLE = 1, 2, 4, 8, 16, 32
_BIT_TO_IDX = {b: i for i, b in enumerate(ACTION_TABLE)}


def sanitize(bits: int) -> int:
    b = bits & 63
    if (b & (LEFT | RIGHT)) == (LEFT | RIGHT):
        b = (b & ~(LEFT | RIGHT)) | LEFT
    if (b & (UP | DOWN)) == (UP | DOWN):
        b &= ~(UP | DOWN)
    return b


def bits_to_index(bits: int) -> int:
    return _BIT_TO_IDX.get(sanitize(bits), 0)


def index_to_bits(idx: int) -> int:
    if 0 <= idx < N_ACTIONS:
        return ACTION_TABLE[idx]
    return 0


def mirror_bits(bits: int) -> int:
    rest = bits & ~(LEFT | RIGHT)
    if bits & LEFT:
        rest |= RIGHT
    if bits & RIGHT:
        rest |= LEFT
    return rest
