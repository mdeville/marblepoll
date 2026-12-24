// Plays a recorded race: keeps the time, and works out from the recording where the marbles are, who leads and who is
// home. It draws nothing.
export class Player {
  // `events.onFirstHome(option)` runs when the winning marble arrives.
  constructor(recording, events) {
    this.recording = recording; this.events = events;
    this.marbles = recording.marbles.map((option, n) => ({ n, option, p: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } }));
    // Everything that happens, in order, as [time, what to do].
    const does = (list, what) => list.map(([t, ...rest]) => [t, () => what(...rest)]);
    this.script = [
      ...does(recording.enters, n => { this.marbles[n].live = true; this.waiting--; }),
      ...does(recording.checkpoints, (n, cp) => this.reach(this.marbles[n], cp)),
      ...does(recording.homes, n => { if (!this.finished++) this.events.onFirstHome(this.marbles[n].option); }),
      ...does(recording.outs, n => this.leave(this.marbles[n])),
      ...does(recording.bumps, n => { this.bumps[n] = this.time; })
    ].sort((a, b) => a[0] - b[0]);
    this.restart();
  }
  restart() {
    this.time = 0; this.next = 0;
    this.finished = 0; this.waiting = this.marbles.length;
    this.leader = null;
    this.manual = null;                  // the marble picked with Previous / Next; the camera follows it over the leader
    this.bumps = [];                     // when each bumper was last hit
    for (const m of this.marbles) { m.live = false; m.cp = 0; }
    this.advance(0);
  }

  get gateOpen() { return this.time >= this.recording.gateOpen; }
  get over() { return this.time >= this.recording.duration; }

  advance(dt) {
    this.time = Math.min(this.time + dt, this.recording.duration);
    for (; this.next < this.script.length && this.script[this.next][0] <= this.time; this.next++) this.script[this.next][1]();
    for (const m of this.marbles) if (m.live) this.recording.sample(m.n, this.time, m);
  }
  reach(m, cp) {
    m.cp = cp;
    if (!this.leader || !this.leader.live || cp > this.leader.cp) this.leader = m;      // the lead changes hands at checkpoints only
  }
  leave(m) {
    m.live = false;
    if (m === this.manual) this.manual = null;
    if (m === this.leader) this.leader = this.ranking()[0] || m;       // the last one keeps the camera where the race ended
  }

  // Progress along the track: checkpoint index first, then closeness to the next checkpoint.
  progress(m) {
    const next = this.recording.track.cps[m.cp + 1];
    return m.cp * 1000 - (next ? Math.hypot(m.p.x - next.x, m.p.y - next.y, m.p.z - next.z) : m.p.y);
  }
  // The marbles on the track, first to last.
  ranking() { return this.marbles.filter(m => m.live).sort((a, b) => this.progress(b) - this.progress(a)); }

  // Pick the marble `by` places behind (or, negative, ahead of) the one being followed; the leader is the default.
  stepFollow(by) {
    const order = this.ranking(), cur = order.indexOf(this.manual || this.leader), i = Math.max(0, Math.min(order.length - 1, Math.max(cur, 0) + by));
    this.manual = i <= 0 ? null : order[i];
  }
}
