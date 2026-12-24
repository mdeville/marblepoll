// Assembles a whole track from a seed: picks the features, chains modules end to end without letting them run
// into each other, then adds the posts. Pure data, no rendering and no physics.
import { V3, Q } from '../../../public/js/race/vec.js';
import { FIN_H } from '../../../public/js/race/constants.js';
import { makeRng } from './rng.js';
import { Builder } from './builder.js';
import { MODULES } from './modules.js';

// Calls cb(x, yLow, yHigh, z) for points covering a part, about every half unit.
function samplePart(p, cb) {
  if (p.k === 'mesh') {                  // points across every triangle
    const v = p.verts, px = p.pos.x, py = p.pos.y, pz = p.pos.z;
    for (let t = 0; t < p.idx.length; t += 3) {
      const a = 3 * p.idx[t], b = 3 * p.idx[t + 1], c = 3 * p.idx[t + 2];
      const longest = Math.max(Math.hypot(v[a] - v[b], v[a + 1] - v[b + 1], v[a + 2] - v[b + 2]), Math.hypot(v[a] - v[c], v[a + 1] - v[c + 1], v[a + 2] - v[c + 2]),
        Math.hypot(v[b] - v[c], v[b + 1] - v[c + 1], v[b + 2] - v[c + 2]));
      const n = Math.max(1, Math.ceil(longest * 2));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const wb = i / n, wc = j / n, wa = 1 - wb - wc, y = py + v[a + 1] * wa + v[b + 1] * wb + v[c + 1] * wc;
        cb(px + v[a] * wa + v[b] * wb + v[c] * wc, y, y, pz + v[a + 2] * wa + v[b + 2] * wb + v[c + 2] * wc);
      }
    }
    return;
  }
  if (p.k !== 'box' && p.k !== 'gate') {
    const h = p.k === 'cyl' ? p.h / 2 : p.r;
    cb(p.pos.x, p.pos.y - h, p.pos.y + h, p.pos.z); return;
  }
  const { x, y, z, w } = p.q, hx = p.size.x / 2, hy = p.size.y / 2, hz = p.size.z / 2;
  const m00 = 1 - 2 * (y * y + z * z), m01 = 2 * (x * y - z * w), m02 = 2 * (x * z + y * w);
  const m10 = 2 * (x * y + z * w), m11 = 1 - 2 * (x * x + z * z), m12 = 2 * (y * z - x * w);
  const m20 = 2 * (x * z - y * w), m21 = 2 * (y * z + x * w), m22 = 1 - 2 * (x * x + y * y);
  const nx = Math.max(1, Math.ceil(hx * 4)), nz = Math.max(1, Math.ceil(hz * 4));
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const u = -hx + 2 * hx * i / nx, v = -hz + 2 * hz * j / nz;
    const wx = p.pos.x + m00 * u + m02 * v, wy = p.pos.y + m10 * u + m12 * v, wz = p.pos.z + m20 * u + m22 * v;
    const ay = wy + m11 * hy, by = wy - m11 * hy, lo = Math.min(ay, by), hi = Math.max(ay, by);
    cb(wx + m01 * hy, lo, hi, wz + m21 * hy); cb(wx - m01 * hy, lo, hi, wz - m21 * hy);
  }
}
const cellKey = (x, z) => (Math.floor(x) + 2048) * 4096 + Math.floor(z) + 2048;
function cellsOf(parts) {
  const cells = new Map();
  for (const p of parts) samplePart(p, (x, lo, hi, z) => {
    const k = cellKey(x, z), c = cells.get(k);
    if (c) { if (lo < c[0]) c[0] = lo; if (hi > c[1]) c[1] = hi; } else cells.set(k, [lo, hi]);
  });
  return cells;
}
// A new module may touch its predecessor only around the connector.
function collides(cells, placed, at) {
  for (let j = 0; j < placed.length; j++) {
    const other = placed[j].cells, prev = j === placed.length - 1;
    for (const [k, c] of cells) {
      const o = other.get(k);
      if (!o || c[0] - 0.7 >= o[1] || o[0] - 0.7 >= c[1]) continue;
      if (prev && Math.hypot(Math.floor(k / 4096) - 2047.5 - at.x, k % 4096 - 2047.5 - at.z) < 4) continue;
      return true;
    }
  }
  return false;
}

