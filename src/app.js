// app.js: the conductor. It holds the state (what is in the queue, what is liked) and connects the buttons
// to the engine. Sound lives in engine.js, storage in store.js, song rules in library.js, YouTube weekdays in days.js.
import { $, h, icon, setIcon, clock, span, plural, size, toast, chip } from './dom.js';
import * as store from './store.js';
import { readTags, parseLrc } from './tags.js';
import { AUDIO, isOld, lengthOf } from './library.js';
import { unzip } from './pack.js';
import { shrink, worth, guess } from './shrink.js';
import { Engine, analyse, toWav, BANDS, PRESETS } from './engine.js';
import { Halo } from './halo.js';
import { YouTube } from './youtube.js';
import { DAYS, OPENING, classify } from './days.js';

const fill = r => r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%');
const shuffled = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const PREVIEW = !!window.claude || self.origin === 'null' || /claude/.test(location.hostname); // inside a Claude artifact
const IN_TAB = IOS && navigator.standalone === false && !PREVIEW; // an iPhone keeps a Safari tab's songs apart from the installed app's
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ---- State ----------------------------------------------------------------------------------
const tracks = new Map(), lists = new Map();
const P = { // preferences, saved to disk
  ver: 2, src: 'old', before: 2000, back: 'denim', repeat: 'all', shuffle: true, volume: .9, muted: false, speed: 1, eq: [...PRESETS['Car cabin']], eqOn: true, preset: 'Car cabin', custom: {},
  leveler: false, even: true, crossfade: 0, autoResume: true, studio: !IOS, viz: IOS ? 'off' : 'bars', sort: 'added', clientId: '', audioFirst: true, awake: true,
};
const S = { queue: [], pos: -1, orig: null, panel: null, lib: { tab: 'songs', q: '', show: 'all', list: null, shown: 150 }, sleep: null, counted: false, k: 0 };
const today = () => new Date().getDay();
let saveT; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => store.put('kv', 'prefs', P).catch(() => {}), 250); };
const saveTrack = t => store.put('tracks', t.id, t).catch(() => {});
const saveSession = () => store.put('kv', 'session', { ids: S.queue.map(q => q.id), pos: S.pos, time: eng.time, orig: S.orig?.map(q => q.id) || null }).catch(() => {});

// ---- Song files -----------------------------------------------------------------------------
const urls = new Map();
/** Turn a stored song into a URL the <audio> element can play. Keeps the last few ready. */
async function urlFor(t) {
  if (urls.has(t.id)) { const u = urls.get(t.id); urls.delete(t.id); urls.set(t.id, u); return u; }
  const blob = await blobOf(t); if (!blob) throw new Error('file missing');
  const u = URL.createObjectURL(blob); urls.set(t.id, u);
  while (urls.size > 5) { const [id, old] = urls.entries().next().value; if (eng.decks.some(d => d.track?.id === id)) break; URL.revokeObjectURL(old); urls.delete(id); }
  return u;
}
const blobOf = t => store.get('blobs', t.id);
const eng = new Engine(urlFor), halo = new Halo($('#halo'), eng), yt = new YouTube();

// Songs without a cover in their file get one of four, always the same one for the same song.
const STOCK = ['radio', 'cassette', 'vinyl', 'horn'];
const stock = t => { let n = 0; for (const c of t?.id || '') n = (n * 31 + c.codePointAt(0)) >>> 0; return `art/${STOCK[n % 4]}.jpg`; };
const arts = new Map();
async function artOf(t) { // full-size cover
  if (!t?.hasArt) return stock(t); if (arts.has(t.id)) return arts.get(t.id);
  const b = await store.get('art', t.id); if (!b) return t.thumb || stock(t); const u = URL.createObjectURL(b); arts.set(t.id, u); return u;
}
const thumbOf = t => t.thumb || stock(t);

/** Shrink an embedded cover: a small one for lists, a larger one for the carousel. */
async function digestArt(blob) {
  const img = await createImageBitmap(blob), cut = s => { const c = h('canvas', { width: s, height: s }), m = Math.min(img.width, img.height); c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, s, s); return c; };
  return { thumb: cut(112).toDataURL('image/jpeg', .8), cover: await new Promise(r => cut(600).toBlob(r, 'image/jpeg', .84)) };
}

