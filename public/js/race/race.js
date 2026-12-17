// The race: which marbles are on the track, the gate, the checkpoints and who is leading. It steps the physics
// world and moves the marble meshes; what the result means for the poll is the caller's business.
import { W, STEP } from './constants.js';
import { marbleBody, toPen, inBins } from './physics.js';

export class Race {
  // `events.onProgress(round, finished)` runs when either number changes; `events.onFirstHome(team)` whenever a
  // marble reaches the bins.
  constructor(stage, events) {
    this.stage = stage; this.events = events;
    this.marbles = [];
    this.queue = [];                          // marbles waiting to drop into the pen
    this.track = null; this.world = null; this.gateBody = null;
    this.gateClosed = true; this.gateTimer = 0; this.round = 0; this.finished = 0;
    this.spawnClock = 0; this.checkClock = 0;
    this.penned = 0; this.liveCount = 0;      // marbles still in the pen, and on the track in all
    this.leader = null;
    this.manual = null;                       // the marble picked with Previous / Next; the camera follows it over the leader
  }

  addMarble(team) {
    const m = { mesh: this.stage.addMarbleMesh(team.option), body: marbleBody(), live: false, rest: 0, cp: 0, stall: 0, home: false, team };
    this.marbles.push(m); this.queue.push(m);
  }

  // Start over on a new track: `made` is what generate() returned.
  load(made) {
    for (const m of this.marbles) { m.live = false; m.rest = 0; m.cp = 0; m.mesh.setEnabled(false); }
    this.queue = this.marbles.slice(); this.leader = this.manual = null;
    this.track = made.track; this.world = made.world; this.gateBody = made.gate;
    this.stage.showTrack(this.track);
    this.world.addBody(this.gateBody); this.gateClosed = true; this.gateTimer = 0; this.round = 0; this.finished = 0; this.penned = 0; this.liveCount = 0;
    this.events.onProgress(0, 0);
  }

  // Take a marble off the track and send it back to the pen queue.
  retire(m) {
    if (!m.live) return;
    this.world.removeBody(m.body); m.live = false; m.rest = 0; m.mesh.setEnabled(false); this.queue.push(m);
    if (m === this.manual) this.manual = null;
  }

  setGate(closed) {
    if (closed === this.gateClosed) return;
    this.gateClosed = closed; this.gateTimer = 0;
    if (closed) this.world.addBody(this.gateBody);
    else { this.world.removeBody(this.gateBody); this.round++; this.finished = 0; this.events.onProgress(this.round, 0); }
    this.stage.setGateVisible(closed);
  }

  // Progress along the track: checkpoint index first, then closeness to the next checkpoint.
  progress(m) {
    const next = this.track.cps[m.cp + 1], p = m.body.position;
    return m.cp * 1000 - (next ? Math.hypot(p.x - next.p.x, p.y - next.p.y, p.z - next.p.z) : p.y);
  }
  // The marbles on the track, first to last.
  ranking() { return this.marbles.filter(m => m.live).sort((a, b) => this.progress(b) - this.progress(a)); }

  // Pick the marble `by` places behind (or, negative, ahead of) the one being followed; the leader is the default.
  stepFollow(by) {
    const order = this.ranking(), cur = order.indexOf(this.manual || this.leader), i = Math.max(0, Math.min(order.length - 1, (cur < 0 ? 0 : cur) + by));
    this.manual = i === 0 ? null : order[i];
  }

  // Advance the race by dt seconds.
  tick(dt) {
    const { marbles, queue, world, track } = this;
    // Marbles come back into the pen only while the gate is closed.
    if (this.gateClosed && queue.length) {
      this.spawnClock += dt;
      while (this.spawnClock > 0.04 && queue.length) {
        this.spawnClock -= 0.04;
        const m = queue[0];
        toPen(m.body, track, Math.random() * 2 - 1, Math.random(), 1.2 + Math.random() * 1.6);
        const p = m.body.position;
        if (marbles.some(o => o.live && Math.abs(o.body.position.y - p.y) < 0.6 && Math.hypot(o.body.position.x - p.x, o.body.position.z - p.z) < 0.6)) continue;
        queue.shift(); world.addBody(m.body); m.live = true; m.rest = 0; m.cp = 0; m.stall = 0; m.home = false; m.mesh.setEnabled(true);
      }
    }
    // Gate: opens once every marble has settled in the pen, closes once the pen is empty.
    if (this.gateClosed) {
      if (!queue.length && this.liveCount && this.penned === this.liveCount) { this.gateTimer += dt; if (this.gateTimer > 2.5) this.setGate(false); }
      else this.gateTimer = 0;
    } else { this.gateTimer += dt; if (this.gateTimer > 1.5 && this.penned === 0) this.setGate(true); }

    world.step(STEP, dt, 8);
    for (const m of marbles) {
      if (!m.live) continue;
      const p = m.body.position, q = m.body.quaternion;
      m.mesh.position.set(p.x, p.y, p.z); m.mesh.rotationQuaternion.set(q.x, q.y, q.z, q.w);
    }

    // Slower pass: checkpoints, finish, fallen and stuck marbles.
    this.checkClock += dt;
    if (this.checkClock < 0.1) return;
    const cdt = this.checkClock; this.checkClock = 0; this.penned = 0; this.liveCount = 0;
    for (const m of marbles) {
      if (!m.live) continue;
      const p = m.body.position;
      for (let i = track.cps.length - 1; i > m.cp; i--) {      // any later checkpoint counts, so a skipped one is harmless
        const c = track.cps[i], dx = p.x - c.p.x, dz = p.z - c.p.z;
        if (dx * c.fwd.x + dz * c.fwd.z > 0 && Math.abs(p.y - c.p.y) < 1.4 && Math.hypot(dx, dz) < W) {
          m.cp = i; m.stall = 0;
          if (!this.leader || !this.leader.live || i > this.leader.cp) this.leader = m;   // the lead changes hands at checkpoints only
          break;
        }
      }
      if (inBins(p, track)) {
        if (!m.home) { m.home = true; this.events.onFirstHome(m.team); }
        m.rest += cdt;
        if (m.rest > 2.2) { this.finished++; this.events.onProgress(this.round, this.finished); this.retire(m); continue; }
      } else if (p.y < 0.4) { this.retire(m); continue; }                                              // fell off
      else if (m.body.velocity.length() < 0.03 && (m.cp > 0 || !this.gateClosed)) { m.rest += cdt; if (m.rest > 4) { this.retire(m); continue; } }   // stuck
      else m.rest = 0;
      if (m.cp > 0 && !m.home && (m.stall += cdt) > 45) { this.retire(m); continue; }                  // going nowhere: no new checkpoint for 45 s
      this.liveCount++; if (m.cp === 0) this.penned++;
    }
    if (!this.leader || !this.leader.live) this.leader = this.ranking()[0] || null;
  }
}
