// Runs the race of every closed poll, one at a time, and keeps the recordings: <dataDir>/races/<id>.race.gz.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { RACE_TIMEOUT, RACE_RETRY } from './config.js';
import { setResult } from './polls.js';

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
  const file = id => path.join(dir, id + '.race.gz');
  const pending = new Set(), failedAt = new Map();
  let last = Promise.resolve();                          // the races run one after the other

  async function race(id) {
    try {
      const { winner, recording } = await run(store.load(id));
      const tmp = file(id) + '.' + process.pid + '.tmp';
      await fs.promises.writeFile(tmp, recording);
      await fs.promises.rename(tmp, file(id));
      const poll = store.load(id);                       // again: it may have left the store's memory meanwhile
      setResult(poll, winner);
      store.save(poll);
      failedAt.delete(id);
    } catch (err) {
      console.error('Race of poll ' + id + ':', err);
      failedAt.set(id, Date.now());
    } finally { pending.delete(id); }
  }

  return {
    // Where the race of this poll stands: null (still voting), 'running', 'ready', 'failed', or 'none' (a poll finished
    // before races were recorded). Asking also starts a race that is due, so one cut short by a restart, or that
    // failed a while ago, runs again.
    state(poll) {
      if (poll.status === 'open') return null;
      if (poll.result) return 'ready';
      if (poll.status === 'finished') return 'none';
      if (pending.has(poll.id)) return 'running';
      if (Date.now() - failedAt.get(poll.id) < RACE_RETRY) return 'failed';
      pending.add(poll.id);
      last = last.then(() => race(poll.id));
      return 'running';
    },
    // The gzipped recording; rejects when there is none.
    read: id => fs.promises.readFile(file(id)),
    // Resolves when every race asked for so far is over.
    idle: () => last
  };
}