async function addFiles(list) {
  let files = [...list]; const packs = files.filter(f => /\.zip$/i.test(f.name));
  if (packs.length) { toast('Opening the pack', 60000); files = files.filter(f => !packs.includes(f)); for (const z of packs) try { files.push(...await unzip(z, /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|webm|aiff?|lrc)$/i)); } catch (e) { toast(e.message, 6000); await new Promise(r => setTimeout(r, 2500)); } }
  const songs = files.filter(f => AUDIO.test(f.name) || f.type.startsWith('audio/')), lrc = files.filter(f => /\.lrc$/i.test(f.name));
  if (!songs.length && !lrc.length) return toast('No audio files in there. MP3, M4A, FLAC and WAV all work, and so do packs from the song finder.');
  const fresh = []; let dup = 0, full = false, i = 0;
  for (const f of songs) {
    if (songs.length > 3) toast(`Adding ${++i} of ${songs.length}`, 60000);
    let n = 5381; for (const c of f.name + '|' + f.size) n = (n * 33 ^ c.codePointAt(0)) >>> 0; const id = 'f-' + n.toString(36) + f.size.toString(36);
    if (tracks.has(id)) { dup++; continue; }
    const g = await readTags(f);
    const t = { id, title: g.title, artist: g.artist || '', album: g.album || '', year: g.year || '', genre: g.genre || '', dur: 0, liked: false, plays: 0, last: 0, added: Date.now() + fresh.length, lyrics: g.lyrics || '', synced: g.synced || null, file: f.name, path: f.path || f.webkitRelativePath || '', size: f.size };
    if (g.art) try { const a = await digestArt(g.art); Object.assign(t, { thumb: a.thumb, hasArt: true }); await store.put('art', id, a.cover); } catch { /* unreadable cover: use a stock one */ }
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
const measure = l => { for (const t of l) if (!t.peaks) measuring = measuring.then(async () => { try { const r = await analyse(await blobOf(t)); if (!r) return; Object.assign(t, { peaks: r.peaks, gain: r.gain, dur: t.dur || r.dur }); saveTrack(t); if (eng.track?.id === t.id) { eng.apply(); drawWave(); } } catch { /* no waveform for this one */ } }); };

// ---- Queue ----------------------------------------------------------------------------------
const entry = id => ({ k: ++S.k, id });
const cur = () => tracks.get(S.queue[S.pos]?.id);
/** Old or not: what you marked by hand wins, then the rule in library.js. */
const old = t => t.old ?? (isOld(t, P.before) === true);
/** The chips on the home screen. Each one is a name and the songs behind it. */
const SOURCES = () => [{ id: 'old', name: 'Old songs' }, { id: 'liked', name: 'Liked' }, { id: 'all', name: 'All songs' }, ...[...lists.values()].map(x => ({ id: x.id, name: x.name }))];
function songsOf(id) {
  if (lists.has(id)) return lists.get(id).ids.map(i => tracks.get(i)).filter(Boolean);
  const l = [...tracks.values()].sort((a, b) => a.added - b.added); return id === 'old' ? l.filter(old) : id === 'liked' ? l.filter(t => t.liked) : l;
}
/** The chosen source, or all songs when that one is empty or was deleted. */
const src = () => (P.src === 'old' && songsOf('old').length) || P.src === 'liked' || lists.get(P.src)?.ids.length ? P.src : 'all';
function setQueue(ids, pos = 0) { S.queue = ids.map(entry); S.pos = ids.length ? pos : -1; S.orig = null; if (P.shuffle && ids.length) { S.orig = [...S.queue]; const c = S.queue[pos]; S.queue = [c, ...shuffled(S.queue.filter(q => q !== c))]; S.pos = 0; } }
/** Line up the chosen source without starting it. */
function cueSrc() { const l = songsOf(src()).map(t => t.id); setQueue(l, P.shuffle && l.length ? Math.floor(Math.random() * l.length) : 0); renderFlow(); const t = cur(); if (t) eng.load(t, { play: false }); }
async function playSrc(id = src()) {
  P.src = id; save(); const l = songsOf(id).map(t => t.id); if (!l.length) return toast(id === 'liked' ? 'No liked songs yet. Tap the heart on a song you love.' : 'No songs here yet.'); setQueue(l, P.shuffle ? Math.floor(Math.random() * l.length) : 0); renderFlow(); renderHome(); await playAt(S.pos);
}
async function playAt(i, opt = {}) { S.pos = i; const t = cur(); if (!t) return; S.counted = false; await eng.load(t, { play: true, ...opt }); }
function nextIndex(auto) { if (auto && P.repeat === 'one') return S.pos; if (S.pos + 1 < S.queue.length) return S.pos + 1; return P.repeat === 'all' || !auto ? 0 : -1; }
function next(auto, opt) {
  if (!S.queue.length) return; const i = nextIndex(auto); if (i < 0) { eng.pause(); return eng.seek(0); }
  if (i === 0 && P.shuffle && S.queue.length > 2 && S.pos > 0) { S.queue = shuffled(S.queue); renderFlow(); } return playAt(i, opt);
}
function prev() { if (eng.time > 4 || !S.queue.length) return eng.seek(0); playAt((S.pos - 1 + S.queue.length) % S.queue.length); }
function toggle() { if (eng.playing) eng.pause(); else if (eng.track) eng.play(); else if (S.queue.length) playAt(Math.max(0, S.pos)); else if (tracks.size) playSrc(); else pick(); }
function setShuffle(on) {
  P.shuffle = on; const c = S.queue[S.pos];
  if (on) { S.orig = [...S.queue]; S.queue = c ? [c, ...shuffled(S.queue.filter(q => q !== c))] : shuffled(S.queue); S.pos = c ? 0 : -1; }
  else if (S.orig) { const have = new Set(S.queue), o = S.orig.filter(q => have.has(q)); S.queue = [...o, ...S.queue.filter(q => !o.includes(q))]; S.pos = S.queue.indexOf(c); S.orig = null; }
  save(); renderModes(); renderFlow(); refresh(); toast(on ? 'Shuffle on' : 'Shuffle off, original order restored', 1600);
}
function cycleRepeat() { P.repeat = { off: 'all', all: 'one', one: 'off' }[P.repeat]; eng.loopOne = P.repeat === 'one'; save(); renderModes(); renderFlow(); toast({ off: 'Repeat off', all: 'Repeating the queue', one: 'Repeating this song' }[P.repeat], 1600); }
function enqueue(id, now) { const q = entry(id); if (now && S.pos >= 0) S.queue.splice(S.pos + 1, 0, q); else S.queue.push(q); S.orig?.push(q); if (S.pos < 0) { S.pos = 0; eng.load(cur(), { play: false }); } renderFlow(); refresh(); saveSession(); toast(now ? 'Plays next' : 'Added to the queue', 1600); }
function dequeue(i) { const was = i === S.pos, on = eng.playing; const [q] = S.queue.splice(i, 1); if (S.orig) S.orig = S.orig.filter(x => x !== q); if (i < S.pos) S.pos--; if (was) { if (S.pos >= S.queue.length) S.pos = S.queue.length - 1; const t = cur(); if (t) eng.load(t, { play: on }); else { eng.pause(); eng.deck.track = null; paint(); } } renderFlow(); refresh(); saveSession(); }
function like(t = eng.track) { if (!t) return; t.liked = !t.liked; saveTrack(t); paint(); refresh(); toast(t.liked ? 'Liked' : 'Removed from liked', 1400); }

// ---- Engine events --------------------------------------------------------------------------
eng.addEventListener('track', () => { const t = eng.track; paint(); drawWave(); mediaSession(); centre(S.pos); if (IOS && !document.hidden) measure([t]); if (S.panel === 'queue' || S.panel === 'library' || S.panel === 'lyrics') refresh(); saveSession(); });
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
eng.addEventListener('ended', () => { if (S.sleep?.song) { S.sleep = null; paintTags(); eng.pause(); return; } if (P.repeat === 'one') { eng.seek(0); return eng.play(); } next(true); });
// On an iPhone the song on repeat loops by itself, so count each round here.
eng.addEventListener('looped', () => { S.counted = false; if (S.sleep?.song) { S.sleep = null; paintTags(); eng.pause(); eng.seek(0); } });
let soonFor; eng.addEventListener('soon', () => { const q = S.queue[S.pos]; if (soonFor === q) return; soonFor = q; const i = nextIndex(true); if (i >= 0 && i !== S.pos) eng.prepare(tracks.get(S.queue[i].id)); });
eng.addEventListener('crossfade', e => { if (P.repeat === 'one' || S.sleep?.song || S.queue.length < 2 || nextIndex(true) < 0) return; next(true, { fade: e.detail }); });
eng.addEventListener('cut', () => { paintPlay(); if (document.visibilityState === 'visible') toast(P.autoResume ? 'Something else took the audio. It resumes when you come back here.' : 'Something else took the audio. Tap play to go on.'); });
eng.addEventListener('resumed', e => toast(`Resumed because ${e.detail}`, 2200));
eng.addEventListener('blocked', () => { paintPlay(); toast('Tap play to begin. Browsers need one tap before sound.'); });
let fails = 0; eng.addEventListener('playing', () => { fails = 0; });
eng.addEventListener('fail', async e => {
  const t = e.detail; if (!t) return;
  if (!t.repacked && t.size < 60 << 20) { // format fallback: decode it ourselves and store a WAV copy
    t.repacked = true; toast(`Converting “${t.title}” to a format this device can play`, 8000);
    try { const w = await toWav(await blobOf(t)); await store.put('blobs', t.id, w); URL.revokeObjectURL(urls.get(t.id)); urls.delete(t.id); saveTrack(t); toast('Converted'); return eng.load(t, { play: true }); } catch { /* cannot decode either */ }
  }
  toast(`This device cannot play “${t.title}”. Convert it to MP3 or M4A and add it again.`, 6000); if (++fails < Math.min(4, S.queue.length)) next(true); else { eng.pause(); fails = 0; }
});

// ---- Lock screen, car display and headset buttons ---------------------------------------------
const MS = navigator.mediaSession;
async function mediaSession() {
  const t = eng.track; if (!MS || !t || !window.MediaMetadata) return; const src = new URL(await artOf(t), location.href).href; if (eng.track !== t) return;
  MS.metadata = new MediaMetadata({ title: t.title, artist: t.artist || 'Nitya', album: t.album || 'Nitya', artwork: [{ src, sizes: '600x600', type: 'image/jpeg' }] });
}
function position() { if (!MS) return; MS.playbackState = eng.playing ? 'playing' : eng.track ? 'paused' : 'none'; const d = eng.duration; if (d > 0) try { MS.setPositionState({ duration: d, playbackRate: P.speed, position: Math.min(eng.time, d) }); } catch { /* old browser */ } }
/** iPhones show either skip buttons or previous/next, never both, and may forget them until sound is running. So: no skip
 *  buttons there, and register again each time a song starts. */
const keys = () => { if (MS) for (const [a, f] of Object.entries({ play: () => eng.play(), pause: () => eng.pause(), stop: () => eng.pause(), nexttrack: () => next(false), previoustrack: prev, seekto: d => eng.seek(d.seekTime), seekforward: IOS ? null : d => eng.seek(eng.time + (d.seekOffset || 10)), seekbackward: IOS ? null : d => eng.seek(eng.time - (d.seekOffset || 10)) })) try { MS.setActionHandler(a, f); } catch { /* not supported here */ } };
keys(); eng.addEventListener('state', () => { if (IOS && eng.playing) keys(); });

// ---- Painting -------------------------------------------------------------------------------
const BACKS = { denim: ['Denim', '#34566e', '#1f3747'], sage: ['Sage', '#3f6052', '#243b32'], clay: ['Clay', '#8a4a38', '#532a20'], night: ['Night', '#2b2f36', '#17191d'] };
function paintBack() { const [, g, d] = BACKS[P.back] || BACKS.denim, r = document.documentElement.style; r.setProperty('--ground', g); r.setProperty('--deep', d); $('meta[name=theme-color]').content = g; }
function paint() {
  const t = eng.track; $('#n-title').textContent = t?.title || 'Nothing playing'; $('#n-artist').textContent = t ? t.artist : ''; if (t) $('#n-art').src = thumbOf(t); $('#n-art').hidden = !t;
  $('#b-like').setAttribute('aria-pressed', !!t?.liked); setIcon($('#b-like'), t?.liked ? 'hearted' : 'heart'); document.title = t && eng.playing ? `${t.title} · Nitya` : 'Nitya'; paintTime(); paintPlay(); paintTags();
}
function paintPlay() { const p = eng.playing; setIcon($('#b-play'), p ? 'pause' : 'play'); $('#b-play').setAttribute('aria-label', p ? 'Pause' : 'Play'); }
const seek = $('#seek'); let dragging = false;
function paintTime() { const d = eng.duration, t = dragging ? seek.value / 1000 * d : eng.time; $('#t-now').textContent = clock(t); $('#t-end').textContent = clock(d); if (!dragging) seek.value = d ? t / d * 1000 : 0; seek.setAttribute('aria-valuetext', `${clock(t)} of ${clock(d)}`); drawWave(d ? t / d : 0); }
function paintTags() { const a = []; if (P.speed !== 1) a.push(P.speed + '×'); if (S.sleep) a.push(S.sleep.song ? 'Stops after this song' : `Stops in ${Math.max(1, Math.ceil((S.sleep.at - Date.now()) / 60e3))} min`); $('#t-tags').textContent = a.join(', '); }
let waveAt = 0; const wave = $('#wave');
function drawWave(p = waveAt) {
  waveAt = p; const r = wave.getBoundingClientRect(); if (!r.width) return; const d = Math.min(2, devicePixelRatio || 1), W = Math.round(r.width * d), H = Math.round(r.height * d); if (wave.width !== W || wave.height !== H) { wave.width = W; wave.height = H; }
  const x = wave.getContext('2d'), n = Math.max(24, Math.floor(r.width / 5)), pk = eng.track?.peaks, bw = W / n; x.clearRect(0, 0, W, H);
  for (let i = 0; i < n; i++) { let v = 6; if (pk) { const a = Math.floor(i / n * pk.length), b = Math.max(a + 1, Math.ceil((i + 1) / n * pk.length)); v = Math.max(...pk.slice(a, b)); } const l = Math.max(3 * d, v / 100 * H * .92); x.fillStyle = (i + .5) / n <= p ? '#fff' : 'rgba(255,255,255,.36)'; x.beginPath(); x.roundRect ? x.roundRect(i * bw + bw * .2, (H - l) / 2, bw * .6, l, bw * .3) : x.rect(i * bw + bw * .2, (H - l) / 2, bw * .6, l); x.fill(); }
}
function renderModes() { const s = $('#b-shuffle'), r = $('#b-repeat'); s.setAttribute('aria-pressed', P.shuffle); s.setAttribute('aria-label', 'Shuffle: ' + (P.shuffle ? 'on' : 'off')); r.setAttribute('aria-pressed', P.repeat !== 'off'); r.setAttribute('aria-label', 'Repeat: ' + { off: 'off', all: 'queue', one: 'this song' }[P.repeat]); setIcon(r, P.repeat === 'one' ? 'repeat1' : 'repeat'); }
function renderHome() {
  const id = src(), l = songsOf(id), has = tracks.size > 0, sec = l.reduce((n, t) => n + (t.dur || 0), 0); $('#home').hidden = $('#sources').hidden = !has; if (!has) return;
  const list = lists.get(id); $('#src-name').textContent = list ? list.name : plural(l.length, { old: 'old song', liked: 'liked song', all: 'song' }[id]);
  $('#src-note').textContent = !l.length ? 'Tap the heart on a song and it shows up here.' : list ? `${plural(l.length, 'song')}, ${span(sec)}` : span(sec);
  $('#b-start').disabled = !l.length; $('#sources').replaceChildren(...SOURCES().map(x => { const n = songsOf(x.id).length; return n || x.id === 'liked' ? chip(x.name, x.id === id, () => { P.src = x.id; save(); if (!eng.playing && n) cueSrc(); renderHome(); $('#sources [aria-pressed=true]')?.focus({ preventScroll: true }); }) : ''; }));
}

// ---- Cover flow: a native sideways scroller, tilted in 3D as it moves ----------------------------
const flow = $('#flow'); let poseQ = false, idleT;
function renderFlow() {
  if (!S.queue.length) {
    flow.replaceChildren(); halo.frame(null); $('.none')?.remove(); if (tracks.size) return void $('#shrine').append(h('div', { class: 'none' }, h('p', {}, 'The queue is empty. Press Play to line up songs.')));
    const web = new URL('finder.html', location.href), phone = matchMedia('(pointer:coarse)').matches, add = h('button', { class: 'btn' + (phone ? ' main' : ''), onclick: pick }, icon('add'), 'Add songs'), find = h('a', { class: 'btn' + (phone ? '' : ' main'), href: web.href }, icon('search'), 'Find songs on this computer');
    return void $('#shrine').append(h('div', { class: 'none' }, h('img', { src: 'art/radio.jpg', alt: '', width: 190, height: 190 }), h('h2', {}, 'Put your songs in here'), h('p', {}, IN_TAB ? 'First tap Share, then Add to Home Screen, and open Nitya from its icon. Songs added here in Safari do not move over.' : 'They stay on this device and play with no signal.'), h('div', { class: 'btns' }, phone ? add : [find, add]),
      phone && h('p', { class: 'small' }, 'Songs on a computer? Open this there: ', h('b', {}, web.host + web.pathname))));
  }
  $('.none')?.remove(); const had = new Map([...flow.children].map(l => [l.dataset.k, l])), n = S.queue.length;
  const card = (q, i, ghost) => {
    const t = tracks.get(q.id), key = (ghost ? 'g' : '') + q.k; let li = had.get(key);
    if (!li) { li = h('li', { 'data-k': key, class: ghost ? 'ghost' : '', 'aria-hidden': ghost ? 'true' : null }, h('button', { class: 'card', tabIndex: -1, onclick: () => tapCard(q.k) }, h('span', { class: 'cap' }, h('b', {}, t.title), h('span', { class: 'by' }, t.artist || '')))); }
    li.at = i; li.track = t; li.style.setProperty('--i', i); li.firstChild.setAttribute('aria-label', `Play ${t.title}`); return li;
  };
  const items = S.queue.map((q, i) => card(q, i));
  // When the queue repeats it is a loop, so the last songs show to the left of the first one (and the other way round).
  if (P.repeat === 'all' && n > 5) for (let j = 1; j <= 3; j++) items.push(card(S.queue[n - j], -j, true), card(S.queue[j - 1], n + j - 1, true));
  flow.replaceChildren(...items); centre(S.pos, true); pose();
}
function tapCard(k) { const i = S.queue.findIndex(q => q.k === k); if (i === S.pos && eng.track) toggle(); else playAt(i); }
const stepOf = () => flow.firstElementChild?.offsetWidth || 1;
function centre(i, jump) { if (i >= 0) flow.scrollTo({ left: i * stepOf(), behavior: jump || calm.matches ? 'instant' : 'smooth' }); }
function pose() {
  poseQ = false; const st = stepOf(), x = flow.scrollLeft / st, c = Math.round(x);
  [...flow.children].forEach(li => {
    const d = li.at - x, a = Math.abs(d), card = li.firstChild; if (a > 4.5) { card.style.visibility = 'hidden'; return; }
    if (!li.dataset.art) { li.dataset.art = 1; artOf(li.track).then(u => card.prepend(h('img', { src: u, alt: '', draggable: false }))); }
    const e = Math.min(1, a), s = Math.sign(d); card.style.visibility = 'visible'; li.style.zIndex = 50 - Math.round(a * 10);
    card.style.setProperty('--dim', Math.min(.72, e * .3 + Math.max(0, a - 1) * .2)); card.style.transform = `translateX(${s * (e * .1 - Math.max(0, a - 1) * .2) * 100}%) perspective(1100px) rotateY(${-s * e * 38}deg) scale(${1 - e * .15 - Math.max(0, a - 1) * .07})`;
  });
  const m = flow.children[c]; if (m) { const a = m.getBoundingClientRect(), b = $('#halo').getBoundingClientRect(), w = m.firstChild.offsetWidth; halo.frame({ x: a.left + a.width / 2 - w / 2 - b.left, y: a.top - b.top, w, h: w, arch: w * .12 }); $('#halo').style.opacity = halo.mode === 'halo' ? Math.max(0, 1 - Math.abs(x - c) * 3.4) * (c === S.pos ? 1 : .25) : 1; }
}
flow.addEventListener('scroll', () => { if (!poseQ) { poseQ = true; requestAnimationFrame(pose); } clearTimeout(idleT); idleT = setTimeout(() => centre(S.pos), 7000); }, { passive: true });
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
const TITLES = { library: 'Library', queue: 'Queue', sound: 'Sound', lyrics: 'Lyrics', settings: 'Settings' };
function openPanel(p, focus) {
  if (p === 'youtube') { closePanel(); return openYouTube(); } const same = S.panel === p; if (same && focus !== 'keep') return closePanel(); S.panel = p; $('#panel').hidden = false; $('#app').classList.add('open'); $('#p-title').textContent = TITLES[p]; $('#p-body').scrollTop = 0;
  document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-expanded', b.dataset.panel === p)); refresh(); if (focus !== 'keep') $('#p-title').focus({ preventScroll: true });
}
function closePanel() { if (!S.panel) return; const b = document.querySelector(`.tab[data-panel=${S.panel}]`); S.panel = null; $('#panel').hidden = true; $('#app').classList.remove('open'); document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-expanded', 'false')); b?.focus({ preventScroll: true }); }
function refresh() { renderHome(); const b = $('#p-body'), top = b.scrollTop; ({ library: pLibrary, queue: pQueue, sound: pSound, lyrics: pLyrics, settings: pSettings })[S.panel]?.(b); b.scrollTop = top; }

function row(t, { onplay, right = [], on, img = true, sub }) { return h('li', { class: 'row' + (on ? ' on' : ''), 'aria-current': on ? 'true' : null }, img && h('img', { src: thumbOf(t), alt: '', loading: 'lazy' }), h('button', { class: 't', onclick: onplay, 'aria-label': `Play ${t.title}` }, h('b', {}, t.title), h('span', {}, sub ?? [t.artist, t.dur ? clock(t.dur) : ''].filter(Boolean).join(', '))), h('div', { class: 'r' }, right)); }
const ib = (n, label, f, x = {}) => h('button', { class: 'ib ' + (x.class || ''), 'aria-label': label, onclick: f }, icon(n));
const yearTag = t => t.year && h('span', { class: 'yr' }, String(t.year).slice(0, 4));

function pLibrary(b) {
  const L = S.lib; if (L.list) return pList(b); const box = h('div'), q = h('input', { class: 'field', id: 'lib-q', type: 'search', placeholder: 'Search your songs', value: L.q, 'aria-label': 'Search your songs', oninput: e => { L.q = e.target.value; L.shown = 150; draw(); } });
  const draw = () => {
    const w = L.q.toLowerCase().trim(); let l = [...tracks.values()]; if (w) l = l.filter(t => `${t.title} ${t.artist} ${t.album} ${t.file || ''}`.toLowerCase().includes(w));
    if (L.show === 'liked') l = l.filter(t => t.liked); else if (L.show === 'old') l = l.filter(old); else if (L.show === 'new') l = l.filter(t => !old(t));
    l.sort({ added: (a, b) => b.added - a.added, title: (a, b) => a.title.localeCompare(b.title), year: (a, b) => (parseInt(a.year) || 9999) - (parseInt(b.year) || 9999) || a.title.localeCompare(b.title), plays: (a, b) => b.plays - a.plays || b.last - a.last }[P.sort]); const ids = l.map(t => t.id);
    box.replaceChildren(h('div', { class: 'btns' }, h('button', { class: 'btn', disabled: !l.length, onclick: () => { setQueue(ids); renderFlow(); playAt(S.pos); } }, icon('play'), 'Play all'), h('button', { class: 'btn', disabled: !l.length, onclick: () => { P.shuffle = true; save(); setQueue(ids, Math.floor(Math.random() * ids.length)); renderModes(); renderFlow(); playAt(0); } }, icon('shuffle'), 'Shuffle')),
      l.length ? h('ul', { class: 'rows' }, l.slice(0, L.shown).map((t, i) => row(t, { on: eng.track?.id === t.id, onplay: () => { setQueue(ids, i); renderFlow(); playAt(S.pos); }, right: [yearTag(t), ib('more', `More for ${t.title}`, () => menu(t))] }))) : h('p', { class: 'note' }, w ? `Nothing matches “${L.q}”.` : L.show === 'liked' ? 'Songs you like appear here. Tap the heart next to the seek bar.' : L.show === 'old' ? 'No old songs found. Open the three dots on a song and mark it as one.' : 'No songs here yet.'),
      l.length > L.shown ? h('button', { class: 'btn', onclick: () => { L.shown += 300; draw(); } }, `Show ${l.length - L.shown} more`) : '');
  };
  b.replaceChildren(h('div', { class: 'chips' }, chip('Songs', L.tab === 'songs', () => { L.tab = 'songs'; refresh(); }), chip('Playlists', L.tab === 'lists', () => { L.tab = 'lists'; refresh(); }), chip('Add songs', false, pick)));
  if (L.tab === 'lists') {
    const it = (name, sub, f, art) => h('li', { class: 'row' }, h('img', { src: art, alt: '' }), h('button', { class: 't', onclick: f }, h('b', {}, name), h('span', {}, sub)), h('span')), open = (x) => { L.list = x; refresh(); $('#p-body').scrollTop = 0; };
    return b.append(h('button', { class: 'btn main', onclick: () => ask('New playlist', 'Name', '', 'Create playlist', v => { const x = { id: 'l' + Date.now(), name: v, ids: [] }; lists.set(x.id, x); store.put('lists', x.id, x); refresh(); }) }, icon('add'), 'New playlist'),
      h('ul', { class: 'rows' }, [...lists.values()].map(x => it(x.name, plural(x.ids.length, 'song'), () => open(x.id), x.ids[0] && tracks.get(x.ids[0]) ? thumbOf(tracks.get(x.ids[0])) : 'art/cassette.jpg'))), !lists.size && h('p', { class: 'note', style: 'margin-top:10px' }, 'Make one for the morning drive. It then shows on the home screen.'));
  }
  b.append(q, h('div', { class: 'chips' }, chip('All', L.show === 'all', () => { L.show = 'all'; refresh(); }), chip('Old songs', L.show === 'old', () => { L.show = 'old'; refresh(); }), chip('Newer', L.show === 'new', () => { L.show = 'new'; refresh(); }), chip('Liked', L.show === 'liked', () => { L.show = 'liked'; refresh(); })),
    h('label', { class: 'set' }, h('b', {}, 'Sort by'), h('select', { class: 'field', style: 'width:auto', onchange: e => { P.sort = e.target.value; save(); draw(); } }, [['added', 'Newest'], ['title', 'Title'], ['year', 'Oldest year'], ['plays', 'Most played']].map(([v, n]) => h('option', { value: v, selected: P.sort === v }, n)))), box); draw();
}
function pList(b) { // one playlist
  const L = S.lib, x = lists.get(L.list); if (!x) { L.list = null; return pLibrary(b); }
  const ids = x.ids.filter(i => tracks.has(i)), keep = v => { x.ids = v; store.put('lists', x.id, x); refresh(); };
  const ul = h('ul', { class: 'rows' }, ids.map((id, i) => { const t = tracks.get(id); return row(t, { on: eng.track?.id === id, onplay: () => { setQueue(ids, i); renderFlow(); playAt(S.pos); }, right: [ib('close', `Remove ${t.title} from this playlist`, () => keep(ids.filter((_, j) => j !== i))), ib('grip', `Move ${t.title}. Use up and down arrows`, null, { class: 'grip' })] }); })); sortable(ul, (i, j) => keep(move([...ids], i, j)));
  b.replaceChildren(h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => { L.list = null; refresh(); } }, icon('back'), 'All playlists')), h('h3', { style: 'font-size:22px;margin:8px 0 2px' }, x.name),
    h('div', { class: 'btns' }, h('button', { class: 'btn main', disabled: !ids.length, onclick: () => playSrc(x.id) }, icon('play'), 'Play'), h('button', { class: 'btn', onclick: () => ask('Rename playlist', 'Name', x.name, 'Rename', v => { x.name = v; store.put('lists', x.id, x); refresh(); }) }, 'Rename'), h('button', { class: 'btn', onclick: () => confirmIt(`Delete “${x.name}”?`, 'The songs stay in your library.', 'Delete playlist', () => { lists.delete(x.id); store.del('lists', x.id); L.list = null; refresh(); }) }, 'Delete')),
    ids.length ? ul : h('p', { class: 'note' }, 'Empty. In Songs, open the three dots on a song and choose Add to playlist.'));
}
function pQueue(b) {
  const total = S.queue.reduce((s, q) => s + (tracks.get(q.id)?.dur || 0), 0), ul = h('ul', { class: 'rows' }, S.queue.slice(0, 400).map((q, i) => { const t = tracks.get(q.id); return row(t, { on: i === S.pos, onplay: () => i === S.pos ? toggle() : playAt(i), right: [ib('close', `Remove ${t.title} from the queue`, () => dequeue(i)), ib('grip', `Move ${t.title}. Use up and down arrows`, null, { class: 'grip' })] }); }));
  sortable(ul, (i, j) => { const c = S.queue[S.pos]; move(S.queue, i, j); S.pos = S.queue.indexOf(c); soonFor = null; renderFlow(); refresh(); saveSession(); });
  b.replaceChildren(h('p', { class: 'note' }, S.queue.length ? `${plural(S.queue.length, 'song')}${total ? ', ' + clock(total) : ''}. Drag the handles to change the order.` : 'The queue is empty. Pick a song to fill it.'),
    S.queue.length ? h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => ask('Save as playlist', 'Name', 'Morning drive', 'Save playlist', v => { const x = { id: 'l' + Date.now(), name: v, ids: S.queue.map(q => q.id) }; lists.set(x.id, x); store.put('lists', x.id, x); toast('Playlist saved'); refresh(); }) }, 'Save as playlist'), h('button', { class: 'btn', onclick: () => { const c = S.queue[S.pos]; S.queue = c ? [c] : []; S.pos = c ? 0 : -1; S.orig = null; renderFlow(); refresh(); saveSession(); } }, 'Clear the rest')) : '', ul);
}
const sw = (name, note, on, f, id) => h('label', { class: 'set' }, h('b', {}, name, note && h('small', {}, note)), h('input', { type: 'checkbox', class: 'sw', role: 'switch', checked: on, id, onchange: e => f(e.target.checked) }));
function slider(name, note, min, max, step, val, fmt, f, id) { const o = h('output', {}, fmt(val)), r = h('input', { type: 'range', min, max, step, value: val, id, 'aria-label': name, oninput: e => { fill(r); o.textContent = fmt(+r.value); f(+r.value); } }); fill(r); return h('div', { class: 'set' }, h('b', {}, name, note && h('small', {}, note)), o, r); }
function pSound(b) {
  const on = P.studio, all = { ...PRESETS, ...P.custom }, cv = h('canvas', { class: 'curve', 'aria-hidden': 'true' }), outs = [], ins = [];
  const curve = () => { const r = cv.getBoundingClientRect(); if (!r.width) return; const d = Math.min(2, devicePixelRatio || 1), W = cv.width = r.width * d, H = cv.height = r.height * d, x = cv.getContext('2d'), n = 160, f = Float32Array.from({ length: n }, (_, i) => 20 * 2 ** (i / (n - 1) * 9.96)), g = eng.curve(f), y = v => H / 2 - v / 15 * H / 2; x.strokeStyle = 'rgba(255,255,255,.22)'; x.lineWidth = d; x.beginPath(); x.moveTo(0, H / 2); x.lineTo(W, H / 2); x.stroke(); x.beginPath(); for (let i = 0; i < n; i++) x.lineTo(i / (n - 1) * W, y(g[i])); x.strokeStyle = '#fff'; x.lineWidth = 2.2 * d; x.lineJoin = 'round'; x.stroke(); x.lineTo(W, H); x.lineTo(0, H); x.closePath(); const q = x.createLinearGradient(0, 0, 0, H); q.addColorStop(0, 'rgba(255,255,255,.26)'); q.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = q; x.fill(); };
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
  const t = eng.track; lyrOn = -1; if (!t) return b.replaceChildren(h('p', { class: 'note' }, 'Play a song to see its words here.'));
  const add = h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => pasteLyrics(t) }, t.lyrics || t.synced ? 'Edit words' : 'Add words'));
  if (t.synced?.length) return b.replaceChildren(h('p', { class: 'note' }, 'Tap a line to jump to it.'), h('div', { class: 'lyr' }, t.synced.map(([s, x]) => h('button', { onclick: () => eng.seek(s) }, x || '…'))), add);
  if (t.lyrics) return b.replaceChildren(h('div', { class: 'lyr', style: 'padding-bottom:12px' }, t.lyrics.split(/\r?\n/).map(l => h('p', { class: 'on', style: 'font-weight:500' }, l || '\u00a0'))), add);
  b.replaceChildren(h('p', { class: 'note' }, `“${t.title}” has no words saved in its file. Paste them, or add an .lrc file with the same name as the song and the lines will follow along.`), add);
}
function followLyrics() { const s = eng.track?.synced; if (!s) return; let i = -1; while (i + 1 < s.length && s[i + 1][0] <= eng.time + .2) i++; if (i === lyrOn) return; lyrOn = i; const l = $('#p-body').querySelectorAll('.lyr button'); l.forEach((e, j) => e.classList.toggle('on', j === i)); if (l[i]) { const b = $('#p-body'); b.scrollTo({ top: l[i].offsetTop - b.clientHeight * .35, behavior: calm.matches ? 'instant' : 'smooth' }); } }
function pasteLyrics(t) { const a = h('textarea', { class: 'field', id: 'lyr-in', style: 'min-height:220px', value: t.synced ? t.synced.map(([s, x]) => `[${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}]${x}`).join('\n') : t.lyrics || '' }); sheet('Words for ' + t.title, h('label', {}, 'Plain text, or timed lines such as [00:12.50]', a), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => { const l = parseLrc(a.value); t.synced = l.length ? l : null; t.lyrics = l.length ? '' : a.value.trim(); saveTrack(t); $('#dlg').close(); refresh(); } }, 'Save words'), h('button', { class: 'btn', onclick: () => $('#dlg').close() }, 'Cancel'))); }

