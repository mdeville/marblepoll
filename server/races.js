// Runs the race of every closed poll, one at a time, and keeps the recordings for a while: <dataDir>/races/<id>.race.gz.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { RACE_TIMEOUT, RACE_RETRY, RACE_KEEP, MAX_QUEUE } from './config.js';
import { HttpError } from './errors.js';
import { setResult, newSeed } from './polls.js';

// Resolves to { winner, recording }: see race/worker.js.
function runInWorker({ seed, teams }) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./race/worker.js', import.meta.url), { workerData: { seed, teams } });
    const timer = setTimeout(() => { reject(new Error('The race took too long.')); worker.terminate(); }, RACE_TIMEOUT);
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => { clearTimeout(timer); reject(new Error('The race stopped without a result.')); });   // no effect after a message
  });
}

export function createRaces({ store, dataDir, run = runInWorker }) {
  const dir = path.join(dataDir, 'races');
  fs.mkdirSync(dir, { recursive: true });
  const SUFFIX = '.race.gz', file = id => path.join(dir, id + SUFFIX);
  const recorded = new Set(fs.readdirSync(dir).filter(f => f.endsWith(SUFFIX)).map(f => f.slice(0, -SUFFIX.length)));
  const pending = new Set(), failedAt = new Map();
  let last = Promise.resolve();                          // the races run one after the other

  async function race(id) {
    try {
      const { winner, recording } = await run(store.load(id));
      const tmp = file(id) + '.' + process.pid + '.tmp';
      await fs.promises.writeFile(tmp, recording);
      await fs.promises.rename(tmp, file(id));
      recorded.add(id);
      const poll = store.load(id);                       // again: it may have left the store's memory meanwhile
      setResult(poll, winner);
      store.save(poll);
      failedAt.delete(id);
    } catch (err) {
      console.error('Race of poll ' + id + ':', err);
      failedAt.set(id, Date.now());
      reseed(id);
    } finally { pending.delete(id); }
  }

  // The same seed would fail the same way, so the next attempt gets another.
  function reseed(id) {
    try {
      const poll = store.load(id);
      poll.seed = newSeed();
      store.save(poll);
    } catch (err) { console.error('Poll ' + id + ' keeps its seed:', err); }
  }

  // Deletes the recordings older than RACE_KEEP. The polls keep their winner.
  async function sweep(now = Date.now()) {
    for (const id of [...recorded]) {
      try {
        if (now - (await fs.promises.stat(file(id))).mtimeMs < RACE_KEEP) continue;
        await fs.promises.unlink(file(id));
        recorded.delete(id);
      } catch (err) { if (err.code === 'ENOENT') recorded.delete(id); else console.error('Recording ' + id + ':', err); }
    }
  }
  sweep();
  setInterval(() => sweep(), 24 * 60 * 60 * 1000).unref();

  return {
    // Where the race of this poll stands: null (still voting), 'running', 'ready', 'failed', or 'none' (a
    // finished poll whose recording is gone, or from before races were recorded). Asking also starts a race that is due, so one cut short by a restart, or that
    // failed a while ago, runs again.
    state(poll) {
      if (poll.status === 'open') return null;
      if (poll.result && recorded.has(poll.id)) return 'ready';
      if (poll.status === 'finished') return 'none';
      if (pending.has(poll.id)) return 'running';
      if (Date.now() - failedAt.get(poll.id) < RACE_RETRY) return 'failed';
      if (pending.size >= MAX_QUEUE) return 'running';   // not queued yet: whoever is waiting for it will ask again
      pending.add(poll.id);
      last = last.then(() => race(poll.id));
      return 'running';
    },
    // True when no more polls should be closed for now.
    get full() { return pending.size >= MAX_QUEUE; },
    // The gzipped recording.
    async read(id) {
      if (!recorded.has(id)) throw new HttpError(404, 'There is no recording of this race.');
      return fs.promises.readFile(file(id));
    },
    sweep,
    // Resolves when every race asked for so far is over.
    idle: () => last
  };
}
