// app.js: the conductor. It holds the state (what is in the queue, what is liked) and connects the buttons
// to the engine. Sound lives in engine.js, storage in store.js, Google Drive in cloud.js and sync.js, the home shelves in
// shelves.js, YouTube in yt-view.js, and the moving background in scene.js.
import { $, h, icon, setIcon, clock, span, plural, size, toast, chip } from './dom.js';
import * as store from './store.js';
import { readTags, parseLrc } from './tags.js';
import { AUDIO, isOld, lengthOf } from './library.js';
import { unzip } from './pack.js';
import { shrink, worth, guess } from './shrink.js';
import { Engine, analyse, toWav, BANDS, PRESETS } from './engine.js';
import { Halo } from './halo.js';
import { YouTube } from './youtube.js';
import { Sync, onPhone, bytes } from './sync.js';
import { returned } from './google.js';
import { parsePath, copyKey, isJukebox, fold } from './names.js';
import { classic } from './classics.js';
import { PICKS, pick as mix } from './picks.js';
import { digest, sleeve, inksOf } from './covers.js';
import * as folders from './folders.js';
import { Scene } from './scene.js';
import { cloud } from './cloud.js';
import { shelves } from './shelves.js';
import { ytView } from './yt-view.js';

const fill = r => r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%');
const shuffled = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const PREVIEW = !!window.claude || self.origin === 'null' || /claude/.test(location.hostname); // inside a Claude artifact
const IN_TAB = IOS && navigator.standalone === false && !PREVIEW; // an iPhone keeps a Safari tab's songs apart from the installed app's
const calm = matchMedia('(prefers-reduced-motion: reduce)');
// Picking a whole folder works on every computer, and on an iPhone from iOS 18.4.
const FOLDERS = 'webkitdirectory' in HTMLInputElement.prototype && (!IOS || (([, a, b]) => a > 18 || (a == 18 && b >= 4))(/OS (\d+)_(\d+)/.exec(navigator.userAgent) || [0, 99, 0]));

// ---- State ----------------------------------------------------------------------------------
const tracks = new Map(), lists = new Map();
const P = { // preferences, saved to disk
  ver: 3, names: 0, src: 'old', before: 2000, back: 'apricot', motion: true, drive: null, repeat: 'all', shuffle: true, volume: .9, muted: false, speed: 1, eq: [...PRESETS['Car cabin']], eqOn: true, preset: 'Car cabin', custom: {},
  leveler: false, even: true, crossfade: 0, autoResume: true, studio: !IOS, viz: 'halo', sort: 'added', clientId: '', audioFirst: true, awake: true,
};
const S = { queue: [], pos: -1, orig: null, panel: null, lib: { tab: 'songs', q: '', show: 'all', list: null, dir: '', shown: 150 }, sleep: null, counted: false, k: 0 };
const today = () => new Date().getDay();
let saveT; const save = now => { clearTimeout(saveT); saveT = setTimeout(() => store.put('kv', 'prefs', P).catch(() => {}), now ? 0 : 250); };
const saveTrack = t => store.put('tracks', t.id, t).catch(() => {});
const saveSession = () => store.put('kv', 'session', { ids: S.queue.map(q => q.id), pos: S.pos, time: eng.time, orig: S.orig?.map(q => q.id) || null }).catch(() => {});

// ---- Song files -----------------------------------------------------------------------------
const urls = new Map();
/** Turn a stored song into a URL the <audio> element can play. Keeps the last few ready. */
async function urlFor(t) {
  if (urls.has(t.id)) { const u = urls.get(t.id); urls.delete(t.id); urls.set(t.id, u); return u; }
  if (!onPhone(t)) try { await sync.fetch(t); } catch (e) { if (e.name !== 'AbortError' || S.wait?.t !== t) throw e; await sync.fetch(t); } // still in Drive: bring it here first. Dropped a moment ago but wanted again: ask again
  const blob = await blobOf(t); if (!blob) throw new Error('file missing');
  const u = URL.createObjectURL(blob); urls.set(t.id, u);
  while (urls.size > 5) { const [id, old] = urls.entries().next().value; if (eng.decks.some(d => d.track?.id === id)) break; URL.revokeObjectURL(old); urls.delete(id); }
  return u;
}
const blobOf = t => store.get('blobs', t.id);
const eng = new Engine(urlFor), halo = new Halo($('#halo'), eng), yt = new YouTube(), sync = new Sync(tracks);

// No cover in the file? The song gets a printed sleeve with its film's name, or its own name when the film is not known.
const STOCK = ['radio', 'cassette', 'vinyl', 'horn'];
const stock = t => { let n = 0; for (const c of t?.id || '') n = (n * 31 + c.codePointAt(0)) >>> 0; return `art/${STOCK[n % 4]}.jpg`; };
const arts = new Map();
async function artOf(t) { // full-size cover
  if (!t?.hasArt) return t ? sleeve(t.album || t.title, t.album ? t.year : '') : stock(t); if (arts.has(t.id)) return arts.get(t.id);
  const b = await store.get('art', t.id); if (!b) return t.thumb || stock(t); const u = URL.createObjectURL(b); arts.set(t.id, u); return u;
}
const thumbOf = t => t.thumb || sleeve(t.album || t.title, t.album ? t.year : '', 112);

async function addFiles(list, copy) {
  let files = [...list]; const packs = files.filter(f => /\.zip$/i.test(f.name));
  if (packs.length) { toast('Opening the pack', 60000); files = files.filter(f => !packs.includes(f)); for (const z of packs) try { files.push(...await unzip(z, /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|webm|aiff?|lrc)$/i)); } catch (e) { toast(e.message, 6000); await new Promise(r => setTimeout(r, 2500)); } }
  const songs = files.filter(f => AUDIO.test(f.name) || f.type.startsWith('audio/')), lrc = files.filter(f => /\.lrc$/i.test(f.name));
  if (!songs.length && !lrc.length) return toast('No audio files in there. MP3, M4A, FLAC and WAV all work, and so do packs from the song finder.');
  const weight = songs.reduce((n, f) => n + f.size, 0); if (weight > 2e9 && !copy) return sheet(`Copy ${size(weight)} into the app?`, h('p', { class: 'note' }, `That is ${plural(songs.length, 'song')}, and the copy takes the same space again on this device. For a collection this big, upload the folder to Google Drive and link it. It then plays here and on your phone.`), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => { dlg.close(); cloudUI.drive({ choose: true }); } }, 'Link Google Drive'), h('button', { class: 'btn', onclick: () => { dlg.close(); addFiles(files, true); } }, `Copy ${size(weight)}`)));
  const fresh = []; let dup = 0, full = false, i = 0;
  for (const f of songs) {
    if (songs.length > 3) toast(`Adding ${++i} of ${songs.length}`, 60000);
    let n = 5381; for (const c of f.name + '|' + f.size) n = (n * 33 ^ c.codePointAt(0)) >>> 0; const id = 'f-' + n.toString(36) + f.size.toString(36);
    if (tracks.has(id)) { dup++; continue; }
    const g = await readTags(f), path = f.path || f.webkitRelativePath || '', p = parsePath(path || f.name), sure = g.titled || !p.film; // tags first, then the file and folder names
    const t = { id, title: sure ? g.title : p.title, artist: (sure && g.artist) || p.singer, album: g.album || p.film, year: g.year || p.year, genre: g.genre || '', dur: 0, liked: false, plays: 0, last: 0, added: Date.now() + fresh.length, lyrics: g.lyrics || '', synced: g.synced || null, file: f.name, path, size: f.size };
    if (g.art) try { const a = await digest(g.art); Object.assign(t, { thumb: a.thumb, hasArt: true }); await store.put('art', id, a.cover); } catch { /* unreadable cover: use a stock one */ }
    try { const b = new Blob([await f.arrayBuffer()], { type: f.type || 'audio/mpeg' }); t.dur = await lengthOf(b); await store.put('blobs', id, b); } catch { full = true; store.del('art', id); break; }
    tracks.set(id, t); await saveTrack(t); fresh.push(t);
  }
  for (const f of lrc) { const base = f.name.replace(/\.lrc$/i, '').toLowerCase(), t = [...tracks.values()].find(t => (t.file || '').replace(/\.[^.]+$/, '').toLowerCase() === base); if (t) { t.synced = parseLrc(await f.text()); await saveTrack(t); } }
  const olds = fresh.filter(old).length;
  toast(full ? `This device is out of space. Added ${plural(fresh.length, 'song')}. Settings can make them smaller.` : fresh.length ? `Added ${plural(fresh.length, 'song')}${olds ? `, ${olds} of them old songs` : ''}.` : dup ? 'You already have those songs.' : 'Lyrics added.', 5000);
  if (fresh.length && !eng.playing && !eng.track) cueSrc(); refresh(); if (!IOS) measure(fresh);
}
/** Measure loudness and draw the waveform, one song at a time. An iPhone only measures the song on screen, to save battery. */
let measuring = Promise.resolve();
const measure = l => { for (const t of l) if (!t.peaks && onPhone(t)) measuring = measuring.then(async () => { try { const r = await analyse(await blobOf(t)); if (!r) return; Object.assign(t, { peaks: r.peaks, gain: r.gain, dur: t.dur || r.dur }); saveTrack(t); if (eng.track?.id === t.id) { eng.apply(); drawWave(); } } catch { /* no waveform for this one */ } }); };

// ---- Queue ----------------------------------------------------------------------------------
const entry = id => ({ k: ++S.k, id });
const cur = () => tracks.get(S.queue[S.pos]?.id);
/** The song on screen: the one you asked for, even while its file is still on the way and the old one plays on. */
const shown = () => S.wait?.t || cur() || eng.track;
/** Old or not: what you marked by hand wins, then the rule in library.js. */
const memo = new WeakMap(); // asked for every song on every redraw, so remember the answer until the details change
const old = t => { if (t.old != null) return t.old; const k = [P.before, t.title, t.artist, t.album, t.year, t.path].join('|'); let m = memo.get(t); if (m?.k !== k) memo.set(t, m = { k, v: isOld(t, P.before) === true }); return m.v; };
/** One copy of each song. A saved copy wins, because it starts at once. Among songs still in Drive a normal MP3 wins: an 80 MB
 *  FLAC keeps you waiting, and a 1 MB file sounds thin. */