function pSettings(b) {
  const all = [...tracks.values()], total = all.reduce((n, t) => n + (t.size || 0), 0), big = all.filter(t => !t.small && t.dur < 1500 && worth(t.size, t.dur)), saves = big.reduce((n, t) => n + t.size - guess(t.size, t.dur), 0);
  const room = h('p', { class: 'note' }), bar = h('div', { class: 'gauge', 'aria-hidden': 'true' }, h('i')), web = new URL('finder.html', location.href);
  store.usage().then(u => {
    if (!store.persistent()) return void (room.textContent = 'This browser is blocking storage, so songs will be gone when you close the page.');
    const each = all.length ? total / all.length : 4.5e6, left = Math.max(0, (u?.quota || 0) - (u?.usage || 0)); bar.firstChild.style.width = Math.max(1, Math.min(100, total / (total + left || 1) * 100)) + '%';
    room.textContent = `${plural(all.length, 'song')}, ${size(total)}.${left ? ` The browser allows ${size(left)} more, about ${plural(Math.floor(left / each / 100) * 100 || Math.floor(left / each), 'song')}, as long as the device has that much free.` : ''}`;
  });
  b.replaceChildren(h('h3', { style: 'margin-top:6px' }, 'Storage'), bar, room,
    big.length ? h('div', { class: 'btns' }, h('button', { class: 'btn main', id: 'b-small', disabled: !!squeezing, onclick: () => confirmIt(`Make ${plural(big.length, 'song')} smaller?`, `Saves about ${size(saves)}. The copies in this app become 128 kbps MP3, or 80 kbps for one-channel recordings, which most very old songs are. Your original files are not touched. Keep the app open while it works.`, 'Make them smaller', () => squeeze(big)) }, `Free up about ${size(saves)}`)) : all.length ? h('p', { class: 'note' }, 'Every song is already a sensible size.') : '',
    h('h3', {}, 'Songs on a computer'), h('p', { class: 'note' }, 'The song finder checks a folder or a whole drive, keeps the best copy of each song and packs them for your phone. On the computer, open:'), h('p', {}, h('a', { href: web.href, style: 'overflow-wrap:anywhere;font-weight:600' }, web.host + web.pathname)),
    h('h3', {}, 'Old songs'), h('p', { class: 'note' }, `Released before ${P.before}, or sung by the voices of that time. You can also mark a song by hand from its three dots.`), h('div', { class: 'chips' }, [1980, 1990, 2000].map(y => chip('Before ' + y, P.before === y, () => { P.before = y; save(); refresh(); }))),
    h('h3', {}, 'Background'), h('div', { class: 'chips' }, Object.entries(BACKS).map(([k, [n]]) => chip(n, P.back === k, () => { P.back = k; save(); paintBack(); refresh(); }))),
    h('div', { class: 'btns', style: 'margin-top:22px' }, !IOS && h('button', { class: 'btn', onclick: shortcuts }, 'Keyboard shortcuts'), installEvt && h('button', { class: 'btn main', onclick: async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; refresh(); } }, 'Install the app')));
}
/** Make songs already in the app smaller, one at a time. */
let squeezing = false;
async function squeeze(l) {
  squeezing = true; refresh(); let saved = 0, n = 0; const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  for (const t of l) {
    toast(`Making songs smaller: ${++n} of ${l.length}`, 120000); if (!tracks.has(t.id)) continue;
    try { const { blob } = await shrink(await blobOf(t)); if (blob.size < t.size) { await store.put('blobs', t.id, blob); saved += t.size - blob.size; t.size = blob.size; if (eng.track !== t && urls.has(t.id)) { URL.revokeObjectURL(urls.get(t.id)); urls.delete(t.id); } } t.small = true; saveTrack(t); } catch { t.small = true; /* cannot be read here: leave the song as it is */ }
  }
  lock?.release().catch(() => {}); squeezing = false; toast(`Done. Freed ${size(saved)}.`, 5000); refresh();
}

