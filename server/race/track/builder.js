import { V3, Q, UP } from '../../../public/js/race/vec.js';
import { W, WALL_T, WALL_H, FLOOR_T, EXT } from '../../../public/js/race/constants.js';

// Builder: lays parts relative to an entry frame. Local axes: x = right, y = up, z = forward.
// Parts are plain data: { k: 'box' | 'ball' | 'cyl' | 'mesh' | 'zone' | 'gate' | 'bumper' | 'mover', pos, … } in world space.
export class Builder {
  constructor(frame, parent) {
    const s = Math.sin(frame.yaw), c = Math.cos(frame.yaw);
    this.yaw = frame.yaw; this.p0 = frame.p;
    this.fwd = new V3(s, 0, c); this.right = new V3(c, 0, -s);
    this.qy = Q.RotationAxis(UP, frame.yaw);
    this.parts = parent ? parent.parts : []; this.supports = parent ? parent.supports : [];
  }
  P(x, y, z) {
    return new V3(this.p0.x + this.right.x * x + this.fwd.x * z, this.p0.y + y, this.p0.z + this.right.z * x + this.fwd.z * z);
  }
  exit(x, y, z, dyaw) { return { p: this.P(x, y, z), yaw: this.yaw + (dyaw || 0) }; }
  box(size, pos, q, g, solid) { this.parts.push({ k: 'box', size, pos, q: q.clone(), g, solid: solid !== false }); }
  ball(r, pos) { this.parts.push({ k: 'ball', r, pos }); }
  cyl(d, h, pos, q, g) { this.parts.push({ k: 'cyl', d, h, pos, q: q.clone(), g }); }
  // Triangle mesh through world points, each triangle clockwise seen from outside (BabylonJS hides the other side): `idx` holds three point numbers per triangle, and `solid` the triangles
  // marbles collide with when that is not all of them. Stored as flat coordinates relative to the first point,
  // which is what both the physics and the renderer take.
  // `weld` pairs points in the same place that should be shaded as one.
  mesh(points, idx, g, solid, weld) {
    const pos = points[0].clone(), verts = [];
    for (const p of points) verts.push(p.x - pos.x, p.y - pos.y, p.z - pos.z);
    this.parts.push({ k: 'mesh', pos, verts, idx, solid, weld, g });
  }
  // Sweeps an outline along a path into one mesh: the way to make a surface that is truly curved.
  // `rings` are the stations along the path, each { p, x, y }: a point and the two unit directions the outline is
  // drawn in, with x × y pointing on down the path. `sides` are the pieces of the outline, each a list of [x, y]
  // points walked clockwise round the solid (left to right along its top). The surface is smooth along a side and
  // along the path, and creased between sides. Options: `caps` closes both ends of a convex outline; `solid` lists
  // the sides marbles can touch (by position in `sides`), so the physics skips the rest; `closed` says the last station
  // is the first one again, so no seam shows there.
  sweep(rings, sides, g, { caps = false, solid = null, closed = false } = {}) {
    const pts = [], idx = [], weld = closed ? [] : undefined, hard = solid && [], at = (r, [x, y]) => r.p.add(r.x.scale(x)).add(r.y.scale(y));
    sides.forEach((side, n) => {
      const base = pts.length, m = side.length, first = idx.length;
      for (const r of rings) for (const xy of side) pts.push(at(r, xy));
      for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < m - 1; j++) {
        const a = base + i * m + j, b = a + m;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
      if (closed) for (let j = 0; j < m; j++) weld.push([base + j, base + (rings.length - 1) * m + j]);
      if (hard && solid.includes(n)) hard.push(...idx.slice(first));
    });
    if (caps) for (const [r, flip] of [[rings[0], false], [rings[rings.length - 1], true]]) {
      const base = pts.length;
      for (const side of sides) pts.push(at(r, side[0]));
      for (let j = 1; j < sides.length - 1; j++) idx.push(base, base + (flip ? j : j + 1), base + (flip ? j + 1 : j));
    }
    this.mesh(pts, idx, g, hard || undefined, weld);
  }
  basis(a, b) {
    const d = b.subtract(a), len = d.length(), fwd = d.scale(1 / len);
    const right = V3.Cross(UP, fwd).normalize(), up = V3.Cross(fwd, right);
    return { fwd, right, up, len, q: Q.FromAxes(right, up, fwd), mid: a.add(b).scale(0.5) };
  }
  // Floor only, top surface through a and b.
  slab(a, b, width, g, ext) {
    const m = this.basis(a, b);
    this.box(new V3(width, FLOOR_T, m.len + (ext || EXT)), m.mid.subtract(m.up.scale(FLOOR_T / 2)), m.q, g || 'floor');
    return m;
  }
  // Upright wall standing on the line p1 -> p2.
  wall(p1, p2, upHint, h, g, ext) {
    const d = p2.subtract(p1), len = d.length(), f = d.scale(1 / len);
    const r = V3.Cross(upHint, f).normalize(), u = V3.Cross(f, r);
    this.box(new V3(WALL_T, h, len + (ext === undefined ? EXT : ext)), p1.add(p2).scale(0.5).add(u.scale(h / 2 - 0.01)), Q.FromAxes(r, u, f), g || 'wall');
  }
  // Floor plus two side walls; width goes from w0 at a to w1 at b.
  board(a, b, w0, w1, h) {
    const m = this.slab(a, b, Math.max(w0, w1) + 2 * WALL_T);
    for (const s of [-1, 1])
      this.wall(a.add(m.right.scale(s * (w0 + WALL_T) / 2)), b.add(m.right.scale(s * (w1 + WALL_T) / 2)), m.up, h || WALL_H, 'wall', w0 === w1 ? EXT : 0.02);   // angled walls must not poke past their ends
    this.supports.push(m.mid.subtract(m.up.scale(FLOOR_T)));
    return m;
  }
  // Standard straight lane through these points, which may go up and down but not turn: `lane` does bends.
  run(pts, h) {
    let acc = 9;
    for (let i = 0; i < pts.length - 1; i++) {
      const m = this.slab(pts[i], pts[i + 1], W + 2 * WALL_T);
      for (const s of [-1, 1]) this.wall(pts[i].add(m.right.scale(s * (W + WALL_T) / 2)), pts[i + 1].add(m.right.scale(s * (W + WALL_T) / 2)), m.up, h || WALL_H);
      acc += m.len;
      if (acc > 4) { acc = 0; this.supports.push(m.mid.subtract(m.up.scale(FLOOR_T))); }
    }
  }
  // A truly curved lane: floor and two walls of height `h` swept along `rings` (see sweep).
  lane(rings, h, g = 'floor') {
    const k = W / 2;
    this.sweep(rings, rectSides(-k - WALL_T, -FLOOR_T, k + WALL_T, 0), g, { caps: true, solid: [0] });
    for (const x of [-k - WALL_T, k]) this.sweep(rings, rectSides(x, -0.01, x + WALL_T, h), 'wall', { caps: true, solid: [0, 1, 3] });
  }
  // A lane turning by `ang` radians to one side (1 = right) with radius `r`, going down `slope` per unit of its length.
  // Returns the exit frame.
  bend(side, r, ang, slope, h) {
    const n = Math.max(6, Math.ceil(ang / 0.09)), every = Math.max(1, Math.round(4 / (r * ang / n))), rings = [];
    for (let i = 0; i <= n; i++) {
      const a = ang * i / n, p = this.P(side * r * (1 - Math.cos(a)), -slope * r * a, r * Math.sin(a));
      rings.push({ p, x: this.right.scale(Math.cos(a)).subtract(this.fwd.scale(side * Math.sin(a))), y: UP });
      if (i % every === Math.floor(every / 2)) this.supports.push(p.subtract(UP.scale(FLOOR_T)));
    }
    this.lane(rings, h);
    return { p: rings[n].p.clone(), yaw: this.yaw + side * ang };
  }
  // Speed pad on the floor from a to b: marbles inside are pushed towards `vmax` along the lane (boost or brake).
  pad(a, b, accel, vmax) {
    const m = this.basis(a, b), g = accel > 0 ? 'boost' : 'brake';
    for (let d = 0.7; d < m.len - 0.3; d += 1.3) for (const s of [-1, 1])
      this.box(new V3(1.3, 0.04, 0.22), a.add(m.fwd.scale(d)).add(m.right.scale(s * 0.5)).add(m.up.scale(0.02)), m.q.multiply(Q.RotationAxis(UP, s * 0.6)), g, false);
    this.parts.push({ k: 'zone', pos: m.mid.add(m.up.scale(0.6)), r: 0.5, right: m.right, up: m.up, dir: m.fwd, hx: W / 2 + 0.2, hy: 0.9, hz: m.len / 2, accel, vmax });
  }
  // Spreader, wide tilted board, collector. Returns the wide board's basis and a point helper.
  wide(Wb, Lb, slope, zIn, Lc, h) {
    const y1 = -0.12 * zIn, A = this.P(0, y1, zIn), B = this.P(0, y1 - slope * Lb, zIn + Lb);
    this.board(this.P(0, 0, 0), A, W, Wb, h);
    const m = this.board(A, B, Wb, Wb, h);
    const y2 = y1 - slope * Lb - 0.22 * Lc - 0.05;
    const zE = zIn + Lb + Lc;
    this.board(B, this.P(0, y2, zE), Wb, W, h);
    this.run([this.P(0, y2, zE), this.P(0, y2 - 0.15, zE + 1.2)]);   // straight outlet, so the next module's walls leave no pocket
    return { m, pt: (x, z, up) => A.add(m.right.scale(x)).add(m.fwd.scale(z)).add(m.up.scale(up)), exit: this.exit(0, y2 - 0.15, zE + 1.2) };
  }
}

// The four sides of a rectangle, as an outline for Builder.sweep.
export const rectSides = (x0, y0, x1, y1) => [[[x0, y1], [x1, y1]], [[x1, y1], [x1, y0]], [[x1, y0], [x0, y0]], [[x0, y0], [x0, y1]]];
