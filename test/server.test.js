// The server end to end: a real HTTP server on a free port, storing polls in a temporary folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { PUBLIC_DIR } from '../server/config.js';
import { createStore } from '../server/store.js';
import { createApp } from '../server/app.js';

let server, origin, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marblepoll-test-'));
  server = http.createServer(createApp({ store: createStore(dataDir), publicDir: PUBLIC_DIR }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const get = path => fetch(origin + path);
const post = (path, body) => fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('a poll from creation to recorded winner', async () => {
  const made = await (await post('/api/polls', { question: 'Lunch?', options: ['Pizza', 'Sushi'] })).json();
  assert.match(made.id, /^[a-z0-9]{8}$/);
  const at = '/api/polls/' + made.id, key = made.adminKey, voter = 'a'.repeat(32);

  const voted = await (await post(at + '/vote', { voter, choices: [1] })).json();
  assert.deepEqual(voted.myChoices, [1]);
  assert.equal(voted.counts, undefined);

  assert.equal((await post(at + '/close', { key: 'wrong' })).status, 403);
  const closed = await (await post(at + '/close', { key })).json();
  assert.equal(closed.status, 'closed');
  assert.equal(closed.teams[1].marbles, closed.totalMarbles);

  const finished = await (await post(at + '/winner', { key, option: 1 })).json();
  assert.deepEqual(finished.winner, { option: 1, name: 'Sushi' });

  // A second store reading the same folder sees the poll as it was saved.
  assert.equal(createStore(dataDir).load(made.id).status, 'finished');
  assert.equal((await (await get(at)).json()).status, 'finished');
});

test('the API answers errors as JSON', async () => {
  const missing = await get('/api/polls/zzzzzzzz');
  assert.equal(missing.status, 404);
  assert.equal(typeof (await missing.json()).error, 'string');
  assert.equal((await post('/api/polls', { question: 'Q', options: ['one'] })).status, 400);
  assert.equal((await get('/api/polls')).status, 405);
  assert.equal((await post('/api/polls/zzzzzzzz/toString', {})).status, 404);
});

test('pages and static files are served, and nothing outside public/', async () => {
  for (const [path, type] of [['/', 'text/html'], ['/p/abcd2345', 'text/html'], ['/p/abcd2345/admin', 'text/html'], ['/p/abcd2345/race', 'text/html'],
    ['/css/app.css', 'text/css'], ['/js/pages/index.js', 'text/javascript'], ['/js/race/track/assemble.js', 'text/javascript']]) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.ok(res.headers.get('content-type').startsWith(type), path);
  }
  for (const path of ['/index.html', '/package.json', '/server/main.js', '/js/%2e%2e/%2e%2e/package.json', '/js/..%2f..%2fpackage.json', '/js/nope.js'])
    assert.equal((await get(path)).status, 404, path);
  assert.equal(await (await get('/healthz')).text(), 'ok');
});