// ---- Dialogs ---------------------------------------------------------------------------------
const dlg = $('#dlg'); dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
function sheet(title, ...kids) { dlg.replaceChildren(h('h2', {}, title), ...kids); if (!dlg.open) dlg.showModal(); }
const opt = (label, f, x = {}) => h('button', { ...x, onclick: () => { dlg.close(); f(); } }, label, x.tick && icon('check'));
function ask(title, label, val, action, f) { const i = h('input', { class: 'field', id: 'ask', value: val, maxLength: 80, required: true }); sheet(title, h('form', { onsubmit: e => { e.preventDefault(); const v = i.value.trim(); if (v) { dlg.close(); f(v); } } }, h('label', {}, label, i), h('div', { class: 'btns' }, h('button', { class: 'btn main', type: 'submit' }, action), h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel')))); i.select(); }
function confirmIt(title, note, action, f) { sheet(title, h('p', { class: 'note' }, note), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => { dlg.close(); f(); } }, action), h('button', { class: 'btn', onclick: () => dlg.close() }, 'Keep it'))); }
function menu(t) {
  sheet(t.title, h('div', { class: 'opts' }, opt('Play next', () => enqueue(t.id, true)), opt('Add to queue', () => enqueue(t.id)), opt('Add to playlist', () => sheet('Add to playlist', h('div', { class: 'opts' }, [...lists.values()].map(x => opt(x.name, () => { x.ids.push(t.id); store.put('lists', x.id, x); toast(`Added to ${x.name}`); refresh(); })), opt('New playlist', () => ask('New playlist', 'Name', '', 'Create playlist', v => { const x = { id: 'l' + Date.now(), name: v, ids: [t.id] }; lists.set(x.id, x); store.put('lists', x.id, x); toast(`Added to ${v}`); refresh(); }))))), opt(t.liked ? 'Remove from liked' : 'Like', () => like(t)), opt('Old song', () => { t.old = !old(t); saveTrack(t); refresh(); toast(t.old ? 'Added to Old songs' : 'Taken out of Old songs', 1600); }, { tick: old(t) }),
    opt('Edit title and artist', () => details(t)), opt('Remove from this device', () => confirmIt(`Remove “${t.title}”?`, 'Its file is deleted from this app. The original on your phone or computer is not touched.', 'Remove song', async () => { const at = S.queue.findIndex(q => q.id === t.id); if (at >= 0) dequeue(at); S.queue = S.queue.filter((q, i) => q.id !== t.id || (i < S.pos && S.pos--, false)); tracks.delete(t.id); for (const x of lists.values()) if (x.ids.includes(t.id)) { x.ids = x.ids.filter(i => i !== t.id); store.put('lists', x.id, x); } for (const s of ['tracks', 'blobs', 'art']) store.del(s, t.id); renderFlow(); refresh(); }), { class: 'danger' })));
}
function details(t) { const f = (l, k, x) => h('label', {}, l, h('input', { class: 'field', name: k, id: 'd-' + k, value: t[k] || '', ...x })); sheet('Song details', h('form', { onsubmit: e => { e.preventDefault(); const d = new FormData(e.target); for (const k of ['title', 'artist', 'album', 'year']) t[k] = d.get(k).trim() || (k === 'title' ? t.title : ''); saveTrack(t); dlg.close(); flow.replaceChildren(); renderFlow(); paint(); mediaSession(); refresh(); } }, f('Title', 'title'), f('Artist', 'artist'), f('Album', 'album'), f('Year', 'year', { inputMode: 'numeric', maxLength: 4 }), h('p', { class: 'note' }, [t.file, size(t.size), t.genre, plural(t.plays, 'play')].filter(Boolean).join(', ')), h('div', { class: 'btns' }, h('button', { class: 'btn main', type: 'submit' }, 'Save details')))); }
const KEYS = [['Space', 'Play or pause'], ['← →', 'Back or forward 5 seconds'], ['Shift ← →', 'Previous or next song'], ['↑ ↓', 'Volume'], ['0 to 9', 'Jump to that tenth of the song'], ['[ ]', 'Slower or faster'], ['S', 'Shuffle'], ['R', 'Repeat'], ['F', 'Like'], ['M', 'Mute'], ['O', 'Play old songs'], ['L Q E W', 'Library, queue, sound, lyrics'], ['/', 'Search'], ['Esc', 'Close a panel']];
function shortcuts() { sheet('Keyboard shortcuts', h('div', { class: 'kb' }, KEYS.flatMap(([k, d]) => [h('kbd', {}, k), h('span', {}, d)]))); }

// ---- YouTube view ------------------------------------------------------------------------------
// which: 'morning' means today, starting with Hanuman Chalisa when you have liked one
const Y = { which: 'morning', busy: '' }; let ytScreen;
function openYouTube() { eng.pause(); $('#yt').hidden = false; document.querySelectorAll('.stage,.dock,.top').forEach(e => { e.inert = true; }); renderYT(); if (yt.player) { if (P.awake) yt.awake(true); } $('#yt h2').focus?.(); }
function closeYouTube() { yt.stop(); yt.awake(false); $('#yt').hidden = true; document.querySelectorAll('.stage,.dock,.top').forEach(e => { e.inert = false; }); $('.tab[data-panel=youtube]').focus(); }
function ytPlay(l, i = 0) { if (!l.length) return toast('Nothing to play in this list yet.'); if (P.awake) yt.awake(true); yt.play(ytScreen, l, i).catch(e => toast(e.message, 5000)); }
/** Songs on this device that suit a weekday, with Hanuman Chalisa in front. */
function savedFor(d) { const text = t => [t.title, t.album, t.file].join(' '), l = [...tracks.values()].filter(t => classify(text(t))?.day === d); if (!l.length) return l; const o = [...tracks.values()].find(t => OPENING.test(text(t))); return o ? [o, ...l.filter(t => t !== o)] : l; }
function renderYT() {
  const v = $('#yt'); if (!ytScreen) {
    ytScreen = h('div', { class: 'screen', id: 'yt-screen' }, h('p', {}, PREVIEW ? 'YouTube cannot load inside this Claude preview. It works once you put the app on its own web address.' : 'YouTube plays here, on screen.'));
    v.replaceChildren(h('header', {}, h('h2', { tabIndex: -1 }, 'YouTube'), h('button', { class: 'btn', onclick: closeYouTube }, icon('back'), 'Back to my music')), ytScreen, h('div', { class: 'drive' }, h('div', { class: 'names' }, h('b', { id: 'y-t' }, 'Nothing playing'), h('span', { id: 'y-a' })), h('div', { class: 'keys' }, ib('prev', 'Previous', () => yt.prev(), { class: 'big' }), h('button', { class: 'playkey', id: 'y-play', 'aria-label': 'Play', onclick: () => yt.player ? yt.toggle() : $('#y-go')?.click() }, icon('play')), ib('next', 'Next', () => yt.next(), { class: 'big' }))), h('div', { class: 'ytlist', id: 'y-list' }));
  }
  const box = $('#y-list'), linked = yt.items.length > 0, oldYT = v => isOld({ title: v.title, artist: v.by }, P.before) === true, l = yt.list(Y.which === 'old' ? oldYT : Y.which, today(), P.audioFirst), d = Y.which === 'morning' ? today() : typeof Y.which === 'number' ? Y.which : null, mine = d == null ? [] : savedFor(d), msg = h('p', { class: 'note', role: 'status' }, Y.busy); const pick = w => () => { Y.which = w; renderYT(); };
  const link = h('input', { class: 'field', id: 'y-link', type: 'url', placeholder: 'Paste a playlist link', 'aria-label': 'YouTube playlist link' }), cid = h('input', { class: 'field', id: 'y-cid', value: P.clientId, placeholder: 'xxxx.apps.googleusercontent.com', autocomplete: 'off' });
  const connect = async () => { P.clientId = cid.value.trim() || P.clientId; save(); if (!/\.apps\.googleusercontent\.com$/.test(P.clientId)) return toast('That client ID should end in .apps.googleusercontent.com'); try { Y.busy = 'Waiting for the Google window'; msg.textContent = Y.busy; await yt.signIn(P.clientId); await yt.sync(n => { msg.textContent = `Read ${n} likes`; }); Y.busy = ''; toast(`Found ${plural(yt.items.filter(v => v.music).length, 'song')} in ${plural(yt.items.length, 'like')}`); } catch (e) { Y.busy = e.message; } renderYT(); };
  box.replaceChildren(...(linked ? [
    h('nav', { class: 'week', 'aria-label': 'Days of the week' }, [1, 2, 3, 4, 5, 6, 0].map(i => h('button', { class: i === today() ? 'is-today' : '', 'aria-pressed': String(i === d), 'aria-label': `${DAYS[i].en}, ${DAYS[i].deity}${i === today() ? ', today' : ''}`, onclick: pick(i === today() ? 'morning' : i) }, DAYS[i].en.slice(0, 3), h('small', { lang: 'te' }, DAYS[i].te.replace(/వారం$/, ''))))),
    h('div', { class: 'chips' }, chip('Old songs', Y.which === 'old', pick('old')), chip('All likes', Y.which === 'likes', pick('likes'))),
    d != null && h('h3', {}, `${DAYS[d].en}: ${DAYS[d].deity}`),
    mine.length ? h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => { closeYouTube(); const s = P.shuffle; P.shuffle = false; setQueue(mine.map(t => t.id)); P.shuffle = s; renderFlow(); playAt(0); } }, icon('play'), `Play ${plural(mine.length, 'saved song')} instead`), h('p', { class: 'note' }, 'Saved songs keep playing with the screen locked.')) : '',
    h('div', { class: 'btns' }, h('button', { class: 'btn main', id: 'y-go', disabled: !l.length, onclick: () => ytPlay(l) }, icon('play'), `Play ${l.length}`), h('button', { class: 'btn', disabled: !l.length, onclick: () => ytPlay(shuffled(l)) }, icon('shuffle'), 'Shuffle')),
    sw('Audio uploads first', 'Still-picture uploads use far less data than music videos.', P.audioFirst, v => { P.audioFirst = v; save(); renderYT(); }, 'y-af'), sw('Keep the screen on', 'YouTube only plays while it is on screen.', P.awake, v => { P.awake = v; save(); if (yt.player) yt.awake(v); }, 'y-aw'),
    h('ul', { class: 'rows' }, l.slice(0, 200).map((v, i) => h('li', { class: 'row' + (yt.queue[yt.pos]?.id === v.id ? ' on' : '') }, h('button', { class: 't', onclick: () => ytPlay(l, i) }, h('b', {}, v.title), h('span', {}, [v.by, clock(v.dur), v.audio ? 'audio' : 'video'].join(', '))), h('a', { class: 'ib', href: 'https://music.youtube.com/watch?v=' + encodeURIComponent(v.id), target: '_blank', rel: 'noopener', 'aria-label': `Open ${v.title} in YouTube Music` }, icon('yt'))))), !l.length && h('p', { class: 'note' }, 'No liked songs match this yet.'),
    msg, h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => connect() }, 'Read my likes again'), h('button', { class: 'btn', onclick: () => confirmIt('Disconnect YouTube?', 'Your saved list is deleted from this device. Your likes on YouTube stay.', 'Disconnect', async () => { await yt.forget(); renderYT(); }) }, 'Disconnect'))
  ] : [
    h('h3', {}, 'Play a playlist link'), h('p', { class: 'note' }, 'Works for any public or unlisted playlist, with no sign-in.'), h('form', { style: 'margin-top:10px', onsubmit: e => { e.preventDefault(); if (P.awake) yt.awake(true); yt.playLink(ytScreen, link.value).catch(e => toast(e.message, 6000)); } }, link, h('div', { class: 'btns' }, h('button', { class: 'btn main', type: 'submit', disabled: PREVIEW }, icon('play'), 'Play playlist'))),
    h('h3', {}, 'Connect your liked songs'), h('p', { class: 'note' }, 'Once linked, your likes sort themselves by day: Shiva on Monday, Durga on Friday, and Hanuman Chalisa first. Google needs a free client ID for your copy of this app. It takes about ten minutes, once:'),
    h('ol', {}, h('li', {}, 'Open ', h('a', { href: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', target: '_blank', rel: 'noopener' }, 'Google Cloud'), ', make a project and enable YouTube Data API v3.'), h('li', {}, 'Set up the consent screen as External and add your own Gmail as a test user.'), h('li', {}, 'Create an OAuth client ID of type Web application, with this JavaScript origin: ', h('b', { style: 'overflow-wrap:anywhere;color:#fff' }, PREVIEW ? 'your app’s web address' : location.origin)), h('li', {}, 'Paste the client ID here.')),
    h('label', { style: 'display:grid;gap:5px' }, h('span', { class: 'note' }, 'Client ID'), cid), msg, h('div', { class: 'btns' }, h('button', { class: 'btn main', disabled: PREVIEW, onclick: connect }, 'Connect YouTube')),
    h('p', { class: 'note' }, 'Read-only: the app can see your likes but cannot change your account.')]).filter(Boolean));
}
yt.addEventListener('state', () => { const p = yt.state === 'playing', b = $('#y-play'); if (!b) return; setIcon(b, p ? 'pause' : 'play'); b.setAttribute('aria-label', p ? 'Pause' : 'Play'); });
yt.addEventListener('song', e => { $('#y-t').textContent = e.detail.title; $('#y-a').textContent = e.detail.by; if (yt.items.length) { const t = $('#y-list').scrollTop; renderYT(); $('#y-list').scrollTop = t; } });
yt.addEventListener('skip', e => toast(e.detail.blocked ? 'Its owner only allows that one on YouTube. Skipping.' : 'That video would not play. Skipping.'));
document.addEventListener('visibilitychange', () => { if (document.hidden || $('#yt').hidden) return; if (P.awake && yt.keep) yt.awake(true); if (P.autoResume) setTimeout(() => yt.resume(), 600); });

// ---- Wiring ------------------------------------------------------------------------------------
const choose = () => $('#files').click();
function pick() { if (!IN_TAB) return choose(); sheet('Add Nitya to your Home Screen first', h('p', { class: 'note' }, 'An iPhone keeps songs added in Safari apart from the app on your Home Screen, and may delete them after a week without a visit. Tap Share, then Add to Home Screen, open Nitya from its icon and add your songs there.'), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => dlg.close() }, 'OK'), h('button', { class: 'btn', onclick: () => { dlg.close(); choose(); } }, 'Add here anyway'))); }
$('#files').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
$('#b-add').onclick = pick; $('#b-start').onclick = e => { if (e.detail) e.currentTarget.blur(); playSrc(); }; // blur, or the space bar would press it again
 $('#b-play').onclick = toggle; $('#b-next').onclick = () => next(false); $('#b-prev').onclick = prev; $('#b-shuffle').onclick = () => setShuffle(!P.shuffle); $('#b-repeat').onclick = cycleRepeat; $('#b-like').onclick = () => like(); $('#p-close').onclick = closePanel;
