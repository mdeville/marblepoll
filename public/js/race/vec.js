// Vectors and quaternions for the track generator (on the server) and the moving parts (both sides). Same names and
// conventions as BabylonJS, without needing it: x = right, y = up, z = forward.
export const TAU = Math.PI * 2;

export class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  clone() { return new V3(this.x, this.y, this.z); }
  add(o) { return new V3(this.x + o.x, this.y + o.y, this.z + o.z); }
  subtract(o) { return new V3(this.x - o.x, this.y - o.y, this.z - o.z); }
  scale(k) { return new V3(this.x * k, this.y * k, this.z * k); }
  length() { return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z); }
  normalize() { const l = this.length() || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
  static Dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  static Cross(a, b) { return new V3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
}

export class Q {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  clone() { return new Q(this.x, this.y, this.z, this.w); }
  // This rotation after `o`.
  multiply(o) {
    const { x, y, z, w } = this;
    return new Q(x * o.w + y * o.z - z * o.y + w * o.x, -x * o.z + y * o.w + z * o.x + w * o.y,
      x * o.y - y * o.x + z * o.w + w * o.z, -x * o.x - y * o.y - z * o.z + w * o.w);
  }
  static Identity() { return new Q(); }
  // `axis` must have length 1.
  static RotationAxis(axis, angle) {
    const s = Math.sin(angle / 2);
    return new Q(axis.x * s, axis.y * s, axis.z * s, Math.cos(angle / 2));
  }
  // The rotation that takes x, y, z to these three axes (unit length, square to each other).
  static FromAxes(a, b, c) {
    const trace = a.x + b.y + c.z;
    if (trace > 0) { const s = 0.5 / Math.sqrt(trace + 1); return new Q((b.z - c.y) * s, (c.x - a.z) * s, (a.y - b.x) * s, 0.25 / s); }
    if (a.x > b.y && a.x > c.z) { const s = 2 * Math.sqrt(1 + a.x - b.y - c.z); return new Q(0.25 * s, (b.x + a.y) / s, (c.x + a.z) / s, (b.z - c.y) / s); }
    if (b.y > c.z) { const s = 2 * Math.sqrt(1 + b.y - a.x - c.z); return new Q((b.x + a.y) / s, 0.25 * s, (c.y + b.z) / s, (c.x - a.z) / s); }
    const s = 2 * Math.sqrt(1 + c.z - a.x - b.y);
    return new Q((c.x + a.z) / s, (c.y + b.z) / s, 0.25 * s, (a.y - b.x) / s);
  }
}

export const UP = Object.freeze(new V3(0, 1, 0));