const rank = t => (onPhone(t) ? 100 : 0) + (t.size > 15e6 ? 1 : t.size > 2.5e6 ? 3 : t.size > 1.3e6 ? 2 : 0), keyOf = new WeakMap();
function once(l) { const at = new Map(), out = []; for (const t of l) { let m = keyOf.get(t); const k = t.title + '|' + t.album; if (m?.k !== k) keyOf.set(t, m = { k, v: copyKey(t) }); const i = at.get(m.v); if (i == null) { at.set(m.v, out.length); out.push(t); } else if (rank(t) > rank(out[i])) out[i] = t; } return out; }
/** The same famous song spelled two ways, or cut in two versions, counts once here. */
const one = l => { const at = new Map(), out = []; for (const t of l) { const c = classic(t); if (!c) { out.push(t); continue; } const i = at.get(c); if (i == null) { at.set(c, out.length); out.push(t); } else if (rank(t) > rank(out[i])) out[i] = t; } return out; };
/** The songs worth starting with: the famous ones of old Telugu films, what you liked, and what you play most. */
const best = () => one(once([...tracks.values()].filter(t => !isJukebox(t.file || '') && !/\.wma$/i.test(t.file || '') && (classic(t) || t.liked || t.plays > 2)))).sort((a, b) => (parseInt(a.year) || 3000) - (parseInt(b.year) || 3000) || (a.album || '').localeCompare(b.album || ''));
/** The chips on the home screen. Each one is a name and the songs behind it. */
const SOURCES = () => [...(songsOf('best').length > 11 ? [{ id: 'best', name: 'Best of yours' }] : []), { id: 'old', name: 'Old songs' }, { id: 'liked', name: 'Liked' }, { id: 'all', name: 'All songs' }, ...([...tracks.values()].some(t => !onPhone(t)) ? [{ id: 'here', name: 'Saved here' }] : []), ...(P.src.startsWith('dir:') ? [{ id: P.src, name: folderTitle(P.src.slice(4)) }] : /^\d{4}/.test(P.src) ? [{ id: P.src, name: yearsName(P.src) }] : mix(P.src) ? [mix(P.src)] : []), ...[...lists.values()].map(x => ({ id: x.id, name: x.name }))];
const folderTitle = path => folders.find(folders.tree(tracks.values()), path)?.name || path.split('/').pop();
function songsOf(id) {
  if (id.startsWith('dir:')) { const at = id.slice(4) + '/'; return folders.inOrder([...tracks.values()].filter(t => t.path?.startsWith(at))); }
  if (/^\d{4}/.test(id)) { const [a, b = a] = id.split('-').map(Number); return once([...tracks.values()].filter(t => t.year >= a && t.year <= b && !isJukebox(t.file || ''))).sort((x, y) => x.year - y.year); }
  if (id === 'best') return best(); if (mix(id)) return once([...tracks.values()].filter(mix(id).of)).sort((a, b) => (parseInt(a.year) || 3000) - (parseInt(b.year) || 3000));
  if (lists.has(id)) return lists.get(id).ids.map(i => tracks.get(i)).filter(Boolean);
  const l = [...tracks.values()].sort((a, b) => a.added - b.added); return id === 'old' ? once(l.filter(old)) : id === 'liked' ? l.filter(t => t.liked) : id === 'here' ? l.filter(onPhone) : once(l);
}
/** The chosen source, or all songs when that one is empty or was deleted. */
const src = () => (P.src === 'old' && songsOf('old').length) || P.src === 'liked' || lists.get(P.src)?.ids.length || (/^(dir:|here$|best|\d{4})/.test(P.src) && songsOf(P.src).length) ? P.src : 'all';
/** "1955" or "1950s" for a stretch of the year dial. */
const yearsName = id => { const [a, b] = id.split('-').map(Number); return !b || a === b ? String(a) : a % 10 === 0 && b === a + 9 ? a + 's' : `${a} to ${b}`; };
/** Where to begin: a song that can play right now. In Drive and signed out, that means one saved on this device. */
const startAt = l => { const ok = l.map((t, i) => sync.can(t) ? i : -1).filter(i => i >= 0); return !ok.length ? 0 : P.shuffle ? ok[Math.floor(Math.random() * ok.length)] : ok[0]; };
function setQueue(ids, pos = 0) { S.queue = ids.map(entry); S.pos = ids.length ? pos : -1; S.orig = null; if (P.shuffle && ids.length) { S.orig = [...S.queue]; const c = S.queue[pos]; S.queue = [c, ...shuffled(S.queue.filter(q => q !== c))]; S.pos = 0; } }
/** Line up the chosen source without starting it. */
function cueSrc() { const l = songsOf(src()); setQueue(l.map(t => t.id), startAt(l)); renderFlow(); const t = cur(); S.wait = null; if (t && onPhone(t)) eng.load(t, { play: false }); else paint(); }
async function playSrc(id = src()) {
  P.src = id; save(); const l = songsOf(id); if (!l.length) return toast(id === 'liked' ? 'No liked songs yet. Tap the heart on a song you love.' : 'No songs here yet.'); toTop(); setQueue(l.map(t => t.id), startAt(l)); renderFlow(); renderHome(); await playAt(S.pos);
}
/** Play these songs in this order, starting at one of them. */
function playList(ids, i, shuffle = P.shuffle && i == null) { const l = ids.map(id => tracks.get(id)).filter(Boolean), was = P.shuffle; if (!l.length) return; toTop(); if (i == null) i = shuffle ? startAt(l) : Math.max(0, l.findIndex(t => sync.can(t))); P.shuffle = shuffle; setQueue(l.map(t => t.id), i); P.shuffle = was; renderFlow(); return playAt(S.pos); }
async function playAt(i, opt = {}) {
  const t = tracks.get(S.queue[i]?.id); if (!t) return; if (!sync.can(t)) { const was = S.pos; if (!eng.playing) { S.pos = i; paint(); centre(i); } else centre(was); return cloudUI.needDrive(t); }
  S.pos = i; S.counted = false; S.wait = onPhone(t) ? null : { t }; sync.only(soon()); centre(i); paint(); // the screen answers before the file is here
  await eng.load(t, { play: true, ...opt });
}
/** The songs coming up. Close to the end of Google's hour, look further ahead, so the music outlives the pass. */
const LOOK = 4, far = () => sync.minutes < 12 ? 15 : LOOK;
const soon = () => { const n = S.queue.length, ids = new Set(); for (let k = 0; k <= Math.min(far(), n - 1); k++) ids.add(S.queue[(S.pos + k) % n].id); return ids; };
/** Where the music goes next: {i} is its place in the queue, {ready} is a song further on that is already here. Songs that are only
 *  in Drive are passed over when there is no signal or no sign-in. i is -1 when no OTHER song can play. */
function look(auto) {
  const n = S.queue.length; let i = -1;
  for (let k = 1; k < n; k++) { const j = S.pos + k; if (j >= n && auto && P.repeat !== 'all') break; const t = tracks.get(S.queue[j % n].id); if (i < 0 && sync.can(t)) i = j % n; if (i >= 0 && onPhone(t)) return { i, ready: j % n }; } return { i, ready: -1 };
}
const nextIndex = auto => auto && P.repeat === 'one' ? S.pos : (i => i < 0 && auto && P.repeat === 'all' && sync.can(cur()) ? S.pos : i)(look(auto).i);
/** Fetch the next songs while this one plays. Two at a time and in order, so the very next one is always first to arrive. */
let lanes = 0;
async function ahead() {
  if (lanes > 1 || !sync.ready) return; lanes++;
  try { for (;;) { const t = [...soon()].map(id => tracks.get(id)).find(t => t && !onPhone(t) && !sync.wait.has(t.id) && !(t.no > Date.now() - 6e5)); if (!t || !sync.ready) break; if (lanes < 2) ahead(); try { await sync.fetch(t); } catch (e) { if (e.name !== 'AbortError') t.no = Date.now(); } } } finally { lanes--; } // `no`: Drive would not send it, so leave it alone for ten minutes
}
/** Forward. A song that must be fetched makes you wait, so in three cases a ready one further on goes first: the phone is locked, the
 *  queue is shuffled, or a song just ended. The ones passed over keep their turn right after it. */
function next(auto, opt) {
  if (!S.queue.length) return; if (auto && P.repeat === 'one') return playAt(S.pos, opt); let { i, ready } = look(auto);
  if (i < 0) return stuck(auto);
  if (i !== ready && ready >= 0 && (auto || P.shuffle || document.hidden)) { const [q] = S.queue.splice(ready, 1); if (ready < S.pos) S.pos--; S.queue.splice(i = S.pos + 1, 0, q); soonFor = null; renderFlow(); }
  else if (i === 0 && P.shuffle && S.queue.length > 2 && S.pos > 0) { S.queue = shuffled(S.queue); renderFlow(); } return playAt(i, opt);
}
/** No other song in the queue can play now. */
function stuck(auto) {
  const n = S.queue.length, need = n > 1 && tracks.get(S.queue[(S.pos + 1) % n].id); if (auto && P.repeat === 'all' && cur() && sync.can(cur())) return playAt(S.pos); if (auto) { eng.pause(); return eng.seek(0); }
  if (!need) return eng.seek(0); // the queue is one song long
  if (!document.hidden) return cloudUI.needDrive(need); const l = [...tracks.values()].filter(t => onPhone(t) && t !== cur()); // locked, so nobody can sign in: any saved song beats silence
  if (l.length) { S.queue.splice(S.pos + 1, 0, entry(l[Math.floor(Math.random() * l.length)].id)); renderFlow(); return playAt(S.pos + 1); } S.locked = true; mediaSession();
}
function prev() { const n = S.queue.length; if (!n || (eng.time > 4 && !S.wait)) return eng.seek(0); for (let k = 1; k <= n; k++) { const i = (S.pos - k + n) % n; if (sync.can(tracks.get(S.queue[i].id))) return playAt(i); } }
/** Play, from any button: carries on with the song on screen, fetching it if it never arrived. */
function play() { const t = cur(); if (S.wait) return; if (t && eng.track?.id !== t.id) return playAt(Math.max(0, S.pos)); return eng.play(); }
function pause() { S.wait = null; eng.pause(); paint(); }
function toggle() { if (eng.playing || S.wait) pause(); else if (eng.track) play(); else if (S.queue.length) playAt(Math.max(0, S.pos)); else if (tracks.size) playSrc(); else pick(); }
function setShuffle(on) {
  P.shuffle = on; const c = S.queue[S.pos];
  if (on) { S.orig = [...S.queue]; S.queue = c ? [c, ...shuffled(S.queue.filter(q => q !== c))] : shuffled(S.queue); S.pos = c ? 0 : -1; }
  else if (S.orig) { const have = new Set(S.queue), o = S.orig.filter(q => have.has(q)); S.queue = [...o, ...S.queue.filter(q => !o.includes(q))]; S.pos = S.queue.indexOf(c); S.orig = null; }
  save(); renderModes(); renderFlow(); refresh(); toast(on ? 'Shuffle on' : 'Shuffle off, original order restored', 1600);
}
function cycleRepeat() { P.repeat = { off: 'all', all: 'one', one: 'off' }[P.repeat]; eng.loopOne = P.repeat === 'one'; save(); renderModes(); renderFlow(); toast({ off: 'Repeat off', all: 'Repeating the queue', one: 'Repeating this song' }[P.repeat], 1600); }
function enqueue(id, now) { const q = entry(id); if (now && S.pos >= 0) S.queue.splice(S.pos + 1, 0, q); else S.queue.push(q); S.orig?.push(q); if (S.pos < 0) { S.pos = 0; eng.load(cur(), { play: false }); } renderFlow(); refresh(); saveSession(); toast(now ? 'Plays next' : 'Added to the queue', 1600); }
function dequeue(i) { const was = i === S.pos, on = eng.playing; const [q] = S.queue.splice(i, 1); if (S.orig) S.orig = S.orig.filter(x => x !== q); if (i < S.pos) S.pos--; if (was) { if (S.pos >= S.queue.length) S.pos = S.queue.length - 1; const t = cur(); if (t) eng.load(t, { play: on }); else { eng.pause(); eng.deck.track = null; paint(); } } renderFlow(); refresh(); saveSession(); }
const petals = () => scene.flowers(inksOf(shown()?.album || shown()?.title || '')[2]);
function like(t = shown()) { if (!t) return; t.liked = !t.liked; saveTrack(t); if (t.liked) petals(); paint(); refresh(); toast(t.liked ? 'Liked' : 'Removed from liked', 1400); }