document.querySelectorAll('.tab').forEach(b => { b.onclick = () => openPanel(b.dataset.panel); });
seek.addEventListener('input', () => { dragging = true; paintTime(); }); seek.addEventListener('change', () => { dragging = false; eng.seek(seek.value / 1000 * eng.duration); saveSession(); });
const vol = $('#volume'), setVol = (v, m = false) => { P.volume = Math.max(0, Math.min(1, v)); P.muted = m; eng.apply({ volume: m ? 0 : P.volume }); vol.value = m ? 0 : P.volume * 100; fill(vol); setIcon($('#b-mute'), m || !P.volume ? 'mute' : 'vol'); $('#b-mute').setAttribute('aria-label', m ? 'Unmute' : 'Mute'); save(); };
vol.addEventListener('input', () => setVol(vol.value / 100)); $('#b-mute').onclick = () => setVol(P.volume || .5, !P.muted);
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || dlg.open) return; const el = e.target, typing = el.matches?.('input:not([type=range]):not([type=checkbox]),textarea,select'); if (e.key === 'Escape') { if (!$('#yt').hidden) closeYouTube(); else closePanel(); return; } if (typing || !$('#yt').hidden) return;
  const k = e.key, range = el.matches?.('input[type=range]'); if (k === ' ' && el.matches?.('button,input,summary,a')) return; if (range && k.startsWith('Arrow')) return;
  const f = { ' ': toggle, ArrowLeft: () => e.shiftKey ? prev() : eng.seek(eng.time - 5), ArrowRight: () => e.shiftKey ? next(false) : eng.seek(eng.time + 5), ArrowUp: () => setVol(P.volume + .05), ArrowDown: () => setVol(P.volume - .05), s: () => setShuffle(!P.shuffle), r: cycleRepeat, f: () => like(), m: () => setVol(P.volume || .5, !P.muted), o: () => playSrc('old'), l: () => openPanel('library'), q: () => openPanel('queue'), e: () => openPanel('sound'), w: () => openPanel('lyrics'), '/': () => { S.lib.tab = 'songs'; S.lib.list = null; openPanel('library', 'keep'); $('#lib-q')?.focus(); }, '?': shortcuts,
    '[': () => bump(-.05), ']': () => bump(.05) }[k.length === 1 ? k.toLowerCase() : k] || (/^\d$/.test(k) ? () => eng.seek(eng.duration * k / 10) : null); if (f) { e.preventDefault(); f(); }
});
const bump = d => { P.speed = +Math.max(.5, Math.min(2, P.speed + d)).toFixed(2); eng.apply({ speed: P.speed }); save(); paintTags(); toast(`Speed ${P.speed}×`, 1000); if (S.panel === 'sound') refresh(); };
let depth = 0; const hasFiles = e => e.dataTransfer?.types?.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; $('#drop').hidden = false; } }); addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } }); addEventListener('dragover', e => hasFiles(e) && e.preventDefault());
addEventListener('drop', async e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; $('#drop').hidden = true; const out = [], roots = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), flat = [...e.dataTransfer.files]; const walk = async n => { if (n.isFile) out.push(await new Promise((a, b) => n.file(a, b))); else { const r = n.createReader(); for (let l; (l = await new Promise((a, b) => r.readEntries(a, b))).length;) for (const c of l) await walk(c); } }; try { for (const r of roots) await walk(r); } catch { /* use the flat list */ } addFiles(out.length ? out : flat); });
let installEvt = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S.panel === 'settings') refresh(); });
addEventListener('pagehide', saveSession); document.addEventListener('visibilitychange', () => { if (document.hidden && eng.track) saveSession(); }); setInterval(() => { if (S.sleep) paintTags(); }, 20000);
setInterval(() => { if (!$('#yt').hidden && yt.items.length && Y.which === 'morning') renderYT(); }, 600000); // a new day after midnight

