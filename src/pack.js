// pack.js: one .zip file carries many songs from the computer to the phone.
// WHY A ZIP: picking 300 separate songs on an iPhone is slow. Picking one file is one tap.
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
/** Write a plain .zip. No compression, because MP3 is already compressed. */
export async function zip(files) {
  const out = [], dir = []; let at = 0;
  for (const { name, blob } of files) {
    const d = new Uint8Array(await blob.arrayBuffer()), nm = new TextEncoder().encode(name); let c = ~0; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ c >>> 8; c = ~c >>> 0;
    const core = v => { v.setUint16(0, 20, true); v.setUint16(2, 0x800, true); v.setUint32(6, 0x5a210000, true); v.setUint32(10, c, true); v.setUint32(14, d.length, true); v.setUint32(18, d.length, true); v.setUint16(22, nm.length, true); };
    const l = new Uint8Array(30), L = new DataView(l.buffer); L.setUint32(0, 0x04034b50, true); core(new DataView(l.buffer, 4)); const e = new Uint8Array(46), E = new DataView(e.buffer); E.setUint32(0, 0x02014b50, true); E.setUint16(4, 20, true); core(new DataView(e.buffer, 6)); E.setUint32(42, at, true);
    out.push(l, nm, blob); dir.push(e, nm); at += 30 + nm.length + d.length;
  }
  const n = dir.reduce((s, x) => s + x.length, 0), z = new Uint8Array(22), Z = new DataView(z.buffer); Z.setUint32(0, 0x06054b50, true); Z.setUint16(8, files.length, true); Z.setUint16(10, files.length, true); Z.setUint32(12, n, true); Z.setUint32(16, at, true); return new Blob([...out, ...dir, z], { type: 'application/zip' });
}

/** Read the songs out of a .zip. Uncompressed entries are sliced straight off the disk, so a 450 MB pack never sits in memory. */
export async function unzip(file, want = /./) {
  const u8 = async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer()), view = u => new DataView(u.buffer, u.byteOffset, u.byteLength);
  const from = Math.max(0, file.size - 65557), tail = await u8(from, file.size), T = view(tail); let e = tail.length - 22; while (e >= 0 && T.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('That .zip is damaged or did not finish copying.');
  const n = T.getUint16(e + 10, true), size = T.getUint32(e + 12, true), at = T.getUint32(e + 16, true); if (at === 0xffffffff || n === 0xffff) throw new Error('That .zip is too large. Use packs under 4 GB.');
  const d = await u8(at, at + size), D = view(d), out = []; let o = 0;
  for (let k = 0; k < n && o + 46 <= d.length && D.getUint32(o, true) === 0x02014b50; k++) {
    const how = D.getUint16(o + 10, true), len = D.getUint32(o + 20, true), nl = D.getUint16(o + 28, true), skip = nl + D.getUint16(o + 30, true) + D.getUint16(o + 32, true), pos = D.getUint32(o + 42, true), path = new TextDecoder().decode(d.subarray(o + 46, o + 46 + nl)); o += 46 + skip;
    if (path.endsWith('/') || /(^|\/)(__MACOSX|\._)/.test(path) || !want.test(path) || (how !== 0 && how !== 8)) continue;
    const L = view(await u8(pos, pos + 30)), a = pos + 30 + L.getUint16(26, true) + L.getUint16(28, true); let body = file.slice(a, a + len);
    if (how === 8) body = await new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    const f = new File([body], path.split('/').pop(), { type: /\.m4[ab]$/i.test(path) ? 'audio/mp4' : /\.mp3$/i.test(path) ? 'audio/mpeg' : '' }); f.path = path; out.push(f);
  }
  return out;
}