// The track for this seed, or null when the modules cannot be chained. Returns { seed, modules: [{ type, parts }],
// pen (where marbles start), cps (checkpoints, one per module), fin (finish frame), min, max (bounds), feats }.
export function assemble(seed) {
  const rng = makeRng(seed);
  // Features: one wide field, one moving-part board, an elevator or a loop, and 2 or 3 others; no type twice.
  const others = ['funnel', 'helix', 'zigzag', 'stairs', 'jump', 'splitter', 'booster', 'launcher'], feats = [];
  for (const set of [['pins', 'bumpers'], ['spinner', 'sliders', 'hammers'], ['elevator', 'loop']]) {
    feats.push(set.splice(rng.int(0, set.length - 1), 1)[0]); others.push(...set);
  }
  for (let n = rng.int(2, 3); n > 0; n--) feats.push(others.splice(rng.int(0, others.length - 1), 1)[0]);
  for (let i = feats.length - 1; i > 0; i--) { const j = rng.int(0, i); [feats[i], feats[j]] = [feats[j], feats[i]]; }
  const plan = ['start'];
  for (const f of feats) plan.push('link', f);
  plan.push('link', 'finish');

  const placed = [];
  let budget = 400;
  function place(i, frame) {
    if (i === plan.length) return true;
    for (let a = 0; a < 6; a++) {
      if (--budget < 0) return false;
      const type = plan[i] === 'link' ? (rng() < 0.72 ? 'curve' : 'ramp') : plan[i];
      let finH = FIN_H;
      if (type === 'finish') {       // the board reaches down to the lowest point of the track
        let low = frame.p.y - FIN_H + 0.6;
        for (const m of placed) for (const c of m.cells.values()) if (c[0] < low) low = c[0];
        finH = frame.p.y - low + 0.6;
      }
      const b = new Builder(frame), exit = MODULES[type](b, rng, finH), cells = cellsOf(b.parts);
      if (collides(cells, placed, frame.p)) continue;
      placed.push({ type, parts: b.parts, cells, supports: b.supports, pen: b.pen, finH, frame: { p: frame.p.clone(), fwd: b.fwd, right: b.right } });
      if (place(i + 1, exit)) return true;
      placed.pop();
    }
    return false;
  }
  if (!place(0, { p: new V3(0, 0, 0), yaw: rng.int(0, 7) * Math.PI / 4 })) return null;

  // Posts down to the ground wherever nothing sits underneath.
  const fin = placed[placed.length - 1].frame, ground = fin.p.y - placed[placed.length - 1].finH, posts = [];
  for (const m of placed) for (const s of m.supports) {
    const k = cellKey(s.x, s.z);
    if (placed.some(o => { const c = o.cells.get(k); return c && c[0] < s.y - 0.8; })) continue;
    posts.push({ k: 'cyl', d: 0.25, h: s.y - ground, pos: new V3(s.x, (s.y + ground) / 2, s.z), q: Q.Identity(), g: 'post' });
  }
  const modules = placed.map(m => ({ type: m.type, parts: m.parts }));
  modules.push({ type: 'posts', parts: posts });

  // Lift everything so the ground is y = 0, and measure the bounds.
  const lift = -ground, min = new V3(1e9, 0, 1e9), max = new V3(-1e9, 0, -1e9);
  for (const m of modules) for (const p of m.parts) {
    p.pos.y += lift; if (p.vpos) p.vpos.y += lift;
    samplePart(p, (x, lo, hi, z) => {
      if (x < min.x) min.x = x; if (x > max.x) max.x = x; if (z < min.z) min.z = z; if (z > max.z) max.z = z; if (hi > max.y) max.y = hi;
    });
  }
  const pen = placed[0].pen; pen.p.y += lift;
  const cps = placed.map(m => { m.frame.p.y += lift; return m.frame; });   // checkpoints: one per module entry
  return { seed, modules, pen, cps, fin, min, max, feats };
}