// ---- Start ---------------------------------------------------------------------------------------
async function boot() {
  await store.open(); const was = await store.get('kv', 'prefs').catch(() => null); // settings from version 1 keep only what still exists
  if (was) for (const k of Object.keys(P)) if (k in was && (was.ver === 2 || !['shuffle', 'viz'].includes(k))) P[k] = was[k]; paintBack(); eng.loopOne = P.repeat === 'one';
  for (const t of await store.all('tracks').catch(() => [])) if (!/^s-/.test(t.id)) tracks.set(t.id, t); for (const x of await store.all('lists').catch(() => [])) lists.set(x.id, x); await yt.restore().catch(() => {});
  const probe = new Audio(); probe.volume = .5; if (probe.volume !== .5) $('#volbox').style.display = 'none'; // iPhones only allow the hardware volume keys
  eng.apply({ volume: P.muted ? 0 : P.volume, speed: P.speed, eq: P.eq, eqOn: P.eqOn, leveler: P.leveler, even: P.even, crossfade: P.crossfade, autoResume: P.autoResume }); halo.mode = P.viz; setVol(P.volume, P.muted); renderModes(); if (P.studio) try { await eng.setStudio(true); } catch { P.studio = false; }
  const s = await store.get('kv', 'session').catch(() => null), ids = (s?.ids || []).filter(i => tracks.has(i));
  if (ids.length) { S.queue = ids.map(entry); S.pos = Math.max(0, ids.indexOf(s.ids[s.pos])); if (s.orig && P.shuffle) { const pool = [...S.queue]; S.orig = s.orig.map(id => { const i = pool.findIndex(q => q.id === id); return i < 0 ? null : pool.splice(i, 1)[0]; }).filter(Boolean); } renderFlow(); eng.load(cur(), { play: false, at: s.time > 2 ? s.time : 0 }); } else cueSrc();
  renderHome(); paint(); if (new URLSearchParams(location.search).get('go') === 'old') playSrc('old');
  if (!IOS) measure([...tracks.values()]);
  if (!PREVIEW && isSecureContext && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
// The font ships with the app. If a host refuses it, fall back to Google's copy.
document.fonts?.load('16px Anek').then(f => { if (!f.length) throw 0; }).catch(() => document.head.append(h('link', { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Anek+Telugu:wdth,wght@75..125,300..800&display=swap' })));
if (/^(localhost|127\.)/.test(location.hostname)) window.nitya = { eng, S, P, tracks, lists, yt, halo, addFiles, old }; // for tests only
