// finder.js: the song finder. It runs on a computer and never uploads anything.
//   1. LOOK    walk through a folder or a whole drive and open every audio file just enough to read its tags and length
//   2. CHOOSE  group copies of the same song, keep the best one, and tick the old songs
//   3. PACK    make big files smaller and put everything in .zip packs the phone app can open
import { $, h, icon, setIcon, clock, span, plural, size, toast, chip } from './dom.js';
import { AUDIO, inspect, isOld, notSong, plays, poor, quality, score, groupCopies } from './library.js';
import { readTags } from './tags.js';
import { shrink, worth, guess, lanes } from './shrink.js';
import { zip } from './pack.js';

const main = $('#main'), PACK = 450e6; // bytes per pack: big enough to be few, small enough to copy without trouble
const F = { songs: [], show: 'old', q: '', sort: 'title', before: 2000, save: true, shown: 200, extra: 0, skipped: 0, dead: 0 };
let stop = false;

// ---- 1. Look ---------------------------------------------------------------------------------
const SKIP = /^(\.|\$|node_modules$|windows$|program files|programdata$|appdata$|system volume information$|library$|applications$)/i; // no music of yours lives in these
const isSong = n => AUDIO.test(n) && !/\.mp4$/i.test(n) && !n.startsWith('._'); // .mp4 is nearly always a video
async function* walk(dir, path = dir.name) {
  let it; try { it = dir.values(); for await (const e of it) { if (stop) return; if (e.kind === 'directory') { if (!SKIP.test(e.name)) yield* walk(e, path + '/' + e.name); } else if (isSong(e.name)) yield { path: path + '/' + e.name, open: () => e.getFile() }; else if (/\.(wma|mp4|dat|rm|avi|mkv|vob)$/i.test(e.name)) F.dead++; } } catch { /* a folder we may not open: move on */ }
}
async function pickFolder() {
  if (!window.showDirectoryPicker) return $('#folder').click();
  let d; try { d = await showDirectoryPicker({ id: 'songs', mode: 'read' }); } catch (e) { if (e.name !== 'AbortError') toast('This browser cannot open that folder. Pick a folder inside it.', 5000); return; } look(walk(d));
}
const fromList = files => files.filter(f => !(f.webkitRelativePath || f.path || '').split('/').slice(0, -1).some(p => SKIP.test(p))).filter(f => isSong(f.name) || (/\.(wma|dat|rm)$/i.test(f.name) && F.dead++, false)).map(f => ({ path: f.webkitRelativePath || f.path || f.name, open: async () => f }));

async function look(source) {
  stop = false; Object.assign(F, { songs: [], extra: 0, skipped: 0, shown: 200, q: '' }); if (!Array.isArray(source)) F.dead = 0;
  const count = h('h1', {}, 'Looking for songs'), path = h('p', { class: 'path' }), bar = h('div', { class: 'gauge' }, h('i'));
  main.replaceChildren(h('section', { class: 'busy' }, count, bar, path, h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => { stop = true; } }, 'Stop here and show what you found'))));
  const found = []; let at = 0; for await (const f of source) { found.push(f); if (Date.now() - at > 120) { at = Date.now(); count.textContent = `Found ${plural(found.length, 'song file')}`; path.textContent = f.path; await new Promise(r => setTimeout(r)); } }
  stop = false; if (!found.length) return start('No songs in that folder. Try the folder above it, or the whole drive.');
  let i = 0, n = 0; const list = [], one = async () => { // six files at a time: enough to keep a hard drive busy without thrashing it
    while (i < found.length && !stop) { const f = found[i++]; try { const s = await inspect(await f.open(), f.path); if (!s.dur) F.dead++; else if (notSong(s)) F.skipped++; else list.push(s); } catch { F.dead++; } n++; if (n % 5 === 0 || n === found.length) { count.textContent = `Checked ${n.toLocaleString()} of ${plural(found.length, 'song file')}`; path.textContent = f.path; bar.firstChild.style.width = n / found.length * 100 + '%'; } }
  };
  await Promise.all(Array.from({ length: 6 }, one));
  if (!list.length) return start('Nothing in that folder plays in a browser. WMA and Apple Lossless files have to be converted to MP3 first.');
  F.songs = groupCopies(list).map(g => { const best = g[0], full = k => best[k] || g.find(s => s[k])?.[k] || ''; F.extra += g.length - 1; return { ...best, artist: full('artist'), album: full('album'), year: full('year'), copies: g.length, paths: g.map(s => s.path).join(' ') }; });
  sortOut(); F.show = F.songs.some(s => s.old) ? 'old' : 'all'; for (const s of F.songs) s.on = F.show === 'all' || s.old === true; results();
}
const sortOut = () => { for (const s of F.songs) s.old = isOld({ ...s, path: s.paths }, F.before); };

