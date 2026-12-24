// The server end to end: a real HTTP server on a free port, storing polls in a temporary folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import http from 'node:http';
import net from 'node:net';
import { PUBLIC_DIR, MAX_CREATED, MAX_CLOSED } from '../server/config.js';
import { createStore } from '../server/store.js';
import { createRaces } from '../server/races.js';
import { createApp } from '../server/app.js';

let server, origin, dataDir, races;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marblepoll-test-'));
  const store = createStore(dataDir);
  races = createRaces({ store, dataDir, run: async () => ({ winner: 1, recording: gzipSync('the race') }) });      // the real one: race.test.js
  server = http.createServer(createApp({ store, races, publicDir: PUBLIC_DIR, proxies: 1 }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const get = path => fetch(origin + path);
const post = (path, body) => fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('a poll from creation to winner', async () => {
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

  assert.equal(closed.race, 'running');
  await races.idle();
  assert.equal((await (await get(at)).json()).race, 'ready');
  assert.equal((await get(at + '/race')).status, 403);
  assert.equal(await (await get(at + '/race?key=' + key)).text(), 'the race');

  assert.equal((await post(at + '/reveal', { key: 'wrong' })).status, 403);
  const finished = await (await post(at + '/reveal', { key })).json();
  assert.deepEqual(finished.winner, { option: 1, name: 'Sushi' });

  assert.equal(await (await get(at + '/race')).text(), 'the race');

  // A second store reading the same folder sees the poll as it was saved.
  assert.equal(createStore(dataDir).load(made.id).status, 'finished');
  assert.equal((await (await get(at)).json()).status, 'finished');
});

test('a malformed address is refused, and the server lives on', async () => {
  const answer = await new Promise((resolve, reject) => {
    const socket = net.connect(server.address().port, '127.0.0.1', () => socket.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
    socket.once('data', data => resolve(String(data))); socket.once('error', reject);
  });
  assert.match(answer, /^HTTP\/1.1 400/);
  assert.equal((await get('/healthz')).status, 200);
});

test('one visitor can only create and end so many polls, and others are not affected', async () => {
  const from = (ip, path, body) => fetch(origin + path, { method: 'POST', headers: { 'X-Forwarded-For': ip }, body: JSON.stringify(body) });
  const made = [];
  for (let i = 0; i < MAX_CREATED; i++) made.push(await (await from('192.0.2.1', '/api/polls', { question: 'Q', options: ['A', 'B'] })).json());
  assert.equal((await from('192.0.2.1', '/api/polls', { question: 'Q', options: ['A', 'B'] })).status, 429);
  assert.equal((await from('192.0.2.2', '/api/polls', { question: 'Q', options: ['A', 'B'] })).status, 201);

  const close = (ip, { id, adminKey }) => from(ip, '/api/polls/' + id + '/close', { key: adminKey });
  for (let i = 0; i < MAX_CLOSED; i++) { assert.equal((await close('192.0.2.1', made[i])).status, 200); await races.idle(); }
  assert.equal((await close('192.0.2.1', made[MAX_CLOSED])).status, 429);
  assert.equal((await (await get('/api/polls/' + made[MAX_CLOSED].id)).json()).status, 'open');      // refused means unchanged
  assert.equal((await close('192.0.2.2', made[MAX_CLOSED])).status, 200);
  await races.idle();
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
    ['/css/app.css', 'text/css'], ['/js/pages/index.js', 'text/javascript'], ['/js/race/player.js', 'text/javascript']]) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.ok(res.headers.get('content-type').startsWith(type), path);
  }
  for (const path of ['/index.html', '/package.json', '/server/main.js', '/js/%2e%2e/%2e%2e/package.json', '/js/..%2f..%2fpackage.json', '/js/nope.js'])
    assert.equal((await get(path)).status, 404, path);
  assert.equal(await (await get('/healthz')).text(), 'ok');
});
