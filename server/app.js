// HTTP: the JSON API under /api/polls, the pages, and the static files in public/.
import fs from 'node:fs';
import path from 'node:path';
import { HttpError, bad } from './errors.js';
import { MAX_BODY, TRUST_PROXY, LIMIT_PERIOD, MAX_CREATED, MAX_CLOSED } from './config.js';
import { createLimit, visitorOf } from './limits.js';
import { createPoll, publicView, vote, closePoll, reveal, requireRace } from './polls.js';

const TEXT = 'text/plain; charset=utf-8';
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const PAGES = [[/^\/$/, 'index.html'], [/^\/p\/[a-z0-9]{8}$/, 'poll.html'], [/^\/p\/[a-z0-9]{8}\/admin$/, 'admin.html'], [/^\/p\/[a-z0-9]{8}\/race$/, 'race.html']];
// Static files: lower-case names in any depth of folders. No dot can appear in a folder name, so no path leaves public/.
const ASSET_RE = /^\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.(?:css|js|svg)$/;
// POST /api/polls/<id>/<action>
const ACTIONS = { vote, close: closePoll, reveal };

function send(res, status, body, type, headers) {
  res.writeHead(status, {
    'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',     // the organiser key sits in a URL
    ...headers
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

// The request handler for http.createServer. `store` comes from createStore and `races` from createRaces; `publicDir` holds the pages.
export function createApp({ store, races, publicDir, proxies = TRUST_PROXY }) {
  const countCreated = createLimit(MAX_CREATED, LIMIT_PERIOD, 'You have created many polls in a short time. Please try again in an hour.');
  const countClosed = createLimit(MAX_CLOSED, LIMIT_PERIOD, 'You have ended many polls in a short time. Please try again in an hour.');
  const view = (poll, viewer) => ({ ...publicView(poll, viewer), race: races.state(poll) });

  async function handleApi(req, res, url) {
    const parts = url.pathname.split('/').slice(2);                 // after /api
    if (parts[0] !== 'polls') throw new HttpError(404, 'Not found.');
    if (parts.length === 1) {
      if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
      const poll = createPoll(store.newId(), await readJson(req));
      countCreated(visitorOf(req, proxies));
      store.save(poll);
      return send(res, 201, { id: poll.id, adminKey: poll.adminKey });
    }
    const load = () => { const poll = store.load(parts[1]); if (!poll) throw new HttpError(404, 'This poll does not exist.'); return poll; };
    let poll = load();
    if (parts.length === 2 && req.method === 'GET')
      return send(res, 200, view(poll, { key: url.searchParams.get('key'), voter: url.searchParams.get('voter') }));
    if (parts.length === 3 && parts[2] === 'race' && req.method === 'GET') {
      requireRace(poll, { key: url.searchParams.get('key') });
      return send(res, 200, await races.read(poll.id), 'application/octet-stream', { 'Content-Encoding': 'gzip' });
    }
    const action = parts.length === 3 && Object.hasOwn(ACTIONS, parts[2]) ? ACTIONS[parts[2]] : null;
    if (!action) throw new HttpError(404, 'Not found.');
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
    const body = await readJson(req);
    poll = structuredClone(load());         // read again after the wait, and changed only if saving works
    action(poll, body);
    if (action === closePoll) {              // checked last, so a request refused for another reason does not count
      if (races.full) throw new HttpError(503, 'Many races are waiting to be run. Please try again in a minute.');
      countClosed(visitorOf(req, proxies));
    }
    store.save(poll);
    send(res, 200, view(poll, body));
  }

  function handleStatic(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
    const page = PAGES.find(([re]) => re.test(url.pathname));
    const name = page ? page[1] : ASSET_RE.test(url.pathname) ? url.pathname.slice(1) : null;
    if (!name) return send(res, 404, 'Not found', TEXT);
    fs.readFile(path.join(publicDir, name), (err, data) => {
      if (err) return send(res, 404, 'Not found', TEXT);
      send(res, 200, data, TYPES[path.extname(name)]);
    });
  }

  return (req, res) => {
    const url = URL.parse(req.url, 'http://localhost');
    if (!url) return send(res, 400, 'Bad request', TEXT);      // such as "GET //"
    if (url.pathname === '/healthz') return send(res, 200, 'ok', TEXT);
    Promise.resolve()
      .then(() => url.pathname.startsWith('/api/') ? handleApi(req, res, url) : handleStatic(req, res, url))
      .catch(err => {
        if (!(err instanceof HttpError)) console.error(err);
        if (!res.headersSent) send(res, err.status || 500, { error: err instanceof HttpError ? err.message : 'Something went wrong on the server.' });
      });
  };
}
