// The race: finds a track that works for a seed, runs the marbles down it, and records what happened. Everything counts
// in physics steps and every random number comes from the seed, so a seed and a line-up always give the same race.
import { W, STEP, FPS, PEN_W, PEN_L, PEN_SLOPE, FIN_LEN } from '../../public/js/race/constants.js';
import { assemble } from './track/assemble.js';
import { LABEL } from './track/modules.js';
import { makeRng } from './track/rng.js';
import { World } from './physics.js';
import { Recorder } from './recorder.js';

const steps = seconds => Math.round(seconds / STEP);
const CHECK = steps(0.1);                // the slower checks run this often
const RECORD = steps(1 / FPS);
const MAX_TRIES = 60, MAX_RACE = steps(300);

// A point of the pen: u across (-1..1), v along (0..1), h above the floor.
function penPoint({ pen: e }, u, v, h) {
  const x = u * (PEN_W / 2 - 0.6), z = 0.6 + v * (PEN_L - 1.2);
  return { x: e.p.x + e.right.x * x + e.fwd.x * z, y: e.p.y - PEN_SLOPE * z + h, z: e.p.z + e.right.z * x + e.fwd.z * z };
}
function inBins(p, { fin: f }) {
  const dx = p.x - f.p.x, dz = p.z - f.p.z, z = dx * f.fwd.x + dz * f.fwd.z, x = dx * f.right.x + dz * f.right.z;
  return p.y < 2.0 && z > 0 && z < FIN_LEN && Math.abs(x) < W / 2 + 0.3;
}
const speed = m => Math.hypot(m.v.x, m.v.y, m.v.z);

// A quick check before the real race: eight marbles, gate open. The track passes if at least three reach the bins.
function testRun(track) {
  const world = new World(track), test = [];
  for (let i = 0; i < 8; i++) {
    const m = world.marble();
    world.place(m, penPoint(track, (i - 3.5) / 4, 0.4 + (i % 2) * 0.4, 0.4));
    test.push({ m, still: 0, out: false });
  }
  let done = 0, lost = 0;
  for (let step = 1; step <= MAX_RACE && done < 3 && lost < 6; step++) {
    world.step();
    if (step % CHECK) continue;
    for (const t of test) {
      if (t.out) continue;
      t.still = speed(t.m) < 0.03 ? t.still + 1 : 0;
      const home = inBins(t.m.p, track);
      if (!home && t.m.p.y >= 0.4 && t.still <= 40) continue;
      t.out = true; world.remove(t.m);
      if (home) done++; else lost++;
    }
  }
  world.free();
  return done >= 3;
}

// Runs one marble per entry of `lineup` (the option it races for) and returns { winner, home, lost, recorder }:
// the option of the first marble home (null if none got there) and how many marbles arrived and did not.
function run(track, lineup, rng) {
  const recorder = new Recorder(track, lineup), world = new World(track, n => recorder.bump(world.time, n));
  const marbles = lineup.map((option, n) => Object.assign(world.marble(), { n, option, live: false, home: false, cp: 0, still: 0, progressAt: 0 }));
  const waiting = marbles.slice(), lost = {};
  let live = 0, home = 0, winner = null, gateAt = Infinity;
  const retire = (m, why) => {
    world.remove(m); m.live = false; live--;
    if (why) { const where = track.modules[m.cp].type + ' ' + why; lost[where] = (lost[where] || 0) + 1; }
    recorder.out(world.time, m.n);
  };

  world.closeGate();
  recorder.frame(marbles);
  for (let step = 1; step <= MAX_RACE && (waiting.length || live); step++) {
    // Marbles drop into the pen one by one, wherever there is room; the gate opens once they have settled.
    if (waiting.length && step % steps(0.04) === 0) {
      const p = penPoint(track, rng.range(-1, 1), rng(), rng.range(1.2, 2.8));
      if (!marbles.some(o => o.live && Math.abs(o.p.y - p.y) < 0.6 && Math.hypot(o.p.x - p.x, o.p.z - p.z) < 0.6)) {
        const m = waiting.shift();
        world.place(m, p); m.live = true; live++;
        recorder.enter(world.time, m.n, p);
        if (!waiting.length) gateAt = step + steps(2.5);
      }
    }
    if (step === gateAt) { world.openGate(); recorder.gateOpen = world.time; }

    world.step();

    for (const m of marbles) if (m.live && !m.home && inBins(m.p, track)) {
      m.home = true; m.progressAt = step; home++;
      if (winner === null) winner = m.option;
      recorder.home(world.time, m.n);
    }
    if (step % CHECK === 0) for (const m of marbles) if (m.live) {
      if (m.home) { if (step - m.progressAt > steps(2.2)) retire(m); continue; }
      const cp = checkpoint(track, m);
      if (cp > m.cp) { m.cp = cp; m.progressAt = step; recorder.checkpoint(world.time, m.n, cp); }
      if (step < gateAt) continue;
      m.still = speed(m) < 0.03 ? m.still + 1 : 0;
      if (m.p.y < 0.4) retire(m, 'fell');
      else if (m.still > 40) retire(m, 'stuck');
      else if (step - Math.max(m.progressAt, gateAt) > steps(45)) retire(m, 'stalled');      // no new checkpoint for 45 s
    }
    if (step % RECORD === 0) recorder.frame(marbles);
  }
  world.free();
  return { winner, home, lost, recorder };
}

// The furthest checkpoint the marble has reached. Any later one counts, so a skipped one is harmless.
function checkpoint(track, m) {
  for (let i = track.cps.length - 1; i > m.cp; i--) {
    const c = track.cps[i], dx = m.p.x - c.p.x, dz = m.p.z - c.p.z;
    if (dx * c.fwd.x + dz * c.fwd.z > 0 && Math.abs(m.p.y - c.p.y) < 1.4 && Math.hypot(dx, dz) < W) return i;
  }
  return m.cp;
}

// The race for this seed: { winner (an option), home, lost, seed (of the track used), recording (bytes) }. Tries the
// next seed when a track cannot be built, fails its test run, or brings fewer than a third of the marbles home.
export function runRace(seed, lineup) {
  for (let tries = 0; tries < MAX_TRIES; tries++, seed++) {
    const track = assemble(seed);
    if (!track || !testRun(track)) continue;
    const { winner, home, lost, recorder } = run(track, lineup, makeRng(seed ^ 0x5bd1e995));
    if (winner === null || home < lineup.length / 3) continue;
    return { winner, home, lost, seed, recording: recorder.encode(track.feats.map(f => LABEL[f])) };
  }
  throw new Error('No working track found from seed ' + seed);
}

// One marble per entry, dealt team by team in turn so no team owns the front of the pen queue.
export function lineUp(teams) {
  const lineup = [];
  for (let i = 0; i < Math.max(...teams.map(t => t.marbles)); i++) for (const t of teams) if (i < t.marbles) lineup.push(t.option);
  return lineup;
}