// ---- 2. Choose -------------------------------------------------------------------------------
function start(note) {
  main.replaceChildren(h('section', { class: 'start' }, h('div', {}, h('h1', {}, 'Find the songs on this computer'), h('p', {}, 'Choose a folder or a whole drive. Nitya checks every song in it, keeps the best copy of each and packs them small for your iPhone.'),
    h('button', { class: 'btn main', id: 'go', onclick: pickFolder }, icon('search'), 'Choose a folder'), h('p', { class: 'note', role: 'status' }, note || 'Nothing is uploaded and nothing on the drive is changed. If the browser says “upload”, it only means this page may read the folder.')), h('img', { src: 'icons/icon-512.png', alt: '', width: 512, height: 512 })));
}
const inView = s => (F.show === 'all' || (F.show === 'old' ? s.old === true : F.show === 'unsure' ? s.old == null : s.old === false)) && (!F.q || `${s.title} ${s.artist} ${s.album} ${s.path}`.toLowerCase().includes(F.q));
const change = s => !plays(s) || (F.save && s.dur < 1500 && worth(s.size, s.dur)); // which songs get re-made as a small MP3
const after = s => change(s) ? Math.min(guess(s.size, s.dur), F.save ? s.size : 1e12) : s.size;
const by = { title: (a, b) => a.title.localeCompare(b.title), best: (a, b) => score(b) - score(a), year: (a, b) => (parseInt(a.year) || 9999) - (parseInt(b.year) || 9999), artist: (a, b) => (a.artist || '\uffff').localeCompare(b.artist || '\uffff') };
let foot, sum;
function results() {
  const n = k => { const s = F.show, q = F.q; F.show = k; F.q = ''; const c = F.songs.filter(inView).length; F.show = s; F.q = q; return c; }, list = h('ul', { class: 'list' }), tab = (k, name) => n(k) || k === 'old' ? chip(`${name} ${n(k).toLocaleString()}`, F.show === k, () => { F.show = k; F.shown = 200; results(); }) : '';
  const left = [F.extra && `${plural(F.extra, 'extra copy').replace('copys', 'copies')} left out`, F.skipped && `${plural(F.skipped, 'short sound or voice note').replace('sound or voice notes', 'sounds and voice notes')} skipped`, F.dead && `${plural(F.dead, 'file')} this browser cannot read (video, WMA or Apple Lossless)`].filter(Boolean).join(', ');
  const all = h('button', { class: 'btn', onclick: () => { const v = F.songs.filter(inView), on = !v.every(s => s.on); v.forEach(s => { s.on = on; }); draw(); } });
  const draw = () => {
    const v = F.songs.filter(inView).sort(by[F.sort]); all.textContent = v.length && v.every(s => s.on) ? 'Untick these' : 'Tick these'; all.disabled = !v.length;
    list.replaceChildren(...v.slice(0, F.shown).map((s, i) => { const id = 's' + i; return h('li', { class: 'row' }, h('input', { type: 'checkbox', class: 'tick', id, checked: s.on, 'aria-label': `Take ${s.title}`, onchange: e => { s.on = e.target.checked; all.textContent = v.every(s => s.on) ? 'Untick these' : 'Tick these'; total(); } }), h('button', { class: 'ib', 'aria-label': `Listen to ${s.title}`, onclick: e => listen(s, e.currentTarget) }, icon(playing === s ? 'pause' : 'play')),
      h('label', { class: 't', htmlFor: id, title: s.path }, h('b', {}, s.title), h('span', {}, [s.artist, s.album, s.year, clock(s.dur)].filter(Boolean).join(', '))), h('div', { class: 'q' }, h('b', {}, poor(s) ? `Low, ${s.kbps} kbps` : quality(s)), s.copies > 1 ? `best of ${s.copies}` : s.kind)); }),
      v.length > F.shown ? h('li', {}, h('button', { class: 'btn', onclick: () => { F.shown += 400; draw(); } }, `Show ${plural(v.length - F.shown, 'more song').replace('more songs', 'more')}`)) : '', !v.length ? h('li', { class: 'note' }, F.q ? 'Nothing matches that search.' : 'No songs here.') : ''); total();
  };
  sum = h('div', { class: 'sum', role: 'status' }); const go = h('button', { class: 'btn main', id: 'pack', onclick: pack }, 'Make the pack');
  foot = h('div', { class: 'foot' }, h('div', {}, sum, h('label', {}, 'Save space', h('input', { type: 'checkbox', class: 'sw', role: 'switch', id: 'small', checked: F.save, onchange: e => { F.save = e.target.checked; total(); } })), go));
  const total = () => { const v = F.songs.filter(s => s.on), a = v.reduce((x, s) => x + s.size, 0), b = v.reduce((x, s) => x + after(s), 0); go.disabled = !v.length; sum.replaceChildren(h('b', {}, v.length ? `${plural(v.length, 'song')} ticked, about ${size(b)}` : 'No songs ticked'), h('span', {}, !v.length ? 'Tick the ones you want on your phone.' : a - b > 1e6 ? `Down from ${size(a)}. Big files become 128 kbps MP3.` : `${span(v.reduce((x, s) => x + s.dur, 0))} of music`)); };
  main.replaceChildren(h('h1', {}, `${plural(F.songs.length, 'song')} found`), h('p', { class: 'note' }, left ? left + '.' : 'No duplicates.'),
    h('div', { class: 'bar' }, h('div', { class: 'chips' }, tab('old', 'Old songs'), tab('unsure', 'Year not known'), tab('new', 'Newer'), tab('all', 'All')), h('select', { class: 'field', id: 'before', 'aria-label': 'What counts as old', onchange: e => { F.before = +e.target.value; const was = new Map(F.songs.map(s => [s, s.old])); sortOut(); for (const s of F.songs) if (s.old !== was.get(s)) s.on = s.old === true; results(); } }, [1980, 1990, 2000].map(y => h('option', { value: y, selected: F.before === y }, 'Old means before ' + y)))),
    h('div', { class: 'bar' }, h('input', { class: 'field', type: 'search', id: 'q', placeholder: 'Search title, singer, film or folder', 'aria-label': 'Search', value: F.q, oninput: e => { F.q = e.target.value.toLowerCase().trim(); F.shown = 200; draw(); } }), h('select', { class: 'field', id: 'sort', 'aria-label': 'Sort by', onchange: e => { F.sort = e.target.value; draw(); } }, [['title', 'Sort by title'], ['artist', 'Sort by singer'], ['year', 'Oldest first'], ['best', 'Best quality first']].map(([v, t]) => h('option', { value: v, selected: F.sort === v }, t))), all, h('button', { class: 'btn', onclick: () => { hush(); start(); } }, 'Another folder')), list, foot); draw();
}
// Listen before you take it.
const au = new Audio(); let playing = null, btn = null;
function hush() { au.pause(); if (btn) setIcon(btn, 'play'); playing = btn = null; }
function listen(s, b) { const same = playing === s; hush(); if (same) return; if (au.src) URL.revokeObjectURL(au.src); au.src = URL.createObjectURL(s.file); playing = s; btn = b; setIcon(b, 'pause'); au.play().catch(() => { hush(); toast('This browser cannot play that one.'); }); } au.onended = hush;