// ---- Engine events --------------------------------------------------------------------------
eng.addEventListener('track', () => { const t = eng.track; S.wait = null; S.locked = false; paint(); if (eng.playing) scene.flowers(); drawWave(); mediaSession(); centre(S.pos); if (IOS && !document.hidden) measure([t]); ahead(); if (S.panel === 'queue' || S.panel === 'library' || S.panel === 'lyrics') refresh(); saveSession(); });
eng.addEventListener('state', () => { paintPlay(); halo.run(eng.playing); position(); if (!eng.playing && eng.track) saveSession(); }); // save now: a phone may close the app without telling it
eng.addEventListener('meta', () => { const t = eng.track; if (t && !t.dur) { t.dur = eng.duration; saveTrack(t); } paintTime(); position(); });
let lastSave = 0;
eng.addEventListener('time', () => {
  paintTime(); const t = eng.track; if (!t) return;
  if (!S.counted && (eng.time > 30 || eng.time > eng.duration / 2) && eng.playing) { S.counted = true; t.plays++; t.last = Date.now(); saveTrack(t); }
  // The sleep timer compares clock times because browsers slow down timers while the screen is off.
  if (S.sleep?.at && Date.now() >= S.sleep.at) { S.sleep = null; eng.fadeAndPause(10); paintTags(); }
  if (Date.now() - lastSave > 5000) { lastSave = Date.now(); saveSession(); position(); } if (S.panel === 'lyrics') followLyrics();
});
eng.addEventListener('ended', () => { if (S.wait) return; /* the next one is on its way */ if (S.sleep?.song) { S.sleep = null; paintTags(); eng.pause(); return; } if (P.repeat === 'one') { eng.seek(0); return eng.play(); } next(true); });
// On an iPhone the song on repeat loops by itself, so count each round here.
eng.addEventListener('looped', () => { S.counted = false; if (S.sleep?.song) { S.sleep = null; paintTags(); eng.pause(); eng.seek(0); } });
let soonFor; eng.addEventListener('soon', () => { const q = S.queue[S.pos]; if (S.wait || soonFor === q) return; soonFor = q; const i = nextIndex(true); if (i >= 0 && i !== S.pos) eng.prepare(tracks.get(S.queue[i].id)); });
eng.addEventListener('crossfade', e => { if (S.wait || P.repeat === 'one' || S.sleep?.song || S.queue.length < 2 || nextIndex(true) < 0) return; next(true, { fade: e.detail }); });
eng.addEventListener('cut', () => { paintPlay(); if (document.visibilityState === 'visible') toast(P.autoResume ? 'Something else took the audio. It resumes when you come back here.' : 'Something else took the audio. Tap play to go on.'); });
eng.addEventListener('resumed', e => toast(`Resumed because ${e.detail}`, 2200));
eng.addEventListener('blocked', () => { paintPlay(); toast('Tap play to begin. Browsers need one tap before sound.'); });
let fails = 0; eng.addEventListener('playing', () => { fails = 0; });
let drawT; const soonDraw = () => { clearTimeout(drawT); drawT = setTimeout(() => refresh(), 700); };
sync.addEventListener('part', e => { if (S.wait?.t === e.detail) paintTime(); }); sync.addEventListener('named', () => { flow.replaceChildren(); renderFlow(); paint(); refresh(); });
sync.addEventListener('song', e => { if (!IOS) measure([e.detail]); for (const li of S.cards || []) if (li.track === e.detail) undress(li); if (eng.track === e.detail) paint(); soonDraw(); });
sync.addEventListener('job', () => shelfUI.job()); sync.addEventListener('saved', e => { const d = e.detail; toast(`Saved ${d.name}: ${plural(d.n, 'song')} on this device.${d.lost ? ` ${d.lost} could not be fetched.` : ''}`, 6000); refresh(); });
eng.addEventListener('fail', async e => {
  const t = e.detail; if (!t) return; S.wait = null; paint(); if (!onPhone(t)) { if (!sync.ready && !document.hidden) { eng.pause(); return cloudUI.needDrive(t); } toast(`Drive did not send “${t.title}”.`, 4000); if (++fails < 4) next(true); else { eng.pause(); fails = 0; } return; }
  if (!t.repacked && t.size < 60 << 20) { // format fallback: decode it ourselves and store a WAV copy
    t.repacked = true; toast(`Converting “${t.title}” to a format this device can play`, 8000);
    try { const w = await toWav(await blobOf(t)); await store.put('blobs', t.id, w); URL.revokeObjectURL(urls.get(t.id)); urls.delete(t.id); saveTrack(t); toast('Converted'); return eng.load(t, { play: true }); } catch { /* cannot decode either */ }
  }
  toast(`This device cannot play “${t.title}”. Convert it to MP3 or M4A and add it again.`, 6000); if (++fails < Math.min(4, S.queue.length)) next(true); else { eng.pause(); fails = 0; }
});

// ---- Lock screen, car display and headset buttons ---------------------------------------------
const MS = navigator.mediaSession;
async function mediaSession() {
  const t = eng.track; if (!MS || !t || !window.MediaMetadata) return; const by = S.locked ? 'Open Nitya to sign in to Drive' : t.artist || t.album || 'Nitya'; const src = new URL(await artOf(t), location.href).href; if (eng.track !== t) return;
  MS.metadata = new MediaMetadata({ title: t.title, artist: by, album: t.album || 'Nitya', artwork: [{ src, sizes: '600x600', type: 'image/jpeg' }] });
}
function position() { if (!MS) return; MS.playbackState = eng.playing ? 'playing' : eng.track ? 'paused' : 'none'; const d = eng.duration; if (d > 0) try { MS.setPositionState({ duration: d, playbackRate: P.speed, position: Math.min(eng.time, d) }); } catch { /* old browser */ } }
/** iPhones show either skip buttons or previous/next, never both, and may forget them until sound is running. So: no skip
 *  buttons there, and register again each time a song starts. */
const keys = () => { if (MS) for (const [a, f] of Object.entries({ play, pause, stop: pause, nexttrack: () => next(false), previoustrack: prev, seekto: d => eng.seek(d.seekTime), seekforward: IOS ? null : d => eng.seek(eng.time + (d.seekOffset || 10)), seekbackward: IOS ? null : d => eng.seek(eng.time - (d.seekOffset || 10)) })) try { MS.setActionHandler(a, f); } catch { /* not supported here */ } };
keys(); eng.addEventListener('state', () => { if (IOS && eng.playing) keys(); });

// ---- Painting -------------------------------------------------------------------------------
const BACKS = { // name, ground, deep, then the silk: shadow, cloth, lit side, two companions
  apricot: ['Apricot', '#ffa552', '#e8752a', '#f6812f', '#ffa959', '#ffdfbf', '#ffc443', '#ff8f7d'], marigold: ['Marigold', '#ffb93d', '#ee8a1f', '#f9a024', '#ffbd49', '#ffe6ae', '#ffd966', '#ff9d58'], coral: ['Coral', '#ff9a73', '#e4603f', '#f87c55', '#ffa07c', '#ffd9c8', '#ffb765', '#ff90a8'], lotus: ['Lotus', '#ff9fae', '#e2577b', '#f4809a', '#ffa6b4', '#ffe1e3', '#ffbd7e', '#e9a6de'],
  ember: ['Ember', '#7a2c10', '#3a1005', '#52190a', '#7c2e0f', '#a04a1e', '#8a3a0c', '#6d1f2c', 'dark'], midnight: ['Midnight', '#33205c', '#150a2e', '#1f1240', '#36225f', '#6a3f86', '#7a2f45', '#24407a', 'dark'],
};
let INK = '52,19,2';
function paintBack() { const [, g, d, ...rest] = BACKS[P.back] || BACKS.apricot, dark = rest[5], e = document.documentElement, r = e.style; r.setProperty('--ground', g); r.setProperty('--deep', d); if (dark) e.dataset.tone = 'dark'; else delete e.dataset.tone; INK = dark ? '255,233,207' : '52,19,2'; halo.ink = dark ? '255,214,170' : '255,250,240'; $('meta[name=theme-color]').content = g; scene.tone(rest.slice(0, 5), dark); halo.draw(); drawWave(); }
function paint() {
  const t = shown(); $('#n-title').textContent = t?.title || 'Nothing playing'; $('#n-artist').textContent = t ? about(t) : ''; $('.dock').classList.toggle('busy', !!S.wait); if (t) $('#n-art').src = thumbOf(t); $('#n-art').hidden = !t;
  $('#b-like').setAttribute('aria-pressed', !!t?.liked); setIcon($('#b-like'), t?.liked ? 'hearted' : 'heart'); document.title = t && eng.playing ? `${t.title} · Nitya` : 'Nitya'; paintTime(); paintPlay(); paintTags();
}
/** "Missamma, 1955": who sings it when that is known, then the film. */
const about = t => [t.artist, t.album && fold(t.album) !== fold(t.artist) ? t.album : '', t.year].filter(Boolean).slice(0, 2).join(', ');
function paintPlay() { const p = eng.playing || !!S.wait; setIcon($('#b-play'), p ? 'pause' : 'play'); $('#b-play').setAttribute('aria-label', p ? 'Pause' : 'Play'); }
const seek = $('#seek'); let dragging = false;
function paintTime() { if (S.wait) { const p = sync.part(S.wait.t); $('#t-now').textContent = p ? `From Drive, ${Math.round(p * 100)}%` : 'Getting it from Drive'; $('#t-end').textContent = S.wait.t.dur ? clock(S.wait.t.dur) : ''; seek.value = 0; $('.dock').style.setProperty('--got', p); return drawWave(p); }
  if (eng.track && cur() && eng.track.id !== cur().id) { $('#t-now').textContent = '0:00'; $('#t-end').textContent = cur().dur ? clock(cur().dur) : ''; seek.value = 0; return drawWave(0); } const d = eng.duration, t = dragging ? seek.value / 1000 * d : eng.time; $('#t-now').textContent = clock(t); $('#t-end').textContent = clock(d); if (!dragging) seek.value = d ? t / d * 1000 : 0; seek.setAttribute('aria-valuetext', `${clock(t)} of ${clock(d)}`); drawWave(d ? t / d : 0); }
function paintTags() { const a = []; if (P.speed !== 1) a.push(P.speed + '×'); if (S.sleep) a.push(S.sleep.song ? 'Stops after this song' : `Stops in ${Math.max(1, Math.ceil((S.sleep.at - Date.now()) / 60e3))} min`); $('#t-tags').textContent = a.join(', '); }
let waveAt = 0; const wave = $('#wave');
function drawWave(p = waveAt) {
  waveAt = p; const r = wave.getBoundingClientRect(); if (!r.width) return; const d = Math.min(2, devicePixelRatio || 1), W = Math.round(r.width * d), H = Math.round(r.height * d); if (wave.width !== W || wave.height !== H) { wave.width = W; wave.height = H; }
  const x = wave.getContext('2d'), n = Math.max(24, Math.floor(r.width / 5)), pk = shown()?.peaks, bw = W / n; x.clearRect(0, 0, W, H);
  for (let i = 0; i < n; i++) { let v = 6; if (pk) { const a = Math.floor(i / n * pk.length), b = Math.max(a + 1, Math.ceil((i + 1) / n * pk.length)); v = Math.max(...pk.slice(a, b)); } const l = Math.max(3 * d, v / 100 * H * .92); x.fillStyle = `rgba(${INK},${(i + .5) / n <= p ? 1 : .3})`; x.beginPath(); x.roundRect ? x.roundRect(i * bw + bw * .2, (H - l) / 2, bw * .6, l, bw * .3) : x.rect(i * bw + bw * .2, (H - l) / 2, bw * .6, l); x.fill(); }
}
function renderModes() { const s = $('#b-shuffle'), r = $('#b-repeat'); s.setAttribute('aria-pressed', P.shuffle); s.setAttribute('aria-label', 'Shuffle: ' + (P.shuffle ? 'on' : 'off')); r.setAttribute('aria-pressed', P.repeat !== 'off'); r.setAttribute('aria-label', 'Repeat: ' + { off: 'off', all: 'queue', one: 'this song' }[P.repeat]); setIcon(r, P.repeat === 'one' ? 'repeat1' : 'repeat'); }
function renderHome() {
  shelfUI.draw();
  const id = src(), l = songsOf(id), has = tracks.size > 0, sec = l.reduce((n, t) => n + (t.dur || 0), 0); $('#home').hidden = $('#sources').hidden = !has; if (!has) return;
  const list = lists.get(id); const dir = id.startsWith('dir:') ? folderTitle(id.slice(4)) : mix(id)?.name || (/^\d{4}/.test(id) ? yearsName(id) : ''), ys = l.map(t => +t.year).filter(Boolean); $('#src-name').textContent = list ? list.name : dir ? dir : id === 'best' ? `Your best ${l.length}` : plural(l.length, { old: 'old song', liked: 'liked song', all: 'song', here: 'saved song' }[id] || 'song');
  $('#src-note').textContent = !l.length ? 'Tap the heart on a song and it shows up here.' : [(list || dir) && plural(l.length, 'song'), id === 'best' && ys.length > 1 && `${Math.min(...ys)} to ${Math.max(...ys)}`, l.every(onPhone) ? span(sec) : l.some(onPhone) ? `${l.filter(onPhone).length} saved here` : 'from Google Drive'].filter(Boolean).join(', ');
  $('#b-start').disabled = !l.length; $('#sources').replaceChildren(...SOURCES().map(x => { const n = songsOf(x.id).length; return n || x.id === 'liked' ? chip(x.name, x.id === id, () => { P.src = x.id; save(); if (!eng.playing && n) cueSrc(); renderHome(); $('#sources [aria-pressed=true]')?.focus({ preventScroll: true }); }) : ''; }));
}

