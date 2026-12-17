// Marble poll server: static pages plus a small JSON API. No dependencies; one JSON file per poll in DATA_DIR.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const POLL_DIR = path.join(DATA_DIR, 'polls');
const PUBLIC_DIR = path.join(__dirname, 'public');

const MAX_OPTIONS = 8;        // one marble colour per option
const TOTAL_MARBLES = 48;     // shared between the teams in proportion to their votes
const MAX_VOTERS = 5000;
const MAX_BODY = 16 * 1024;

fs.mkdirSync(POLL_DIR, { recursive: true });

/* ---------- storage ---------- */
const cache = new Map();
const ID_RE = /^[a-z0-9]{8}$/;
const pollFile = id => path.join(POLL_DIR, id + '.json');

function loadPoll(id) {
  if (!ID_RE.test(id)) return null;
  if (cache.has(id)) return cache.get(id);
  let poll;
  try { poll = JSON.parse(fs.readFileSync(pollFile(id), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  cache.set(id, poll);
  return poll;
}
function savePoll(poll) {
  const tmp = pollFile(poll.id) + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(poll));
  fs.renameSync(tmp, pollFile(poll.id));       // atomic: a crash never leaves half a file
  cache.set(poll.id, poll);
}
function newId() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  for (; ;) {
    let id = '';
    for (const b of crypto.randomBytes(8)) id += alphabet[b % alphabet.length];
    if (!fs.existsSync(pollFile(id))) return id;
  }
}

/* ---------- domain ---------- */
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = message => new HttpError(400, message);

function cleanText(value, max, what) {
  if (typeof value !== 'string') throw bad(what + ' is required.');
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) throw bad(what + ' is required.');
  if (text.length > max) throw bad(what + ' is limited to ' + max + ' characters.');
  return text;
}

function createPoll(body) {
  const question = cleanText(body.question, 200, 'The question');
  if (!Array.isArray(body.options)) throw bad('Options are required.');
  const options = body.options.map(o => cleanText(o, 60, 'Each option'));
  if (options.length < 2 || options.length > MAX_OPTIONS) throw bad('A poll takes 2 to ' + MAX_OPTIONS + ' options.');
  if (new Set(options.map(o => o.toLowerCase())).size !== options.length) throw bad('Two options have the same name.');
  const poll = {
    id: newId(), adminKey: crypto.randomBytes(18).toString('base64url'), question, options,
    status: 'open', votes: {}, teams: null, seed: null, winner: null, createdAt: new Date().toISOString()
  };
  savePoll(poll);
  return poll;
}

function countVotes(poll) {
  const counts = poll.options.map(() => 0);
  for (const choices of Object.values(poll.votes)) for (const i of choices) counts[i]++;
  return counts;
}

// Share TOTAL_MARBLES between the options in proportion to their votes (largest remainder). An option with at
// least one vote always gets a marble; an option with none gets none. With no vote at all, every option is equal.
function buildTeams(poll) {
  const counts = countVotes(poll);
  const total = counts.reduce((a, b) => a + b, 0);
  const weights = total ? counts : counts.map(() => 1);
  const sum = weights.reduce((a, b) => a + b, 0);
  const quota = weights.map(w => w / sum * TOTAL_MARBLES);
  const marbles = quota.map(Math.floor);
  const byRemainder = quota.map((q, i) => i).sort((a, b) => (quota[b] - marbles[b]) - (quota[a] - marbles[a]));
  for (let k = 0, left = TOTAL_MARBLES - marbles.reduce((a, b) => a + b, 0); k < left; k++) marbles[byRemainder[k]]++;
  for (let i = 0; i < marbles.length; i++) {
    if (weights[i] > 0 && marbles[i] === 0) { marbles[i] = 1; marbles[marbles.indexOf(Math.max(...marbles))]--; }
  }
  return poll.options.map((name, i) => ({ option: i, name, votes: counts[i], marbles: marbles[i] }));
}

function publicView(poll, query) {
  const isAdmin = sameKey(poll, query.get('key'));
  const view = {
    id: poll.id, question: poll.question, options: poll.options, status: poll.status,
    voters: Object.keys(poll.votes).length, isAdmin, totalMarbles: TOTAL_MARBLES
  };
  // Voters do not see the running count while the poll is open, so it cannot steer their vote.
  if (isAdmin || poll.status !== 'open') view.counts = countVotes(poll);
  if (poll.status !== 'open') { view.teams = poll.teams; view.seed = poll.seed; }
  if (poll.status === 'finished') view.winner = poll.winner;
  const voter = query.get('voter');
  if (voter && Object.hasOwn(poll.votes, voter)) view.myChoices = poll.votes[voter];
  return view;
}

