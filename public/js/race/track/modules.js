// The pieces a track is made of. Each module is a function (builder, rng, finishHeight) that lays its parts from the
// builder's entry frame and returns the exit frame { p, yaw } where the next module starts (null for the finish).
import { V3, Q, UP, TAU } from '../lib.js';
import { R, W, WALL_T, WALL_H, FLOOR_T, PEN_W, PEN_L, PEN_SLOPE, PEN_H, FIN_LEN, PITCH } from '../constants.js';
import { Builder } from './builder.js';

// On a bend each flat floor piece would stand proud of the previous one along the outside wall and stop slow
// marbles. Ending every piece this much above the next one's start makes that joint flush (and a small step down inside).
const arcStep = da => 2.3 * 0.1 * (W / 2 + WALL_T) * Math.sin(da / 2);

export const MODULES = {
  // Releaser: a pen that holds every marble behind a gate, then a short lane.
  start(b) {
    const B = b.P(0, -PEN_SLOPE * PEN_L, PEN_L), zg = PEN_L + 3.5, C = b.P(0, B.y - b.p0.y - 0.5, zg), yc = C.y - b.p0.y;
    b.board(b.P(0, 0, 0), B, PEN_W, PEN_W, PEN_H);
    b.board(B, C, PEN_W, W, PEN_H);
    b.box(new V3(PEN_W + 2 * WALL_T, PEN_H + FLOOR_T, WALL_T), b.P(0, PEN_H / 2 - FLOOR_T / 2, -0.2), b.qy, 'wall');
    b.run([C.clone(), b.P(0, yc - 0.35, zg + 3)]);
    b.parts.push({ k: 'gate', size: new V3(W, 2.2, 0.15), pos: b.P(0, yc + 1.05, zg), q: b.qy.clone() });
    b.pen = { p: b.p0.clone(), right: b.right, fwd: b.fwd };
    return b.exit(0, yc - 0.35, zg + 3);
  },
  ramp(b, rng) {
    const L = rng.range(6, 12), s = rng.range(0.1, 0.14);
    b.run([b.P(0, 0, 0), b.P(0, -s * L, L)]);
    return b.exit(0, -s * L, L);
  },
  curve(b, rng) {
    const ang = rng.pick([45, 90, 90, 135, 180]) * Math.PI / 180, side = rng.sign(), r = rng.range(3.5, 5.5), n = Math.ceil(ang / 0.262);
    const pts = [], st = arcStep(ang / n), d = 0.1 * 2 * r * Math.sin(ang / n / 2) + st;
    for (let i = 0; i <= n; i++) { const a = ang * i / n; pts.push(b.P(side * r * (1 - Math.cos(a)), -d * i, r * Math.sin(a))); }
    b.run(pts, 1.1, b.right, new V3(Math.cos(b.yaw + side * ang), 0, -Math.sin(b.yaw + side * ang)), st);
    return { p: pts[n].clone(), yaw: b.yaw + side * ang };
  },
  helix(b, rng) {
    const side = rng.sign(), r = rng.range(4.5, 5.5), turns = rng.pick([1, 1.5, 2]);
    const n = Math.round(24 * turns), ang = TAU * turns, pts = [], st = arcStep(ang / n), d = Math.max(0.1 * 2 * r * Math.sin(ang / n / 2) + st, 2.3 / 24);
    for (let i = 0; i <= n; i++) { const a = ang * i / n; pts.push(b.P(side * r * (1 - Math.cos(a)), -d * i, r * Math.sin(a))); }
    b.run(pts, 1.1, b.right, new V3(Math.cos(b.yaw + side * ang), 0, -Math.sin(b.yaw + side * ang)), st);
    const drop = d * n, c = b.P(side * r, -drop / 2 - 0.1, 0);
    b.cyl(0.8, drop + 0.6, c, Q.Identity(), 'post');
    for (let i = 0; i <= n; i += 4) {
      const p = pts[i], dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), len = d - W / 2;
      b.box(new V3(0.18, 0.18, len), new V3(c.x + dx / d * len / 2, p.y - FLOOR_T - 0.09, c.z + dz / d * len / 2), Q.RotationYawPitchRoll(Math.atan2(dx, dz), 0, 0), 'post', false);
    }
    return { p: pts[n].clone(), yaw: b.yaw + side * ang };
  },
  // Marbles enter on the rim, orbit down a faceted cone, drop through the centre hole into a bucket.
  funnel(b, rng) {
    const side = rng.sign(), Rr = rng.range(7, 8.5), rh = 1.3, tanT = rng.range(0.36, 0.48), N = 32;
    const a = Rr - W / 2 - 0.15, cz = Math.sqrt(Rr * Rr - a * a), cx = side * a, Ro = Rr + 0.15;
    const y0 = -0.35 - (Rr - rh) * tanT, yc = r => y0 + (r - rh) * tanT, chord = 2 * Ro * Math.tan(Math.PI / N);
    for (let k = 0; k < N; k++) {
      const phi = TAU * k / N, sx = Math.sin(phi), sz = Math.cos(phi);
      b.slab(b.P(cx + sx * rh, yc(rh), cz + sz * rh), b.P(cx + sx * Ro, yc(Ro), cz + sz * Ro), chord + 0.06, 'funnel');
      const lx = cx + sx * (Ro + WALL_T / 2), lz = cz + sz * (Ro + WALL_T / 2);
      if (!(Math.abs(lx) < W / 2 + WALL_T + 0.3 && lz < cz))   // leave the rim open where the lane comes in
        b.box(new V3(chord + 0.1, 1.2, WALL_T), b.P(lx, yc(Ro) + 0.55, lz), Q.RotationYawPitchRoll(b.yaw + phi, 0, 0), 'wall');
      if (k % 8 === 4) b.supports.push(b.P(cx + sx * Rr, yc(Rr) - 0.25, cz + sz * Rr));
    }
    // Entry apron and the wall that closes the outside of the entry.
    b.slab(b.P(-side * (W / 2 + 0.45), 0.06, cz / 2 - 0.05), b.P(-side * 0.1, -0.2, cz / 2 - 0.05), cz + 0.2);   // tilted towards the cone
    b.wall(b.P(-side * (W + WALL_T) / 2, -0.1, 0), b.P(cx - side * (Ro + WALL_T / 2), -0.1, cz), UP, 1.2);
    // Bucket under the hole, leaving in any of 8 directions.
    const c = new Builder({ p: b.P(cx, y0 - 2.2, cz), yaw: b.yaw + rng.int(0, 7) * Math.PI / 4 }, b);
    c.board(c.P(0, 0.15, -1.5), c.P(0, -0.15, 1.7), W, W);
    c.box(new V3(W + 2 * WALL_T, 2.1, WALL_T), c.P(0, 1.05, -1.58), c.qy, 'wall');
    for (const s of [-1, 1]) c.box(new V3(WALL_T, 2.0, 3.2), c.P(s * (W + WALL_T) / 2, 1.0, 0.1), c.qy, 'wall');
    c.box(new V3(W + 2 * WALL_T, 0.7, WALL_T), c.P(0, 1.65, 1.7), c.qy, 'wall');
    c.run([c.P(0, -0.15, 1.7), c.P(0, -0.42, 3.8)]);
    return c.exit(0, -0.42, 3.8);
  },
  pins(b, rng) {
    const Wb = rng.pick([9, 11]), Lb = rng.range(9, 12), w = b.wide(Wb, Lb, 0.2, 3.5, Wb * 0.5, 0.7);
    let row = 0;
    for (let z = 1.2; z < w.m.len - 0.4; z += 1.4, row++) {
      for (let x = (row % 2 ? 0.75 : 0); x <= Wb / 2 - 1.0; x += 1.5) {
        for (const s of x === 0 ? [1] : [-1, 1]) {
          b.ball(0.2, w.pt(s * x, z, R));
          b.cyl(0.4, 0.6, w.pt(s * x, z, 0.3), w.m.q, 'peg');
        }
      }
    }
    return w.exit;
  },
  bumpers(b, rng) {
    const Wb = 11, Lb = rng.range(10, 13), w = b.wide(Wb, Lb, 0.17, 3.5, Wb * 0.5, 0.8), spots = [[rng.range(-0.5, 0.5), 2.2]];
    const want = rng.int(6, 9);
    for (let t = 0; t < 80 && spots.length < want; t++) {
      const x = rng.range(-(Wb / 2 - 2), Wb / 2 - 2), z = rng.range(3.5, w.m.len - 1.6);
      if (spots.every(s => Math.hypot(s[0] - x, s[1] - z) > 2.6)) spots.push([x, z]);
    }
    for (const [x, z] of spots)
      b.parts.push({ k: 'bumper', r: 0.8, pos: w.pt(x, z, R), vpos: w.pt(x, z, 0.35), up: w.m.up, q: w.m.q.clone(), kick: 15, hit: -1e9 });
    return w.exit;
  },
  // Ramps stacked under each other; marbles drop off each end onto the one below.
  zigzag(b, rng) {
    const levels = rng.pick([2, 3]), L = rng.range(7, 10), s = 0.12, D = 1.7, over = 1.9, stop = (z, y, zc) => {
      b.box(new V3(W + 2 * WALL_T, 2.4, WALL_T), b.P(0, y + 1.1, z), b.qy, 'wall');
      for (const sd of [-1, 1]) b.box(new V3(WALL_T, D + 0.8, over + 0.6), b.P(sd * (W + WALL_T) / 2, y + (D + 0.8) / 2 - 0.1, zc), b.qy, 'wall');
    };
    b.run([b.P(0, 0, 0), b.P(0, -s * L, L)]);
    const y1 = -s * L - D, y1e = y1 - s * (L + over - 0.4);
    b.run([b.P(0, y1, L + over), b.P(0, y1e, 0.4)]); stop(L + over + WALL_T, y1, L + over / 2 - 0.3);
    if (levels === 2) return b.exit(0, y1e, 0.4, Math.PI);
    const y2 = y1e - D, y2e = y2 - s * (L + over - 0.4);
    b.run([b.P(0, y2, 0.4 - over), b.P(0, y2e, L)]); stop(0.4 - over - WALL_T, y2, 0.4 - over / 2 + 0.3);
    return b.exit(0, y2e, L);
  },
  stairs(b, rng) {
    const n = rng.int(4, 7), T = 2.2, D = 0.5;
    for (let i = 0; i < n; i++) {
      b.run([b.P(0, -i * D, i * T), b.P(0, -i * D - 0.1, (i + 1) * T)], WALL_H + D);
      if (i < n - 1) b.box(new V3(W + 2 * WALL_T, 0.42, 0.12), b.P(0, -(i + 1) * D + 0.13, (i + 1) * T - 0.06), b.qy, 'floor');
    }
    return b.exit(0, -(n - 1) * D - 0.1, n * T);
  },
  // Steep run-up, a lip, then a drop into a wide catching lane.
  jump(b) {
    const Wc = W + 1.6;
    b.run([b.P(0, 0, 0), b.P(0, -1.5, 5), b.P(0, -1.45, 6)]);
    b.board(b.P(0, -2.7, 5.7), b.P(0, -3.4, 12.5), Wc, Wc, 0.8);
    b.box(new V3(Wc + 2 * WALL_T, 0.8, WALL_T), b.P(0, -2.3, 5.6), b.qy, 'wall');
    b.board(b.P(0, -3.4, 12.5), b.P(0, -3.9, 15.5), Wc, W, 0.8);
    b.run([b.P(0, -3.9, 15.5), b.P(0, -4.05, 16.7)]);
    return b.exit(0, -4.05, 16.7);
  },
  // Two lanes around a central island, rejoining at the end.
  splitter(b, rng) {
    const w = b.wide(7, rng.range(5, 9), 0.12, 3, 3.5, WALL_H), z0 = 1, z1 = w.m.len - 0.6;
    b.box(new V3(1, 0.6, z1 - z0), w.pt(0, (z0 + z1) / 2, 0.29), w.m.q, 'wall');
    const tip = w.m.q.multiply(Q.RotationAxis(UP, Math.PI / 4));
    for (const z of [z0, z1]) b.box(new V3(0.707, 0.6, 0.707), w.pt(0, z, 0.29), tip, 'wall');
    return w.exit;
  },
  // Rotating cross on a wide board.
  spinner(b, rng) {
    const w = b.wide(7.5, 7.5, 0.14, 3, 3.5, 0.7), speed = rng.sign() * rng.range(3.5, 5.5), boxes = [];
    for (const a of [0, Math.PI / 2]) boxes.push({ size: new V3(0.3, 0.6, 6.2), off: new V3(0, 0, 0), q: Q.RotationAxis(UP, a) });
    boxes.push({ cyl: true, d: 1.0, h: 0.75, off: new V3(0, 0.05, 0), q: Q.Identity() });
    b.parts.push({ k: 'mover', pos: w.pt(0, w.m.len / 2, 0.34), q: w.m.q.clone(), r: 3.2, boxes, motion: { type: 'spin', axis: w.m.up, speed } });
    return w.exit;
  },
  // Blocks sliding from side to side across a wide board.
  sliders(b, rng) {
    const Wb = 8, w = b.wide(Wb, 9, 0.16, 3, 3.8, 0.7), amp = Wb / 2 - 1.1 - 0.7, period = rng.range(1.1, 1.7);
    for (let i = 0; i < 3; i++)
      b.parts.push({ k: 'mover', pos: w.pt(0, 1.8 + i * 2.7, 0.34), q: w.m.q.clone(), r: 1.2, boxes: [{ size: new V3(2.2, 0.6, 0.8), off: new V3(0, 0, 0), q: Q.Identity() }],
        motion: { type: 'slide', dir: w.m.right, amp, period, phase: i * 2.1 + rng.range(0, 1) } });
    return w.exit;
  },
  // A bridge with only low walls, swept by pendulum hammers that knock marbles off the side.
  hammers(b, rng) {
    const L = 12.5, s = 0.1, A = b.P(0, 0, 0), B = b.P(0, -s * L, L), m = b.slab(A, B, W + 2 * WALL_T);
    for (const sd of [-1, 1]) b.wall(A.add(m.right.scale(sd * (W + WALL_T) / 2)), B.add(m.right.scale(sd * (W + WALL_T) / 2)), m.up, 0.4);
    b.supports.push(m.mid.subtract(m.up.scale(FLOOR_T)));
    for (let i = 0; i < 2; i++) {
      const z = 3.6 + i * 5, y = -s * z;
      b.parts.push({ k: 'mover', pos: b.P(0, y + 5.2, z), q: b.qy.clone(), r: 1, boxes: [
        { size: new V3(1.1, 1, 0.9), off: new V3(0, -4.6, 0), q: Q.Identity() }, { size: new V3(0.16, 4.2, 0.16), off: new V3(0, -2.1, 0), q: Q.Identity() }],
        motion: { type: 'swing', axis: b.fwd, amp: 0.62, period: rng.range(2.2, 3), phase: rng.range(0, 6) } });
      b.box(new V3(W + 3.2, 0.2, 0.2), b.P(0, y + 5.2, z), b.qy, 'post', false);
      for (const sd of [-1, 1]) b.box(new V3(0.2, 5.6, 0.2), b.P(sd * (W / 2 + 1.5), y + 2.5, z), b.qy, 'post', false);
    }
    return b.exit(0, -s * L, L);
  },
  // Boosted kicker ramp that throws marbles across a gap into a wide landing board. Slow ones drop into the gap.
  launcher(b) {
    const Wc = W + 3;
    b.run([b.P(0, 0, 0), b.P(0, -0.5, 5), b.P(0, 0.6, 7.4)]);
    b.pad(b.P(0, -0.04, 0.5), b.P(0, -0.46, 4.8), 40, 12);
    b.pad(b.P(0, -0.42, 5.1), b.P(0, 0.56, 7.3), 40, 12);
    b.board(b.P(0, -1.2, 10), b.P(0, -2.4, 19.5), Wc, Wc, 1.0);
    b.board(b.P(0, -2.4, 19.5), b.P(0, -3.1, 23), Wc, W, 1.0);
    b.run([b.P(0, -3.1, 23), b.P(0, -3.25, 24.2)]);
    return b.exit(0, -3.25, 24.2);
  },
  // Paternoster lift: tilted shelves rise through a glass shaft, scoop marbles off the sump floor and tip them out at the top.
  elevator(b, rng) {
    const D = 3, tilt = 0.75, n = rng.int(4, 6), gap = 2.4, span = gap * n, lo = -1.3, speed = 1.2;
    const Yex = lo + span - 2.25, top = Yex + 3.2, bot = lo - 0.3, hw = (W + WALL_T) / 2, wd = W + 2 * WALL_T;
    b.slab(b.P(0, -0.1, 0), b.P(0, -0.1 - tilt, D), wd, 'floor', 0.01);
    for (const s of [-1, 1]) b.box(new V3(WALL_T, top - bot, D + 2 * WALL_T), b.P(s * hw, (top + bot) / 2, D / 2), b.qy, 'glass');
    b.box(new V3(wd, -0.15 - bot, WALL_T), b.P(0, (-0.15 + bot) / 2, -WALL_T / 2), b.qy, 'shaft');                 // below the entry
    b.box(new V3(wd, top - 2.3, WALL_T), b.P(0, (top + 2.3) / 2, -WALL_T / 2), b.qy, 'shaft');                     // above the entry
    b.box(new V3(wd, Yex - bot, WALL_T), b.P(0, (Yex + bot) / 2, D + WALL_T / 2), b.qy, 'shaft');                  // front, up to the exit
    b.box(new V3(wd, top - Yex - 2.6, WALL_T), b.P(0, (top + Yex + 2.6) / 2, D + WALL_T / 2), b.qy, 'shaft');      // above the exit
    b.box(new V3(wd, WALL_T, D + 2 * WALL_T), b.P(0, top, D / 2), b.qy, 'shaft');
    const m = b.basis(b.P(0, lo, 0.05), b.P(0, lo - tilt, D - 0.05)), origin = m.mid.subtract(m.up.scale(0.1));
    for (let i = 0; i < n; i++)
      b.parts.push({ k: 'mover', pos: origin.clone(), q: m.q.clone(), r: 2.2, boxes: [{ size: new V3(W - 0.1, 0.2, m.len), off: new V3(0, 0, 0), q: Q.Identity() }],
        motion: { type: 'lift', speed, span, phase: i * gap } });
    for (const s of [-1, 1]) for (const z of [0, D]) b.supports.push(b.P(s * hw, bot, z));
    b.run([b.P(0, Yex, D + WALL_T), b.P(0, Yex - 0.35, D + WALL_T + 3)]);
    return b.exit(0, Yex - 0.35, D + WALL_T + 3);
  },
  // A straight with a boost pad.
  booster(b) {
    b.run([b.P(0, 0, 0), b.P(0, -0.6, 8)]);
    b.pad(b.P(0, -0.04, 0.5), b.P(0, -0.56, 7.5), 30, 9);
    return b.exit(0, -0.6, 8);
  },
  // Boosted run-up, a vertical loop that shifts one lane sideways, then a brake pad.
  loop(b, rng) {
    const side = rng.sign(), rho = 3, L = 9, y0 = -0.6, shift = side * (W + 2 * WALL_T + 0.25), n = 28;
    b.run([b.P(0, 0, 0), b.P(0, y0, L)]);
    b.pad(b.P(0, -0.03, 0.5), b.P(0, y0 + 0.02, L + 0.3), 45, 19);
    const pt = t => b.P(shift * (t - Math.sin(t)) / TAU, y0 + rho * (1 - Math.cos(t)), L + rho * Math.sin(t));
    for (let i = 0; i < n; i++) {
      const t0 = TAU * i / n, t1 = TAU * (i + 1) / n, tm = (t0 + t1) / 2, A = pt(t0), B = pt(t1);
      const N = UP.scale(Math.cos(tm)).subtract(b.fwd.scale(Math.sin(tm))), t = B.subtract(A), len = t.length();
      t.scaleInPlace(1 / len);
      const r = V3.Cross(N, t).normalize(), nn = V3.Cross(t, r), q = Q.RotationQuaternionFromAxis(r, nn, t), mid = A.add(B).scale(0.5);
      b.box(new V3(W + 2 * WALL_T, FLOOR_T, len + 0.25), mid.subtract(nn.scale(FLOOR_T / 2)), q, 'loop');
      for (const s of [-1, 1]) b.box(new V3(WALL_T, 0.9, len + 0.25), mid.add(r.scale(s * (W + WALL_T) / 2)).add(nn.scale(0.44)), q, 'wall');
      // The boost carries on up the first part of the loop, so a marble that slid back gets round from a standstill.
      if (i < 5) b.parts.push({ k: 'zone', pos: mid.add(nn.scale(0.5)), r: 0.5, right: r, up: nn, dir: t, hx: W / 2 + 0.2, hy: 0.7, hz: len / 2 + 0.05, accel: 45, vmax: 19 });
    }
    b.run([b.P(shift, y0, L), b.P(shift, y0 - 0.5, L + 7)]);
    b.pad(b.P(shift, y0 - 0.1, L + 1), b.P(shift, y0 - 0.45, L + 6.5), -40, 7);
    return b.exit(shift, y0 - 0.5, L + 7);
  },
  // Vertical peg board with bins; the entry frame sits `H` above the ground (taller when the track dips below it).
  finish(b, rng, H) {
    const G = -H, wd = W + 0.3, nearH = H - FLOOR_T - 0.02, top = H + 5, rows = Math.min(16, Math.floor((H - 2.5) / 1.1));
    b.box(new V3(wd, 0.2, FIN_LEN + 0.4), b.P(0, G + 0.1, FIN_LEN / 2), b.qy, 'board');
    b.box(new V3(wd, top, 0.2), b.P(0, G + top / 2, FIN_LEN + 0.1), b.qy, 'board');
    b.box(new V3(wd, nearH, 0.2), b.P(0, G + nearH / 2, -0.1), b.qy, 'board');
    for (const s of [-1, 1]) b.box(new V3(0.06, top, FIN_LEN + 0.4), b.P(s * (W / 2 + 0.05), G + top / 2, FIN_LEN / 2), b.qy, 'glass');
    for (let j = 1; j <= 5; j++) b.box(new V3(W, 1.2, 0.12), b.P(0, G + 0.8, PITCH * j), b.qy, 'board');
    const pegQ = b.qy.multiply(Q.RotationAxis(new V3(1, 0, 0), Math.PI / 4));
    for (let row = 0; row < rows; row++) {
      const odd = row % 2;
      for (let j = 1; j <= (odd ? 4 : 5); j++)
        b.box(new V3(W, 0.3, 0.3), b.P(0, G + 2.4 + 1.1 * row, PITCH * j + (odd ? PITCH / 2 : 0)), pegQ, 'peg');
    }
    b.supports.length = 0;
    return null;
  }
};

// Names shown under "Track:" on the race page.
export const LABEL = { funnel: 'funnel', pins: 'pin field', bumpers: 'bumper field', helix: 'helix', zigzag: 'zigzag', stairs: 'stairs', jump: 'jump', splitter: 'splitter',
  spinner: 'spinner', sliders: 'sliders', hammers: 'hammers', launcher: 'launcher', elevator: 'elevator', booster: 'boost pad', loop: 'loop' };
