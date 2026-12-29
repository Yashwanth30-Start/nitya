// covers.js: pictures for songs. A cover inside the file wins. Otherwise the film gets its own printed record sleeve.
import { h } from './dom.js';

/** Shrink an embedded cover: a small one for lists, a larger one for the carousel. */
export async function digest(blob) {
  const img = await createImageBitmap(blob), cut = s => { const c = h('canvas', { width: s, height: s }), m = Math.min(img.width, img.height); c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, s, s); return c; };
  return { thumb: cut(112).toDataURL('image/jpeg', .8), cover: await new Promise(r => cut(600).toBlob(r, 'image/jpeg', .84)) };
}
const hash = s => { let n = 7; for (const c of s) n = (n * 31 + c.codePointAt(0)) >>> 0; return n; };
// [sleeve, ink, disc]: colours of printed 1950s sleeves, chosen to stand out on the orange
const INKS = [['#0d4b50', '#ffe2b8', '#f0803c'], ['#6d1022', '#ffd9a0', '#f2a33a'], ['#25562f', '#fff0c9', '#e9c04a'], ['#28306f', '#ffdcae', '#ee6f4b'], ['#54194a', '#ffe0c2', '#ef9a4d'], ['#c93a1c', '#fff1d6', '#4a1206'], ['#fff0d8', '#6d1022', '#e4572e'], ['#1f1712', '#ffc67d', '#c93a1c'], ['#f4b93a', '#4a1206', '#a32311'], ['#0f5f7a', '#fff0d2', '#ffb24d']];
const made = new Map();
/** Draw a sleeve once and keep it. The same film always gets the same colours. */
export function sleeve(film, year = '', s = 600) {
  const key = film + year + s; if (made.has(key)) return made.get(key); const n = hash(film.toLowerCase()), [bg, ink, disc] = INKS[n % INKS.length], c = h('canvas', { width: s, height: s }), x = c.getContext('2d'), u = s / 100; x.fillStyle = bg; x.fillRect(0, 0, s, s);
  const cx = [72, 50, 30][(n >> 4) % 3] * u, cy = 36 * u, kind = (n >> 7) % 3;
  if (kind === 0) { x.fillStyle = disc; for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, 90 * u, a, a + Math.PI / 28); x.fill(); } x.fillStyle = bg; x.beginPath(); x.arc(cx, cy, 24 * u, 0, 7); x.fill(); x.fillStyle = ink; x.beginPath(); x.arc(cx, cy, 19 * u, 0, 7); x.fill(); } // sun rays
  else if (kind === 1) { x.fillStyle = '#17100c'; x.beginPath(); x.arc(cx, cy, 44 * u, 0, 7); x.fill(); x.strokeStyle = 'rgba(255,255,255,.13)'; x.lineWidth = .35 * u; for (let r = 18; r < 43; r += 2.1) { x.beginPath(); x.arc(cx, cy, r * u, 0, 7); x.stroke(); } x.fillStyle = disc; x.beginPath(); x.arc(cx, cy, 15 * u, 0, 7); x.fill(); x.fillStyle = bg; x.beginPath(); x.arc(cx, cy, 2 * u, 0, 7); x.fill(); } // a record
  else for (let i = 5; i > 0; i--) { x.fillStyle = i % 2 ? disc : ink; x.globalAlpha = i % 2 ? 1 : .9; x.beginPath(); x.arc(cx, 62 * u, i * 10.5 * u, Math.PI, 0); x.fill(); } // rising arches
  x.globalAlpha = 1; const g = x.createLinearGradient(0, 40 * u, 0, s); g.addColorStop(0, bg + '00'); g.addColorStop(.5, bg); x.fillStyle = g; x.fillRect(0, 40 * u, s, 60 * u); x.fillStyle = ink; x.textBaseline = 'alphabetic';
  const font = z => { x.font = `800 ${z}px Anek, "Anek Telugu", system-ui, sans-serif`; try { x.fontStretch = 'condensed'; } catch { /* older browser */ } }; let z = 17 * u, lines = []; const fit = () => { font(z); lines = ['']; for (const w of film.split(' ')) { const t = (lines.at(-1) + ' ' + w).trim(); if (x.measureText(t).width > 86 * u && lines.at(-1)) lines.push(w); else lines[lines.length - 1] = t; } return lines.length <= 3 && lines.every(l => x.measureText(l).width <= 88 * u); };
  while (!fit() && z > 7 * u) z *= .92; lines = lines.slice(0, 3); lines.forEach((l, i) => x.fillText(l, 7 * u, 92 * u - (lines.length - 1 - i) * z * .92)); if (year && s > 200) { font(6.4 * u); x.textAlign = 'right'; x.fillText(year, 94 * u, 10 * u); }
  const url = c.toDataURL('image/jpeg', .86); if (made.size > 400) made.clear(); made.set(key, url); return url;
}