function sameKey(poll, key) {
  if (typeof key !== 'string') return false;
  const a = Buffer.from(key), b = Buffer.from(poll.adminKey);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function requireAdmin(poll, body) {
  if (!sameKey(poll, body.key)) throw new HttpError(403, 'This action needs the organiser link.');
}

function vote(poll, body) {
  if (poll.status !== 'open') throw new HttpError(409, 'This poll is closed.');
  if (typeof body.voter !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(body.voter)) throw bad('Missing voter id.');
  if (!Array.isArray(body.choices)) throw bad('Pick at least one option.');
  const choices = [...new Set(body.choices)].sort((a, b) => a - b);
  if (!choices.length) throw bad('Pick at least one option.');
  if (!choices.every(i => Number.isInteger(i) && i >= 0 && i < poll.options.length)) throw bad('Unknown option.');
  if (!Object.hasOwn(poll.votes, body.voter) && Object.keys(poll.votes).length >= MAX_VOTERS) throw new HttpError(409, 'This poll is full.');
  poll.votes[body.voter] = choices;
  savePoll(poll);
}

function closePoll(poll, body) {
  requireAdmin(poll, body);
  if (poll.status !== 'open') throw new HttpError(409, 'This poll is already closed.');
  poll.status = 'closed';
  poll.teams = buildTeams(poll);
  poll.seed = 10000 + crypto.randomInt(90000);
  poll.closedAt = new Date().toISOString();
  savePoll(poll);
}

function recordWinner(poll, body) {
  requireAdmin(poll, body);
  if (poll.status === 'open') throw new HttpError(409, 'Close the poll before the race.');
  if (poll.status === 'finished') return;            // the first result stands
  const team = poll.teams.find(t => t.option === body.option);
  if (!team || team.marbles === 0) throw bad('That option has no marble in the race.');
  poll.status = 'finished';
  poll.winner = { option: team.option, name: team.name };
  poll.finishedAt = new Date().toISOString();
  savePoll(poll);
}

/* ---------- http ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const PAGES = [[/^\/$/, 'index.html'], [/^\/p\/[a-z0-9]{8}$/, 'poll.html'], [/^\/p\/[a-z0-9]{8}\/admin$/, 'admin.html'], [/^\/p\/[a-z0-9]{8}\/race$/, 'race.html']];

function send(res, status, body, type) {
  res.writeHead(status, {
    'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'      // the organiser key sits in a URL
  });
  res.end(type ? body : JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Request too large.')); req.destroy(); } else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
        resolve(body);
      } catch (e) { reject(bad('The request body is not valid JSON.')); }
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').slice(2);                 // after /api
  if (parts[0] !== 'polls') throw new HttpError(404, 'Not found.');
  if (parts.length === 1) {
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
    const poll = createPoll(await readJson(req));
    return send(res, 201, { id: poll.id, adminKey: poll.adminKey });
  }
  const poll = loadPoll(parts[1]);
  if (!poll) throw new HttpError(404, 'This poll does not exist.');
  if (parts.length === 2 && req.method === 'GET') return send(res, 200, publicView(poll, url.searchParams));
  const action = { vote, close: closePoll, winner: recordWinner }[parts.length === 3 ? parts[2] : ''];
  if (!action) throw new HttpError(404, 'Not found.');
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  const body = await readJson(req);
  action(poll, body);
  const query = new URLSearchParams();
  if (typeof body.key === 'string') query.set('key', body.key);
  if (typeof body.voter === 'string') query.set('voter', body.voter);
  send(res, 200, publicView(poll, query));
}

function handleStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
  const page = PAGES.find(([re]) => re.test(url.pathname));
  const name = page ? page[1] : /^\/[a-z0-9-]+\.(css|js|svg)$/.test(url.pathname) ? url.pathname.slice(1) : null;
  if (!name) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
  fs.readFile(path.join(PUBLIC_DIR, name), (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
    send(res, 200, data, TYPES[path.extname(name)]);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') return send(res, 200, 'ok', 'text/plain; charset=utf-8');
  Promise.resolve()
    .then(() => url.pathname.startsWith('/api/') ? handleApi(req, res, url) : handleStatic(req, res, url))
    .catch(err => {
      if (!(err instanceof HttpError)) console.error(err);
      if (!res.headersSent) send(res, err.status || 500, { error: err instanceof HttpError ? err.message : 'Something went wrong on the server.' });
    });
});

server.listen(PORT, () => console.log('Marble poll listening on 0.0.0.0:' + PORT + ', data in ' + DATA_DIR));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)));
