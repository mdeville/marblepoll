// Finds a track that works: assembles candidates from a seed and test-runs each one.
import { STEP } from './constants.js';
import { assemble } from './track/assemble.js';
import { buildPhysics, marbleBody, toPen, inBins } from './physics.js';

// Fast-forward eight test marbles with the gate open. Marbles that fall off or get stuck are dropped, as in a
// real round; the track passes if at least three reach the bins.
function testRun(world, track) {
  const test = [];
  for (let i = 0; i < 8; i++) {
    const body = marbleBody(); toPen(body, track, (i - 3.5) / 4, 0.4 + (i % 2) * 0.4, 0.4);
    world.addBody(body); test.push({ body, still: 0, home: 0, out: false });
  }
  let done = 0, lost = 0;
  for (let step = 1; step <= 300 / STEP; step++) {
    world.step(STEP);
    if (step % 15) continue;
    for (const t of test) {
      if (t.out) continue;
      const p = t.body.position;
      if (inBins(p, track)) { if (++t.home > 10) { t.out = true; done++; world.removeBody(t.body); } continue; }
      t.still = t.body.velocity.length() < 0.03 ? t.still + 1 : 0;
      if (p.y < 0.45 || t.still > 40) { t.out = true; lost++; world.removeBody(t.body); }   // fell off, or stuck
    }
    if (done >= 3 && done + lost === test.length) return true;
    if (lost > 5) return false;
  }
  return done >= 3;
}
// The first working track from this seed onwards, as { track, world, gate }, or null after 60 failures.
export function generate(seed) {
  for (let tries = 0; tries < 60; tries++, seed++) {
    const track = assemble(seed);
    if (!track) continue;
    const phys = buildPhysics(track);
    if (testRun(phys.world, track)) return { track, world: phys.world, gate: phys.gate };
  }
  return null;
}
