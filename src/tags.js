// tags.js: reads title, artist, album, cover and lyrics out of audio files.
// HOW: every format stores these in its own way, so there is one small reader per format.
// It reads only the slices it needs. A 90 MB file is never loaded whole just to get its title.
const bytes = async (f, a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer());
const str = (u, a, b) => String.fromCharCode(...u.subarray(a, b));
const be = (u, o, n = 4) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + u[o + i]; return v; };
const le = (u, o) => (u[o] | u[o + 1] << 8 | u[o + 2] << 16 | u[o + 3] << 24) >>> 0;
const sync = (u, o) => u[o] << 21 | u[o + 1] << 14 | u[o + 2] << 7 | u[o + 3];
const utf8 = u => new TextDecoder().decode(u);

// Many Indian MP3 sites label UTF-8 text as Latin-1. Try strict UTF-8 first, then fall back.
function legacy(u) { try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch { return new TextDecoder('windows-1252').decode(u); } }
function text(u, enc) {
  if (enc === 1) return new TextDecoder(u[0] === 0xfe && u[1] === 0xff ? 'utf-16be' : 'utf-16le').decode(u);
  if (enc === 2) return new TextDecoder('utf-16be').decode(u);
  return enc === 3 ? utf8(u) : legacy(u);
}
const trim = s => s.replace(/^\uFEFF/, '').replace(/\0+$/, '').split('\0')[0].trim();
function strEnd(u, o, enc) { // index just past a zero-terminated string
  if (enc === 1 || enc === 2) { for (; o + 1 < u.length; o += 2) if (!u[o] && !u[o + 1]) return o + 2; return u.length; }
  while (o < u.length && u[o]) o++; return o + 1;
}
const picture = (u, mime) => u.length > 64 ? new Blob([u], { type: /png/i.test(mime) || u[0] === 0x89 ? 'image/png' : /webp/i.test(mime) ? 'image/webp' : 'image/jpeg' }) : null;

