// Reads a recorded race. The format, little-endian:
//   uint32       length of the header in bytes
//   header       JSON, padded with spaces to an even length: the track's visible parts, the marbles (the option each
//                races for) and the events, as [time, marble, …] with times in seconds
//   uint16[]     positions: for each marble its x in every frame, then y, then z
//   int8[]       rotations: for each marble the four numbers of its quaternion, the same way
// Every number after the header is the difference from the frame before, which makes the file compress well. A position
// is origin + number * scale; a rotation is number / 127.
export function readRecording(buffer) {
  const size = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const marbles = head.marbles.length, count = head.frames;
  const pos = new Uint16Array(buffer.slice(4 + size, 4 + size + marbles * count * 6)), rot = new Int8Array(buffer.slice(4 + size + marbles * count * 6));
  for (const numbers of [pos, rot]) for (let i = 0; i < numbers.length; i++) if (i % count) numbers[i] += numbers[i - 1];

  // Where marble `n` is at time `t`, blended between two frames, written to out.p and out.q.
  function sample(n, t, out) {
    const at = Math.max(0, Math.min(t * head.fps, count - 1)), i = Math.min(Math.floor(at), Math.max(0, count - 2)), j = Math.min(i + 1, count - 1), f = at - i;
    const blend = (list, base) => list[base + i] + (list[base + j] - list[base + i]) * f;
    const p = n * 3 * count, r = n * 4 * count;
    out.p.x = head.origin[0] + head.scale * blend(pos, p);
    out.p.y = head.origin[1] + head.scale * blend(pos, p + count);
    out.p.z = head.origin[2] + head.scale * blend(pos, p + 2 * count);
    const x = blend(rot, r), y = blend(rot, r + count), z = blend(rot, r + 2 * count), w = blend(rot, r + 3 * count), len = Math.hypot(x, y, z, w) || 1;
    out.q.x = x / len; out.q.y = y / len; out.q.z = z / len; out.q.w = len === 1 && !w ? 1 : w / len;
    return out;
  }
  return { ...head, duration: (count - 1) / head.fps, sample };
}