// ---- Cover flow: a native sideways scroller, tilted in 3D as it moves ----------------------------
const flow = $('#flow'); let poseQ = false, idleT;
function renderFlow() {
  if (!S.queue.length) {
    flow.replaceChildren(); halo.frame(null); $('.none')?.remove(); if (tracks.size) return void $('#shrine').append(h('div', { class: 'none' }, h('p', {}, 'The queue is empty. Press Play to line up songs.')));
    const phone = matchMedia('(pointer:coarse)').matches, link = h('button', { class: 'btn main', onclick: () => cloudUI.drive({ choose: true }) }, icon('cloud'), 'Link Google Drive'), add = h('button', { class: 'btn', onclick: pick }, icon('folder'), FOLDERS ? 'Add a folder or songs' : 'Add songs'), find = h('a', { class: 'btn', href: 'finder.html' }, icon('search'), 'Find songs on this computer');
    return void $('#shrine').append(h('div', { class: 'none' }, h('img', { src: 'art/radio.jpg', alt: '', width: 190, height: 190 }), h('h2', {}, 'Put your songs in here'), h('p', {}, IN_TAB ? 'First tap Share, then Add to Home Screen, and open Nitya from its icon. Songs added here in Safari do not move over.' : 'Link the Drive folder you upload to, or add songs that are on this device.'), h('div', { class: 'btns' }, link, add, !phone && find)));
  }
  $('.none')?.remove(); const had = new Map([...flow.children].map(l => [l.dataset.k, l])), n = S.queue.length;
  // Every song in the queue gets a slot, but only the few near the middle get a cover. 3,000 covers at once would choke a phone.
  const card = (q, i, ghost) => {
    const key = (ghost ? 'g' : '') + q.k, li = had.get(key) || h('li', { 'data-k': key, class: ghost ? 'ghost' : '', 'aria-hidden': ghost ? 'true' : null }); li.at = i; li.q = q; li.track = tracks.get(q.id); if (ghost) li.style.setProperty('--i', i); li.firstChild?.setAttribute('aria-label', `Play ${li.track.title}`); return li;
  };
  S.cards = S.queue.map((q, i) => card(q, i)); S.ghosts = [];
  // When the queue repeats it is a loop, so the last songs show to the left of the first one (and the other way round).
  if (P.repeat === 'all' && n > 5) for (let j = 1; j <= 3; j++) S.ghosts.push(card(S.queue[n - j], -j, true), card(S.queue[j - 1], n + j - 1, true));
  flow.replaceChildren(...S.cards, ...S.ghosts); centre(S.pos, true); pose();
}
const undress = li => { li.replaceChildren(); poseQ || (poseQ = true, requestAnimationFrame(pose)); };
/** Give a slot its cover and name, the first time it comes near the middle. */
function dress(li) { const t = li.track; li.append(h('button', { class: 'card', tabIndex: -1, 'aria-label': `Play ${t.title}`, onclick: () => tapCard(li.q.k) }, h('span', { class: 'cap' }, h('b', {}, t.title), h('span', { class: 'by' }, about(t))))); if (!scene.live) artOf(t).then(u => li.firstChild?.prepend(h('img', { src: u, alt: '', draggable: false }))); }
function tapCard(k) { const i = S.queue.findIndex(q => q.k === k); if (i === S.pos && (eng.track || S.wait)) toggle(); else playAt(i); }
const stepOf = () => flow.firstElementChild?.offsetWidth || 1;
function centre(i, jump) { if (i >= 0) flow.scrollTo({ left: i * stepOf(), behavior: jump || calm.matches ? 'instant' : 'smooth' }); }
let posed = new Set(), press = false, last = { x: 0, at: 0, v: 0 };
/** What the 3D picture should show at this moment. The list's own scroll position drives the sleeves, so they stay under your finger. */
function view() {
  const st = stepOf(), x = flow.scrollLeft / st, now = performance.now(), dt = (now - last.at) / 1000; if (dt > .004) { last.v = dt < .25 ? (x - last.x) / dt : 0; last.x = x; last.at = now; }
  const c = S.cards?.[Math.max(0, Math.min(S.cards.length - 1, Math.round(x)))], box = $('#shrine'), sc = $('#scroll');
  return { cx: sc.offsetLeft + sc.clientWidth / 2, cy: $('#stage').offsetTop + box.offsetTop + (c ? c.offsetTop + (c.firstChild?.offsetWidth || 0) / 2 : box.offsetHeight / 2), w: c?.firstChild?.offsetWidth || 0, step: st, x, speed: last.v, pos: S.pos, near: [...posed].map(li => ({ at: li.at, t: li.track })).filter(n => n.t), press,
    mode: S.wait ? 1 : eng.playing ? 3 : cur() ? 2 : 0, got: S.wait ? sync.part(S.wait.t) : 0, rays: halo.mode === 'halo' ? halo.v : null, level: loud() };
}
const loud = () => { if (!eng.playing) return 0; const p = eng.track?.peaks; return p ? (p[Math.floor(eng.time / (eng.duration || 1) * p.length)] || 0) / 100 : .4; };
function pose() {
  poseQ = false; const st = stepOf(), x = flow.scrollLeft / st, c = Math.round(x);
  const near = new Set([...(S.cards || []).slice(Math.max(0, c - 5), c + 6), ...(S.ghosts || [])].filter(li => Math.abs(li.at - x) <= 4.5)); for (const li of posed) if (!near.has(li) && li.firstChild) li.firstChild.style.visibility = 'hidden'; posed = near;
  near.forEach(li => {
    if (!li.firstChild) dress(li); const d = li.at - x, a = Math.abs(d), card = li.firstChild;
    const e = Math.min(1, a), s = Math.sign(d); card.style.visibility = 'visible'; card.style.setProperty('--cap', Math.max(0, 1 - e * 1.7).toFixed(3)); /* only the middle song shows its name */ li.style.zIndex = 50 - Math.round(a * 10);
    if (scene.live) { card.style.transform = `translateX(${d * 34}%)`; return; }
    card.style.setProperty('--fade', Math.min(.72, e * .3 + Math.max(0, a - 1) * .2)); card.style.transform = `translateX(${s * (e * .1 - Math.max(0, a - 1) * .2) * 100}%) perspective(1100px) rotateY(${-s * e * 38}deg) scale(${1 - e * .15 - Math.max(0, a - 1) * .07})`;
  });
  const m = S.cards?.[c]; if (m) { const a = m.getBoundingClientRect(), b = $('#halo').getBoundingClientRect(), w = m.firstChild.offsetWidth; halo.frame({ x: a.left + a.width / 2 - w / 2 - b.left, y: a.top - b.top, w, h: w, arch: w * .12 }); $('#halo').style.opacity = halo.mode === 'halo' ? Math.max(0, 1 - Math.abs(x - c) * 3.4) * (c === S.pos ? 1 : .25) : 1; }
}
flow.addEventListener('pointerdown', () => { press = true; scene.touch(); }); for (const e of ['pointerup', 'pointercancel', 'pointerleave']) flow.addEventListener(e, () => { press = false; });
flow.addEventListener('scroll', () => { scene.touch(); if (!poseQ) { poseQ = true; requestAnimationFrame(pose); } clearTimeout(idleT); idleT = setTimeout(() => centre(S.pos), 7000); }, { passive: true });
flow.addEventListener('keydown', e => { const c = Math.round(flow.scrollLeft / stepOf()), d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (e.shiftKey) return; if (d) { e.preventDefault(); e.stopPropagation(); centre(Math.max(0, Math.min(S.queue.length - 1, c + d))); } else if (e.key === 'Enter' && e.target === flow) { e.preventDefault(); tapCard(S.queue[c]?.k); } });
const flowSize = new ResizeObserver(() => { centre(S.pos, true); pose(); drawWave(); }); flowSize.observe($('#shrine'));

// ---- Drag to reorder: mouse, touch and keyboard --------------------------------------------------
function sortable(ul, onMove) {
  ul.addEventListener('pointerdown', e => {
    const g = e.target.closest('.grip'); if (!g || e.button) return; e.preventDefault(); const row = g.closest('.row'), rows = [...ul.querySelectorAll('.row')], from = rows.indexOf(row), H = row.offsetHeight, box = $('#p-body'), y0 = e.clientY, s0 = box.scrollTop; let to = from, y = y0, live = true;
    row.classList.add('drag'); rows.forEach(r => r !== row && r.classList.add('move')); try { g.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const step = () => { if (!live) return; const b = box.getBoundingClientRect(); if (y < b.top + 56) box.scrollTop -= 9; else if (y > b.bottom - 56) box.scrollTop += 9; const dy = y - y0 + box.scrollTop - s0; row.style.transform = `translateY(${dy}px)`; to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / H))); rows.forEach((r, i) => { if (r !== row) r.style.transform = i > from && i <= to ? `translateY(${-H}px)` : i < from && i >= to ? `translateY(${H}px)` : ''; }); requestAnimationFrame(step); };
    const mv = e => { y = e.clientY; }, up = e => { live = false; g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); rows.forEach(r => { r.classList.remove('move', 'drag'); r.style.transform = ''; }); if (e.type === 'pointerup' && to !== from) onMove(from, to); };
    g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up); step();
  });
  ul.addEventListener('keydown', e => { const g = e.target.closest('.grip'), d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!g || !d) return; e.preventDefault(); e.stopPropagation(); const rows = [...ul.querySelectorAll('.row')], i = rows.indexOf(g.closest('.row')), j = i + d; if (j < 0 || j >= rows.length) return; onMove(i, j); requestAnimationFrame(() => $('#p-body').querySelectorAll('.grip')[j]?.focus()); toast(`Moved to position ${j + 1}`, 1200); });
}
const move = (a, i, j) => { a.splice(j, 0, a.splice(i, 1)[0]); return a; };