function id3v2(u, out) {
  const ver = u[3]; let end = Math.min(u.length, 10 + sync(u, 6)), o = 10;
  const unsync = d => { const r = []; for (let i = 0; i < d.length; i++) { r.push(d[i]); if (d[i] === 0xff && d[i + 1] === 0) i++; } return new Uint8Array(r); };
  if (u[5] & 0x80 && ver < 4) { u = unsync(u.subarray(10, end)); o = 0; end = u.length; }
  if (u[5] & 0x40 && ver >= 3 && o === 10) o += ver === 4 ? sync(u, 10) : be(u, 10) + 4;
  const short = ver === 2, head = short ? 6 : 10;
  while (o + head < end && u[o]) {
    const id = str(u, o, o + (short ? 3 : 4)); if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = short ? be(u, o + 3, 3) : ver === 4 ? sync(u, o + 4) : be(u, o + 4);
    let d = u.subarray(o + head, Math.min(end, o + head + size));
    if (ver === 4) { if (u[o + 9] & 1) d = d.subarray(4); if (u[o + 9] & 2) d = unsync(d); }
    o += head + size; if (size <= 0 || !d.length) continue;
    const enc = d[0], T = () => trim(text(d.subarray(1), enc));
    if (id === 'TIT2' || id === 'TT2') out.title = T();
    else if (id === 'TPE1' || id === 'TP1') out.artist = T();
    else if (id === 'TALB' || id === 'TAL') out.album = T();
    else if (id === 'TYER' || id === 'TDRC' || id === 'TYE') out.year = T().slice(0, 4);
    else if (id === 'TCON' || id === 'TCO') out.genre = T().replace(/^\(\d+\)/, '');
    else if (id === 'TRCK' || id === 'TRK') out.track = parseInt(T()) || 0;
    else if (id === 'USLT' || id === 'ULT') out.lyrics = text(d.subarray(strEnd(d, 4, enc)), enc).replace(/\0/g, '').trim();
    else if (id === 'SYLT' && d[4] === 2) {
      let p = strEnd(d, 6, enc); const lines = [];
      while (p < d.length - 4) { const e = strEnd(d, p, enc), s = trim(text(d.subarray(p, e), enc)); if (s) lines.push([be(d, e) / 1000, s]); p = e + 4; }
      if (lines.length) out.synced = lines;
    } else if (id === 'APIC') {
      const m = strEnd(d, 1, 0), p = strEnd(d, m + 1, enc); if (!out.art || d[m] === 3) out.art = picture(d.slice(p), str(d, 1, m - 1));
    } else if (id === 'PIC') out.art = picture(d.slice(strEnd(d, 5, enc)), str(d, 1, 4));
  }
}
function vorbis(u, out) { // shared by FLAC, Ogg Vorbis and Opus
  let o = 4 + le(u, 0), n = le(u, o); o += 4;
  while (n-- > 0 && o + 4 <= u.length) {
    const len = le(u, o), s = u.subarray(o + 4, o + 4 + len); o += 4 + len;
    const eq = s.indexOf(61); if (eq < 0) continue;
    const k = str(s, 0, eq).toUpperCase(), v = () => utf8(s.subarray(eq + 1)).trim();
    if (k === 'TITLE') out.title = v(); else if (k === 'ARTIST') out.artist = v(); else if (k === 'ALBUM') out.album = v();
    else if (k === 'DATE') out.year = v().slice(0, 4); else if (k === 'GENRE') out.genre = v(); else if (k === 'TRACKNUMBER') out.track = parseInt(v()) || 0;
    else if (k === 'LYRICS' || k === 'UNSYNCEDLYRICS') out.lyrics = v();
    else if (k === 'METADATA_BLOCK_PICTURE') try { flacPic(Uint8Array.from(atob(v()), c => c.charCodeAt(0)), out); } catch { /* damaged cover: skip it */ }
  }
}
function flacPic(u, out) {
  const ml = be(u, 4), mime = str(u, 8, 8 + ml); let o = 8 + ml; o += 4 + be(u, o) + 16;
  out.art = picture(u.slice(o + 4, o + 4 + be(u, o)), mime);
}
async function flac(f, out, o) {
  for (let last = false; !last && o < f.size;) {
    const h = await bytes(f, o, o + 4); last = !!(h[0] & 128); const t = h[0] & 127, n = be(h, 1, 3);
    if (t === 4) vorbis(await bytes(f, o + 4, o + 4 + n), out);
    else if (t === 6 && !out.art) flacPic(await bytes(f, o + 4, o + 4 + n), out);
    o += 4 + n;
  }
}
async function ogg(f, out) {
  for (const cap of [1 << 18, 1 << 23]) { // most files fit the small read; big covers need the second
    const u = await bytes(f, 0, cap); const packets = [[]]; let o = 0, done = false;
    while (!done && o + 27 < u.length && str(u, o, o + 4) === 'OggS') {
      const n = u[o + 26]; let p = o + 27 + n; if (p > u.length) break;
      for (let i = 0; i < n && !done; i++) {
        const l = u[o + 27 + i]; packets.at(-1).push(u.subarray(p, p + l)); p += l;
        if (l < 255) { if (packets.length === 2 && p <= u.length) done = true; else packets.push([]); }
      }
      o = p;
    }
    if (!done) continue;
    const pk = new Uint8Array(await new Blob(packets[1]).arrayBuffer());
    if (str(pk, 0, 8) === 'OpusTags') vorbis(pk.subarray(8), out); else if (str(pk, 1, 7) === 'vorbis') vorbis(pk.subarray(7), out);
    return;
  }
}
async function mp4(f, out) {
  let o = 0, moov = null;
  while (o + 8 < f.size && !moov) {
    const h = await bytes(f, o, o + 16); let n = be(h, 0); if (n === 1) n = be(h, 8, 8); if (n < 8) break;
    if (str(h, 4, 8) === 'moov') moov = await bytes(f, o + 8, o + Math.min(n, 32 << 20)); o += n;
  }
  if (!moov) return;
  const kids = (u, a, b, fn) => { while (a + 8 <= b) { const n = be(u, a); if (n < 8) return; fn(str(u, a + 4, a + 8), a + 8, Math.min(b, a + n)); a += n; } };
  kids(moov, 0, moov.length, (t, a, b) => t === 'udta' && kids(moov, a, b, (t, a, b) => t === 'meta' && kids(moov, a + 4, b, (t, a, b) => t === 'ilst' && kids(moov, a, b, (key, a, b) => kids(moov, a, b, (t, a, b) => {
    if (t !== 'data') return; const v = moov.subarray(a + 8, b), s = () => utf8(v).trim();
    if (key === '\xa9nam') out.title = s(); else if (key === '\xa9ART') out.artist = s(); else if (key === '\xa9alb') out.album = s();
    else if (key === '\xa9day') out.year = s().slice(0, 4); else if (key === '\xa9gen') out.genre = s(); else if (key === '\xa9lyr') out.lyrics = s();
    else if (key === 'trkn') out.track = be(v, 2, 2); else if (key === 'covr' && !out.art) out.art = picture(v.slice(), '');
  })))));
}
async function wav(f, out) {
  let o = 12;
  while (o + 8 < f.size) {
    const h = await bytes(f, o, o + 12), n = le(h, 4), t = str(h, 0, 4);
    if (t === 'LIST' && str(h, 8, 12) === 'INFO') {
      const u = await bytes(f, o + 12, o + 8 + n); let p = 0;
      while (p + 8 < u.length) { const k = str(u, p, p + 4), l = le(u, p + 4), v = trim(legacy(u.subarray(p + 8, p + 8 + l))); if (k === 'INAM') out.title = v; if (k === 'IART') out.artist = v; if (k === 'IPRD') out.album = v; p += 8 + l + (l & 1); }
    } else if (/^id3 $/i.test(t)) id3v2(await bytes(f, o + 8, o + 8 + n), out);
    o += 8 + n + (n & 1);
  }
}

