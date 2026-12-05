// sim/features.mjs — Qwen-WDB-Bot observation + action contract (JS side).
// Contract: qwen-wdb/obs-v1 (44-dim) + qwen-wdb/action-v1 (36 masks).
// Clean-room reimplementation; parity-gated against the reference buildObs and
// against qwen_wdb/features.py. Null-safe: never use || for defaults where 0 is valid.
import fs from 'node:fs';

const LAYOUT = JSON.parse(fs.readFileSync(new URL('../contracts/obs_layout.json', import.meta.url), 'utf8'));
const ACTDOC = JSON.parse(fs.readFileSync(new URL('../contracts/action_table.json', import.meta.url), 'utf8'));
const C = LAYOUT.constants;

export const WIDTH = C.WIDTH, HEIGHT = C.HEIGHT, HALF_W = C.HALF_W, HALF_H = C.HALF_H;
export const LEFT_WALL_X = C.LEFT_WALL_X, RIGHT_WALL_X = C.RIGHT_WALL_X, FLOOR_Y = C.FLOOR_Y, GOAL_Y = C.GOAL_Y;
export const PLAYER_MAX_V = C.PLAYER_MAX_V, BALL_MAX_V = C.BALL_MAX_V;
export const TEAM_RED = C.TEAM_RED, TEAM_BLUE = C.TEAM_BLUE;
export const LEFT = C.LEFT, RIGHT = C.RIGHT, UP = C.UP, DOWN = C.DOWN, HEAVY = C.HEAVY, GRAPPLE = C.GRAPPLE;
export const OBS_SIZE = LAYOUT.obsSize;
export const ACTION_TABLE = ACTDOC.actionTable.slice();

const BIT_TO_IDX = new Map(ACTION_TABLE.map((b, i) => [b, i]));

// Sanitize illegal simultaneous bits, then map to the fixed 36-action index.
export function bitsToActionIndex(bits) {
  let b = bits & 63;
  if ((b & (LEFT | RIGHT)) === (LEFT | RIGHT)) b = (b & ~(LEFT | RIGHT)) | LEFT;
  if ((b & (UP | DOWN)) === (UP | DOWN)) b &= ~(UP | DOWN);
  const idx = BIT_TO_IDX.get(b);
  return idx == null ? 0 : idx;
}
export function actionIndexToBits(idx) {
  const b = ACTION_TABLE[idx];
  return b == null ? 0 : b;
}
export function mirrorBits(bits) {
  let rest = bits & ~(LEFT | RIGHT);
  if (bits & LEFT) rest |= RIGHT;
  if (bits & RIGHT) rest |= LEFT;
  return rest;
}

// Ball hazard: exact 120 px/s^2 ball gravity (+4/t), ZERO bounce on flat surfaces.
// Returns [minGap/100 clipped, netThreat]. Mirrors reference ballHazard.
function ballHazard(sx, sy, sxv, syv, bx, by, bxv, byv) {
  let x = bx, y = by, vx = bxv, vy = byv, px = sx, py = sy, pvx = sxv, pvy = syv;
  const inAir = py < 454.5;
  let minGap = Math.hypot(x - px, y - py) - 24.5, netThreat = 0;
  const dt = 1 / 30;
  for (let i = 1; i <= 36; i++) {
    vy += 4.0; x += vx * dt; y += vy * dt;
    if (y > 462.5) { y = 462.5; if (vy > 0) vy = 0; }
    else if (y < 17.5) { y = 17.5; if (vy < 0) vy = 0; }
    if (y < 324.5) {
      if (x < 35.0) { x = 35.0; if (vx < 0) vx = 0; }
      else if (x > 695.0) { x = 695.0; if (vx > 0) vx = 0; }
    } else if (x <= 35.0 && y <= 475.0) netThreat = 1;
    if (i <= 15) {
      if (inAir && py < 462.5) { pvy += 8.04; py = Math.min(463.0, py + pvy * dt); }
      px = Math.max(12.0, Math.min(353.0, px + pvx * dt));
      const g = Math.hypot(x - px, y - py) - 24.5;
      if (g < minGap) minGap = g;
    }
  }
  return [Math.max(-1, Math.min(3, minGap / 100)), netThreat];
}

