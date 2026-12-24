// The two things that speed a marble up besides gravity. Both change the velocity `v` of a marble at `p` in place.
import { STEP } from '../../public/js/race/constants.js';

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const push1 = (v, dir, k) => { v.x += dir.x * k; v.y += dir.y * k; v.z += dir.z * k; };

// A bumper throws the marble away from it, along the board and a little up.
export function kick(bumper, p, v) {
  const { pos, up } = bumper, d = { x: p.x - pos.x, y: p.y - pos.y, z: p.z - pos.z };
  push1(d, up, -dot(d, up));
  const len = Math.hypot(d.x, d.y, d.z) || 1, away = { x: d.x / len, y: d.y / len, z: d.z / len };
  const add = bumper.kick - dot(v, away);
  if (add > 0) { push1(v, away, add); push1(v, up, Math.max(0, 2 - dot(v, up))); }      // not 2 more each time: that adds up between two bumpers
}

// A speed pad, for one step: pulls the marble's speed along the lane towards `vmax`. True when it did something.
export function push(zone, p, v) {
  const d = { x: p.x - zone.pos.x, y: p.y - zone.pos.y, z: p.z - zone.pos.z };
  if (Math.abs(dot(d, zone.dir)) > zone.hz || Math.abs(dot(d, zone.up)) > zone.hy || Math.abs(dot(d, zone.right)) > zone.hx) return false;
  const gap = zone.vmax - dot(v, zone.dir), most = zone.accel * STEP;
  const add = zone.accel > 0 ? Math.max(0, Math.min(most, gap)) : Math.min(0, Math.max(most, gap));
  push1(v, zone.dir, add);
  return add !== 0;
}
