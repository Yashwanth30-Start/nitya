// covers.js: pictures for songs. A cover inside the file wins. Otherwise the film gets its own printed record sleeve.
import { h } from './dom.js';

/** Shrink an embedded cover: a small one for lists, a larger one for the carousel. */
export async function digest(blob) {
  const img = await createImageBitmap(blob), cut = s => { const c = h('canvas', { width: s, height: s }), m = Math.min(img.width, img.height); c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, s, s); return c; };
  return { thumb: cut(112).toDataURL('image/jpeg', .8), cover: await new Promise(r => cut(600).toBlob(r, 'image/jpeg', .84)) };
}
const hash = s => { let n = 7; for (const c of s) n = (n * 31 + c.codePointAt(0)) >>> 0; return n; };
// [sleeve, ink, print, second print]: colours of printed 1950s sleeves and of pattu silk, chosen to stand out on the orange
const INKS = [['#0d4b50', '#ffe2b8', '#f0803c', '#ffd27a'], ['#7a1230', '#ffd9a0', '#f2a33a', '#ff7d6b'], ['#1f5a35', '#fff0c9', '#f2c14a', '#ff8f4d'], ['#2c2f77', '#ffdcae', '#ff7550', '#f7b84b'], ['#5d1a56', '#ffe0c2', '#ff9d4a', '#ff6f91'], ['#cf3a1d', '#fff1d6', '#4a1206', '#ffc04d'], ['#fff0d8', '#6d1022', '#e4572e', '#f0a02c'], ['#241712', '#ffc67d', '#d9432a', '#f0b04a'], ['#f4b32f', '#4a1206', '#b3261b', '#fff0c4'], ['#0f6180', '#fff0d2', '#ffb24d', '#ff7a59'], ['#e2517a', '#fff0e0', '#5a1036', '#ffc96b'], ['#0a6b5e', '#fff3cf', '#ffc247', '#ff7452'], ['#8f2413', '#ffe3b0', '#ffab3d', '#ffdf9a'], ['#3b1d6b', '#ffe3bf', '#ff8a5c', '#f9c74f']];
const TAU = Math.PI * 2, disc = (x, a, b, r, c) => { x.fillStyle = c; x.beginPath(); x.arc(a, b, r, 0, TAU); x.fill(); };
/** A ring of petals, the building block of the flower designs. */
const petals = (x, cx, cy, n, r, w, c, turn = 0) => { x.fillStyle = c; for (let i = 0; i < n; i++) { x.save(); x.translate(cx, cy); x.rotate(i / n * TAU + turn); x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(w, -r * .35, w * .9, -r * .85, 0, -r); x.bezierCurveTo(-w * .9, -r * .85, -w, -r * .35, 0, 0); x.fill(); x.restore(); } };
// Eight printed designs. Each gets the pen, the colours, one unit (a hundredth of the sleeve) and where its centre sits.
const PRINTS = [
  function sun(x, [bg, ink, a], u, cx, cy) { x.fillStyle = a; for (let i = 0; i < 28; i++) { const t = i / 28 * TAU; x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, 90 * u, t, t + Math.PI / 28); x.fill(); } disc(x, cx, cy, 24 * u, bg); disc(x, cx, cy, 19 * u, ink); },
  function record(x, [bg, , a, b], u, cx, cy) { disc(x, cx, cy, 44 * u, '#17100c'); x.strokeStyle = 'rgba(255,255,255,.13)'; x.lineWidth = .35 * u; for (let r = 18; r < 43; r += 2.1) { x.beginPath(); x.arc(cx, cy, r * u, 0, TAU); x.stroke(); } disc(x, cx, cy, 15 * u, a); disc(x, cx, cy, 11 * u, b); disc(x, cx, cy, 2 * u, bg); },
  function arches(x, [, ink, a, b], u, cx) { [a, ink, b, ink, a].forEach((c, i) => { x.fillStyle = c; x.beginPath(); x.arc(cx, 62 * u, (5 - i) * 10.5 * u, Math.PI, 0); x.fill(); }); },
  function marigold(x, [, ink, a, b], u, cx, cy) { petals(x, cx, cy, 18, 40 * u, 8 * u, a); petals(x, cx, cy, 14, 30 * u, 7 * u, b, .2); petals(x, cx, cy, 10, 20 * u, 6 * u, a, .1); disc(x, cx, cy, 7 * u, ink); },
  function lotus(x, [, ink, a, b], u, cx) { x.save(); x.translate(cx, 58 * u); for (const [n, r, w, c] of [[4, 50, 12, a], [3, 42, 11, b], [2, 33, 10, ink]]) for (let i = -n; i <= n; i++) { x.save(); x.rotate(i / n * (1.25 - (4 - n) * .12)); x.fillStyle = c; x.globalAlpha = .92; x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(w * u, -r * u * .4, w * u * .8, -r * u * .8, 0, -r * u); x.bezierCurveTo(-w * u * .8, -r * u * .8, -w * u, -r * u * .4, 0, 0); x.fill(); x.restore(); } x.restore(); },
  function muggu(x, [, ink, a, b], u, cx, cy) { x.lineWidth = 2.1 * u; x.lineCap = 'round'; for (const [r, c, t] of [[15, a, 0], [15, b, Math.PI / 4]]) { x.strokeStyle = c; for (let i = 0; i < 4; i++) { const q = t + i * Math.PI / 2; x.beginPath(); x.arc(cx + Math.cos(q) * 16 * u, cy + Math.sin(q) * 16 * u, r * u, 0, TAU); x.stroke(); } } for (let i = 0; i < 16; i++) { const q = i / 16 * TAU; disc(x, cx + Math.cos(q) * 37 * u, cy + Math.sin(q) * 37 * u, 1.5 * u, ink); } disc(x, cx, cy, 3 * u, ink); }, // the dot-and-loop drawing on a Telugu doorstep
  function stage(x, [, ink, a, b], u, cx) { for (const [from, c] of [[8, a], [92, b]]) { x.fillStyle = c; x.globalAlpha = .82; x.beginPath(); x.moveTo(from * u, -4 * u); x.lineTo(cx - 25 * u, 66 * u); x.lineTo(cx + 25 * u, 66 * u); x.fill(); } x.globalAlpha = 1; disc(x, cx, 36 * u, 12 * u, ink); x.fillStyle = ink; x.fillRect(cx - 1.4 * u, 46 * u, 2.8 * u, 22 * u); }, // two spotlights and a microphone
  function silk(x, [, ink, a, b], u) { for (let i = 0; i < 7; i++) { x.fillStyle = [a, b, ink][i % 3]; x.globalAlpha = i % 3 === 2 ? .85 : 1; x.beginPath(); x.moveTo(-5 * u, (4 + i * 11) * u); x.bezierCurveTo(30 * u, (-14 + i * 11) * u, 62 * u, (26 + i * 9) * u, 105 * u, (-4 + i * 10) * u); x.lineTo(105 * u, (1 + i * 10) * u); x.bezierCurveTo(62 * u, (32 + i * 9) * u, 30 * u, (-8 + i * 11) * u, -5 * u, (10 + i * 11) * u); x.fill(); } },
];
const look = name => { const n = hash(String(name).toLowerCase()); return { n, inks: INKS[n % INKS.length], print: PRINTS[(n >>> 7) % PRINTS.length] }; };
/** The colours of a sleeve, for the record's label and the light in the room. */
export const inksOf = name => look(name).inks;
/** Draw a sleeve on a canvas. The same film always gets the same design. */
export function drawSleeve(film, year = '', s = 600) {
  const { n, inks, print } = look(film), [bg, ink] = inks, c = h('canvas', { width: s, height: s }), x = c.getContext('2d'), u = s / 100; x.fillStyle = bg; x.fillRect(0, 0, s, s);
  x.save(); print(x, inks, u, [70, 50, 32][(n >>> 4) % 3] * u, 36 * u); x.restore();
  const g = x.createLinearGradient(0, 40 * u, 0, s); g.addColorStop(0, bg + '00'); g.addColorStop(.5, bg); x.fillStyle = g; x.fillRect(0, 40 * u, s, 60 * u); x.fillStyle = ink; x.textBaseline = 'alphabetic';
  const font = z => { x.font = `800 ${z}px Anek, "Anek Telugu", system-ui, sans-serif`; try { x.fontStretch = 'condensed'; } catch { /* older browser */ } }; let z = 17 * u, lines = []; const fit = () => { font(z); lines = ['']; for (const w of film.split(' ')) { const t = (lines.at(-1) + ' ' + w).trim(); if (x.measureText(t).width > 86 * u && lines.at(-1)) lines.push(w); else lines[lines.length - 1] = t; } return lines.length <= 3 && lines.every(l => x.measureText(l).width <= 88 * u); };
  while (!fit() && z > 7 * u) z *= .92; lines = lines.slice(0, 3); lines.forEach((l, i) => x.fillText(l, 7 * u, 92 * u - (lines.length - 1 - i) * z * .92));
  if (year && s > 200) { font(6.4 * u); x.textAlign = 'right'; const w = x.measureText(year).width; x.fillStyle = bg; x.globalAlpha = .82; x.beginPath(); x.roundRect ? x.roundRect(94 * u - w - 2.4 * u, 3.4 * u, w + 4.8 * u, 8.6 * u, 4.3 * u) : x.rect(94 * u - w - 2.4 * u, 3.4 * u, w + 4.8 * u, 8.6 * u); x.fill(); x.globalAlpha = 1; x.fillStyle = ink; x.fillText(year, 94 * u, 10 * u); } return c;
}
const made = new Map();
/** The same sleeve as a picture address, for lists. Drawn once and kept. */
export function sleeve(film, year = '', s = 600) {
  const key = film + year + s; if (made.has(key)) return made.get(key); const url = drawSleeve(film, year, s).toDataURL('image/jpeg', .86); if (made.size > 400) made.clear(); made.set(key, url); return url;
}