// Strip download-site junk such as "[SiteName.com] 03 - Song_Name 320kbps".
export const tidy = s => String(s || '').replace(/[[(]?\s*(?:www\.)?[\w-]+\.(?:com|info|co|in|net|org|pro|me|cc|se|to|top|xyz)\b\s*[\])]?/gi, ' ').replace(/\b\d{2,3}\s*kbps\b/gi, ' ').replace(/\(\s*\)|\[\s*\]/g, ' ')
  .replace(/_+/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s\-–.]+|[\s\-–]+$/g, '').trim();

export async function readTags(file, name = file.name || '') {
  const out = {};
  try {
    const h = await bytes(file, 0, 12), sig = str(h, 0, 4);
    if (sig.startsWith('ID3')) {
      const n = 10 + sync(h, 6); id3v2(await bytes(file, 0, Math.min(n, 24 << 20)), out);
      if (str(await bytes(file, n, n + 4), 0, 4) === 'fLaC') await flac(file, out, n + 4);
    } else if (sig === 'fLaC') await flac(file, out, 4);
    else if (sig === 'OggS') await ogg(file, out);
    else if (str(h, 4, 8) === 'ftyp') await mp4(file, out);
    else if (sig === 'RIFF') await wav(file, out);
    if (!out.title && file.size > 128) {
      const t = await bytes(file, file.size - 128, file.size);
      if (str(t, 0, 3) === 'TAG') { const g = (a, b) => trim(legacy(t.subarray(a, b))); out.title = g(3, 33); out.artist ||= g(33, 63); out.album ||= g(63, 93); out.year ||= g(93, 97); }
    }
  } catch (e) { console.warn('Could not read tags for', name, e); }
  const base = tidy(name.replace(/\.[^.]+$/, '')).replace(/^\d{1,3}[\s.\-–)]+/, '');
  out.title = tidy(out.title); out.artist = tidy(out.artist); out.album = tidy(out.album);
  out.titled = !!out.title; // false: what follows is a guess from the file name
  if (!out.title) { const m = base.match(/^(.+?)\s+[-–]\s+(.+)$/); if (m && !out.artist) { out.artist = m[1]; out.title = m[2]; } else out.title = base || 'Untitled'; }
  return out;
}

// .lrc files: "[01:23.45] line". Returns [[seconds, text], ...]
export function parseLrc(s) {
  const out = [], off = +(s.match(/\[offset:\s*([+-]?\d+)/i)?.[1] || 0) / 1000;
  for (const line of s.split(/\r?\n/)) {
    const times = [...line.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)], txt = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of times) out.push([Math.max(0, +m[1] * 60 + +m[2].replace(':', '.') - off), txt]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}
