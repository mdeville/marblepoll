// Physics: turns a track into a cannon.js world, and knows where the pen and the bins are.
import { CANNON, TAU } from './lib.js';
import { R, W, PEN_W, PEN_L, PEN_SLOPE, FIN_LEN, STEP } from './constants.js';
import { closestOnTriangle } from './triangle.js';

const MARBLE_MAT = new CANNON.Material('marble');

/* ---------- marbles against triangle meshes ----------
   cannon.js has a mesh shape (Trimesh), but it cannot be used here:
     - its sphere test reports a contact for every edge and corner of every triangle near the marble, including
       the ones inside a smooth surface. Those contacts push at an angle: a marble that hits a wall hard is kicked
       along it, off the floor;
     - constructing even one Trimesh makes every later physics step about three times slower in Chrome, on tracks
       with no mesh too (measured; its constructor spoils the optimisation of cannon's vector code).
   So a mesh is a shape of our own, with our own test against a marble, registered with cannon.js under a new
   shape type:
     - the triangles near the marble come from a grid of one-unit cells, built once per mesh;
     - a marble touching the inside of a triangle gets that contact, square to the surface, and nothing else;
     - only when it touches no triangle's inside does the nearest edge or corner count: that is a real rim.
   Mesh shapes are never rotated, which keeps the arithmetic short. */
const MESH = 512;                        // a shape type cannon.js does not use (its own stop at 256)
const cellOf = (x, y, z) => (Math.floor(x) + 512) * 1048576 + (Math.floor(y) + 512) * 1024 + Math.floor(z) + 512;

class MeshShape extends CANNON.Shape {
  // `verts`: flat x, y, z coordinates; `idx`: three vertex numbers per triangle.
  constructor(verts, idx) {
    super();
    this.type = MESH;
    this.vertices = verts; this.indices = idx;
    this.cells = new Map();              // grid cell -> the triangles (as offsets into idx) that reach into it
    this.seen = new Int32Array(idx.length / 3);      // the query each triangle was last looked at in
    this.query = 0;
    this.min = [Infinity, Infinity, Infinity]; this.max = [-Infinity, -Infinity, -Infinity];
    let far = 0;
    for (let i = 0; i < verts.length; i += 3) {
      far = Math.max(far, Math.hypot(verts[i], verts[i + 1], verts[i + 2]));
      for (let k = 0; k < 3; k++) { this.min[k] = Math.min(this.min[k], verts[i + k]); this.max[k] = Math.max(this.max[k], verts[i + k]); }
    }
    this.boundingSphereRadius = far;
    for (let t = 0; t < idx.length; t += 3) {
      const a = 3 * idx[t], b = 3 * idx[t + 1], c = 3 * idx[t + 2];
      const lo = k => Math.floor(Math.min(verts[a + k], verts[b + k], verts[c + k])), hi = k => Math.floor(Math.max(verts[a + k], verts[b + k], verts[c + k]));
      for (let x = lo(0); x <= hi(0); x++) for (let y = lo(1); y <= hi(1); y++) for (let z = lo(2); z <= hi(2); z++) {
        const key = cellOf(x, y, z);
        if (!this.cells.has(key)) this.cells.set(key, []);
        this.cells.get(key).push(t);
      }
    }
  }
  // What cannon.js asks of every shape.
  updateBoundingSphereRadius() {}
  volume() { return 0; }
  calculateLocalInertia(mass, target) { return target; }
  calculateWorldAABB(pos, quat, min, max) {
    min.set(pos.x + this.min[0], pos.y + this.min[1], pos.z + this.min[2]);
    max.set(pos.x + this.max[0], pos.y + this.max[1], pos.z + this.max[2]);
  }
}