// ---- 3. Pack ---------------------------------------------------------------------------------
const cover = async b => { const i = await createImageBitmap(b), k = Math.min(1, 600 / Math.max(i.width, i.height)), c = h('canvas', { width: i.width * k, height: i.height * k }); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .84))).arrayBuffer()); };
async function make(s) { // the file that goes in the pack
  if (!change(s)) return { blob: s.file, ext: s.file.name.split('.').pop().toLowerCase() };
  const g = await readTags(s.file).catch(() => ({})), art = g.art ? await cover(g.art).catch(() => null) : null, { blob } = await shrink(s.file, { title: s.title, artist: s.artist, album: s.album, year: s.year, art });
  return plays(s) && blob.size >= s.size ? { blob: s.file, ext: s.file.name.split('.').pop().toLowerCase() } : { blob, ext: 'mp3' };
}
async function pack() {
  hush(); stop = false; const todo = F.songs.filter(s => s.on), names = new Set(), packs = [], lost = []; let i = 0, n = 0, box = [], held = 0; const t0 = Date.now(), head = h('h1', {}, 'Making the pack'), bar = h('div', { class: 'gauge' }, h('i')), note = h('p', { class: 'path', role: 'status' });
  main.replaceChildren(h('section', { class: 'busy' }, head, bar, note, h('p', { class: 'note', style: 'margin-top:14px' }, 'Keep this tab open and in front.'), h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => { stop = true; } }, 'Stop and keep what is ready')))); scrollTo(0, 0);
  const seal = async () => { const b = box; box = []; held = 0; if (b.length) packs.push({ n: b.length, blob: await zip(b) }); };
  const name = (s, ext) => { const base = (s.title + (s.artist ? ' - ' + s.artist : '')).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 90) || 'Song', dir = (s.old ? 'Old songs/' : 'Songs/') + s.path.split('/').slice(0, -1).map(d => d + '/').join(''); let p = `${dir}${base}.${ext}`; for (let k = 2; names.has(p.toLowerCase()); k++) p = `${dir}${base} (${k}).${ext}`; names.add(p.toLowerCase()); return p; };
  const one = async () => {
    while (i < todo.length && !stop) { const s = todo[i++]; try { const { blob, ext } = await make(s); box.push({ name: name(s, ext), blob }); held += blob.size; if (held > PACK) await seal(); } catch { lost.push(s); } n++;
      const min = (Date.now() - t0) / n * (todo.length - n) / 60e3; bar.firstChild.style.width = n / todo.length * 100 + '%'; head.textContent = `Packed ${n} of ${plural(todo.length, 'song')}`; note.textContent = n > 5 && min > .5 ? `About ${span(min * 60)} left` : s.title; }
  };
  try { await Promise.all(Array.from({ length: Math.min(3, await lanes()) }, one)); await seal(); } catch (e) { toast('Could not finish the pack: ' + e.message, 7000); return results(); }
  if (!packs.length) { toast('Nothing was packed.', 5000); return results(); } finished(packs, lost);
}
function finished(packs, lost) {
  const file = i => packs.length > 1 ? `Nitya songs ${i + 1}.zip` : 'Nitya songs.zip', links = packs.map((p, i) => h('a', { class: 'btn main', href: URL.createObjectURL(p.blob), download: file(i) }, `Save ${file(i)} (${size(p.blob.size)})`)), app = new URL('./', location.href);
  main.replaceChildren(h('section', { class: 'done' }, h('h1', {}, `${plural(packs.reduce((n, p) => n + p.n, 0), 'song')} ready for your iPhone`), h('div', { class: 'btns' }, links), lost.length ? h('p', {}, `${plural(lost.length, 'song')} could not be converted: ${lost.slice(0, 5).map(s => s.title).join(', ')}${lost.length > 5 ? ' and others' : ''}.`) : '',
    h('h2', {}, 'Get it onto the phone'), h('ol', {}, h('li', {}, 'Save the pack above.'), h('li', {}, 'On Windows, open ', h('a', { href: 'https://www.icloud.com/iclouddrive', target: '_blank', rel: 'noopener' }, 'icloud.com/iclouddrive'), ' and drop the pack in. On a Mac, use AirDrop.'), h('li', {}, 'On the iPhone, open Nitya from its Home Screen icon and tap the plus.'), h('li', {}, 'Tap Song files and choose the pack. Every song in it is added at once.'), h('li', {}, 'Delete the pack from iCloud Drive and Files afterwards, or it takes up the space twice.')),
    h('p', { style: 'margin-top:18px' }, 'The app is at ', h('a', { href: app.href, }, app.host + app.pathname), '.'), h('div', { class: 'btns', style: 'margin-top:26px' }, h('button', { class: 'btn', onclick: results }, icon('back'), 'Back to the list'))));
  links[0].click(); scrollTo(0, 0);
}

// ---- Wiring ----------------------------------------------------------------------------------
$('#folder').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; F.dead = 0; if (f.length) look(fromList(f)); });
let depth = 0; addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { depth++; $('#drop').hidden = false; } }); addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('#drop').hidden = true; } }); addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', async e => {
  e.preventDefault(); depth = 0; $('#drop').hidden = true; F.dead = 0; const roots = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), out = [];
  const go = async n => { if (n.isFile) { const f = await new Promise((a, b) => n.file(a, b)); f.path = n.fullPath.slice(1); out.push(f); } else if (!SKIP.test(n.name)) { const r = n.createReader(); for (let l; (l = await new Promise((a, b) => r.readEntries(a, b))).length;) for (const c of l) await go(c).catch(() => {}); } }; for (const r of roots) await go(r).catch(() => {}); if (out.length) look(fromList(out));
});
addEventListener('beforeunload', e => { if ($('.busy')) e.preventDefault(); });
start(); if (/^(localhost|127\.)/.test(location.hostname)) window.finder = { F, look, walk }; // for tests only
