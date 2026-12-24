// Where the moving parts of a track are at a given time. The physics (on the server) and the playback (in the browser)
// both ask here, so what is drawn is exactly what the marbles hit.
import { Q, TAU } from './vec.js';

// The pose of a 'mover' part `t` seconds into the race: { pos, q, vel, spin }, the last two its linear and angular velocity.
export function poseAt(part, t) {
  const m = part.motion, at = part.pos, still = { x: 0, y: 0, z: 0 };
  const along = (d, k) => ({ x: d.x * k, y: d.y * k, z: d.z * k });
  const moved = o => ({ x: at.x + o.x, y: at.y + o.y, z: at.z + o.z });
  const turned = angle => Q.RotationAxis(m.axis, angle).multiply(part.q);
  if (m.type === 'spin') return { pos: at, q: turned(m.speed * t), vel: still, spin: along(m.axis, m.speed) };
  if (m.type === 'lift') return { pos: moved({ x: 0, y: (m.phase + m.speed * t) % m.span, z: 0 }), q: part.q, vel: { x: 0, y: m.speed, z: 0 }, spin: still };
  // 'swing' and 'slide' go back and forth.
  const w = TAU / m.period, offset = m.amp * Math.sin(w * t + m.phase), speed = m.amp * w * Math.cos(w * t + m.phase);
  if (m.type === 'swing') return { pos: at, q: turned(offset), vel: still, spin: along(m.axis, speed) };
  return { pos: moved(along(m.dir, offset)), q: part.q, vel: along(m.dir, speed), spin: still };
}
