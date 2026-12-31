// feel.js: how the picture follows the music.
// WHY NOT LISTEN LIVE: on an iPhone the live route (Web Audio) goes silent when the screen locks, so the songs do not pass through it.
// Instead the app reads the song's file once and writes down how its low, middle and high notes move (engine.js, `envelope`).
// While it plays, the picture looks up the current second. That is just as exact, costs no battery, and it can even see ahead.
import { analyse, FPS } from './engine.js';
export class Feel {
  constructor() { this.known = new Map(); this.v = { low: 0, mid: 0, high: 0, hit: 0 }; this.row = new Float32Array(Feel.N * 3); this.idle = 0; }
  static N = 64;
  /** Read a song. Resolves to its loudness, peaks and length too, so nothing is decoded twice. Keeps the last four songs. */
  async learn(t, blobOf) {
    if (this.known.has(t.id)) return null; this.known.set(t.id, null); let r = null; try { const b = await blobOf(t); r = b && await analyse(b); } catch { /* cannot be read: the picture moves by itself */ }
    if (r) this.known.set(t.id, r.env); while (this.known.size > 4) this.known.delete(this.known.keys().next().value); return r;
  }
  /** Move to this moment of the song. id: the song. on: is it sounding? dt: seconds since the last picture. */
  step(id, time, on, dt) {
    const e = this.known.get(id), v = this.v, n = e ? e.length / 4 : 0, i = Math.floor(time * FPS), at = c => e && i >= 0 && i < n ? e[i * 4 + c] / 255 : 0; this.idle += dt;
    const breathe = c => .3 + .16 * Math.sin(this.idle * (.7 + c * .43) + c * 2.1), want = c => !on ? 0 : e ? at(c) : breathe(c); // no measurements (YouTube, or a very long file): a calm, slow breath
    ['low', 'mid', 'high', 'hit'].forEach((k, c) => { const w = c === 3 && !e ? 0 : want(c); v[k] += (w - v[k]) * Math.min(1, dt * (w > v[k] ? 22 : c === 3 ? 6 : 5)); });
    // the waveform: two seconds back and two ahead, so you see the drum coming
    const N = Feel.N, r = this.row, ease = Math.min(1, dt * 14); for (let k = 0; k < N; k++) { const u = k / (N - 1) - .5, j = Math.round((time + u * 4) * FPS); for (let c = 0; c < 3; c++) { const w = !on ? .05 : e ? (j >= 0 && j < n ? e[j * 4 + c] / 255 : 0) : .22 + .2 * Math.sin(this.idle * (1.3 + c * .6) + k * (.31 + c * .17)); r[k * 3 + c] += (w - r[k * 3 + c]) * ease; } } return v;
  }
}
