// Storage: one JSON file per poll in <dataDir>/polls, with every poll read so far kept in memory.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ID_RE = /^[a-z0-9]{8}$/;
const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';      // no look-alikes (i, l, o, 0, 1)

export function createStore(dataDir) {
  const pollDir = path.join(dataDir, 'polls');
  fs.mkdirSync(pollDir, { recursive: true });
  const cache = new Map();
  const pollFile = id => path.join(pollDir, id + '.json');

  return {
    // The poll with this id, or null.
    load(id) {
      if (!ID_RE.test(id)) return null;
      if (cache.has(id)) return cache.get(id);
      let poll;
      try { poll = JSON.parse(fs.readFileSync(pollFile(id), 'utf8')); }
      catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      cache.set(id, poll);
      return poll;
    },
    save(poll) {
      const tmp = pollFile(poll.id) + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(poll));
      fs.renameSync(tmp, pollFile(poll.id));       // atomic: a crash never leaves half a file
      cache.set(poll.id, poll);
    },
    // An id no poll uses yet.
    newId() {
      for (; ;) {
        let id = '';
        for (const b of crypto.randomBytes(8)) id += ID_ALPHABET[b % ID_ALPHABET.length];
        if (!fs.existsSync(pollFile(id))) return id;
      }
    }
  };
}
