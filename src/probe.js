// probe.js: how long is a song? Answered from a few kilobytes, so a song in Drive need not be downloaded to compare it.
// read(a, b) returns bytes a..b of the file. An MP3 says its bitrate in its first frame, and length = size / bitrate.
const BITS = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] }, RATE = [44100, 48000, 32000];
const be = (u, o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + u[o + i]; return v; }, str = (u, a, b) => String.fromCharCode(...u.subarray(a, b));

function frame(u, o) { // decode one MP3 frame header, or null
  if (o + 4 > u.length || u[o] !== 0xff || (u[o + 1] & 0xe0) !== 0xe0) return null; const v = u[o + 1] >> 3 & 3, layer = u[o + 1] >> 1 & 3, b = u[o + 2] >> 4, r = u[o + 2] >> 2 & 3; if (v === 1 || layer !== 1 || !b || b === 15 || r === 3) return null;
  const one = v === 3, kbps = BITS[one ? 1 : 2][b], hz = RATE[r] / (one ? 1 : v === 2 ? 2 : 4), n = one ? 1152 : 576; return { one, kbps, hz, n, mono: u[o + 3] >> 6 === 3, bytes: Math.floor(n / 8 * kbps * 1000 / hz) + (u[o + 2] >> 1 & 1) };
}
/** Seconds, or 0 when the file does not say. */
export async function probe(read, size) {
  let u = await read(0, 8192), at = 0;
  if (str(u, 0, 3) === 'ID3') { at = 10 + (u[6] << 21 | u[7] << 14 | u[8] << 7 | u[9]); if (at + 4096 > u.length) u = await read(at, at + 8192); else u = u.subarray(at); }
  if (str(u, 0, 4) === 'fLaC') { const hz = be(u, 18, 3) >> 4, n = (u[21] & 15) * 2 ** 32 + be(u, 22, 4); return hz ? n / hz : 0; }
  if (str(u, 0, 4) === 'RIFF') { const i = str(u, 0, 512).indexOf('fmt '), v = new DataView(u.buffer, u.byteOffset); return i > 0 ? size / v.getUint32(i + 16, true) : 0; }
  for (let o = 0; o < u.length - 4; o++) {
    const f = frame(u, o); if (!f) continue; const g = frame(u, o + f.bytes); if (o + f.bytes < u.length - 4 && !g) continue; // a real frame is followed by another one
    const x = o + 4 + (f.one ? f.mono ? 17 : 32 : f.mono ? 9 : 17), tag = str(u, x, x + 4); if (/Xing|Info/.test(tag) && u[x + 7] & 1) return be(u, x + 8, 4) * f.n / f.hz; if (str(u, o + 36, o + 40) === 'VBRI') return be(u, o + 50, 4) * f.n / f.hz;
    return (size - at - o) * 8 / (f.kbps * 1000);
  }
  return 0;
}
