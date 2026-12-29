// shrink.js: makes songs smaller so more of them fit on the phone.
// THE TRICK FOR OLD SONGS: most recordings before about 1970 are mono, stored as two identical channels.
// Storing one channel instead of two halves the file and loses nothing, because the second was a copy.
const STEREO = 128, MONO = 80;
export const worth = (bytes, dur) => dur > 20 && bytes * 8 / dur / 1000 > 165; // already-small files are left alone
export const guess = (bytes, dur) => worth(bytes, dur) ? dur * STEREO * 125 : bytes;

let pool = null, seq = 0; const waiting = new Map();
async function workers() {
  if (pool) return pool;
  return pool = (async () => {
    const src = await Promise.all(['vendor/lamejs.js', 'shrink-worker.js'].map(f => fetch(new URL(f, import.meta.url)).then(r => r.text()))), url = URL.createObjectURL(new Blob([src.join('\n')], { type: 'text/javascript' }));
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    return Array.from({ length: n }, () => { const w = new Worker(url); w.jobs = 0; w.onmessage = ({ data }) => { w.jobs--; const p = waiting.get(data.id); waiting.delete(data.id); data.error ? p.no(new Error(data.error)) : p.ok(data.parts); }; return w; });
  })();
}
export const lanes = async () => (await workers()).length;

/** Two channels that differ by less than about 1/250 of their energy are the same recording twice. */
function mono(a, b) { let side = 0, all = 0; for (let i = 0; i < a.length; i += 7) { const d = a[i] - b[i]; side += d * d; all += a[i] * a[i] + b[i] * b[i]; } return side < all * .004; }
const pcm = f => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) o[i] = Math.max(-1, Math.min(1, f[i])) * 32767; return o; };

/** Returns {blob, mono} with a smaller MP3. `tags` adds title, artist and cover to files that leave the app. */
export async function shrink(blob, tags) {
  const buf = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await blob.arrayBuffer()), a = buf.getChannelData(0), b = buf.numberOfChannels > 1 ? buf.getChannelData(1) : a, one = a === b || mono(a, b);
  const left = pcm(a), right = one ? null : pcm(b), w = (await workers()).reduce((x, y) => y.jobs < x.jobs ? y : x), id = ++seq; w.jobs++;
  const parts = await new Promise((ok, no) => { waiting.set(id, { ok, no }); w.postMessage({ id, ch: one ? 1 : 2, kbps: one ? MONO : STEREO, left, right }, right ? [left.buffer, right.buffer] : [left.buffer]); });
  return { blob: new Blob([...(tags ? [id3(tags)] : []), ...parts], { type: 'audio/mpeg' }), mono: one };
}

/** Write an ID3v2.3 tag. UTF-16 text, so Telugu and Hindi titles survive. art: Uint8Array of a JPEG. */
export function id3({ title, artist, album, year, art }) {
  const frames = [], frame = (id, body) => { const f = new Uint8Array(10 + body.length); f.set([...id].map(c => c.charCodeAt(0))); new DataView(f.buffer).setUint32(4, body.length); f.set(body, 10); frames.push(f); };
  const text = (id, s) => { if (!s) return; const b = new Uint8Array(3 + s.length * 2), v = new DataView(b.buffer); b[0] = 1; b[1] = 0xff; b[2] = 0xfe; for (let i = 0; i < s.length; i++) v.setUint16(3 + i * 2, s.charCodeAt(i), true); frame(id, b); };
  text('TIT2', title); text('TPE1', artist); text('TALB', album); text('TYER', String(year || ''));
  if (art) { const head = [0, ...[...'image/jpeg'].map(c => c.charCodeAt(0)), 0, 3, 0], b = new Uint8Array(head.length + art.length); b.set(head); b.set(art, head.length); frame('APIC', b); }
  const n = frames.reduce((s, f) => s + f.length, 0), h = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, n >> 21 & 127, n >> 14 & 127, n >> 7 & 127, n & 127]); return new Blob([h, ...frames]);
}
