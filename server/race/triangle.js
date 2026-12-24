// Triangle geometry for the mesh collisions in physics.js. No dependencies, so it can be tested in Node.

// The point of triangle abc closest to the point p, written to `out`. `v` holds flat x, y, z coordinates and a, b, c
// are the offsets of the triangle's corners in it. Returns true when it is inside the triangle, false
// when it is on an edge or a corner. (Ericson, Real-Time Collision Detection, 5.1.5.)
export function closestOnTriangle(v, a, b, c, px, py, pz, out) {
  const abx = v[b] - v[a], aby = v[b + 1] - v[a + 1], abz = v[b + 2] - v[a + 2], acx = v[c] - v[a], acy = v[c + 1] - v[a + 1], acz = v[c + 2] - v[a + 2];
  const set = (x, y, z) => { out[0] = x; out[1] = y; out[2] = z; return false; };
  const apx = px - v[a], apy = py - v[a + 1], apz = pz - v[a + 2];
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return set(v[a], v[a + 1], v[a + 2]);
  const bpx = px - v[b], bpy = py - v[b + 1], bpz = pz - v[b + 2];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return set(v[b], v[b + 1], v[b + 2]);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const u = d1 / (d1 - d3); return set(v[a] + abx * u, v[a + 1] + aby * u, v[a + 2] + abz * u); }
  const cpx = px - v[c], cpy = py - v[c + 1], cpz = pz - v[c + 2];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return set(v[c], v[c + 1], v[c + 2]);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const u = d2 / (d2 - d6); return set(v[a] + acx * u, v[a + 1] + acy * u, v[a + 2] + acz * u); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const u = (d4 - d3) / (d4 - d3 + d5 - d6); return set(v[b] + (v[c] - v[b]) * u, v[b + 1] + (v[c + 1] - v[b + 1]) * u, v[b + 2] + (v[c + 2] - v[b + 2]) * u); }
  const k = 1 / (va + vb + vc), s = vb * k, t = vc * k;
  out[0] = v[a] + abx * s + acx * t; out[1] = v[a + 1] + aby * s + acy * t; out[2] = v[a + 2] + abz * s + acz * t;
  return true;
}
