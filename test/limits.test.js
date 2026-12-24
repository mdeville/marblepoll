// Who counts as a visitor, and the limits per visitor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLimit, visitorOf } from '../server/limits.js';

const request = (remoteAddress, forwarded) => ({ socket: { remoteAddress }, headers: forwarded ? { 'x-forwarded-for': forwarded } : {} });

test('a visitor is the address the last trusted proxy saw, whatever the visitor claims', () => {
  assert.equal(visitorOf(request('10.0.0.1', '1.1.1.1, 2.2.2.2'), 0), '10.0.0.1');
  assert.equal(visitorOf(request('10.0.0.1', '1.1.1.1, 2.2.2.2'), 1), '2.2.2.2');
  assert.equal(visitorOf(request('10.0.0.1', 'fake, 1.1.1.1, 2.2.2.2'), 2), '1.1.1.1');
  assert.equal(visitorOf(request('::ffff:10.0.0.1'), 1), '10.0.0.1');
  assert.equal(visitorOf(request('10.0.0.1', 'nonsense'), 1), '10.0.0.1');
});

test('the IPv6 addresses of one connection are one visitor', () => {
  const visitor = ip => visitorOf(request(ip), 0);
  assert.equal(visitor('2001:db8:1:2:3:4:5:6'), visitor('2001:0db8:1:2::9'));
  assert.notEqual(visitor('2001:db8:1:2::1'), visitor('2001:db8:1:3::1'));
  assert.equal(visitor('2001:db8::1'), '2001:db8:0:0::/64');
});

test('a limit counts each visitor apart, and starts again after its period', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const count = createLimit(2, 500, 'Too many.');
  count('a'); count('a'); count('b');
  assert.throws(() => count('a'), { status: 429, message: 'Too many.' });
  count('b');
  t.mock.timers.tick(501);
  count('a');
});
