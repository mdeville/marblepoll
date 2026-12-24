// Physics: the only file that knows the engine (Rapier, in WebAssembly). It turns a track into a World of marbles;
// race.js works with nothing but that class, so another engine can be put in by rewriting this file.
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { R, STEP } from '../../public/js/race/constants.js';
import { poseAt } from '../../public/js/race/motion.js';
import { kick, push } from './forces.js';

await RAPIER.init();

const { ColliderDesc, RigidBodyDesc, CoefficientCombineRule: Rule, TriMeshFlags, ActiveEvents } = RAPIER;
// Collision groups: what a collider is (high 16 bits) and what it meets (low 16 bits). Only marbles meet the rest.
const TRACK = 1, MARBLES = 2, MOVERS = 4;
const groups = (is, meets) => (is << 16) | meets;

const boxOf = size => ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2);
// Rapier wants triangles the other way round from BabylonJS. The flag makes a marble roll over the edges inside a smooth
// surface as if they were not there, and ignores a triangle touched from behind.
function meshOf({ verts, idx }) {
  const flipped = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i += 3) { flipped[i] = idx[i]; flipped[i + 1] = idx[i + 2]; flipped[i + 2] = idx[i + 1]; }
  return ColliderDesc.trimesh(new Float32Array(verts), flipped, TriMeshFlags.FIX_INTERNAL_EDGES);
}
// Two marbles touch with friction 0 and bounce 0.6; a marble and anything else with 0.35 and 0.45. Rapier combines the
// two sides' values by the rule that ranks higher, so the track's rules (Max, Min) win over the marbles' (Average).
const hard = (desc, is) => desc.setFriction(0.35).setFrictionCombineRule(Rule.Max).setRestitution(0.45).setRestitutionCombineRule(Rule.Min)
  .setCollisionGroups(groups(is, MARBLES));
const copy = (to, from) => { to.x = from.x; to.y = from.y; to.z = from.z; if ('w' in from) to.w = from.w; };

// A track and the marbles on it. Time starts at 0 and only step() moves it on, so the same calls always give the same race.
export class World {
  // `onBump(n)` is called when a marble hits the track's n-th bumper.
  constructor(track, onBump = () => {}) {
    this.steps = 0;
    this.movers = []; this.zones = []; this.gate = null; this.onBump = onBump;
    this.marbles = new Set();
    this.byCollider = new Map();         // collider handle -> { marble } or { bumper, n }
    this.events = new RAPIER.EventQueue(true);
    const world = this.world = new RAPIER.World({ x: 0, y: -15, z: 0 });
    world.timestep = STEP;
    world.createCollider(hard(ColliderDesc.cuboid(1000, 1, 1000).setTranslation(0, -1, 0), TRACK));      // the ground
    let bumpers = 0;
    for (const m of track.modules) for (const p of m.parts) {
      // Walls and bumpers are slippery. With real friction, which Rapier has and cannon.js had not, a marble that hits
      // one while spinning fast climbs it and flies off the track.
      const add = desc => world.createCollider(hard(desc, TRACK).setFriction(p.g === 'wall' ? 0 : 0.35).setTranslation(p.pos.x, p.pos.y, p.pos.z).setRotation(p.q || { x: 0, y: 0, z: 0, w: 1 }));
      if (p.k === 'box' && p.solid) add(boxOf(p.size));
      else if (p.k === 'ball') add(ColliderDesc.ball(p.r));
      else if (p.k === 'mesh') add(meshOf(p));
      else if (p.k === 'zone') this.zones.push(p);
      else if (p.k === 'gate') { this.gate = add(boxOf(p.size)); this.gate.setEnabled(false); }
      else if (p.k === 'mover') this.addMover(p);
      else if (p.k === 'bumper') {       // the cylinder that is drawn: a ball's round side would lift marbles over the walls
        const { x, y, z } = p.vpos, desc = hard(ColliderDesc.cylinder(0.35, p.r), TRACK).setFriction(0).setTranslation(x, y, z).setRotation(p.q);
        this.byCollider.set(world.createCollider(desc.setActiveEvents(ActiveEvents.COLLISION_EVENTS)).handle, { bumper: p, n: bumpers++ });
      }
    }
    this.poseMovers();
  }
  // Kinematic: it pushes marbles and nothing pushes it. Slippery, like the walls.
  addMover(part) {
    const body = this.world.createRigidBody(RigidBodyDesc.kinematicVelocityBased());
    for (const b of part.boxes) this.world.createCollider(hard((b.cyl ? ColliderDesc.cylinder(b.h / 2, b.d / 2) : boxOf(b.size)).setTranslation(b.off.x, b.off.y, b.off.z).setRotation(b.q), MOVERS).setFriction(0), body);
    this.movers.push({ part, body });
  }

  // Marbles: { p, v, q } are its position, velocity and rotation, to read only. A new one is off the track until placed.
  marble() {
    const body = this.world.createRigidBody(RigidBodyDesc.dynamic().setLinearDamping(0.1).setAngularDamping(0.1).setCanSleep(false).setEnabled(false));
    const collider = this.world.createCollider(ColliderDesc.ball(R).setMass(0.3).setFriction(0).setRestitution(0.6)
      .setCollisionGroups(groups(MARBLES, TRACK | MARBLES | MOVERS)), body);
    const marble = { body, p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } };
    this.byCollider.set(collider.handle, { marble });
    return marble;
  }
  place(marble, pos) { marble.body.setTranslation(pos, true); marble.body.setEnabled(true); copy(marble.p, pos); this.marbles.add(marble); }
  remove(marble) { marble.body.setEnabled(false); this.marbles.delete(marble); }
  closeGate() { this.gate.setEnabled(true); }
  openGate() { this.gate.setEnabled(false); }

  get time() { return this.steps * STEP; }
  step() {
    this.world.step(this.events);
    this.steps++;
    this.poseMovers();
    for (const m of this.marbles) { copy(m.p, m.body.translation()); copy(m.v, m.body.linvel()); copy(m.q, m.body.rotation()); }
    const pushed = new Set();
    this.events.drainCollisionEvents((a, b, started) => {
      const one = this.byCollider.get(a), two = this.byCollider.get(b), hit = one?.bumper ? one : two, by = (hit === one ? two : one)?.marble;
      if (!started || !hit?.bumper || !this.marbles.has(by)) return;
      kick(hit.bumper, by.p, by.v); pushed.add(by);
      this.onBump(hit.n);
    });
    for (const m of this.marbles) for (const z of this.zones) if (push(z, m.p, m.v)) pushed.add(m);
    for (const m of pushed) m.body.setLinvel(m.v, true);
  }
  poseMovers() {
    for (const { part, body } of this.movers) {
      const { pos, q, vel, spin } = poseAt(part, this.time);
      body.setTranslation(pos, true); body.setRotation(q, true); body.setLinvel(vel, true); body.setAngvel(spin, true);
    }
  }
  // WebAssembly memory is not garbage collected.
  free() { this.events.free(); this.world.free(); }
}
