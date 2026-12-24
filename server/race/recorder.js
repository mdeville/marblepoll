// Writes down a race as it is run. The result is everything the browser needs to show it again: the track itself and
// every marble's path, so a recording keeps working when the generator or the physics change. The format is described,
// and read, in public/js/race/recording.js.
import { FPS } from '../../public/js/race/constants.js';

const VISIBLE = { box: 1, cyl: 1, mesh: 1, gate: 1, bumper: 1, mover: 1 };

export class Recorder {
  constructor(track, lineup) {
    this.track = track; this.lineup = lineup;
    this.frames = [];                    // one Float64Array per frame: x, y, z, then the rotation, marble by marble
    this.enters = []; this.outs = []; this.homes = []; this.checkpoints = []; this.bumps = [];
    this.lastBump = [];
    this.gateOpen = 0;
  }
  // The frame before a marble enters gets its starting point `p`, so that blending into the next one starts there.
  enter(t, n, p) { this.enters.push([t, n]); this.frames.at(-1).set([p.x, p.y, p.z, 0, 0, 0, 1], n * 7); }
  out(t, n) { this.outs.push([t, n]); }
  home(t, n) { this.homes.push([t, n]); }
  checkpoint(t, n, cp) { this.checkpoints.push([t, n, cp]); }
  bump(t, n) { if (!(t - this.lastBump[n] < 0.1)) { this.lastBump[n] = t; this.bumps.push([t, n]); } }

  frame(marbles) {
    const last = this.frames.at(-1), f = new Float64Array(marbles.length * 7);
    if (last) f.set(last);               // marbles off the track stay where they were
    marbles.forEach((m, i) => {
      if (!m.live) return;
      const { p, q } = m, o = i * 7;
      // q and -q are the same rotation: take the one next to the previous frame's, so blending two frames is smooth.
      const s = f[o + 3] * q.x + f[o + 4] * q.y + f[o + 5] * q.z + f[o + 6] * q.w < 0 ? -1 : 1;
      f[o] = p.x; f[o + 1] = p.y; f[o + 2] = p.z;
      f[o + 3] = s * q.x; f[o + 4] = s * q.y; f[o + 5] = s * q.z; f[o + 6] = s * q.w;
    });
    this.frames.push(f);
  }

  encode(recipe) {
    const { frames, track } = this, marbles = this.lineup.length, count = frames.length;
    const origin = [Infinity, Infinity, Infinity];
    let far = 0;
    for (const f of frames) for (let i = 0; i < f.length; i++) if (i % 7 < 3) origin[i % 7] = Math.min(origin[i % 7], f[i]);
    for (const f of frames) for (let i = 0; i < f.length; i++) if (i % 7 < 3) far = Math.max(far, f[i] - origin[i % 7]);
    const scale = (far || 1) / 65535;
    const header = JSON.stringify({
      fps: FPS, frames: count, marbles: this.lineup, origin, scale, recipe, gateOpen: this.gateOpen,
      enters: this.enters, outs: this.outs, homes: this.homes, checkpoints: this.checkpoints, bumps: this.bumps,
      track: {
        parts: track.modules.flatMap(m => m.parts).filter(p => VISIBLE[p.k]).map(p => ({ ...p, solid: undefined })),
        pen: track.pen.p, cps: track.cps.map(c => c.p), min: track.min, max: track.max
      }
    }, (key, value) => typeof value === 'number' ? +value.toFixed(5) : value).replace(/"scale":[^,]+/, '"scale":' + scale);
    const text = new TextEncoder().encode(header.padEnd(header.length + 1));
    const pad = text.length % 2, bytes = new Uint8Array(4 + text.length + pad + marbles * count * 10);
    new DataView(bytes.buffer).setUint32(0, text.length + pad, true);
    bytes.set(text, 4); if (pad) bytes[4 + text.length] = 32;
    const pos = new Uint16Array(bytes.buffer, 4 + text.length + pad, marbles * count * 3), rot = new Int8Array(bytes.buffer, pos.byteOffset + pos.byteLength);
    let a = 0, b = 0;
    for (let m = 0; m < marbles; m++) for (let k = 0; k < 7; k++) for (let i = 0, last = 0; i < count; i++) {
      const value = frames[i][m * 7 + k], whole = k < 3 ? Math.round((value - origin[k]) / scale) : Math.round(value * 127);
      if (k < 3) pos[a++] = whole - last; else rot[b++] = whole - last;      // differences wrap round, and so does adding them up
      last = whole;
    }
    return bytes;
  }
}
