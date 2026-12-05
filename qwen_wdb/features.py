"""qwen_wdb/features.py — Python mirror of sim/features.mjs (qwen-wdb/obs-v1, 44-dim).

Null-safe: never use `or` for defaults where 0 is valid (ftu, stamina, team, coords).
Parity-gated against the JS buildObs to <= 1e-6 (see gates/gate_parity.mjs + tests).
"""
from __future__ import annotations
import json
import math
from pathlib import Path
import numpy as np

_ROOT = Path(__file__).resolve().parent.parent
_LAYOUT = json.loads((_ROOT / "contracts" / "obs_layout.json").read_text())
_C = _LAYOUT["constants"]

WIDTH = _C["WIDTH"]; HEIGHT = _C["HEIGHT"]; HALF_W = _C["HALF_W"]; HALF_H = _C["HALF_H"]
LEFT_WALL_X = _C["LEFT_WALL_X"]; RIGHT_WALL_X = _C["RIGHT_WALL_X"]; FLOOR_Y = _C["FLOOR_Y"]; GOAL_Y = _C["GOAL_Y"]
PLAYER_MAX_V = _C["PLAYER_MAX_V"]; BALL_MAX_V = _C["BALL_MAX_V"]
TEAM_RED = _C["TEAM_RED"]; TEAM_BLUE = _C["TEAM_BLUE"]
LEFT = _C["LEFT"]; RIGHT = _C["RIGHT"]; UP = _C["UP"]; DOWN = _C["DOWN"]; HEAVY = _C["HEAVY"]; GRAPPLE = _C["GRAPPLE"]
OBS_SIZE = _LAYOUT["obsSize"]
OBS_FIELD_NAMES = [f["name"] for f in _LAYOUT["fields"]]


def _f32(v: float) -> float:
    return float(np.float32(v))


def _clip5(v: float) -> float:
    return max(-5.0, min(5.0, _f32(v)))


def _ball_hazard(sx, sy, sxv, syv, bx, by, bxv, byv):
    x, y, vx, vy = bx, by, bxv, byv
    px, py, pvx, pvy = sx, sy, sxv, syv
    in_air = py < 454.5
    min_gap = math.hypot(x - px, y - py) - 24.5
    net_threat = 0.0
    dt = 1.0 / 30.0
    for i in range(1, 37):
        vy += 4.0; x += vx * dt; y += vy * dt
        if y > 462.5:
            y = 462.5
            if vy > 0: vy = 0.0
        elif y < 17.5:
            y = 17.5
            if vy < 0: vy = 0.0
        if y < 324.5:
            if x < 35.0:
                x = 35.0
                if vx < 0: vx = 0.0
            elif x > 695.0:
                x = 695.0
                if vx > 0: vx = 0.0
        elif x <= 35.0 and y <= 475.0:
            net_threat = 1.0
        if i <= 15:
            if in_air and py < 462.5:
                pvy += 8.04; py = min(463.0, py + pvy * dt)
            px = max(12.0, min(353.0, px + pvx * dt))
            g = math.hypot(x - px, y - py) - 24.5
            if g < min_gap: min_gap = g
    return [max(-1.0, min(3.0, min_gap / 100.0)), net_threat]


def _get(d, key, default):
    """Null-safe dict get: only None/missing triggers default (0 is valid)."""
    if d is None:
        return default
    v = d.get(key)
    return default if v is None else v


def build_obs(state, self_id, opp_id, mirror, last_sent_bits=0):
    """state = engine.getState() dict (px units). Returns np.float32 array (44,)."""
    b = state["ball"]
    discs = state.get("discs", {})
    d = discs.get(str(self_id))
    o = None if opp_id is None else discs.get(str(opp_id))

    def cx(x): return (WIDTH - x) if mirror else x
    def cvx(xv): return (-xv) if mirror else xv

    sx = cx(265.0 if d is None else d["x"]); sy = (FLOOR_Y - 12) if d is None else d["y"]
    sxv = cvx(0.0 if d is None else d["xv"]); syv = 0.0 if d is None else d["yv"]
    bx = cx(b["x"]); by = b["y"]; bxv = cvx(b["xv"]); byv = b["yv"]
    o_alive = o is not None and o.get("alive", False)
    ox = cx(o["x"]) if o_alive else HALF_W
    oy = o["y"] if o_alive else HALF_H
    oxv = cvx(0.0 if o is None else o["xv"]); oyv = 0.0 if o is None else o["yv"]
    ostam = (1000.0 if o is None else _get(o, "stamina", 1000.0)) if o_alive else 1000.0
    haz = _ball_hazard(sx, sy, sxv, syv, bx, by, bxv, byv)
    sr = d["rope"] if (d is not None and d.get("alive") and isinstance(d.get("rope"), list)) else None
    orp = o["rope"] if (o is not None and o.get("alive") and isinstance(o.get("rope"), list)) else None
    ftu = _get(state, "ftu", 0)
    d_onfloor = True if d is None else d.get("onFloor", True)
    o_onfloor = True if o is None else o.get("onFloor", True)

    vals = [
        (sx - HALF_W) / HALF_W, (sy - HALF_H) / HALF_H, sxv / PLAYER_MAX_V, syv / PLAYER_MAX_V,
        (5000.0 if d is None else _get(d, "grappleMs", 5000.0)) / 5000.0,
        (1000.0 if d is None else _get(d, "stamina", 1000.0)) / 1000.0,
        1.0 if d_onfloor else 0.0, 1.0 if (d is not None and d.get("heavy")) else 0.0,
        1.0 if (d is not None and d.get("holdingBall")) else 0.0,
        (bx - HALF_W) / HALF_W, (by - HALF_H) / HALF_H, bxv / BALL_MAX_V, byv / BALL_MAX_V,
        (bx - sx) / HALF_W, (by - sy) / HALF_H, (bxv - sxv) / BALL_MAX_V, (byv - syv) / BALL_MAX_V,
        math.hypot(bx - sx, by - sy) / 400.0,
        (ox - HALF_W) / HALF_W, (oy - HALF_H) / HALF_H, oxv / PLAYER_MAX_V, oyv / PLAYER_MAX_V,
        1.0 if (o is not None and o.get("holdingBall")) else 0.0, 1.0 if o_alive else 0.0,
        (RIGHT_WALL_X - bx) / WIDTH, (GOAL_Y - by) / HEIGHT, (bx - LEFT_WALL_X) / WIDTH, (GOAL_Y - by) / HEIGHT,
        1.0 if bx < HALF_W else 0.0, min(max(ftu, 0), 90) / 90.0,
        ostam / 1000.0, 1.0 if ostam < 500 else 0.0, 1.0 if (o is not None and o.get("heavy")) else 0.0,
        1.0 if o_onfloor else 0.0, haz[0], haz[1],
        1.0 if sr else 0.0, (cx(sr[0]) - sx) / 120.0 if sr else 0.0, (sr[1] - sy) / 120.0 if sr else 0.0,
        1.0 if orp else 0.0, (cx(orp[0]) - ox) / 120.0 if orp else 0.0, (orp[1] - oy) / 120.0 if orp else 0.0,
        1.0 if (last_sent_bits & GRAPPLE) else 0.0, 1.0 if (last_sent_bits & HEAVY) else 0.0,
    ]
    out = np.empty(OBS_SIZE, dtype=np.float32)
    for i in range(OBS_SIZE):
        out[i] = _clip5(vals[i])
    return out