// ---- Panels ----------------------------------------------------------------------------------
const TITLES = { library: 'Library', queue: 'Queue', sound: 'Sound', lyrics: 'Lyrics', settings: 'Settings', dupes: 'Duplicate songs' };
function openPanel(p, focus) {
  if (p === 'youtube') return ytUI.open(); const same = S.panel === p; if (same && focus !== 'keep') return closePanel(); S.panel = p; $('#panel').hidden = false; scene.hold('panel', matchMedia('(max-width:900px)').matches); $('#app').classList.add('open'); scene.pose(); $('#p-title').textContent = TITLES[p]; $('#p-body').scrollTop = 0;
  document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-expanded', b.dataset.panel === p)); refresh(); if (focus !== 'keep') $('#p-title').focus({ preventScroll: true });
}
function closePanel() { if (!S.panel) return; const b = document.querySelector(`.tab[data-panel=${S.panel}]`); S.panel = null; $('#panel').hidden = true; scene.hold('panel', false); $('#app').classList.remove('open'); scene.pose(); document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-expanded', 'false')); b?.focus({ preventScroll: true }); }
function refresh() { renderHome(); const b = $('#p-body'), top = b.scrollTop; ({ library: pLibrary, queue: pQueue, sound: pSound, lyrics: pLyrics, settings: pSettings, dupes: b => cloudUI.pDupes(b) })[S.panel]?.(b); b.scrollTop = top; }

/** A picture that is made when it scrolls into view. Drawing 1,500 sleeves at once would freeze the list. */
const eye = new IntersectionObserver(l => { for (const { target: i, isIntersecting } of l) if (isIntersecting) { eye.unobserve(i); i.src = i.make(); delete i.make; } }, { root: $('#p-body'), rootMargin: '300px' });
const later = (make, x = {}) => { const i = h('img', { alt: '', ...x }); i.make = make; eye.observe(i); return i; };
function row(t, { onplay, right = [], on, img = true, sub }) { return h('li', { class: 'row' + (on ? ' on' : ''), 'aria-current': on ? 'true' : null }, img && later(() => thumbOf(t)), h('button', { class: 't', onclick: onplay, 'aria-label': `Play ${t.title}` }, h('b', {}, t.title), h('span', {}, t.drive && onPhone(t) && h('i', { class: 'kept', title: 'Saved on this device' }, icon('check')), sub ?? [about(t), t.dur ? clock(t.dur) : ''].filter(Boolean).join(', '))), h('div', { class: 'r' }, right)); }
const ib = (n, label, f, x = {}) => h('button', { class: 'ib ' + (x.class || ''), 'aria-label': label, onclick: f }, icon(n));

const SHOW = [['all', 'All'], ['best', 'Best'], ['old', 'Old'], ['new', 'Newer'], ['liked', 'Liked']], SORT = [['added', 'Newest first'], ['title', 'By title'], ['year', 'Oldest year'], ['plays', 'Most played']];
const both = ids => h('div', { class: 'both' }, h('button', { class: 'btn main', disabled: !ids.length, onclick: () => playList(ids) }, icon('play'), 'Play'), h('button', { class: 'btn', disabled: !ids.length, onclick: () => { P.shuffle = true; save(); renderModes(); playList(ids, null, true); } }, icon('shuffle'), 'Shuffle'));
const back = (label, f) => h('button', { class: 'btn', onclick: f }, icon('back'), label);
function pLibrary(b) {
  const L = S.lib; if (L.list) return pList(b); if (L.film) return pFilm(b); if (L.mix) return pMix(b);
  b.replaceChildren(h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Library' }, [['songs', 'Songs'], ['folders', 'Folders'], ['films', 'Films'], ['lists', 'Playlists']].map(([k, n]) => h('button', { role: 'tab', 'aria-selected': String(L.tab === k), 'aria-pressed': String(L.tab === k), onclick: () => { L.tab = k; L.shown = 150; refresh(); $('#p-body').scrollTop = 0; } }, n))));
  if (L.tab === 'folders') return pFolders(b); if (L.tab === 'films') return pFilms(b);
  if (L.tab === 'lists') {
    const open = x => { L.list = x; refresh(); $('#p-body').scrollTop = 0; }, it = x => { const l = x.ids.map(i => tracks.get(i)).filter(Boolean); return h('li', { class: 'row' }, later(() => l[0] ? thumbOf(l[0]) : 'art/cassette.jpg'), h('button', { class: 't', onclick: () => open(x.id) }, h('b', {}, x.name), h('span', {}, plural(l.length, 'song'))), h('div', { class: 'r' }, l.length > 0 && ib('play', `Play ${x.name}`, () => playSrc(x.id)))); };
    return b.append(h('button', { class: 'btn main wide', onclick: () => ask('New playlist', 'Name', '', 'Create playlist', v => { const x = { id: 'l' + Date.now(), name: v, ids: [] }; lists.set(x.id, x); store.put('lists', x.id, x); refresh(); }) }, icon('add'), 'New playlist'),
      h('ul', { class: 'rows' }, [...lists.values()].map(it)), !lists.size && h('p', { class: 'note', style: 'margin-top:10px' }, 'Make one for the morning drive. It then shows on the home screen.'));
  }
  const box = h('div'), q = h('input', { class: 'field', id: 'lib-q', type: 'search', placeholder: 'Song, film, singer or folder', value: L.q, 'aria-label': 'Search your songs', oninput: e => { L.q = e.target.value; L.shown = 150; draw(); } });
  const draw = () => {
    const w = L.q.toLowerCase().trim(), k = fold(w); let l = L.show === 'best' ? songsOf('best') : [...tracks.values()]; if (w) l = l.filter(t => { const s = `${t.title} ${t.artist} ${t.album} ${t.year} ${t.path || t.file || ''}`; return s.toLowerCase().includes(w) || (k.length > 3 && fold(`${t.title} ${t.album}`).includes(k)); }); // the second test forgives spelling: Mayabazar finds Maya Bazaar
    if (L.show === 'liked') l = l.filter(t => t.liked); else if (L.show === 'old') l = l.filter(old); else if (L.show === 'new') l = l.filter(t => !old(t));
    l.sort({ added: (a, b) => b.added - a.added, title: (a, b) => a.title.localeCompare(b.title), year: (a, b) => (parseInt(a.year) || 9999) - (parseInt(b.year) || 9999) || a.title.localeCompare(b.title), plays: (a, b) => b.plays - a.plays || b.last - a.last }[P.sort]); const ids = l.map(t => t.id);
    box.replaceChildren(h('div', { class: 'tally' }, h('span', {}, plural(l.length, 'song')), h('select', { 'aria-label': 'Sort by', onchange: e => { P.sort = e.target.value; save(); draw(); } }, SORT.map(([v, n]) => h('option', { value: v, selected: P.sort === v }, n)))), l.length ? both(ids) : '',
      l.length ? h('ul', { class: 'rows' }, l.slice(0, L.shown).map((t, i) => row(t, { on: shown()?.id === t.id, onplay: () => playList(ids, i, P.shuffle), right: [ib('more', `More for ${t.title}`, () => menu(t))] }))) : h('p', { class: 'note' }, w ? `Nothing matches “${L.q}”.` : L.show === 'liked' ? 'Songs you like appear here. Tap the heart in the player.' : L.show === 'old' ? 'No old songs found. Open the three dots on a song and mark it as one.' : 'No songs here yet.'),
      l.length > L.shown ? h('button', { class: 'btn', onclick: () => { L.shown += 300; draw(); } }, `Show ${l.length - L.shown} more`) : '');
  };
  b.append(h('div', { class: 'find' }, icon('search'), q), h('div', { class: 'chips' }, SHOW.filter(([k]) => k !== 'best' || songsOf('best').length > 11).map(([k, n]) => chip(n, L.show === k, () => { L.show = k; L.shown = 150; refresh(); }))), box); draw();
}
/** Every film in the library as a wall of sleeves, oldest decade first. */
function pFilms(b) {
  const by = new Map(); for (const t of tracks.values()) if (t.album) { const k = fold(t.album); (by.get(k) || by.set(k, []).get(k)).push(t); }
  const all = [...by.values()].map(l => ({ name: l[0].album, year: +(l.find(t => t.year)?.year || 0), l: once(l) })).sort((a, b) => (a.year || 9999) - (b.year || 9999) || a.name.localeCompare(b.name)), eras = new Map(); for (const f of all) { const d = f.year ? Math.floor(f.year / 10) * 10 : 0; (eras.get(d) || eras.set(d, []).get(d)).push(f); }
  if (!all.length) return b.append(h('p', { class: 'note' }, 'Films show up here once a song names its film, in its folder or inside the file.'));
  b.append(h('p', { class: 'note' }, plural(all.length, 'film')), ...[...eras].flatMap(([d, l]) => [h('h3', {}, d ? `${d}s` : 'Year not known'), h('div', { class: 'wall' }, l.map(f => h('button', { class: 'film', 'aria-label': `${f.name}, ${plural(f.l.length, 'song')}`, onclick: () => { S.lib.film = f.name; S.lib.up = $('#p-body').scrollTop; refresh(); $('#p-body').scrollTop = 0; } }, later(() => f.l.find(t => t.hasArt)?.thumb || sleeve(f.name, f.year || '', 240)), h('b', {}, f.name), h('small', {}, plural(f.l.length, 'song')))))]));
}
/** A page for one film or one mix: its sleeve, what to do with it, and its songs. */
function page(b, { name, year, l, up, leave, pic, play }) {
  const ids = l.map(t => t.id), away = l.filter(t => t.drive && t.here !== 2);
  b.replaceChildren(h('div', { class: 'btns' }, back(up, leave)), h('div', { class: 'bill' }, h('img', { src: pic, alt: '' }), h('div', {}, h('h3', {}, name), h('p', { class: 'note' }, [year, plural(l.length, 'song')].filter(Boolean).join(', ')))), play ? h('div', { class: 'both' }, h('button', { class: 'btn main', onclick: play }, icon('play'), 'Play'), h('button', { class: 'btn', onclick: () => { P.shuffle = true; save(); renderModes(); play(); } }, icon('shuffle'), 'Shuffle')) : both(ids),
    away.length ? h('div', { class: 'btns' }, h('button', { class: 'btn wide', onclick: () => cloudUI.saveSheet(away, name) }, icon('save'), 'Save offline')) : '', h('ul', { class: 'rows' }, l.slice(0, S.lib.shown).map((t, i) => row(t, { on: shown()?.id === t.id, sub: play ? null : [t.artist, t.dur ? clock(t.dur) : ''].filter(Boolean).join(', ') || t.album, onplay: () => playList(ids, i, P.shuffle), right: [ib('more', `More for ${t.title}`, () => menu(t))] }))), l.length > S.lib.shown ? h('button', { class: 'btn', onclick: () => { S.lib.shown += 300; refresh(); } }, `Show ${l.length - S.lib.shown} more`) : '');
}
function pFilm(b) {
  const L = S.lib, k = fold(L.film), l = once([...tracks.values()].filter(t => t.album && fold(t.album) === k)).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true })), leave = () => { L.film = null; refresh(); $('#p-body').scrollTop = L.up || 0; }; if (!l.length) return leave();
  const year = l.find(t => t.year)?.year || ''; page(b, { name: l[0].album, year, l, up: 'All films', leave, pic: l.find(t => t.hasArt)?.thumb || sleeve(l[0].album, year, 360) });
}
function pMix(b) { const L = S.lib, l = songsOf(L.mix), leave = () => { L.mix = null; refresh(); $('#p-body').scrollTop = 0; }; if (!l.length) return leave(); page(b, { name: mix(L.mix)?.name || 'Best of yours', l, up: 'Library', leave, pic: sleeve(mix(L.mix)?.name || 'Best of yours', '', 360), play: () => playSrc(L.mix) }); }
function openMix(id) { Object.assign(S.lib, { list: null, film: null, mix: id, shown: 150 }); openPanel('library', 'keep'); $('#p-body').scrollTop = 0; $('#p-title').focus({ preventScroll: true }); }
function openFilm(name) { Object.assign(S.lib, { tab: 'films', list: null, mix: null, shown: 150, film: name, up: 0 }); openPanel('library', 'keep'); $('#p-body').scrollTop = 0; $('#p-title').focus({ preventScroll: true }); }
/** Folders, the way they are in Drive or on the computer. */
function pFolders(b) {
  const L = S.lib, root = folders.tree(tracks.values()), base = folders.open(root), n = folders.open(folders.find(root, L.dir)) || base; if (!root.kids.size) return b.append(h('p', { class: 'note' }, 'No folders yet. Songs keep their folders when they come from Google Drive, or when you add a whole folder.'), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: pick }, icon('add'), 'Add music')));
  const at = n !== base && n.path, to = p => () => { L.dir = p; L.shown = 150; refresh(); $('#p-body').scrollTop = 0; }, songs = folders.inOrder(n.songs), kids = folders.kids(n), away = n.all.filter(t => t.drive && t.here !== 2), kept = n.all.filter(t => t.here === 2), ids = folders.inOrder(n.all).map(t => t.id), up = at && n.path.split('/').slice(0, -1).join('/');
  const row1 = k => h('li', { class: 'row' }, later(() => k.all.length ? thumbOf(k.all[0]) : 'art/cassette.jpg'), h('button', { class: 't', onclick: to(k.path) }, h('b', {}, folders.open(k).name || k.name), h('span', {}, [k.year, shelfUI.note(k.all)].filter(Boolean).join(', '))), h('div', { class: 'r' }, ib('play', `Play ${k.name}`, () => playSrc('dir:' + k.path))));
  b.append(...[at && h('div', { class: 'path' }, h('button', { class: 'btn', onclick: to(up && up.length > (base.path || '').length ? up : '') }, icon('back'), 'Back')), at && h('h3', { style: 'font-size:22px;margin:8px 0 0' }, n.name), h('p', { class: 'note' }, [n.year, shelfUI.note(n.all)].filter(Boolean).join(', ')),
    h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => n.path ? playSrc('dir:' + n.path) : playList(ids) }, icon('play'), 'Play'), away.length > 0 && h('button', { class: 'btn', id: 'b-save', onclick: () => cloudUI.saveSheet(n.all, at ? n.name : 'all your music') }, icon('save'), 'Save here'), kept.length > 0 && h('button', { class: 'btn', onclick: () => confirmIt(`Remove ${plural(kept.length, 'saved song')}?`, `Frees ${size(kept.reduce((x, t) => x + bytes(t), 0))} on this device. They stay in Drive and in your library.`, 'Remove saved songs', async () => { for (const t of kept) if (eng.track !== t) await sync.forget(t); refresh(); }) }, 'Remove saved')),
    h('ul', { class: 'rows' }, kids.slice(0, L.shown).map(row1), songs.slice(0, L.shown).map(t => row(t, { on: eng.track?.id === t.id, onplay: () => playList(songs.map(x => x.id), songs.indexOf(t), P.shuffle), right: [ib('more', `More for ${t.title}`, () => menu(t))] }))), Math.max(kids.length, songs.length) > L.shown && h('button', { class: 'btn', onclick: () => { L.shown += 300; refresh(); } }, 'Show more')].filter(Boolean));
}
function openFolder(path) { S.lib.tab = 'folders'; S.lib.list = S.lib.film = S.lib.mix = null; S.lib.dir = path; openPanel('library', 'keep'); $('#p-title').focus({ preventScroll: true }); }
function openSearch(q) { Object.assign(S.lib, { tab: 'songs', list: null, film: null, mix: null, show: 'all', q, shown: 150 }); openPanel('library', 'keep'); $('#p-title').focus({ preventScroll: true }); }
function pList(b) { // one playlist
  const L = S.lib, x = lists.get(L.list); if (!x) { L.list = null; return pLibrary(b); }
  const ids = x.ids.filter(i => tracks.has(i)), keep = v => { x.ids = v; store.put('lists', x.id, x); refresh(); };
  const ul = h('ul', { class: 'rows' }, ids.map((id, i) => { const t = tracks.get(id); return row(t, { on: eng.track?.id === id, onplay: () => playList(ids, i, P.shuffle), right: [ib('close', `Remove ${t.title} from this playlist`, () => keep(ids.filter((_, j) => j !== i))), ib('grip', `Move ${t.title}. Use up and down arrows`, null, { class: 'grip' })] }); })); sortable(ul, (i, j) => keep(move([...ids], i, j)));
  b.replaceChildren(h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => { L.list = null; refresh(); } }, icon('back'), 'All playlists')), h('h3', { style: 'font-size:22px;margin:8px 0 2px' }, x.name),
    h('div', { class: 'btns' }, h('button', { class: 'btn main', disabled: !ids.length, onclick: () => playSrc(x.id) }, icon('play'), 'Play'), h('button', { class: 'btn', onclick: () => ask('Rename playlist', 'Name', x.name, 'Rename', v => { x.name = v; store.put('lists', x.id, x); refresh(); }) }, 'Rename'), h('button', { class: 'btn', onclick: () => confirmIt(`Delete “${x.name}”?`, 'The songs stay in your library.', 'Delete playlist', () => { lists.delete(x.id); store.del('lists', x.id); L.list = null; refresh(); }) }, 'Delete')),
    ids.length ? ul : h('p', { class: 'note' }, 'Empty. In Songs, open the three dots on a song and choose Add to playlist.'));
}
function pQueue(b) { // what plays now, then what comes next. Songs already played stay out of the way until you ask for them
  const n = S.queue.length, from = S.before ? 0 : Math.max(0, S.pos), upTo = Math.min(n, Math.max(from, S.pos) + 200), go = Math.max(0, S.pos), item = i => { const t = tracks.get(S.queue[i].id); return row(t, { on: i === S.pos, sub: about(t), onplay: () => i === S.pos ? toggle() : playAt(i), right: [ib('close', `Remove ${t.title} from the queue`, () => dequeue(i)), ib('grip', `Move ${t.title}. Use up and down arrows`, null, { class: 'grip' })] }); };
  if (!n) return b.replaceChildren(h('div', { class: 'blank' }, h('img', { src: 'art/cassette.jpg', alt: '' }), h('h3', {}, 'Nothing lined up'), h('p', { class: 'note' }, 'Pick a song, a film or a folder and it fills up from there.'), h('button', { class: 'btn main', onclick: () => openPanel('library') }, 'Open the library')));
  const ul = h('ul', { class: 'rows' }, Array.from({ length: upTo - from }, (_, k) => item(from + k))); sortable(ul, (i, j) => { const c = S.queue[S.pos]; move(S.queue, from + i, from + j); S.pos = S.queue.indexOf(c); soonFor = null; renderFlow(); refresh(); saveSession(); ahead(); });
  b.replaceChildren(h('p', { class: 'note' }, `Song ${go + 1} of ${n.toLocaleString()}. Drag the handles to change what comes next.`),
    h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => ask('Save as playlist', 'Name', 'Morning drive', 'Save playlist', v => { const x = { id: 'l' + Date.now(), name: v, ids: S.queue.map(q => q.id) }; lists.set(x.id, x); store.put('lists', x.id, x); toast('Playlist saved'); refresh(); }) }, 'Save as playlist'), h('button', { class: 'btn', onclick: () => { const c = S.queue[S.pos]; S.queue = c ? [c] : []; S.pos = c ? 0 : -1; S.orig = null; renderFlow(); refresh(); saveSession(); } }, 'Clear the rest'), go > 0 && h('button', { class: 'btn', onclick: () => { S.before = !S.before; refresh(); } }, S.before ? 'Hide earlier songs' : `Show ${plural(go, 'earlier song')}`)), ul);
}
const sw = (name, note, on, f, id) => h('label', { class: 'set' }, h('b', {}, name, note && h('small', {}, note)), h('input', { type: 'checkbox', class: 'sw', role: 'switch', checked: on, id, onchange: e => f(e.target.checked) }));
function slider(name, note, min, max, step, val, fmt, f, id) { const o = h('output', {}, fmt(val)), r = h('input', { type: 'range', min, max, step, value: val, id, 'aria-label': name, oninput: e => { fill(r); o.textContent = fmt(+r.value); f(+r.value); } }); fill(r); return h('div', { class: 'set' }, h('b', {}, name, note && h('small', {}, note)), o, r); }
function pSound(b) {
  const on = P.studio, all = { ...PRESETS, ...P.custom }, cv = h('canvas', { class: 'curve', 'aria-hidden': 'true' }), outs = [], ins = [];
  const curve = () => { const r = cv.getBoundingClientRect(); if (!r.width) return; const d = Math.min(2, devicePixelRatio || 1), W = cv.width = r.width * d, H = cv.height = r.height * d, x = cv.getContext('2d'), n = 160, f = Float32Array.from({ length: n }, (_, i) => 20 * 2 ** (i / (n - 1) * 9.96)), g = eng.curve(f), y = v => H / 2 - v / 15 * H / 2; x.strokeStyle = `rgba(${INK},.22)`; x.lineWidth = d; x.beginPath(); x.moveTo(0, H / 2); x.lineTo(W, H / 2); x.stroke(); x.beginPath(); for (let i = 0; i < n; i++) x.lineTo(i / (n - 1) * W, y(g[i])); x.strokeStyle = `rgb(${INK})`; x.lineWidth = 2.2 * d; x.lineJoin = 'round'; x.stroke(); x.lineTo(W, H); x.lineTo(0, H); x.closePath(); const q = x.createLinearGradient(0, 0, 0, H); q.addColorStop(0, `rgba(${INK},.2)`); q.addColorStop(1, `rgba(${INK},0)`); x.fillStyle = q; x.fill(); };
  const setEq = (v, name) => { P.eq = [...v]; P.preset = name; eng.apply({ eq: P.eq }); save(); ins.forEach((r, i) => { r.value = v[i]; outs[i].textContent = fmtDb(v[i]); }); chips.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.n === name))); saveBtn.hidden = !!name; curve(); }, fmtDb = v => (v > 0 ? '+' : '') + +(+v).toFixed(1);
  const chips = h('div', { class: 'chips' }, Object.keys(all).map(n => chip(n, P.preset === n, () => setEq(all[n], n), { 'data-n': n })));
  const saveBtn = h('button', { class: 'btn', hidden: !!P.preset, onclick: () => ask('Save preset', 'Name', 'My car', 'Save preset', v => { P.custom[v] = [...P.eq]; P.preset = v; save(); refresh(); }) }, 'Save as preset');
  const eq = h('div', { class: 'eq' }, BANDS.map((f, i) => { const o = h('output', {}, fmtDb(P.eq[i])), r = h('input', { type: 'range', min: -12, max: 12, step: .5, value: P.eq[i], id: 'eq' + i, 'aria-label': `${f} hertz`, 'aria-orientation': 'vertical', oninput: () => { const v = [...P.eq]; v[i] = +r.value; setEq(v, null); } }); outs.push(o); ins.push(r); return h('label', {}, o, r, f < 1000 ? f : f / 1000 + 'k'); }));
  const studio = async v => { P.studio = v; save(); await eng.setStudio(v); refresh(); };
  b.replaceChildren(...(on ? [sw('Equalizer', 'Shapes your own files, not YouTube.', P.eqOn, v => { P.eqOn = v; eng.apply({ eqOn: v }); save(); refresh(); }, 'eq-on'), h('div', { class: P.eqOn ? '' : 'off' }, chips, cv, eq, h('div', { class: 'btns' }, saveBtn, P.custom[P.preset] && h('button', { class: 'btn', onclick: () => { delete P.custom[P.preset]; setEq(PRESETS.Flat, 'Flat'); refresh(); } }, 'Delete this preset'))),
    h('h3', {}, 'For the drive'), sw('Road leveler', 'Lifts quiet verses above tyre noise.', P.leveler, v => { P.leveler = v; eng.apply({ leveler: v }); save(); }, 'lev'), sw('Even volume', 'Matches loud and quiet recordings to each other.', P.even, v => { P.even = v; eng.apply({ even: v }); save(); }, 'even'),
    slider('Crossfade', 'Overlaps the end of one song with the next.', 0, 12, 1, P.crossfade, v => v ? v + ' s' : 'Off', v => { P.crossfade = v; eng.apply({ crossfade: v }); save(); }, 'xf')]
    : [h('p', { class: 'note' }, 'Lock-screen mode is on. Songs keep playing when an iPhone locks, but the equalizer, leveler and crossfade are off.')]),
    slider('Speed', 'Pitch stays the same.', .5, 2, .05, P.speed, v => +v.toFixed(2) + '×', v => { P.speed = +v.toFixed(2); eng.apply({ speed: P.speed }); save(); paintTags(); position(); }, 'spd'),
    h('h3', {}, 'Sleep timer'), h('div', { class: 'chips wrap' }, [['Off', null], ['15 min', 15], ['30 min', 30], ['45 min', 45], ['60 min', 60], ['After this song', 'song']].map(([n, v]) => chip(n, v == null ? !S.sleep : v === 'song' ? S.sleep?.song : S.sleep?.min === v, () => { S.sleep = v == null ? null : v === 'song' ? { song: true } : { min: v, at: Date.now() + v * 60e3 }; paintTags(); refresh(); }))),
    h('h3', {}, 'Visualizer'), h('div', { class: 'chips wrap' }, [['Bars', 'bars'], ['Strings', 'strings'], ['Halo', 'halo'], ['Off', 'off']].map(([n, v]) => chip(n, P.viz === v, () => { P.viz = halo.mode = v; save(); halo.on = false; halo.run(eng.playing); pose(); refresh(); }))),
    h('h3', {}, 'Playback'), sw('Resume after calls', 'Picks up where it stopped when a call or another app lets go of the audio. Stays quiet if your car or headphones disconnected.', P.autoResume, v => { P.autoResume = v; eng.apply({ autoResume: v }); save(); }, 'ar'), sw('Lock-screen mode', IOS ? 'Recommended on iPhone. Turns the equalizer off so songs survive the lock screen.' : 'Plays without the equalizer. Turn on only if music stops when your screen locks.', !on, v => studio(!v), 'plain'));
  requestAnimationFrame(curve);
}
let lyrOn = -1;
function pLyrics(b) {
  const t = eng.track; lyrOn = -1; if (!t) return b.replaceChildren(h('div', { class: 'blank' }, h('img', { src: 'art/horn.jpg', alt: '' }), h('h3', {}, 'No song yet'), h('p', { class: 'note' }, 'Play a song to see its words here.')));
  const add = h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => pasteLyrics(t) }, t.lyrics || t.synced ? 'Edit words' : 'Add words'));
  if (t.synced?.length) return b.replaceChildren(h('p', { class: 'note' }, 'Tap a line to jump to it.'), h('div', { class: 'lyr' }, t.synced.map(([s, x]) => h('button', { onclick: () => eng.seek(s) }, x || '…'))), add);
  if (t.lyrics) return b.replaceChildren(h('div', { class: 'lyr', style: 'padding-bottom:12px' }, t.lyrics.split(/\r?\n/).map(l => h('p', { class: 'on', style: 'font-weight:500' }, l || '\u00a0'))), add);
  const pic = h('img', { alt: '' }); artOf(t).then(u => { pic.src = u; }); add.firstChild.classList.add('main');
  b.replaceChildren(h('div', { class: 'blank' }, pic, h('h3', {}, t.title), h('p', { class: 'note' }, 'This file has no words in it. Paste them here, or add an .lrc file with the same name as the song and the lines light up as it plays.'), add));
}
function followLyrics() { const s = eng.track?.synced; if (!s) return; let i = -1; while (i + 1 < s.length && s[i + 1][0] <= eng.time + .2) i++; if (i === lyrOn) return; lyrOn = i; const l = $('#p-body').querySelectorAll('.lyr button'); l.forEach((e, j) => e.classList.toggle('on', j === i)); if (l[i]) { const b = $('#p-body'); b.scrollTo({ top: l[i].offsetTop - b.clientHeight * .35, behavior: calm.matches ? 'instant' : 'smooth' }); } }
function pasteLyrics(t) { const a = h('textarea', { class: 'field', id: 'lyr-in', style: 'min-height:220px', value: t.synced ? t.synced.map(([s, x]) => `[${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}]${x}`).join('\n') : t.lyrics || '' }); sheet('Words for ' + t.title, h('label', {}, 'Plain text, or timed lines such as [00:12.50]', a), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => { const l = parseLrc(a.value); t.synced = l.length ? l : null; t.lyrics = l.length ? '' : a.value.trim(); saveTrack(t); $('#dlg').close(); refresh(); } }, 'Save words'), h('button', { class: 'btn', onclick: () => $('#dlg').close() }, 'Cancel'))); }

