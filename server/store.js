// Storage: one JSON file per poll in <dataDir>/polls, with the most recently used ones kept in memory.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MAX_CACHED } from './config.js';

const ID_RE = /^[a-z0-9]{8}$/;
const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';      // no look-alikes (i, l, o, 0, 1)

export function createStore(dataDir) {
  const pollDir = path.join(dataDir, 'polls');
  fs.mkdirSync(pollDir, { recursive: true });
  const cache = new Map();
  const keep = poll => {                 // a Map lists its oldest entry first
    cache.delete(poll.id); cache.set(poll.id, poll);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
    return poll;
  };
  const pollFile = id => path.join(pollDir, id + '.json');

  return {
    // The poll with this id, or null.
    load(id) {
      if (!ID_RE.test(id)) return null;
      if (cache.has(id)) return keep(cache.get(id));
      let poll;
      try { poll = JSON.parse(fs.readFileSync(pollFile(id), 'utf8')); }
      catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      return keep(poll);
    },
    save(poll) {
      const tmp = pollFile(poll.id) + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(poll));
      fs.renameSync(tmp, pollFile(poll.id));       // atomic: a crash never leaves half a file
      keep(poll);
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
