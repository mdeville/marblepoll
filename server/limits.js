// Per-visitor limits. A visitor is an address: nothing else about a request is hard to change.
import net from 'node:net';
import { HttpError } from './errors.js';

const MAX_KNOWN = 50000;                 // visitors remembered at most, so that remembering them cannot fill the memory

// Who sent this request. `proxies` is how many reverse proxies of ours stand in front of the server: each adds the
// address it was called from to the end of X-Forwarded-For, and what comes before that may be made up by the visitor.
export function visitorOf(req, proxies) {
  const chain = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim());
  let ip = proxies > 0 && chain.length >= proxies ? chain[chain.length - proxies] : '';
  if (!net.isIP(ip)) ip = req.socket.remoteAddress || '';
  ip = ip.replace(/^::ffff:(?=\d+\.)/i, '');
  if (!net.isIPv6(ip)) return ip;
  // One connection usually owns a whole /64 of IPv6 addresses: the first four groups.
  const [head, tail] = ip.split('%')[0].toLowerCase().split('::'), left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map(g => parseInt(g, 16).toString(16)).join(':') + '::/64';
}

// Returns a function that counts one action by a visitor, and throws a 429 once they did `max` of them in `period` ms.
export function createLimit(max, period, message) {
  const known = new Map();               // visitor -> { count, until }; the oldest period comes first
  return visitor => {
    const now = Date.now();
    for (const [who, { until }] of known) { if (until > now && known.size <= MAX_KNOWN) break; known.delete(who); }
    const entry = known.get(visitor) || { count: 0, until: now + period };
    if (entry.count >= max) throw new HttpError(429, message);
    entry.count++;
    known.set(visitor, entry);
  };
}