function pSettings(b) {
  const all = [...tracks.values()].filter(onPhone), total = all.reduce((n, t) => n + bytes(t), 0), big = all.filter(t => !t.small && t.dur < 1500 && worth(bytes(t), t.dur)), saves = big.reduce((n, t) => n + bytes(t) - guess(bytes(t), t.dur), 0);
  const room = h('p', { class: 'note' }), bar = h('div', { class: 'gauge', 'aria-hidden': 'true' }, h('i')), web = new URL('finder.html', location.href);
  store.usage().then(u => {
    if (!store.persistent()) return void (room.textContent = 'This browser is blocking storage, so songs will be gone when you close the page.');
    const each = all.length ? total / all.length : 4.5e6, left = Math.max(0, (u?.quota || 0) - (u?.usage || 0)); bar.firstChild.style.width = Math.max(1, Math.min(100, total / (total + left || 1) * 100)) + '%';
    room.textContent = `${plural(all.length, 'song')}, ${size(total)}.${left ? ` The browser allows ${size(left)} more, about ${plural(Math.floor(left / each / 100) * 100 || Math.floor(left / each), 'song')}, as long as the device has that much free.` : ''}`;
  });
  b.replaceChildren(h('h3', { style: 'margin-top:6px' }, 'Storage'), bar, room,
    big.length ? h('div', { class: 'btns' }, h('button', { class: 'btn main', id: 'b-small', disabled: !!squeezing, onclick: () => confirmIt(`Make ${plural(big.length, 'song')} smaller?`, `Saves about ${size(saves)}. The copies in this app become 128 kbps MP3, or 80 kbps for one-channel recordings, which most very old songs are. Your original files are not touched. Keep the app open while it works.`, 'Make them smaller', () => squeeze(big)) }, `Free up about ${size(saves)}`)) : all.length ? h('p', { class: 'note' }, 'Every song is already a sensible size.') : '',
    ...cloudUI.settings(),
    h('h3', {}, 'Songs on a computer'), h('p', { class: 'note' }, 'The song finder checks a folder or a whole drive, keeps the best copy of each song and packs them for your phone. On the computer, open:'), h('p', {}, h('a', { href: web.href, style: 'overflow-wrap:anywhere;font-weight:600' }, web.host + web.pathname)),
    h('h3', {}, 'Old songs'), h('p', { class: 'note' }, `Released before ${P.before}, or sung by the voices of that time. You can also mark a song by hand from its three dots.`), h('div', { class: 'chips' }, [1980, 1990, 2000].map(y => chip('Before ' + y, P.before === y, () => { P.before = y; save(); refresh(); }))),
    h('h3', {}, 'Look'), sw('3D and motion', 'Silk, petals, 3D sleeves and the record that spins while a song plays. Turn it off to save battery.', P.motion, v => { P.motion = v; save(); v ? scene.start() : scene.stop(); }, 'motion'), h('div', { class: 'chips' }, Object.entries(BACKS).map(([k, [n]]) => chip(n, P.back === k, () => { P.back = k; save(); paintBack(); refresh(); }))),
    h('div', { class: 'btns', style: 'margin-top:22px' }, !IOS && h('button', { class: 'btn', onclick: shortcuts }, 'Keyboard shortcuts'), installEvt && h('button', { class: 'btn main', onclick: async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; refresh(); } }, 'Install the app')));
}
/** Make songs already in the app smaller, one at a time. */
let squeezing = false;
async function squeeze(l) {
  squeezing = true; refresh(); let saved = 0, n = 0; const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  for (const t of l) {
    toast(`Making songs smaller: ${++n} of ${l.length}`, 120000); if (!tracks.has(t.id)) continue;
    try { const { blob } = await shrink(await blobOf(t)); const was = bytes(t); if (blob.size < was) { await store.put('blobs', t.id, blob); saved += was - blob.size; t[t.drive ? 'kept' : 'size'] = blob.size; if (eng.track !== t && urls.has(t.id)) { URL.revokeObjectURL(urls.get(t.id)); urls.delete(t.id); } } t.small = true; saveTrack(t); } catch { t.small = true; /* cannot be read here: leave the song as it is */ }
  }
  lock?.release().catch(() => {}); squeezing = false; toast(`Done. Freed ${size(saved)}.`, 5000); refresh();
}

