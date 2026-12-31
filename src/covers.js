// covers.js: pictures for songs. A cover inside the file wins. Otherwise the song gets a cassette with its own label, in front of an
// evening sky. The same film always gets the same sky, so you learn to spot it in a list.
import { h } from './dom.js';
import { label } from './cassette.js';

/** Shrink an embedded cover: a small one for lists, a larger one for the player. */
export async function digest(blob) {
  const img = await createImageBitmap(blob), cut = s => { const c = h('canvas', { width: s, height: s }), m = Math.min(img.width, img.height); c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, s, s); return c; };
  return { thumb: cut(112).toDataURL('image/jpeg', .8), cover: await new Promise(r => cut(600).toBlob(r, 'image/jpeg', .84)) };
}
const hash = s => { let n = 7; for (const c of s) n = (n * 31 + c.codePointAt(0)) >>> 0; return n; };
// [top of the sky, middle, horizon, sun, water] and the three stripes on the label
const SKIES = [['#2a1454', '#a5489f', '#ff9672', '#ffd9a0', '#331c66', '#ff5d8f', '#a77bff', '#6fd6ff'], ['#0d3a4f', '#3f8493', '#ffb79a', '#ffe3c0', '#17394f', '#ff7f8a', '#ffb98a', '#4fc9c5'], ['#3b0d2e', '#c03a55', '#ffb15a', '#fff0b8', '#4a1433', '#ff4a5a', '#ff9a3c', '#ffd25e'],
  ['#0a1240', '#2f55b8', '#8fc6f0', '#e6f7ff', '#0a1a4c', '#4a6bff', '#38b8ff', '#a6e8ff'], ['#0f2a1c', '#2f7a52', '#e6d27a', '#fff3c0', '#0e3324', '#e2402c', '#ffb12e', '#7fcf6a'], ['#321046', '#8a3fb0', '#f3a0d0', '#ffe2f0', '#2a1050', '#ff6fc0', '#b98cff', '#8fd0ff'], ['#4a1408', '#d3541f', '#ffc45c', '#fff2c4', '#5a1c10', '#ff5a2a', '#ffb12e', '#ffe08a'], ['#102a40', '#4f7f8c', '#d9d6b8', '#fbf8e0', '#16384a', '#ff8fd0', '#8fd0ff', '#7dfff0']];
let tape; // one canvas for every label, so a long list does not eat memory
/** Draw the picture. name: what the label says, usually the film. Small ones leave the writing out, because nobody can read it. */
export function drawSleeve(name, year = '', s = 600, by = '') {
  const [a, b, c, sun, sea, ...ink] = SKIES[hash(String(name).toLowerCase()) % SKIES.length], out = h('canvas', { width: s, height: s }), x = out.getContext('2d'), u = s / 100, hz = 66 * u; let g = x.createLinearGradient(0, 0, 0, hz); g.addColorStop(0, a); g.addColorStop(.58, b); g.addColorStop(1, c); x.fillStyle = g; x.fillRect(0, 0, s, hz + 1);
  g = x.createRadialGradient(58 * u, hz, 0, 58 * u, hz, 52 * u); g.addColorStop(0, sun); g.addColorStop(.16, sun + 'b0'); g.addColorStop(1, sun + '00'); x.fillStyle = g; x.fillRect(0, 0, s, hz); g = x.createLinearGradient(0, hz, 0, s); g.addColorStop(0, c); g.addColorStop(.22, b); g.addColorStop(1, sea); x.fillStyle = g; x.fillRect(0, hz, s, s - hz);
  x.fillStyle = sun; for (let i = 0; i < 9; i++) { const w = (4 + i * 1.5 - (i % 3) * 2) * u; x.globalAlpha = .75 - i * .07; x.fillRect(58 * u - w / 2 + ((i * 7) % 5 - 2) * u, hz + (1.2 + i * 2.6) * u, w, .9 * u); } x.globalAlpha = 1;
  tape ||= h('canvas'); label(tape, { title: name, by, year }, ink); x.save(); x.translate(50 * u, 50 * u); x.rotate(-.13); const w = (s < 200 ? 88 : 82) * u, k = w * tape.height / tape.width; x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 7 * u; x.shadowOffsetY = 4 * u; x.fillStyle = '#241812'; x.beginPath(); x.roundRect ? x.roundRect(-w / 2, -k / 2, w, k, 2.6 * u) : x.rect(-w / 2, -k / 2, w, k); x.fill(); x.shadowColor = 'transparent';
  for (const [q, f] of [[.268, .75], [.732, .25]]) { const px = (q - .5) * w, py = .03 * k; x.fillStyle = '#4a2817'; x.beginPath(); x.arc(px, py, (.09 + f * .08) * w, 0, 7); x.fill(); x.strokeStyle = '#f3ece0'; x.lineWidth = .018 * w; x.setLineDash([.022 * w, .018 * w]); x.beginPath(); x.arc(px, py, .034 * w, 0, 7); x.stroke(); x.setLineDash([]); } x.drawImage(tape, -w / 2, -k / 2, w, k); x.restore(); return out;
}
const made = new Map();
/** The same picture as an address, for lists. Drawn once and kept. */
export const drawn = (name, year = '', s = 600, by = '') => made.get(name + year + s + by); // only if it exists already
export function sleeve(name, year = '', s = 600, by = '') { const key = name + year + s + by; if (made.has(key)) return made.get(key); const url = drawSleeve(name, year, s, by).toDataURL('image/jpeg', .84); if (made.size > 400) made.clear(); made.set(key, url); return url; }
