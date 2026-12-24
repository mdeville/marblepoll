// The race itself: the track generator, the simulation and the recording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { assemble } from '../server/race/track/assemble.js';
import { runRace, lineUp } from '../server/race/race.js';
import { createRaces } from '../server/races.js';
import { createStore } from '../server/store.js';
import { RACE_KEEP, MAX_QUEUE } from '../server/config.js';
import { createPoll, closePoll } from '../server/polls.js';
import { readRecording } from '../public/js/race/recording.js';
import { Player } from '../public/js/race/player.js';

const bufferOf = bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

test('two hundred seeds in a row each give a sound track', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const track = assemble(seed);
    assert.ok(track, 'seed ' + seed);
    for (const m of track.modules) for (const p of m.parts) {
      const numbers = [p.pos.x, p.pos.y, p.pos.z, ...(p.verts || []), ...(p.q ? [p.q.x, p.q.y, p.q.z, p.q.w] : [])];
      assert.ok(numbers.every(Number.isFinite), 'seed ' + seed + ', ' + m.type);
      if (p.verts) assert.ok(p.idx.every(i => i >= 0 && i < p.verts.length / 3), 'seed ' + seed + ', ' + m.type);
    }
  }
});

test('curved parts are not inside out', () => {
  for (let seed = 1; seed <= 20; seed++) for (const m of assemble(seed).modules) for (const p of m.parts) if (p.verts) {
    const at = i => p.verts.slice(3 * i, 3 * i + 3);
    let volume = 0;                      // what BabylonJS shows from outside counts as negative here
    for (let t = 0; t < p.idx.length; t += 3) {
      const [a, b, c] = [at(p.idx[t]), at(p.idx[t + 1]), at(p.idx[t + 2])];
      volume += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
    assert.ok(volume < 0, 'seed ' + seed + ', ' + m.type);
  }
});

test('the marbles line up team by team in turn', () => {
  assert.deepEqual(lineUp([{ option: 0, marbles: 3 }, { option: 1, marbles: 0 }, { option: 2, marbles: 1 }]), [0, 2, 0, 0]);
});

test('a seed always gives the same race, and playing the recording shows the same winner', () => {
  const lineup = [0, 1, 2, 0, 1, 2, 0, 1], first = runRace(12345, lineup), again = runRace(12345, lineup);
  assert.ok(Buffer.from(first.recording).equals(Buffer.from(again.recording)));
  assert.ok(lineup.includes(first.winner));

  const recording = readRecording(bufferOf(first.recording)), winners = [];
  const player = new Player(recording, { onFirstHome: option => winners.push(option) });
  assert.deepEqual(recording.marbles, lineup);
  for (const [t, n] of recording.enters) for (const after of [0, 0.01, 0.02, 0.03]) {      // no marble flies in from elsewhere
    const { p } = recording.sample(n, t + after, { p: {}, q: {} });
    assert.ok(Math.abs(p.y - recording.track.pen.y) < 4, 'marble ' + n + ' at ' + p.y);
  }
  let last = null;
  while (!player.over) {
    player.advance(1 / 60);
    for (const m of player.marbles) if (m.live) {
      assert.ok([m.p.x, m.p.y, m.p.z].every(Number.isFinite) && m.p.y > -1);
      assert.ok(Math.abs(Math.hypot(m.q.x, m.q.y, m.q.z, m.q.w) - 1) < 1e-6);
    }
    last = player.leader;
  }
  assert.deepEqual(winners, [first.winner]);
  assert.equal(player.finished, first.home);
  assert.ok(last);
  player.restart();
  assert.equal(player.finished, 0);
});

test('bumpers kick the marbles of a real race', () => {
  let seed = 1;
  while (!assemble(seed)?.feats.includes('bumpers')) seed++;
  const recording = readRecording(bufferOf(runRace(seed, Array(30).fill(0)).recording)), at = { p: {}, q: {} };
  assert.ok(recording.recipe.includes('bumper field'));
  assert.ok(recording.bumps.length > 10, recording.bumps.length + ' hits');
  // Right after a hit, some marble next to that bumper is moving away at about the bumper's 15 units a second.
  const bumpers = recording.track.parts.filter(p => p.k === 'bumper');
  const kicked = recording.bumps.filter(([t, n]) => recording.marbles.some((_, m) => {
    const b = bumpers[n].pos, frame = 1 / recording.fps, from = { ...recording.sample(m, t + frame, at).p }, to = recording.sample(m, t + 2 * frame, at).p;
    return Math.hypot(from.x - b.x, from.y - b.y, from.z - b.z) < 2.2 && Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / frame > 9;
  }));
  assert.ok(kicked.length > recording.bumps.length / 2, kicked.length + ' of ' + recording.bumps.length);
});

test('closing a poll runs its race in a worker; a failed one is reported', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marblepoll-race-'));
  try {
    const store = createStore(dataDir), closed = id => {
      const poll = createPoll(id, { question: 'Q', options: ['A', 'B'] });
      closePoll(poll, { key: poll.adminKey });
      poll.teams.forEach(t => { t.marbles = 4; });       // a small race: this is about the plumbing
      store.save(poll);
      return poll;
    };
    const poll = closed('abcd2345'), races = createRaces({ store, dataDir });
    assert.equal(races.state(poll), 'running');
    await races.idle();
    const { result } = store.load(poll.id);
    assert.equal(races.state(store.load(poll.id)), 'ready');
    const recording = readRecording(bufferOf(gunzipSync(await races.read(poll.id))));
    assert.equal(recording.marbles[recording.homes[0][1]], result.option);

    const broken = createRaces({ store, dataDir, run: async () => { throw new Error('expected by this test'); } }), other = closed('bcde2345');
    const { seed } = other;
    broken.state(other);
    await broken.idle();
    assert.equal(broken.state(store.load(other.id)), 'failed');
    assert.notEqual(store.load(other.id).seed, seed);    // the same seed would fail again

    // A recording goes after 90 days. The poll is then as one without a recording, if its winner is known by all.
    await races.sweep(Date.now() + RACE_KEEP - 60000);
    assert.equal(races.state(store.load(poll.id)), 'ready');
    await races.sweep(Date.now() + RACE_KEEP + 60000);
    assert.equal(races.state({ ...store.load(poll.id), status: 'finished' }), 'none');
    await assert.rejects(races.read(poll.id), { status: 404 });
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('only so many races wait at a time', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marblepoll-queue-'));
  try {
    const store = createStore(dataDir), ids = Array.from({ length: MAX_QUEUE + 1 }, (_, i) => 'abcdef' + 'abcdefghjkmnpqrstuvwxyz'[i] + '2');
    const polls = ids.map(id => { const poll = createPoll(id, { question: 'Q', options: ['A', 'B'] }); closePoll(poll, { key: poll.adminKey }); store.save(poll); return poll; });
    let ran = 0;
    const races = createRaces({ store, dataDir, run: async () => { ran++; return { winner: 0, recording: Buffer.from('x') }; } });
    for (const poll of polls) assert.equal(races.state(poll), 'running');
    assert.ok(races.full);
    await races.idle();
    assert.equal(ran, MAX_QUEUE);
    assert.ok(!races.full);
    races.state(store.load(ids.at(-1)));                 // asked again, now that there is room
    await races.idle();
    assert.equal(races.state(store.load(ids.at(-1))), 'ready');
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});