// ---- Dialogs ---------------------------------------------------------------------------------
const dlg = $('#dlg'); dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
function sheet(title, ...kids) { dlg.replaceChildren(h('h2', {}, title), ...kids.filter(k => k || k === '')); if (!dlg.open) dlg.showModal(); }
const opt = (label, f, x = {}) => h('button', { ...x, onclick: () => { dlg.close(); f(); } }, label, x.tick && icon('check'));
function ask(title, label, val, action, f) { const i = h('input', { class: 'field', id: 'ask', value: val, maxLength: 80, required: true }); sheet(title, h('form', { onsubmit: e => { e.preventDefault(); const v = i.value.trim(); if (v) { dlg.close(); f(v); } } }, h('label', {}, label, i), h('div', { class: 'btns' }, h('button', { class: 'btn main', type: 'submit' }, action), h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel')))); i.select(); }
function confirmIt(title, note, action, f) { sheet(title, h('p', { class: 'note' }, note), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => { dlg.close(); f(); } }, action), h('button', { class: 'btn', onclick: () => dlg.close() }, 'Keep it'))); }
function menu(t) {
  sheet(t.title, h('div', { class: 'opts' }, opt('Play next', () => enqueue(t.id, true)), opt('Add to queue', () => enqueue(t.id)), opt('Add to playlist', () => sheet('Add to playlist', h('div', { class: 'opts' }, [...lists.values()].map(x => opt(x.name, () => { x.ids.push(t.id); store.put('lists', x.id, x); toast(`Added to ${x.name}`); refresh(); })), opt('New playlist', () => ask('New playlist', 'Name', '', 'Create playlist', v => { const x = { id: 'l' + Date.now(), name: v, ids: [t.id] }; lists.set(x.id, x); store.put('lists', x.id, x); toast(`Added to ${v}`); refresh(); }))))), opt(t.liked ? 'Remove from liked' : 'Like', () => like(t)), opt('Old song', () => { t.old = !old(t); saveTrack(t); refresh(); toast(t.old ? 'Added to Old songs' : 'Taken out of Old songs', 1600); }, { tick: old(t) }),
    opt('Edit title and artist', () => details(t)), t.drive ? t.here === 2 ? opt('Remove the saved copy', () => { if (eng.track === t) return toast('That song is playing. Try again after it.'); sync.forget(t).then(refresh); toast('It stays in Drive.', 1800); }) : opt('Save on this device', () => cloudUI.saveSheet([t], `“${t.title}”`)) : opt('Remove from this device', () => confirmIt(`Remove “${t.title}”?`, 'Its file is deleted from this app. The original on your phone or computer is not touched.', 'Remove song', async () => { const at = S.queue.findIndex(q => q.id === t.id); if (at >= 0) dequeue(at); S.queue = S.queue.filter((q, i) => q.id !== t.id || (i < S.pos && S.pos--, false)); tracks.delete(t.id); for (const x of lists.values()) if (x.ids.includes(t.id)) { x.ids = x.ids.filter(i => i !== t.id); store.put('lists', x.id, x); } for (const s of ['tracks', 'blobs', 'art']) store.del(s, t.id); renderFlow(); refresh(); }), { class: 'danger' })));
}
function details(t) { const f = (l, k, x) => h('label', {}, l, h('input', { class: 'field', name: k, id: 'd-' + k, value: t[k] || '', ...x })); sheet('Song details', h('form', { onsubmit: e => { e.preventDefault(); const d = new FormData(e.target); t.edited = true; for (const k of ['title', 'artist', 'album', 'year']) t[k] = d.get(k).trim() || (k === 'title' ? t.title : ''); saveTrack(t); dlg.close(); flow.replaceChildren(); renderFlow(); paint(); mediaSession(); refresh(); } }, f('Title', 'title'), f('Artist', 'artist'), f('Album', 'album'), f('Year', 'year', { inputMode: 'numeric', maxLength: 4 }), h('p', { class: 'note' }, [t.path || t.file, size(t.size), t.genre, plural(t.plays, 'play')].filter(Boolean).join(', ')), h('div', { class: 'btns' }, h('button', { class: 'btn main', type: 'submit' }, 'Save details')))); }
const KEYS = [['Space', 'Play or pause'], ['← →', 'Back or forward 5 seconds'], ['Shift ← →', 'Previous or next song'], ['↑ ↓', 'Volume'], ['0 to 9', 'Jump to that tenth of the song'], ['[ ]', 'Slower or faster'], ['S', 'Shuffle'], ['R', 'Repeat'], ['F', 'Like'], ['M', 'Mute'], ['O', 'Play old songs'], ['L Q E W', 'Library, queue, sound, lyrics'], ['/', 'Search'], ['Esc', 'Close a panel']];
function shortcuts() { sheet('Keyboard shortcuts', h('div', { class: 'kb' }, KEYS.flatMap(([k, d]) => [h('kbd', {}, k), h('span', {}, d)]))); }

// ---- The other screens -------------------------------------------------------------------------
// Each one gets this same bundle, so a screen never reaches into another one's insides.
const toTop = () => $('#scroll').scrollTo({ top: 0, behavior: 'instant' });
const scene = new Scene({ back: $('#back'), scroll: $('#scroll'), flow: $('#flowin'), hero: $('#stage'), app: $('#app'), calm: () => calm.matches || !P.motion, view, art: t => artOf(t), changed: () => { halo.bare = scene.live; halo.draw(); for (const li of [...(S.cards || []), ...(S.ghosts || [])]) li.replaceChildren(); pose(); } });
scene.dock = $('.dock');
/** Songs left the library: take them out of the queue too. */
function prune() { const c = S.queue[S.pos], gone = c && !tracks.has(c.id); S.queue = S.queue.filter(q => tracks.has(q.id)); if (S.orig) S.orig = S.orig.filter(q => tracks.has(q.id)); S.pos = Math.min(Math.max(0, S.queue.indexOf(c)), S.queue.length - 1); if (gone) { eng.pause(); eng.deck.track = null; } if (!S.queue.length && tracks.size) cueSrc(); else renderFlow(); paint(); saveSession(); }
/** One copy of a song replaces another wherever it was lined up. */
function swap(from, to) { for (const q of [...S.queue, ...(S.orig || [])]) if (q.id === from && to) q.id = to; }
const app = { eng, yt, sync, scene, tracks, lists, P, S, PREVIEW, IN_TAB, save, refresh, prune, swap, cueSrc, playSrc, playList, old, artOf, shuffled, openPanel, closePanel, openFolder, openSearch, openFilm, openMix, songsOf, toTop, paintBack, sheet, ask, confirmIt, dlg, addMusic: pick, leave: () => Promise.all([saveSession(), store.put('kv', 'prefs', P)]).catch(() => {}) };
const shelfUI = app.shelves = shelves(app), cloudUI = app.cloud = cloud(app), ytUI = app.ytView = ytView(app);

// ---- Wiring ------------------------------------------------------------------------------------
const choose = () => $('#files').click();
function addMenu() {
  const o = (ic, name, note, f) => h('button', { onclick: () => { dlg.close(); f(); } }, h('span', { class: 'two' }, icon(ic), h('span', {}, h('b', {}, name), h('small', {}, note))));
  sheet('Add music', h('div', { class: 'opts' }, o('cloud', P.drive ? 'Check Google Drive' : 'Google Drive', P.drive ? 'Bring in songs you uploaded since last time.' : 'All your folders. Play from Drive, or save them here.', () => cloudUI.drive({ choose: !P.drive })), FOLDERS && o('folder', 'A folder on this device', 'Every song in it, with its folders.', () => $('#folder').click()), o('note', 'Song files', 'Pick songs, or a pack from the song finder.', choose), !IOS && o('search', 'Find songs on this computer', 'Checks a drive and keeps the best copy of each.', () => { location.href = 'finder.html'; })));
}
function pick() { if (!IN_TAB) return addMenu(); sheet('Add Nitya to your Home Screen first', h('p', { class: 'note' }, 'An iPhone keeps songs added in Safari apart from the app on your Home Screen, and may delete them after a week without a visit. Tap Share, then Add to Home Screen, open Nitya from its icon and add your songs there.'), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => dlg.close() }, 'OK'), h('button', { class: 'btn', onclick: () => { dlg.close(); addMenu(); } }, 'Add here anyway'))); }
$('#folder').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
$('#files').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
$('#b-add').onclick = pick; $('#b-start').onclick = e => { if (e.detail) e.currentTarget.blur(); playSrc(); }; // blur, or the space bar would press it again
 $('#b-play').onclick = toggle; $('#b-next').onclick = () => next(false); $('#b-prev').onclick = prev; $('#b-shuffle').onclick = () => setShuffle(!P.shuffle); $('#b-repeat').onclick = cycleRepeat; $('#b-like').onclick = () => like(); $('#p-close').onclick = closePanel;