const f32 = (v) => Math.fround(v);
const clip5 = (v) => Math.max(-5, Math.min(5, f32(v)));

// buildObs(state, selfId, oppId, mirror, lastSentBits) -> Float32Array(44)
// state = engine.getState() output (px units). selfId/oppId are slot keys.
export function buildObs(state, selfId, oppId, mirror, lastSentBits = 0) {
  const b = state.ball;
  const d = state.discs[String(selfId)];
  const o = oppId == null ? null : state.discs[String(oppId)];
  const cx = (x) => (mirror ? WIDTH - x : x);
  const cvx = (xv) => (mirror ? -xv : xv);
  const sx = cx(d == null ? 265 : d.x), sy = d == null ? FLOOR_Y - 12 : d.y;
  const sxv = cvx(d == null ? 0 : d.xv), syv = d == null ? 0 : d.yv;
  const bx = cx(b.x), by = b.y, bxv = cvx(b.xv), byv = b.yv;
  const ox = o != null && o.alive ? cx(o.x) : HALF_W;
  const oy = o != null && o.alive ? o.y : HALF_H;
  const oxv = cvx(o == null ? 0 : o.xv), oyv = o == null ? 0 : o.yv;
  const ostam = o != null && o.alive ? (o.stamina == null ? 1000 : o.stamina) : 1000;
  const haz = ballHazard(sx, sy, sxv, syv, bx, by, bxv, byv);
  const sr = d != null && d.alive && Array.isArray(d.rope) ? d.rope : null;
  const orp = o != null && o.alive && Array.isArray(o.rope) ? o.rope : null;
  const ftu = state.ftu == null ? 0 : state.ftu;
  const vals = [
    (sx - HALF_W) / HALF_W, (sy - HALF_H) / HALF_H, sxv / PLAYER_MAX_V, syv / PLAYER_MAX_V,
    (d == null ? 5000 : (d.grappleMs == null ? 5000 : d.grappleMs)) / 5000,
    (d == null ? 1000 : (d.stamina == null ? 1000 : d.stamina)) / 1000,
    (d == null ? true : d.onFloor) ? 1 : 0, d != null && d.heavy ? 1 : 0, d != null && d.holdingBall ? 1 : 0,
    (bx - HALF_W) / HALF_W, (by - HALF_H) / HALF_H, bxv / BALL_MAX_V, byv / BALL_MAX_V,
    (bx - sx) / HALF_W, (by - sy) / HALF_H, (bxv - sxv) / BALL_MAX_V, (byv - syv) / BALL_MAX_V,
    Math.hypot(bx - sx, by - sy) / 400,
    (ox - HALF_W) / HALF_W, (oy - HALF_H) / HALF_H, oxv / PLAYER_MAX_V, oyv / PLAYER_MAX_V,
    o != null && o.holdingBall ? 1 : 0, o != null && o.alive ? 1 : 0,
    (RIGHT_WALL_X - bx) / WIDTH, (GOAL_Y - by) / HEIGHT, (bx - LEFT_WALL_X) / WIDTH, (GOAL_Y - by) / HEIGHT,
    bx < HALF_W ? 1 : 0, Math.min(Math.max(ftu, 0), 90) / 90,
    ostam / 1000, ostam < 500 ? 1 : 0, o != null && o.heavy ? 1 : 0, (o == null ? true : o.onFloor) ? 1 : 0,
    haz[0], haz[1],
    sr ? 1 : 0, sr ? (cx(sr[0]) - sx) / 120 : 0, sr ? (sr[1] - sy) / 120 : 0,
    orp ? 1 : 0, orp ? (cx(orp[0]) - ox) / 120 : 0, orp ? (orp[1] - oy) / 120 : 0,
    (lastSentBits & GRAPPLE) ? 1 : 0, (lastSentBits & HEAVY) ? 1 : 0,
  ];
  const out = new Float32Array(OBS_SIZE);
  for (let i = 0; i < OBS_SIZE; i++) out[i] = clip5(vals[i]);
  return out;
}

export const OBS_FIELD_NAMES = LAYOUT.fields.map((f) => f.name);