const near = [0, 0, 0], rim = [0, 0, 0];
// Called by cannon.js for every marble close to a mesh; its arguments are the ones cannon.js gives its own tests.
function sphereAgainstMesh(sphere, mesh, spherePos, meshPos, sphereQuat, meshQuat, sphereBody, meshBody, rsi, rsj, justTest) {
  const v = mesh.vertices, idx = mesh.indices, r = sphere.radius, r2 = r * r;
  const px = spherePos.x - meshPos.x, py = spherePos.y - meshPos.y, pz = spherePos.z - meshPos.z, query = ++mesh.query;
  const touch = (x, y, z, d) => {
    const c = this.createContactEquation(sphereBody, meshBody, sphere, mesh, rsi, rsj);
    c.ni.set((x - px) / d, (y - py) / d, (z - pz) / d);           // from the marble's centre to the surface
    c.ri.set(c.ni.x * r, c.ni.y * r, c.ni.z * r);
    c.rj.set(x + meshPos.x - meshBody.position.x, y + meshPos.y - meshBody.position.y, z + meshPos.z - meshBody.position.z);
    this.result.push(c);
    this.createFrictionEquationsFromContact(c, this.frictionResult);
  };
  let inside = false, rimD2 = r2;
  for (let x = Math.floor(px - r); x <= Math.floor(px + r); x++) for (let y = Math.floor(py - r); y <= Math.floor(py + r); y++) for (let z = Math.floor(pz - r); z <= Math.floor(pz + r); z++) {
    const tris = mesh.cells.get(cellOf(x, y, z));
    if (!tris) continue;
    for (const t of tris) {
      if (mesh.seen[t / 3] === query) continue;
      mesh.seen[t / 3] = query;
      const face = closestOnTriangle(v, 3 * idx[t], 3 * idx[t + 1], 3 * idx[t + 2], px, py, pz, near);
      const d2 = (near[0] - px) ** 2 + (near[1] - py) ** 2 + (near[2] - pz) ** 2;
      if (d2 >= r2 || d2 < 1e-12) continue;
      if (justTest) return true;
      if (face) { inside = true; touch(near[0], near[1], near[2], Math.sqrt(d2)); }
      else if (d2 < rimD2) { rimD2 = d2; rim[0] = near[0]; rim[1] = near[1]; rim[2] = near[2]; }
    }
  }
  if (!inside && rimD2 < r2) touch(rim[0], rim[1], rim[2], Math.sqrt(rimD2));
  return false;
}
CANNON.Narrowphase.prototype[CANNON.Shape.types.SPHERE | MESH] = sphereAgainstMesh;

