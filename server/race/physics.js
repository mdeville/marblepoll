// Physics: the only file that knows the engine (cannon.js). It turns a track into a World of marbles; race.js works
// with nothing but that class, so another engine can be put in by rewriting this file.
import CANNON from 'cannon';
import { R, STEP } from '../../public/js/race/constants.js';
import { poseAt } from '../../public/js/race/motion.js';
import { kick, push } from './forces.js';
import { closestOnTriangle } from './triangle.js';

const MARBLE_MAT = new CANNON.Material('marble');

/* ---------- marbles against triangle meshes ----------
   cannon.js has a mesh shape (Trimesh), but it cannot be used here:
     - its sphere test reports a contact for every edge and corner of every triangle near the marble, including
       the ones inside a smooth surface. Those contacts push at an angle: a marble that hits a wall hard is kicked
       along it, off the floor;
     - constructing even one Trimesh makes every later physics step about three times slower in V8, on tracks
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

const vec = v => new CANNON.Vec3(v.x, v.y, v.z), quat = q => new CANNON.Quaternion(q.x, q.y, q.z, q.w);
const boxOf = size => new CANNON.Box(new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2));
// Collision groups. Only marbles collide with the rest.
const TRACK = 1, MARBLES = 2, MOVERS = 4;

// A track and the marbles on it. Time starts at 0 and only step() moves it on, so the same calls always give the same race.
export class World {
  // `onBump(n)` is called when a marble hits the track's n-th bumper.
  constructor(track, onBump = () => {}) {
    this.steps = 0;
    this.movers = []; this.zones = []; this.gate = null; this.onBump = onBump;
    this.marbles = new Set();
    const world = this.world = new CANNON.World();
    world.gravity.set(0, -15, 0);
    world.solver.iterations = 10;
    world.defaultContactMaterial.friction = 0.35;
    world.defaultContactMaterial.restitution = 0.45;
    world.addContactMaterial(new CANNON.ContactMaterial(MARBLE_MAT, MARBLE_MAT, { friction: 0, restitution: 0.6 }));
    const ground = new CANNON.Body({ mass: 0 });
    ground.addShape(new CANNON.Plane());
    ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
    this.addFixed(ground);
    let bumpers = 0;
    for (const m of track.modules) {
      const body = new CANNON.Body({ mass: 0 });         // one static body per module
      for (const p of m.parts) {
        if (p.k === 'box' && p.solid) body.addShape(boxOf(p.size), vec(p.pos), quat(p.q));
        else if (p.k === 'ball') body.addShape(new CANNON.Sphere(p.r), vec(p.pos));
        else if (p.k === 'mesh') body.addShape(new MeshShape(p.verts, p.solid || p.idx), vec(p.pos));
        else if (p.k === 'zone') this.zones.push(p);
        else if (p.k === 'gate') {
          this.gate = new CANNON.Body({ mass: 0, position: vec(p.pos), quaternion: quat(p.q) });
          this.gate.addShape(boxOf(p.size));
        } else if (p.k === 'mover') this.addMover(p);
        else if (p.k === 'bumper') this.addBumper(p, bumpers++);
      }
      if (body.shapes.length) this.addFixed(body);
    }
    this.poseMovers();
  }
  addFixed(body) { body.collisionFilterGroup = TRACK; body.collisionFilterMask = MARBLES; this.world.addBody(body); }
  // Kinematic: it pushes marbles and nothing pushes it.
  addMover(part) {
    const body = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC });
    for (const b of part.boxes) body.addShape(b.cyl ? new CANNON.Sphere(b.d / 2) : boxOf(b.size), vec(b.off), quat(b.q));      // marbles only meet a hub at mid height, where a ball is as wide
    body.collisionFilterGroup = MOVERS; body.collisionFilterMask = MARBLES;
    this.world.addBody(body); this.movers.push({ part, body });
  }
  addBumper(part, n) {
    const body = new CANNON.Body({ mass: 0, position: vec(part.pos) });
    body.addShape(new CANNON.Sphere(part.r));
    body.addEventListener('collide', e => {
      if (!e.body || e.body.mass === 0) return;
      kick(part, e.body.position, e.body.velocity);
      this.onBump(n);
    });
    this.addFixed(body);
  }

  // Marbles: { p, v, q } are its position, velocity and rotation, to read only. A new one is off the track until placed.
  marble() {
    const body = new CANNON.Body({ mass: 0.3, linearDamping: 0.1, angularDamping: 0.1, material: MARBLE_MAT });
    body.addShape(new CANNON.Sphere(R));
    body.collisionFilterGroup = MARBLES; body.collisionFilterMask = TRACK | MARBLES | MOVERS;
    return { body, p: body.position, v: body.velocity, q: body.quaternion };
  }
  place(marble, pos) { marble.body.position.set(pos.x, pos.y, pos.z); this.world.addBody(marble.body); this.marbles.add(marble); }
  remove(marble) { this.world.removeBody(marble.body); this.marbles.delete(marble); }
  closeGate() { this.addFixed(this.gate); }
  openGate() { this.world.removeBody(this.gate); }

  get time() { return this.steps * STEP; }
  step() {
    this.world.step(STEP);
    this.steps++;
    this.poseMovers();
    for (const m of this.marbles) for (const z of this.zones) push(z, m.p, m.v);
  }
  poseMovers() {
    for (const { part, body } of this.movers) {
      const { pos, q, vel, spin } = poseAt(part, this.time);
      body.position.set(pos.x, pos.y, pos.z); body.quaternion.set(q.x, q.y, q.z, q.w);
      body.velocity.set(vel.x, vel.y, vel.z); body.angularVelocity.set(spin.x, spin.y, spin.z);
      body.aabbNeedsUpdate = true;
    }
  }
}