document.querySelectorAll('.tab').forEach(b => { b.onclick = () => openPanel(b.dataset.panel); });
seek.addEventListener('input', () => { dragging = true; paintTime(); }); seek.addEventListener('change', () => { dragging = false; eng.seek(seek.value / 1000 * eng.duration); saveSession(); });
const vol = $('#volume'), setVol = (v, m = false) => { P.volume = Math.max(0, Math.min(1, v)); P.muted = m; eng.apply({ volume: m ? 0 : P.volume }); vol.value = m ? 0 : P.volume * 100; fill(vol); setIcon($('#b-mute'), m || !P.volume ? 'mute' : 'vol'); $('#b-mute').setAttribute('aria-label', m ? 'Unmute' : 'Mute'); save(); };
vol.addEventListener('input', () => setVol(vol.value / 100)); $('#b-mute').onclick = () => setVol(P.volume || .5, !P.muted);
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || dlg.open) return; const el = e.target, typing = el.matches?.('input:not([type=range]):not([type=checkbox]),textarea,select'); if (e.key === 'Escape') { if (!$('#yt').hidden) ytUI.close(); else closePanel(); return; } if (typing || !$('#yt').hidden) return;
  const k = e.key, range = el.matches?.('input[type=range]'); if (k === ' ' && el.matches?.('button,input,summary,a')) return; if (range && k.startsWith('Arrow')) return;
  const f = { ' ': toggle, ArrowLeft: () => e.shiftKey ? prev() : eng.seek(eng.time - 5), ArrowRight: () => e.shiftKey ? next(false) : eng.seek(eng.time + 5), ArrowUp: () => setVol(P.volume + .05), ArrowDown: () => setVol(P.volume - .05), s: () => setShuffle(!P.shuffle), r: cycleRepeat, f: () => like(), m: () => setVol(P.volume || .5, !P.muted), o: () => playSrc('old'), l: () => openPanel('library'), q: () => openPanel('queue'), e: () => openPanel('sound'), w: () => openPanel('lyrics'), '/': () => { S.lib.tab = 'songs'; S.lib.list = null; openPanel('library', 'keep'); $('#lib-q')?.focus(); }, '?': shortcuts,
    '[': () => bump(-.05), ']': () => bump(.05) }[k.length === 1 ? k.toLowerCase() : k] || (/^\d$/.test(k) ? () => eng.seek(eng.duration * k / 10) : null); if (f) { e.preventDefault(); f(); }
});
const bump = d => { P.speed = +Math.max(.5, Math.min(2, P.speed + d)).toFixed(2); eng.apply({ speed: P.speed }); save(); paintTags(); toast(`Speed ${P.speed}×`, 1000); if (S.panel === 'sound') refresh(); };
let depth = 0; const hasFiles = e => e.dataTransfer?.types?.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; $('#drop').hidden = false; } }); addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } }); addEventListener('dragover', e => hasFiles(e) && e.preventDefault());
addEventListener('drop', async e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; $('#drop').hidden = true; const out = [], roots = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), flat = [...e.dataTransfer.files]; const walk = async n => { if (n.isFile) { const f = await new Promise((a, b) => n.file(a, b)); f.path = n.fullPath.slice(1); out.push(f); } else { const r = n.createReader(); for (let l; (l = await new Promise((a, b) => r.readEntries(a, b))).length;) for (const c of l) await walk(c); } }; try { for (const r of roots) await walk(r); } catch { /* use the flat list */ } addFiles(out.length ? out : flat); });
let installEvt = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S.panel === 'settings') refresh(); });
addEventListener('pagehide', saveSession); document.addEventListener('visibilitychange', () => { if (document.hidden && eng.track) saveSession(); }); setInterval(() => { if (S.sleep) paintTags(); }, 20000);
// The first screen fills the space above the player. Measured only while scrolled to the top, because the player folds up later.
const fit = () => { if ($('#scroll').scrollTop < 8 && !$('#app').classList.contains('mini')) document.documentElement.style.setProperty('--dockh', Math.round(innerHeight - $('.dock').getBoundingClientRect().top) + 'px'); };
new ResizeObserver(fit).observe($('.dock')); addEventListener('resize', fit); calm.addEventListener('change', () => calm.matches ? scene.stop() : scene.start());

// ---- Start ---------------------------------------------------------------------------------------
async function boot() {
  const signed = returned(); // first of all, so the pass from Google leaves the address bar
  await store.open(); const was = await store.get('kv', 'prefs').catch(() => null); // settings from version 1 keep only what still exists
  if (was) for (const k of Object.keys(P)) if (k in was && k !== 'ver' && (was.ver >= 2 || !['shuffle', 'viz'].includes(k)) && (k !== 'back' || was.ver >= 3)) P[k] = was[k]; paintBack(); eng.loopOne = P.repeat === 'one';
  for (const t of await store.all('tracks').catch(() => [])) if (!/^s-/.test(t.id)) tracks.set(t.id, t); for (const x of await store.all('lists').catch(() => [])) lists.set(x.id, x); if (!signed && await cloudUI.renew()) await new Promise(r => setTimeout(r, 5000)); /* off to Google and back, about a second. Still here after five? Then open as usual */ if (P.names < 2) { await sync.rename().catch(() => {}); P.names = 2; if (P.viz === (IOS ? 'off' : 'bars')) P.viz = 'halo'; /* the old default, not a choice */ if (P.src === 'old' && songsOf('best').length > 11) P.src = 'best'; save(); } await yt.restore().catch(() => {}); await sync.restore();
  await Promise.race([document.fonts?.load('800 40px Anek'), new Promise(r => setTimeout(r, 900))]).catch(() => {}); // sleeves are drawn with this font
  const probe = new Audio(); probe.volume = .5; if (probe.volume !== .5) $('#volbox').style.display = 'none'; // iPhones only allow the hardware volume keys
  eng.apply({ volume: P.muted ? 0 : P.volume, speed: P.speed, eq: P.eq, eqOn: P.eqOn, leveler: P.leveler, even: P.even, crossfade: P.crossfade, autoResume: P.autoResume }); halo.mode = P.viz; setVol(P.volume, P.muted); renderModes(); if (P.studio) try { await eng.setStudio(true); } catch { P.studio = false; }
  const s = await store.get('kv', 'session').catch(() => null), ids = (s?.ids || []).filter(i => tracks.has(i));
  if (ids.length) { S.queue = ids.map(entry); S.pos = Math.max(0, ids.indexOf(s.ids[s.pos])); if (s.orig && P.shuffle) { const pool = [...S.queue]; S.orig = s.orig.map(id => { const i = pool.findIndex(q => q.id === id); return i < 0 ? null : pool.splice(i, 1)[0]; }).filter(Boolean); } renderFlow(); if (sync.can(cur())) eng.load(cur(), { play: false, at: s.time > 2 ? s.time : 0 }); } else cueSrc();
  renderHome(); paint(); if (new URLSearchParams(location.search).get('go') === 'old') playSrc('old');
  if (!IOS) measure([...tracks.values()]); fit(); cloudUI.back(signed); setTimeout(() => scene.start(), 60); // the music first, the 3D after
  if (!PREVIEW && isSecureContext && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
// The font ships with the app. If a host refuses it, fall back to Google's copy.
document.fonts?.load('16px Anek').then(f => { if (!f.length) throw 0; }).catch(() => document.head.append(h('link', { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Anek+Telugu:wdth,wght@75..125,300..800&display=swap' })));
if (/^(localhost|127\.)/.test(location.hostname)) window.nitya = { eng, S, P, tracks, lists, yt, halo, addFiles, old, sync, scene, app }; // for tests only
