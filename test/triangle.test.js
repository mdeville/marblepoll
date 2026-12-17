// The closest-point routine behind the marble-against-mesh collisions, checked against brute force.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closestOnTriangle } from '../public/js/race/triangle.js';

// Deterministic random numbers, so a failure can be reproduced.
let state = 12345;
const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
const between = (lo, hi) => lo + (hi - lo) * random();

// The closest point found by trying a fine grid of points across the triangle.
function bruteForce(v, p) {
  let best = Infinity, n = 200;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
    const wb = i / n, wc = j / n, wa = 1 - wb - wc;
    const d = Math.hypot(...[0, 1, 2].map(k => v[k] * wa + v[3 + k] * wb + v[6 + k] * wc - p[k]));
    if (d < best) best = d;
  }
  return best;
}

test('above the middle of a triangle, the closest point is straight below and counts as inside', () => {
  const v = [0, 0, 0, 4, 0, 0, 0, 0, 4], out = [0, 0, 0];
  assert.equal(closestOnTriangle(v, 0, 3, 6, 1, 2, 1, out), true);
  assert.deepEqual(out, [1, 0, 1]);
});

test('beyond an edge or a corner, the closest point is on it and does not count as inside', () => {
  const v = [0, 0, 0, 4, 0, 0, 0, 0, 4], out = [0, 0, 0];
  assert.equal(closestOnTriangle(v, 0, 3, 6, 2, 1, -3, out), false);       // off the edge a-b
  assert.deepEqual(out, [2, 0, 0]);
  assert.equal(closestOnTriangle(v, 0, 3, 6, -1, 5, -2, out), false);      // off the corner a
  assert.deepEqual(out, [0, 0, 0]);
  assert.equal(closestOnTriangle(v, 0, 3, 6, 7, 0, -1, out), false);       // off the corner b
  assert.deepEqual(out, [4, 0, 0]);
  assert.equal(closestOnTriangle(v, 0, 3, 6, 3, 2, 3, out), false);        // off the edge b-c
  assert.deepEqual(out, [2, 0, 2]);
});

test('for random triangles and points, the answer matches a brute-force search', () => {
  const out = [0, 0, 0];
  for (let n = 0; n < 300; n++) {
    const v = Array.from({ length: 9 }, () => between(-3, 3)), p = [between(-5, 5), between(-5, 5), between(-5, 5)];
    closestOnTriangle(v, 0, 3, 6, p[0], p[1], p[2], out);
    const found = Math.hypot(out[0] - p[0], out[1] - p[1], out[2] - p[2]);
    assert.ok(Math.abs(found - bruteForce(v, p)) < 0.05, 'triangle ' + v.map(x => x.toFixed(2)) + ' point ' + p.map(x => x.toFixed(2)));
    assert.ok(found <= bruteForce(v, p) + 1e-9);
  }
});