// One static body per module, one per bumper, one for the gate. Returns { world, gate }.
export function buildPhysics(track) {
  const world = new CANNON.World();
  world.gravity.set(0, -15, 0);
  world.solver.iterations = 10;
  world.defaultContactMaterial.friction = 0.35;
  world.defaultContactMaterial.restitution = 0.45;
  world.addContactMaterial(new CANNON.ContactMaterial(MARBLE_MAT, MARBLE_MAT, { friction: 0, restitution: 0.6 }));
  // Collision groups: 1 = static track, 2 = marbles, 4 = moving parts. Only marbles collide with the rest.
  const fixed = body => { body.collisionFilterGroup = 1; body.collisionFilterMask = 2; world.addBody(body); };
  const ground = new CANNON.Body({ mass: 0 });
  ground.addShape(new CANNON.Plane());
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  fixed(ground);
  let gate = null;
  const movers = [], zones = [], cq = q => new CANNON.Quaternion(q.x, q.y, q.z, q.w);
  for (const m of track.modules) {
    const body = new CANNON.Body({ mass: 0 });
    for (const p of m.parts) {
      const at = new CANNON.Vec3(p.pos.x, p.pos.y, p.pos.z);
      const boxShape = () => new CANNON.Box(new CANNON.Vec3(p.size.x / 2, p.size.y / 2, p.size.z / 2));
      if (p.k === 'box' && p.solid) body.addShape(boxShape(), at, new CANNON.Quaternion(p.q.x, p.q.y, p.q.z, p.q.w));
      else if (p.k === 'ball') body.addShape(new CANNON.Sphere(p.r), at);
      else if (p.k === 'mesh') body.addShape(new MeshShape(p.verts, p.solid || p.idx), at);
      else if (p.k === 'gate') {                       // kept out of the world until the caller adds it
        gate = new CANNON.Body({ mass: 0 });
        gate.addShape(boxShape()); gate.position.copy(at); gate.quaternion.set(p.q.x, p.q.y, p.q.z, p.q.w);
        gate.collisionFilterGroup = 1; gate.collisionFilterMask = 2;
      } else if (p.k === 'zone') zones.push(p);
      else if (p.k === 'mover') {                      // kinematic: it pushes marbles and nothing pushes it
        const mb = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC });
        for (const bx of p.boxes) if (!bx.cyl)
          mb.addShape(new CANNON.Box(new CANNON.Vec3(bx.size.x / 2, bx.size.y / 2, bx.size.z / 2)), new CANNON.Vec3(bx.off.x, bx.off.y, bx.off.z), cq(bx.q));
        mb.position.copy(at); mb.quaternion.copy(cq(p.q));
        mb.collisionFilterGroup = 4; mb.collisionFilterMask = 2;
        world.addBody(mb); p.body = mb; movers.push({ m: p.motion, body: mb, at, q0: cq(p.q) });
      } else if (p.k === 'bumper') {
        const bb = new CANNON.Body({ mass: 0 });
        bb.addShape(new CANNON.Sphere(p.r)); bb.position.copy(at);
        bb.addEventListener('collide', e => {          // kick the marble away, along the board
          const o = e.body; if (!o || o.mass === 0) return;
          let dx = o.position.x - at.x, dy = o.position.y - at.y, dz = o.position.z - at.z;
          const n = dx * p.up.x + dy * p.up.y + dz * p.up.z;
          dx -= n * p.up.x; dy -= n * p.up.y; dz -= n * p.up.z;
          const len = Math.hypot(dx, dy, dz) || 1; dx /= len; dy /= len; dz /= len;
          const v = o.velocity, add = p.kick - (v.x * dx + v.y * dy + v.z * dz);
          if (add > 0) { v.x += dx * add + p.up.x * 2; v.y += dy * add + p.up.y * 2; v.z += dz * add + p.up.z * 2; }
          p.hit = performance.now();
        });
        fixed(bb);
      }
    }
    if (body.shapes.length) fixed(body);
  }
  // After every step: pose the moving parts for the next one, and apply the speed pads.
  const spin = new CANNON.Quaternion(), axis = new CANNON.Vec3();
  const drive = () => {
    const t = world.time, dt = world.dt || STEP;
    for (const { m, body, at, q0 } of movers) {
      if (m.type === 'spin') {
        axis.set(m.axis.x, m.axis.y, m.axis.z); spin.setFromAxisAngle(axis, m.speed * t); spin.mult(q0, body.quaternion);
        body.angularVelocity.set(m.axis.x * m.speed, m.axis.y * m.speed, m.axis.z * m.speed);
      } else if (m.type === 'swing') {
        const w = TAU / m.period, a = m.amp * Math.sin(w * t + m.phase), av = m.amp * w * Math.cos(w * t + m.phase);
        axis.set(m.axis.x, m.axis.y, m.axis.z); spin.setFromAxisAngle(axis, a); spin.mult(q0, body.quaternion);
        body.angularVelocity.set(m.axis.x * av, m.axis.y * av, m.axis.z * av);
      } else if (m.type === 'slide') {
        const w = TAU / m.period, o = m.amp * Math.sin(w * t + m.phase), v = m.amp * w * Math.cos(w * t + m.phase);
        body.position.set(at.x + m.dir.x * o, at.y + m.dir.y * o, at.z + m.dir.z * o);
        body.velocity.set(m.dir.x * v, m.dir.y * v, m.dir.z * v);
      } else {
        body.position.set(at.x, at.y + (m.phase + m.speed * t) % m.span, at.z);
        body.velocity.set(0, m.speed, 0);
      }
      body.aabbNeedsUpdate = true;
    }
    if (zones.length) for (const o of world.bodies) {
      if (o.type !== CANNON.Body.DYNAMIC) continue;
      const p = o.position, v = o.velocity;
      for (const z of zones) {
        const dx = p.x - z.pos.x, dy = p.y - z.pos.y, dz = p.z - z.pos.z;
        if (Math.abs(dx * z.dir.x + dy * z.dir.y + dz * z.dir.z) > z.hz || Math.abs(dx * z.up.x + dy * z.up.y + dz * z.up.z) > z.hy ||
            Math.abs(dx * z.right.x + dy * z.right.y + dz * z.right.z) > z.hx) continue;
        const gap = z.vmax - (v.x * z.dir.x + v.y * z.dir.y + v.z * z.dir.z);
        const add = z.accel > 0 ? Math.min(z.accel * dt, gap) : Math.max(z.accel * dt, gap);
        if (z.accel > 0 ? add > 0 : add < 0) { v.x += z.dir.x * add; v.y += z.dir.y * add; v.z += z.dir.z * add; }
      }
    }
  };
  world.addEventListener('postStep', drive); drive();
  return { world, gate };
}
export function marbleBody() {
  const body = new CANNON.Body({ mass: 0.3, linearDamping: 0.1, angularDamping: 0.1, material: MARBLE_MAT });
  body.addShape(new CANNON.Sphere(R));
  body.collisionFilterGroup = 2; body.collisionFilterMask = 7;
  return body;
}
// Put a body in the pen: u across (-1..1), v along (0..1), h above the floor.
export function toPen(body, track, u, v, h) {
  const e = track.pen, x = u * (PEN_W / 2 - 0.6), z = 0.6 + v * (PEN_L - 1.2);
  body.position.set(e.p.x + e.right.x * x + e.fwd.x * z, e.p.y - PEN_SLOPE * z + h, e.p.z + e.right.z * x + e.fwd.z * z);
  body.velocity.set(0, 0, 0); body.angularVelocity.set(0, 0, 0); body.quaternion.set(0, 0, 0, 1);
}
export function inBins(pos, track) {
  const f = track.fin, dx = pos.x - f.p.x, dz = pos.z - f.p.z, z = dx * f.fwd.x + dz * f.fwd.z, x = dx * f.right.x + dz * f.right.z;
  return pos.y < 2.0 && z > 0 && z < FIN_LEN && Math.abs(x) < W / 2 + 0.3;
}
