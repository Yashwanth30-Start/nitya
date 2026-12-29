// app.js: the conductor. It holds the state (what is in the queue, what is liked) and connects
// the buttons to the engine. Sound lives in engine.js, storage in store.js, weekday rules in days.js.
import { DAYS, BELL, BANDS, PRESETS, SAMPLES, OPENING, classify } from './days.js';
import * as store from './store.js';
import { readTags, parseLrc } from './tags.js';
import { Engine, analyse, toWav } from './engine.js';
import { Halo } from './halo.js';
import { YouTube } from './youtube.js';

// ---- Small helpers --------------------------------------------------------------------------
const $ = s => document.querySelector(s);
/** Build an element. Text always goes in as text, never as HTML, so a hostile song title cannot run code. */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v;
    else if (k in e && !k.includes('-') && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false)); return e;
}
function icon(n) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + n); s.setAttribute('aria-hidden', 'true'); s.append(u); return s; }
const setIcon = (b, n) => b.querySelector('use').setAttribute('href', '#i-' + n);
const clock = s => { s = Math.max(0, Math.floor(s || 0)); const H = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (H ? H + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fill = r => r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%');
let toastT; function toast(msg, ms = 3200) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
const shuffled = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const PREVIEW = !!window.claude || self.origin === 'null' || /claude/.test(location.hostname); // inside a Claude artifact
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ---- State ----------------------------------------------------------------------------------
const tracks = new Map(), lists = new Map();
const P = { // preferences, saved to disk
  opening: null, words: {}, dayOrder: {}, repeat: 'all', shuffle: false, volume: .9, muted: false, speed: 1, eq: [...PRESETS['Car cabin']], eqOn: true, preset: 'Car cabin', custom: {},
  leveler: false, even: true, crossfade: 0, autoResume: true, studio: !IOS, viz: 'halo', samples: true, sort: 'added', clientId: '', audioFirst: true, awake: true,
};
const S = { queue: [], pos: -1, orig: null, day: new Date().getDay(), panel: null, lib: { tab: 'songs', q: '', day: 'all', list: null, shown: 150 }, sleep: null, counted: false, k: 0 };
const today = () => new Date().getDay();
const daysNow = () => DAYS.map((d, i) => ({ ...d, words: P.words[i] ?? d.words }));
let saveT; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => store.put('kv', 'prefs', P).catch(() => {}), 250); };
const saveTrack = t => store.put('tracks', t.id, t).catch(() => {});
const saveSession = () => store.put('kv', 'session', { ids: S.queue.map(q => q.id), pos: S.pos, time: eng.time, date: new Date().toDateString(), orig: S.orig?.map(q => q.id) || null }).catch(() => {});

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
async function blobOf(t) { if (t.sample) { const r = await fetch(`samples/${t.sample}.mp3`); if (!r.ok) throw new Error('sample missing'); return new Blob([await r.arrayBuffer()], { type: 'audio/mpeg' }); } return store.get('blobs', t.id); }
const eng = new Engine(urlFor), halo = new Halo($('#halo'), eng), yt = new YouTube();

const look = t => t?.tint ? { ground: t.tint[0], deep: t.tint[1] } : t && t.day != null ? DAYS[t.day] : BELL;
const stock = t => `art/${t && t.day != null ? DAYS[t.day].key : 'bell'}.jpg`;
const arts = new Map();
async function artOf(t) { // full-size cover
  if (!t?.hasArt) return stock(t); if (arts.has(t.id)) return arts.get(t.id);
  const b = await store.get('art', t.id); if (!b) return t.thumb || stock(t); const u = URL.createObjectURL(b); arts.set(t.id, u); return u;
}
const thumbOf = t => t.thumb || stock(t);

/** Shrink an embedded cover, and pick a background colour out of it. */
async function digestArt(blob) {
  const img = await createImageBitmap(blob), cut = (s, q) => { const c = h('canvas', { width: s, height: s }), m = Math.min(img.width, img.height); c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, s, s); return q ? c.toDataURL('image/jpeg', q) : c; };
  const px = cut(24).getContext('2d').getImageData(0, 0, 24, 24).data, bins = {}; let R = 0, G = 0, B = 0, W = 0;
  for (let i = 0; i < px.length; i += 4) { const [r, g, b] = px.subarray(i, i + 3), mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0, w = sat * sat * (mx / 255) + .01, k = mx === mn ? 9 : Math.floor(((mx === r ? (g - b) / (mx - mn) + 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4) % 6) * 2); const n = bins[k] ||= [0, 0, 0, 0]; n[0] += r * w; n[1] += g * w; n[2] += b * w; n[3] += w; }
  [R, G, B, W] = Object.values(bins).sort((a, b) => b[3] - a[3])[0]; R /= W; G /= W; B /= W;
  const lum = (.2126 * R + .7152 * G + .0722 * B) / 255, k = Math.min(1, .34 / Math.max(.05, lum)), hex = q => '#' + [R, G, B].map(v => Math.round(Math.min(255, v * q)).toString(16).padStart(2, '0')).join('');
  return { thumb: cut(112, .8), cover: await new Promise(r => cut(720).toBlob(r, 'image/jpeg', .87)), tint: [hex(k), hex(k * .3)] };
}

const AUDIO = /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|webm|wma|aiff?|mp4)$/i;
async function addFiles(list) {
  const files = [...list], songs = files.filter(f => AUDIO.test(f.name) || f.type.startsWith('audio/')), lrc = files.filter(f => /\.lrc$/i.test(f.name));
  if (!songs.length && !lrc.length) return toast('No audio files in there. MP3, M4A, FLAC, OGG, Opus and WAV all work.');
  const fresh = []; let dup = 0, full = false, i = 0;
  for (const f of songs) {
    if (songs.length > 3) toast(`Adding ${++i} of ${songs.length}`, 60000);
    let n = 5381; for (const c of f.name + '|' + f.size) n = (n * 33 ^ c.codePointAt(0)) >>> 0; const id = 'f-' + n.toString(36) + f.size.toString(36);
    if (tracks.has(id)) { dup++; continue; }
    const g = await readTags(f), rule = classify([g.title, g.album, f.name].join(' '), daysNow());
    const t = { id, title: g.title, artist: g.artist || '', album: g.album || '', year: g.year || '', genre: g.genre || '', dur: 0, day: rule?.day ?? null, dayBy: rule ? 'rule' : null, word: rule?.word, liked: false, plays: 0, last: 0, added: Date.now() + fresh.length, lyrics: g.lyrics || '', synced: g.synced || null, file: f.name, size: f.size };
    if (g.art) try { const a = await digestArt(g.art); Object.assign(t, { thumb: a.thumb, tint: a.tint, hasArt: true }); await store.put('art', id, a.cover); } catch { /* unreadable cover: use the weekday art */ }
    try { await store.put('blobs', id, new Blob([await f.arrayBuffer()], { type: f.type || 'audio/mpeg' })); } catch { full = true; break; }
    tracks.set(id, t); await saveTrack(t); fresh.push(t); if (!P.opening && OPENING.test(`${t.title} ${f.name}`)) { P.opening = id; save(); }
  }
  for (const f of lrc) { const base = f.name.replace(/\.lrc$/i, '').toLowerCase(), t = [...tracks.values()].find(t => (t.file || '').replace(/\.[^.]+$/, '').toLowerCase() === base); if (t) { t.synced = parseLrc(await f.text()); await saveTrack(t); } }
  const sorted = fresh.filter(t => t.day != null).length;
  toast(full ? `This device is out of space. Added ${plural(fresh.length, 'song')}.` : fresh.length ? `Added ${plural(fresh.length, 'song')}. ${sorted} sorted by day${fresh.length > sorted ? `, ${fresh.length - sorted} still to sort` : ''}.` : dup ? 'You already have those songs.' : 'Lyrics added.', 5000);
  if (fresh.length) { if (!eng.playing) cueDay(S.day); if (!S.panel) openPanel('library'); } refresh(); measure(fresh);
}
/** Measure loudness and draw the waveform, one song at a time so the phone stays cool. */
let measuring = Promise.resolve();
const measure = l => { for (const t of l) if (!t.peaks) measuring = measuring.then(async () => { try { const r = await analyse(await blobOf(t)); if (!r) return; Object.assign(t, { peaks: r.peaks, gain: r.gain, dur: t.dur || r.dur }); saveTrack(t); if (eng.track?.id === t.id) { eng.apply(); drawWave(); } } catch { /* no waveform for this one */ } }); };

// ---- Queue ----------------------------------------------------------------------------------
const entry = id => ({ k: ++S.k, id });
const cur = () => tracks.get(S.queue[S.pos]?.id);
const visible = t => !t.sample || P.samples;
/** Songs for a weekday, in the order you arranged them. */
function daySongs(d) {
  const o = P.dayOrder[d] || [], own = [...tracks.values()].filter(t => t.day === d && !t.sample), l = own.length ? own : [...tracks.values()].filter(t => t.day === d && visible(t));
  const at = t => { const i = o.indexOf(t.id); return i < 0 ? 1e9 : i; }; return l.sort((a, b) => at(a) - at(b) || a.added - b.added);
}
const opening = () => tracks.get(P.opening) || (P.samples ? tracks.get('s-bell') : null);
function setQueue(ids, pos = 0) { S.queue = ids.map(entry); S.pos = ids.length ? pos : -1; S.orig = null; if (P.shuffle && ids.length) { S.orig = [...S.queue]; const c = S.queue[pos]; S.queue = [c, ...shuffled(S.queue.filter(q => q !== c))]; S.pos = 0; } }
/** Line up a day without starting it: opening song first, then that day's songs. */
function dayIds(d) {
  const o = opening(), l = daySongs(d).filter(t => t.id !== o?.id); // with only samples aboard, carry on through the week
  if (l.every(t => t.sample) && P.samples) for (let i = 1; i < 7; i++) l.push(...daySongs((d + i) % 7).filter(t => t.sample)); return [...(o ? [o.id] : []), ...l.map(t => t.id)];
}
function cueDay(d) { const s = P.shuffle; P.shuffle = false; setQueue(dayIds(d)); P.shuffle = s; const t = cur(); renderFlow(); if (t) eng.load(t, { play: false }); else theme(null); }
async function startDay(d) {
  S.day = d; const s = P.shuffle; P.shuffle = false; setQueue(dayIds(d)); P.shuffle = s; if (!cur()) return toast(`No ${DAYS[d].deity} songs yet. Add some, or set the day on songs you have.`); P.repeat = 'all'; save(); renderFlow(); renderModes(); await playAt(0);
}
async function playAt(i, opt = {}) { S.pos = i; const t = cur(); if (!t) return; S.counted = false; await eng.load(t, { play: true, ...opt }); }
function nextIndex(auto) { if (auto && P.repeat === 'one') return S.pos; if (S.pos + 1 < S.queue.length) return S.pos + 1; return P.repeat === 'all' || !auto ? 0 : -1; }
function next(auto, opt) {
  if (!S.queue.length) return; const i = nextIndex(auto); if (i < 0) { eng.pause(); return eng.seek(0); }
  if (i === 0 && P.shuffle && S.queue.length > 2 && S.pos > 0) { S.queue = shuffled(S.queue); renderFlow(); } return playAt(i, opt);
}
function prev() { if (eng.time > 4 || !S.queue.length) return eng.seek(0); playAt((S.pos - 1 + S.queue.length) % S.queue.length); }
function toggle() { if (eng.playing) eng.pause(); else if (eng.track) eng.play(); else if (S.queue.length) playAt(Math.max(0, S.pos)); else startDay(S.day); }
function setShuffle(on) {
  P.shuffle = on; const c = S.queue[S.pos];
  if (on) { S.orig = [...S.queue]; S.queue = c ? [c, ...shuffled(S.queue.filter(q => q !== c))] : shuffled(S.queue); S.pos = c ? 0 : -1; }
  else if (S.orig) { const have = new Set(S.queue), o = S.orig.filter(q => have.has(q)); S.queue = [...o, ...S.queue.filter(q => !o.includes(q))]; S.pos = S.queue.indexOf(c); S.orig = null; }
  save(); renderModes(); renderFlow(); refresh(); toast(on ? 'Shuffle on' : 'Shuffle off, original order restored', 1600);
}
function cycleRepeat() { P.repeat = { off: 'all', all: 'one', one: 'off' }[P.repeat]; save(); renderModes(); renderFlow(); toast({ off: 'Repeat off', all: 'Repeating the queue', one: 'Repeating this song' }[P.repeat], 1600); }
function enqueue(id, now) { const q = entry(id); if (now && S.pos >= 0) S.queue.splice(S.pos + 1, 0, q); else S.queue.push(q); S.orig?.push(q); if (S.pos < 0) { S.pos = 0; eng.load(cur(), { play: false }); } renderFlow(); refresh(); saveSession(); toast(now ? 'Plays next' : 'Added to the queue', 1600); }
function dequeue(i) { const was = i === S.pos, on = eng.playing; const [q] = S.queue.splice(i, 1); if (S.orig) S.orig = S.orig.filter(x => x !== q); if (i < S.pos) S.pos--; if (was) { if (S.pos >= S.queue.length) S.pos = S.queue.length - 1; const t = cur(); if (t) eng.load(t, { play: on }); else { eng.pause(); eng.deck.track = null; paint(); } } renderFlow(); refresh(); saveSession(); }
function like(t = eng.track) { if (!t) return; t.liked = !t.liked; saveTrack(t); paint(); refresh(); toast(t.liked ? 'Liked' : 'Removed from liked', 1400); }

// ---- Engine events --------------------------------------------------------------------------
eng.addEventListener('track', () => { const t = eng.track; theme(t); paint(); drawWave(); mediaSession(); centre(S.pos); if (S.panel === 'queue' || S.panel === 'library' || S.panel === 'lyrics') refresh(); saveSession(); });
eng.addEventListener('state', () => { paintPlay(); halo.run(eng.playing); position(); });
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
let soonFor; eng.addEventListener('soon', () => { const q = S.queue[S.pos]; if (soonFor === q) return; soonFor = q; const i = nextIndex(true); if (i >= 0 && i !== S.pos) eng.prepare(tracks.get(S.queue[i].id)); });
eng.addEventListener('crossfade', e => { if (P.repeat === 'one' || S.sleep?.song || S.queue.length < 2 || nextIndex(true) < 0) return; next(true, { fade: e.detail }); });
eng.addEventListener('cut', () => { paintPlay(); if (document.visibilityState === 'visible') toast(P.autoResume ? 'Something else took the audio. It resumes when you come back here.' : 'Something else took the audio. Tap play to go on.'); });
eng.addEventListener('resumed', e => toast(`Resumed because ${e.detail}`, 2200));
eng.addEventListener('blocked', () => { paintPlay(); toast('Tap play to begin. Browsers need one tap before sound.'); });
let fails = 0; eng.addEventListener('playing', () => { fails = 0; });
eng.addEventListener('fail', async e => {
  const t = e.detail; if (!t) return;
  if (!t.repacked && !t.sample && t.size < 60 << 20) { // format fallback: decode it ourselves and store a WAV copy
    t.repacked = true; toast(`Converting “${t.title}” to a format this device can play`, 8000);
    try { const w = await toWav(await blobOf(t)); await store.put('blobs', t.id, w); URL.revokeObjectURL(urls.get(t.id)); urls.delete(t.id); saveTrack(t); toast('Converted'); return eng.load(t, { play: true }); } catch { /* cannot decode either */ }
  }
  toast(`This device cannot play “${t.title}”. Convert it to MP3 or M4A and add it again.`, 6000); if (++fails < Math.min(4, S.queue.length)) next(true); else { eng.pause(); fails = 0; }
});

// ---- Lock screen, car display and headset buttons ---------------------------------------------
const MS = navigator.mediaSession;
async function mediaSession() {
  const t = eng.track; if (!MS || !t || !window.MediaMetadata) return; const src = new URL(await artOf(t), location.href).href; if (eng.track !== t) return;
  MS.metadata = new MediaMetadata({ title: t.title, artist: t.artist || DAYS[t.day]?.deity || 'Nitya', album: t.album || 'Nitya', artwork: [{ src, sizes: '720x720', type: 'image/jpeg' }] });
}
function position() { if (!MS) return; MS.playbackState = eng.playing ? 'playing' : eng.track ? 'paused' : 'none'; const d = eng.duration; if (d > 0) try { MS.setPositionState({ duration: d, playbackRate: P.speed, position: Math.min(eng.time, d) }); } catch { /* old browser */ } }
if (MS) for (const [a, f] of Object.entries({ play: () => eng.play(), pause: () => eng.pause(), stop: () => eng.pause(), nexttrack: () => next(false), previoustrack: prev, seekto: d => eng.seek(d.seekTime), seekforward: d => eng.seek(eng.time + (d.seekOffset || 10)), seekbackward: d => eng.seek(eng.time - (d.seekOffset || 10)) })) try { MS.setActionHandler(a, f); } catch { /* not supported here */ }

// ---- Painting -------------------------------------------------------------------------------
let layer = 0, shownArt = '';
async function theme(t) {
  const l = t ? look(t) : DAYS[S.day], r = document.documentElement.style; r.setProperty('--ground', l.ground); r.setProperty('--deep', l.deep); $('meta[name=theme-color]').content = l.deep;
  const src = t ? await artOf(t) : `art/${DAYS[S.day].key}.jpg`; if (src === shownArt) return; shownArt = src;
  const im = new Image(); im.src = src; try { await im.decode(); } catch { /* keep the plain colour */ } if (shownArt !== src) return;
  const L = document.querySelectorAll('.ground i'); layer = 1 - layer; L[layer].style.backgroundImage = `url("${src}")`; L[layer].classList.add('on'); L[1 - layer].classList.remove('on');
}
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
function renderToday() {
  const d = DAYS[S.day], n = daySongs(S.day), o = opening(), rest = n.filter(t => t.id !== o?.id), now = S.day === today();
  $('#day-name').replaceChildren(d.en, h('span', { lang: 'te' }, d.te)); const first = d.deity.split(',')[0];
  $('#day-plan').textContent = rest.length ? `${o ? o.title + ' first, then ' : ''}${rest.length === 1 && rest[0].sample ? 'a sample for ' + first : plural(rest.length, first + ' song')}` : o && !o.sample ? `${o.title} first. No other ${first} songs yet.` : `No ${first} songs yet. Add some to fill this day.`;
  $('#b-start').replaceChildren(icon('play'), now ? 'Start today' : 'Play ' + d.en);
  $('#week').replaceChildren(...[1, 2, 3, 4, 5, 6, 0].map(i => h('button', { class: i === today() ? 'is-today' : '', 'aria-pressed': String(i === S.day), 'aria-label': `${DAYS[i].en}, ${DAYS[i].deity}${i === today() ? ', today' : ''}`, onclick: () => { S.day = i; if (!eng.playing) cueDay(i); renderToday(); } }, DAYS[i].en.slice(0, 3), h('small', { lang: 'te' }, DAYS[i].te.replace(/వారం$/, '')))));
}

// ---- Cover flow: a native sideways scroller, tilted in 3D as it moves ----------------------------
const flow = $('#flow'); let poseQ = false, idleT;
function renderFlow() {
  if (!S.queue.length) { flow.replaceChildren(); halo.frame(null); $('.none')?.remove(); $('#shrine').append(h('div', { class: 'none' }, h('p', {}, `Nothing lined up for ${DAYS[S.day].en}. Add songs from this device and they sort themselves by day.`), h('button', { class: 'btn main', onclick: pick }, icon('add'), 'Add music'))); return; }
  $('.none')?.remove(); const old = new Map([...flow.children].map(l => [l.dataset.k, l])), n = S.queue.length;
  const card = (q, i, ghost) => {
    const t = tracks.get(q.id), key = (ghost ? 'g' : '') + q.k; let li = old.get(key);
    if (!li) { li = h('li', { 'data-k': key, class: ghost ? 'ghost' : '', 'aria-hidden': ghost ? 'true' : null }, h('button', { class: 'card', tabIndex: -1, onclick: () => tapCard(q.k) }, h('span', { class: 'cap' }, h('b', {}, t.title), h('span', { class: 'by' }, t.artist || DAYS[t.day]?.deity || '')), h('i', { class: 'dim' }))); const l = look(t); li.firstChild.style.setProperty('--cg', l.ground); li.firstChild.style.setProperty('--cd', l.deep); }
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
    if (!li.dataset.art) { li.dataset.art = 1; artOf(li.track).then(src => card.prepend(h('img', { src, alt: '', draggable: false }))); }
    const e = Math.min(1, a), s = Math.sign(d); card.style.visibility = 'visible'; li.style.zIndex = 50 - Math.round(a * 10);
    card.style.transform = `translateX(${s * (e * .1 - Math.max(0, a - 1) * .2) * 100}%) perspective(1100px) rotateY(${-s * e * 38}deg) scale(${1 - e * .15 - Math.max(0, a - 1) * .07})`; card.lastChild.style.opacity = Math.min(.62, e * .26 + Math.max(0, a - 1) * .16);
  });
  const m = flow.children[c]; if (m) { const a = m.getBoundingClientRect(), b = $('#halo').getBoundingClientRect(), w = m.firstChild.offsetWidth, hh = m.offsetHeight; halo.frame({ x: a.left + a.width / 2 - w / 2 - b.left, y: a.top - b.top, w, h: hh, arch: hh * .3 }); $('#halo').style.opacity = halo.mode === 'halo' ? Math.max(0, 1 - Math.abs(x - c) * 3.4) * (c === S.pos ? 1 : .25) : 1; }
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
const TITLES = { library: 'Library', queue: 'Queue', sound: 'Sound', lyrics: 'Lyrics', week: 'Your week' };
function openPanel(p, focus) {
  if (p === 'youtube') { closePanel(); return openYouTube(); } const same = S.panel === p; if (same && focus !== 'keep') return closePanel(); S.panel = p; $('#panel').hidden = false; $('#app').classList.add('open'); $('#p-title').textContent = TITLES[p]; $('#p-body').scrollTop = 0;
  document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-expanded', b.dataset.panel === p)); refresh(); if (focus !== 'keep') $('#p-title').focus({ preventScroll: true });
}
function closePanel() { if (!S.panel) return; const b = document.querySelector(`.tab[data-panel=${S.panel}]`); S.panel = null; $('#panel').hidden = true; $('#app').classList.remove('open'); document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-expanded', 'false')); b?.focus({ preventScroll: true }); }
function refresh() { renderToday(); const b = $('#p-body'), top = b.scrollTop; ({ library: pLibrary, queue: pQueue, sound: pSound, lyrics: pLyrics, week: pWeek })[S.panel]?.(b); b.scrollTop = top; }

function row(t, { onplay, right = [], on, img = true, sub }) { return h('li', { class: 'row' + (on ? ' on' : ''), 'aria-current': on ? 'true' : null }, img && h('img', { src: thumbOf(t), alt: '', loading: 'lazy' }), h('button', { class: 't', onclick: onplay, 'aria-label': `Play ${t.title}` }, h('b', {}, t.title), h('span', {}, sub ?? [t.artist, t.dur ? clock(t.dur) : ''].filter(Boolean).join(', '))), h('div', { class: 'r' }, right)); }
const ib = (n, label, f, x = {}) => h('button', { class: 'ib ' + (x.class || ''), 'aria-label': label, onclick: f }, icon(n));
const chip = (label, on, f, x = {}) => h('button', { class: 'chip', 'aria-pressed': String(!!on), onclick: f, ...x }, label);
const dayTag = t => h('button', { class: 'tag' + (t.day == null ? ' unset' : ''), 'aria-label': `Day for ${t.title}: ${t.day == null ? 'not set' : DAYS[t.day].en}. Change`, onclick: () => pickDay(t) }, t.day == null ? 'Day?' : DAYS[t.day].en.slice(0, 3));

function pLibrary(b) {
  const L = S.lib; if (L.list) return pList(b); const box = h('div'), q = h('input', { class: 'field', id: 'lib-q', type: 'search', placeholder: 'Search your songs', value: L.q, 'aria-label': 'Search your songs', oninput: e => { L.q = e.target.value; L.shown = 150; draw(); } });
  const own = [...tracks.values()].filter(t => !t.sample).length;
  const draw = () => {
    const w = L.q.toLowerCase().trim(); let l = [...tracks.values()].filter(visible); if (w) l = l.filter(t => `${t.title} ${t.artist} ${t.album} ${t.file || ''}`.toLowerCase().includes(w));
    if (L.day === 'liked') l = l.filter(t => t.liked); else if (L.day === 'none') l = l.filter(t => t.day == null && !t.sample); else if (L.day !== 'all') l = l.filter(t => t.day === L.day);
    l.sort({ added: (a, b) => (!!a.sample - !!b.sample) || b.added - a.added, title: (a, b) => a.title.localeCompare(b.title), plays: (a, b) => b.plays - a.plays || b.last - a.last }[P.sort]); const ids = l.map(t => t.id);
    box.replaceChildren(h('div', { class: 'btns' }, h('button', { class: 'btn', disabled: !l.length, onclick: () => { setQueue(ids); renderFlow(); playAt(S.pos); } }, icon('play'), 'Play all'), h('button', { class: 'btn', disabled: !l.length, onclick: () => { P.shuffle = true; save(); setQueue(ids, Math.floor(Math.random() * ids.length)); renderModes(); renderFlow(); playAt(0); } }, icon('shuffle'), 'Shuffle')),
      l.length ? h('ul', { class: 'rows' }, l.slice(0, L.shown).map((t, i) => row(t, { on: eng.track?.id === t.id, onplay: () => { setQueue(ids, i); renderFlow(); playAt(S.pos); }, right: [dayTag(t), ib('more', `More for ${t.title}`, () => menu(t))] }))) : h('p', { class: 'note' }, w ? `Nothing matches “${L.q}”.` : L.day === 'liked' ? 'Songs you like appear here. Tap the heart next to the seek bar.' : L.day === 'none' ? 'Every song has a day.' : 'No songs here yet.'),
      l.length > L.shown ? h('button', { class: 'btn', onclick: () => { L.shown += 300; draw(); } }, `Show ${l.length - L.shown} more`) : '');
  };
  b.replaceChildren(h('div', { class: 'chips' }, chip('Songs', L.tab === 'songs', () => { L.tab = 'songs'; refresh(); }), chip('Playlists', L.tab === 'lists', () => { L.tab = 'lists'; refresh(); }), chip('Add music', false, pick)));
  if (L.tab === 'lists') {
    const it = (name, sub, f, art) => h('li', { class: 'row' }, h('img', { src: art, alt: '' }), h('button', { class: 't', onclick: f }, h('b', {}, name), h('span', {}, sub)), h('span')), open = (x) => { L.list = x; refresh(); $('#p-body').scrollTop = 0; };
    return b.append(h('button', { class: 'btn main', onclick: () => ask('New playlist', 'Name', '', 'Create playlist', v => { const x = { id: 'l' + Date.now(), name: v, ids: [] }; lists.set(x.id, x); store.put('lists', x.id, x); refresh(); }) }, icon('add'), 'New playlist'),
      h('ul', { class: 'rows' }, [...lists.values()].map(x => it(x.name, plural(x.ids.length, 'song'), () => open(x.id), x.ids[0] && tracks.get(x.ids[0]) ? thumbOf(tracks.get(x.ids[0])) : 'art/bell.jpg'))), h('h3', {}, 'By weekday'), h('ul', { class: 'rows' }, [1, 2, 3, 4, 5, 6, 0].map(d => it(DAYS[d].en, `${DAYS[d].deity}, ${plural(daySongs(d).length, 'song')}`, () => open('d' + d), `art/${DAYS[d].key}.jpg`))));
  }
  b.append(q, h('div', { class: 'chips' }, chip('All', L.day === 'all', () => { L.day = 'all'; refresh(); }), chip('Liked', L.day === 'liked', () => { L.day = 'liked'; refresh(); }), own ? chip('Not sorted', L.day === 'none', () => { L.day = 'none'; refresh(); }) : '', [1, 2, 3, 4, 5, 6, 0].map(d => chip(DAYS[d].en.slice(0, 3), L.day === d, () => { L.day = d; refresh(); }))),
    h('label', { class: 'set' }, h('b', {}, 'Sort by'), h('select', { class: 'field', style: 'width:auto', onchange: e => { P.sort = e.target.value; save(); draw(); } }, [['added', 'Newest'], ['title', 'Title'], ['plays', 'Most played']].map(([v, n]) => h('option', { value: v, selected: P.sort === v }, n)))), box); draw();
  if (!own) b.append(h('p', { class: 'note', style: 'margin-top:14px' }, 'These eight are short instrumentals made for this app. Add your own songs and each day switches to those.'));
}
function pList(b) { // one playlist, or one weekday
  const L = S.lib, day = /^d\d$/.test(L.list) ? +L.list[1] : null, x = day == null ? lists.get(L.list) : null; if (day == null && !x) { L.list = null; return pLibrary(b); }
  const ids = day == null ? x.ids.filter(i => tracks.has(i)) : daySongs(day).map(t => t.id), keep = v => { if (day == null) { x.ids = v; store.put('lists', x.id, x); } else { P.dayOrder[day] = v; save(); } refresh(); };
  const ul = h('ul', { class: 'rows' }, ids.map((id, i) => { const t = tracks.get(id); return row(t, { on: eng.track?.id === id, onplay: () => { setQueue(ids, i); renderFlow(); playAt(S.pos); }, right: [day == null ? ib('close', `Remove ${t.title} from this playlist`, () => keep(ids.filter((_, j) => j !== i))) : ib('more', `More for ${t.title}`, () => menu(t)), ib('grip', `Move ${t.title}. Use up and down arrows`, null, { class: 'grip' })] }); })); sortable(ul, (i, j) => keep(move([...ids], i, j)));
  b.replaceChildren(h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => { L.list = null; refresh(); } }, icon('back'), 'All playlists')), h('h3', { style: 'font-size:22px;margin:8px 0 2px' }, x ? x.name : `${DAYS[day].en}, ${DAYS[day].deity}`),
    h('div', { class: 'btns' }, h('button', { class: 'btn main', disabled: !ids.length, onclick: () => { setQueue(ids); renderFlow(); playAt(S.pos); } }, icon('play'), 'Play'), x && h('button', { class: 'btn', onclick: () => ask('Rename playlist', 'Name', x.name, 'Rename', v => { x.name = v; store.put('lists', x.id, x); refresh(); }) }, 'Rename'), x && h('button', { class: 'btn', onclick: () => confirmIt(`Delete “${x.name}”?`, 'The songs stay in your library.', 'Delete playlist', () => { lists.delete(x.id); store.del('lists', x.id); L.list = null; refresh(); }) }, 'Delete')),
    ids.length ? ul : h('p', { class: 'note' }, x ? 'Empty. In Songs, open the three dots on a song and choose Add to playlist.' : 'No songs for this day yet.'));
}
function pQueue(b) {
  const total = S.queue.reduce((s, q) => s + (tracks.get(q.id)?.dur || 0), 0), ul = h('ul', { class: 'rows' }, S.queue.slice(0, 400).map((q, i) => { const t = tracks.get(q.id); return row(t, { on: i === S.pos, onplay: () => i === S.pos ? toggle() : playAt(i), right: [ib('close', `Remove ${t.title} from the queue`, () => dequeue(i)), ib('grip', `Move ${t.title}. Use up and down arrows`, null, { class: 'grip' })] }); }));
  sortable(ul, (i, j) => { const c = S.queue[S.pos]; move(S.queue, i, j); S.pos = S.queue.indexOf(c); soonFor = null; renderFlow(); refresh(); saveSession(); });
  b.replaceChildren(h('p', { class: 'note' }, S.queue.length ? `${plural(S.queue.length, 'song')}${total ? ', ' + clock(total) : ''}. Drag the handles to change the order.` : 'The queue is empty. Pick a day or a song to fill it.'),
    S.queue.length ? h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => ask('Save as playlist', 'Name', DAYS[S.day].en + ' mix', 'Save playlist', v => { const x = { id: 'l' + Date.now(), name: v, ids: S.queue.map(q => q.id) }; lists.set(x.id, x); store.put('lists', x.id, x); toast('Playlist saved'); }) }, 'Save as playlist'), h('button', { class: 'btn', onclick: () => { const c = S.queue[S.pos]; S.queue = c ? [c] : []; S.pos = c ? 0 : -1; S.orig = null; renderFlow(); refresh(); saveSession(); } }, 'Clear the rest')) : '', ul);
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
  b.replaceChildren(...(on ? [sw('Equalizer', 'Shapes your own files. YouTube’s player cannot be equalized.', P.eqOn, v => { P.eqOn = v; eng.apply({ eqOn: v }); save(); refresh(); }, 'eq-on'), h('div', { class: P.eqOn ? '' : 'off' }, chips, cv, eq, h('div', { class: 'btns' }, saveBtn, P.custom[P.preset] && h('button', { class: 'btn', onclick: () => { delete P.custom[P.preset]; setEq(PRESETS.Flat, 'Flat'); refresh(); } }, 'Delete this preset'))),
    h('h3', {}, 'For the drive'), sw('Road leveler', 'Lifts quiet verses above tyre noise.', P.leveler, v => { P.leveler = v; eng.apply({ leveler: v }); save(); }, 'lev'), sw('Even volume', 'Matches loud and quiet recordings to each other.', P.even, v => { P.even = v; eng.apply({ even: v }); save(); }, 'even'),
    slider('Crossfade', 'Overlaps the end of one song with the next.', 0, 12, 1, P.crossfade, v => v ? v + ' s' : 'Off', v => { P.crossfade = v; eng.apply({ crossfade: v }); save(); }, 'xf')]
    : [h('p', { class: 'note' }, 'Lock-screen mode is on. Songs keep playing when an iPhone locks, but the equalizer, leveler and crossfade are off.')]),
    slider('Speed', 'Pitch stays the same.', .5, 2, .05, P.speed, v => +v.toFixed(2) + '×', v => { P.speed = +v.toFixed(2); eng.apply({ speed: P.speed }); save(); paintTags(); position(); }, 'spd'),
    h('h3', {}, 'Sleep timer'), h('div', { class: 'chips wrap' }, [['Off', null], ['15 min', 15], ['30 min', 30], ['45 min', 45], ['60 min', 60], ['After this song', 'song']].map(([n, v]) => chip(n, v == null ? !S.sleep : v === 'song' ? S.sleep?.song : S.sleep?.min === v, () => { S.sleep = v == null ? null : v === 'song' ? { song: true } : { min: v, at: Date.now() + v * 60e3 }; paintTags(); refresh(); }))),
    h('h3', {}, 'Visualizer'), h('div', { class: 'chips wrap' }, [['Halo', 'halo'], ['Strings', 'strings'], ['Bars', 'bars'], ['Off', 'off']].map(([n, v]) => chip(n, P.viz === v, () => { P.viz = halo.mode = v; save(); halo.on = false; halo.run(eng.playing); pose(); refresh(); }))),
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

function pWeek(b) {
  const own = [...tracks.values()].filter(visible).sort((a, b) => a.title.localeCompare(b.title)), use = h('p', { class: 'note' });
  store.usage().then(u => { const n = [...tracks.values()].filter(t => !t.sample), mb = n.reduce((s, t) => s + (t.size || 0), 0) / 1048576; use.textContent = store.persistent() ? `${plural(n.length, 'song')} saved on this device, ${mb.toFixed(0)} MB${u?.quota ? ` of about ${(u.quota / 1073741824).toFixed(0)} GB available` : ''}. Nothing is uploaded.` : 'This browser is blocking storage, so songs will be gone when you close the page.'; });
  b.replaceChildren(h('label', { class: 'set', style: 'grid-template-columns:1fr' }, h('b', {}, 'Opening song', h('small', {}, 'Plays first, every day.')), h('select', { class: 'field', id: 'open-song', onchange: e => { P.opening = e.target.value || null; save(); if (!eng.playing) cueDay(S.day); refresh(); } }, h('option', { value: '' }, P.samples ? 'Default (Temple bell at dawn)' : 'None'), own.map(t => h('option', { value: t.id, selected: P.opening === t.id }, t.title)))),
    h('h3', {}, 'What each day plays'), h('p', { class: 'note' }, 'A song joins a day when its title, album or filename has one of that day’s words. A day you set by hand always wins.'),
    h('div', { style: 'margin-top:8px' }, [1, 2, 3, 4, 5, 6, 0].map(d => h('details', {}, h('summary', {}, DAYS[d].en, h('span', {}, `${DAYS[d].deity}, ${daySongs(d).filter(t => !t.sample).length}`)), h('textarea', { class: 'field', id: 'words' + d, 'aria-label': `Words for ${DAYS[d].en}`, value: P.words[d] ?? DAYS[d].words, onchange: e => { const v = e.target.value.trim(); if (v && v !== DAYS[d].words) P.words[d] = v; else delete P.words[d]; save(); resort(); } }), h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => { S.lib.tab = 'lists'; S.lib.list = 'd' + d; openPanel('library'); } }, 'Arrange the songs'), P.words[d] && h('button', { class: 'btn', onclick: () => { delete P.words[d]; save(); resort(); } }, 'Restore the words'))))),
    h('h3', {}, 'This app'), sw('Show the sample instrumentals', null, P.samples, v => { P.samples = v; save(); if (!eng.playing) cueDay(S.day); refresh(); }, 'smp'), use, h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: shortcuts }, 'Keyboard shortcuts'), installEvt && h('button', { class: 'btn main', onclick: async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; refresh(); } }, 'Install the app')));
}
function resort() { let n = 0; for (const t of tracks.values()) if (!t.sample && t.dayBy !== 'you') { const r = classify([t.title, t.album, t.file].join(' '), daysNow()), d = r?.day ?? null; if (d !== t.day) { t.day = d; t.dayBy = r ? 'rule' : null; t.word = r?.word; n++; saveTrack(t); } } toast(n ? `${plural(n, 'song')} moved` : 'Saved', 1800); refresh(); }

// ---- Dialogs ---------------------------------------------------------------------------------
const dlg = $('#dlg'); dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
function sheet(title, ...kids) { dlg.replaceChildren(h('h2', {}, title), ...kids); if (!dlg.open) dlg.showModal(); }
const opt = (label, f, x = {}) => h('button', { ...x, onclick: () => { dlg.close(); f(); } }, label, x.tick && icon('check'));
function ask(title, label, val, action, f) { const i = h('input', { class: 'field', id: 'ask', value: val, maxLength: 80, required: true }); sheet(title, h('form', { onsubmit: e => { e.preventDefault(); const v = i.value.trim(); if (v) { dlg.close(); f(v); } } }, h('label', {}, label, i), h('div', { class: 'btns' }, h('button', { class: 'btn main', type: 'submit' }, action), h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel')))); i.select(); }
function confirmIt(title, note, action, f) { sheet(title, h('p', { class: 'note' }, note), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => { dlg.close(); f(); } }, action), h('button', { class: 'btn', onclick: () => dlg.close() }, 'Keep it'))); }
function pickDay(t) { const set = d => { t.day = d; t.dayBy = 'you'; saveTrack(t); renderFlow(); refresh(); if (eng.track === t) theme(t); }; sheet(`Which day for “${t.title}”?`, t.dayBy === 'rule' && h('p', { class: 'note' }, `Sorted by the word “${t.word}”.`), h('div', { class: 'opts' }, [1, 2, 3, 4, 5, 6, 0].map(d => opt(`${DAYS[d].en}, ${DAYS[d].deity}`, () => set(d), { tick: t.day === d })), opt('No day', () => set(null), { tick: t.day == null }))); }
function menu(t) {
  sheet(t.title, h('div', { class: 'opts' }, opt('Play next', () => enqueue(t.id, true)), opt('Add to queue', () => enqueue(t.id)), opt('Add to playlist', () => sheet('Add to playlist', h('div', { class: 'opts' }, [...lists.values()].map(x => opt(x.name, () => { x.ids.push(t.id); store.put('lists', x.id, x); toast(`Added to ${x.name}`); refresh(); })), opt('New playlist', () => ask('New playlist', 'Name', '', 'Create playlist', v => { const x = { id: 'l' + Date.now(), name: v, ids: [t.id] }; lists.set(x.id, x); store.put('lists', x.id, x); toast(`Added to ${v}`); refresh(); }))))), opt(t.liked ? 'Remove from liked' : 'Like', () => like(t)), opt('Choose its day', () => pickDay(t)), opt('Make this the opening song', () => { P.opening = t.id; save(); if (!eng.playing) cueDay(S.day); refresh(); toast('Plays first every day'); }, { tick: P.opening === t.id }),
    !t.sample && opt('Edit title and artist', () => details(t)), !t.sample && opt('Remove from this device', () => confirmIt(`Remove “${t.title}”?`, 'Its file is deleted from this app. The original on your phone or computer is not touched.', 'Remove song', async () => { const at = S.queue.findIndex(q => q.id === t.id); if (at >= 0) dequeue(at); S.queue = S.queue.filter((q, i) => q.id !== t.id || (i < S.pos && S.pos--, false)); tracks.delete(t.id); if (P.opening === t.id) { P.opening = null; save(); } for (const x of lists.values()) if (x.ids.includes(t.id)) { x.ids = x.ids.filter(i => i !== t.id); store.put('lists', x.id, x); } for (const s of ['tracks', 'blobs', 'art']) store.del(s, t.id); renderFlow(); refresh(); }), { class: 'danger' })));
}
function details(t) { const f = (l, k) => h('label', {}, l, h('input', { class: 'field', name: k, id: 'd-' + k, value: t[k] || '' })); sheet('Song details', h('form', { onsubmit: e => { e.preventDefault(); const d = new FormData(e.target); for (const k of ['title', 'artist', 'album']) t[k] = d.get(k).trim() || (k === 'title' ? t.title : ''); saveTrack(t); dlg.close(); flow.replaceChildren(); renderFlow(); paint(); mediaSession(); refresh(); } }, f('Title', 'title'), f('Artist', 'artist'), f('Album', 'album'), h('p', { class: 'note' }, [t.file, t.year, t.genre, plural(t.plays, 'play')].filter(Boolean).join(', ')), h('div', { class: 'btns' }, h('button', { class: 'btn main', type: 'submit' }, 'Save details')))); }
const KEYS = [['Space', 'Play or pause'], ['← →', 'Back or forward 5 seconds'], ['Shift ← →', 'Previous or next song'], ['↑ ↓', 'Volume'], ['0 to 9', 'Jump to that tenth of the song'], ['[ ]', 'Slower or faster'], ['S', 'Shuffle'], ['R', 'Repeat'], ['F', 'Like'], ['M', 'Mute'], ['T', 'Start today'], ['L Q E W', 'Library, queue, sound, lyrics'], ['/', 'Search'], ['Esc', 'Close a panel']];
function shortcuts() { sheet('Keyboard shortcuts', h('div', { class: 'kb' }, KEYS.flatMap(([k, d]) => [h('kbd', {}, k), h('span', {}, d)]))); }

// ---- YouTube view ------------------------------------------------------------------------------
const Y = { which: 'morning', busy: '' }; let ytScreen;
function openYouTube() { eng.pause(); $('#yt').hidden = false; document.querySelectorAll('.stage,.dock,.top').forEach(e => { e.inert = true; }); renderYT(); if (yt.player) { if (P.awake) yt.awake(true); } $('#yt h2').focus?.(); }
function closeYouTube() { yt.stop(); yt.awake(false); $('#yt').hidden = true; document.querySelectorAll('.stage,.dock,.top').forEach(e => { e.inert = false; }); $('.tab[data-panel=youtube]').focus(); }
function ytPlay(l, i = 0) { if (!l.length) return toast('Nothing to play in this list yet.'); if (P.awake) yt.awake(true); yt.play(ytScreen, l, i).catch(e => toast(e.message, 5000)); }
function renderYT() {
  const v = $('#yt'); if (!ytScreen) {
    ytScreen = h('div', { class: 'screen', id: 'yt-screen' }, h('p', {}, PREVIEW ? 'YouTube cannot load inside this Claude preview. It works once you put the app on its own web address.' : 'YouTube plays here, on screen.'));
    v.replaceChildren(h('header', {}, h('h2', { tabIndex: -1 }, 'YouTube'), h('button', { class: 'btn', onclick: closeYouTube }, icon('back'), 'Back to my music')), ytScreen, h('div', { class: 'drive' }, h('div', { class: 'names' }, h('b', { id: 'y-t' }, 'Nothing playing'), h('span', { id: 'y-a' })), h('div', { class: 'keys' }, ib('prev', 'Previous', () => yt.prev(), { class: 'big' }), h('button', { class: 'playkey', id: 'y-play', 'aria-label': 'Play', onclick: () => yt.player ? yt.toggle() : ytPlay(yt.list(Y.which, today(), P.audioFirst)) }, icon('play')), ib('next', 'Next', () => yt.next(), { class: 'big' }))), h('div', { class: 'ytlist', id: 'y-list' }));
  }
  const box = $('#y-list'), l = yt.list(Y.which, today(), P.audioFirst), msg = h('p', { class: 'note', role: 'status' }, Y.busy); const pick = w => () => { Y.which = w; renderYT(); };
  const link = h('input', { class: 'field', id: 'y-link', type: 'url', placeholder: 'Paste a playlist link', 'aria-label': 'YouTube playlist link' }), cid = h('input', { class: 'field', id: 'y-cid', value: P.clientId, placeholder: 'xxxx.apps.googleusercontent.com', autocomplete: 'off' });
  const connect = async () => { P.clientId = cid.value.trim() || P.clientId; save(); if (!/\.apps\.googleusercontent\.com$/.test(P.clientId)) return toast('That client ID should end in .apps.googleusercontent.com'); try { Y.busy = 'Waiting for the Google window'; msg.textContent = Y.busy; await yt.signIn(P.clientId); await yt.sync(n => { msg.textContent = `Read ${n} likes`; }); Y.busy = ''; toast(`Found ${plural(yt.items.filter(v => v.music).length, 'song')} in ${plural(yt.items.length, 'like')}`); } catch (e) { Y.busy = e.message; } renderYT(); };
  box.replaceChildren(...(yt.items.length ? [
    h('div', { class: 'chips' }, chip('Today', Y.which === 'morning', pick('morning')), chip('All likes', Y.which === 'likes', pick('likes')), [1, 2, 3, 4, 5, 6, 0].map(d => chip(DAYS[d].en.slice(0, 3), Y.which === d, pick(d)))),
    h('div', { class: 'btns' }, h('button', { class: 'btn main', disabled: !l.length, onclick: () => ytPlay(l) }, icon('play'), `Play ${l.length}`), h('button', { class: 'btn', disabled: !l.length, onclick: () => ytPlay(shuffled(l)) }, icon('shuffle'), 'Shuffle')),
    sw('Audio uploads first', 'Still-picture uploads use far less data than music videos.', P.audioFirst, v => { P.audioFirst = v; save(); renderYT(); }, 'y-af'), sw('Keep the screen on', 'YouTube only plays while it is on screen.', P.awake, v => { P.awake = v; save(); if (yt.player) yt.awake(v); }, 'y-aw'),
    h('ul', { class: 'rows' }, l.slice(0, 200).map((v, i) => h('li', { class: 'row' + (yt.queue[yt.pos]?.id === v.id ? ' on' : '') }, h('button', { class: 't', onclick: () => ytPlay(l, i) }, h('b', {}, v.title), h('span', {}, [v.by, clock(v.dur), v.audio ? 'audio' : 'video'].join(', '))), h('a', { class: 'ib', href: 'https://music.youtube.com/watch?v=' + encodeURIComponent(v.id), target: '_blank', rel: 'noopener', 'aria-label': `Open ${v.title} in YouTube Music` }, icon('yt'))))), !l.length && h('p', { class: 'note' }, 'No liked songs match this yet.'),
    msg, h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: connect }, 'Read my likes again'), h('button', { class: 'btn', onclick: () => confirmIt('Disconnect YouTube?', 'Your saved list is deleted from this device. Your likes on YouTube stay.', 'Disconnect', async () => { await yt.forget(); renderYT(); }) }, 'Disconnect'))
  ] : [
    h('h3', {}, 'Play a playlist link'), h('p', { class: 'note' }, 'Works for any public or unlisted playlist, with no sign-in.'), h('form', { style: 'margin-top:10px', onsubmit: e => { e.preventDefault(); if (P.awake) yt.awake(true); yt.playLink(ytScreen, link.value).catch(e => toast(e.message, 6000)); } }, link, h('div', { class: 'btns' }, h('button', { class: 'btn main', type: 'submit', disabled: PREVIEW }, icon('play'), 'Play playlist'))),
    h('h3', {}, 'Connect your liked songs'), h('p', { class: 'note' }, 'Google needs a free client ID for your copy of this app. It takes about ten minutes, once:'),
    h('ol', {}, h('li', {}, 'Open ', h('a', { href: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', target: '_blank', rel: 'noopener' }, 'Google Cloud'), ', make a project and enable YouTube Data API v3.'), h('li', {}, 'Set up the consent screen as External and add your own Gmail as a test user.'), h('li', {}, 'Create an OAuth client ID of type Web application, with this JavaScript origin: ', h('b', { style: 'overflow-wrap:anywhere;color:#fff' }, PREVIEW ? 'your app’s web address' : location.origin)), h('li', {}, 'Paste the client ID here.')),
    h('label', { style: 'display:grid;gap:5px' }, h('span', { class: 'note' }, 'Client ID'), cid), msg, h('div', { class: 'btns' }, h('button', { class: 'btn main', disabled: PREVIEW, onclick: connect }, 'Connect YouTube')),
    h('p', { class: 'note' }, 'Read-only: the app can see your likes but cannot change your account.')]).filter(Boolean));
}
yt.addEventListener('state', () => { const p = yt.state === 'playing', b = $('#y-play'); if (!b) return; setIcon(b, p ? 'pause' : 'play'); b.setAttribute('aria-label', p ? 'Pause' : 'Play'); });
yt.addEventListener('song', e => { $('#y-t').textContent = e.detail.title; $('#y-a').textContent = e.detail.by; if (yt.items.length) { const t = $('#y-list').scrollTop; renderYT(); $('#y-list').scrollTop = t; } });
yt.addEventListener('skip', e => toast(e.detail.blocked ? 'Its owner only allows that one on YouTube. Skipping.' : 'That video would not play. Skipping.'));
document.addEventListener('visibilitychange', () => { if (document.hidden || $('#yt').hidden) return; if (P.awake && yt.keep) yt.awake(true); if (P.autoResume) setTimeout(() => yt.resume(), 600); });

// ---- Wiring ------------------------------------------------------------------------------------
const pick = () => $('#files').click();
$('#files').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
$('#b-add').onclick = pick; $('#b-start').onclick = () => startDay(S.day); $('#b-play').onclick = toggle; $('#b-next').onclick = () => next(false); $('#b-prev').onclick = prev; $('#b-shuffle').onclick = () => setShuffle(!P.shuffle); $('#b-repeat').onclick = cycleRepeat; $('#b-like').onclick = () => like(); $('#p-close').onclick = closePanel;
document.querySelectorAll('.tab').forEach(b => { b.onclick = () => openPanel(b.dataset.panel); });
seek.addEventListener('input', () => { dragging = true; paintTime(); }); seek.addEventListener('change', () => { dragging = false; eng.seek(seek.value / 1000 * eng.duration); });
const vol = $('#volume'), setVol = (v, m = false) => { P.volume = Math.max(0, Math.min(1, v)); P.muted = m; eng.apply({ volume: m ? 0 : P.volume }); vol.value = m ? 0 : P.volume * 100; fill(vol); setIcon($('#b-mute'), m || !P.volume ? 'mute' : 'vol'); $('#b-mute').setAttribute('aria-label', m ? 'Unmute' : 'Mute'); save(); };
vol.addEventListener('input', () => setVol(vol.value / 100)); $('#b-mute').onclick = () => setVol(P.volume || .5, !P.muted);
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || dlg.open) return; const el = e.target, typing = el.matches?.('input:not([type=range]):not([type=checkbox]),textarea,select'); if (e.key === 'Escape') { if (!$('#yt').hidden) closeYouTube(); else closePanel(); return; } if (typing || !$('#yt').hidden) return;
  const k = e.key, range = el.matches?.('input[type=range]'); if (k === ' ' && el.matches?.('button,input,summary,a')) return; if (range && k.startsWith('Arrow')) return;
  const f = { ' ': toggle, ArrowLeft: () => e.shiftKey ? prev() : eng.seek(eng.time - 5), ArrowRight: () => e.shiftKey ? next(false) : eng.seek(eng.time + 5), ArrowUp: () => setVol(P.volume + .05), ArrowDown: () => setVol(P.volume - .05), s: () => setShuffle(!P.shuffle), r: cycleRepeat, f: () => like(), m: () => setVol(P.volume || .5, !P.muted), t: () => { S.day = today(); startDay(S.day); }, l: () => openPanel('library'), q: () => openPanel('queue'), e: () => openPanel('sound'), w: () => openPanel('lyrics'), '/': () => { S.lib.tab = 'songs'; S.lib.list = null; openPanel('library', 'keep'); $('#lib-q')?.focus(); }, '?': shortcuts,
    '[': () => bump(-.05), ']': () => bump(.05) }[k.length === 1 ? k.toLowerCase() : k] || (/^\d$/.test(k) ? () => eng.seek(eng.duration * k / 10) : null); if (f) { e.preventDefault(); f(); }
});
const bump = d => { P.speed = +Math.max(.5, Math.min(2, P.speed + d)).toFixed(2); eng.apply({ speed: P.speed }); save(); paintTags(); toast(`Speed ${P.speed}×`, 1000); if (S.panel === 'sound') refresh(); };
let depth = 0; const hasFiles = e => e.dataTransfer?.types?.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; $('#drop').hidden = false; } }); addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } }); addEventListener('dragover', e => hasFiles(e) && e.preventDefault());
addEventListener('drop', async e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; $('#drop').hidden = true; const out = [], roots = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), flat = [...e.dataTransfer.files]; const walk = async n => { if (n.isFile) out.push(await new Promise((a, b) => n.file(a, b))); else { const r = n.createReader(); for (let l; (l = await new Promise((a, b) => r.readEntries(a, b))).length;) for (const c of l) await walk(c); } }; try { for (const r of roots) await walk(r); } catch { /* use the flat list */ } addFiles(out.length ? out : flat); });
let installEvt = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S.panel === 'week') refresh(); });
addEventListener('pagehide', saveSession); setInterval(() => { if (S.sleep) paintTags(); }, 20000);
let shownDay = today(); setInterval(() => { if (shownDay !== today()) { shownDay = S.day = today(); if (!eng.playing) cueDay(S.day); refresh(); } }, 60000); // rolls over at midnight

// ---- Start ---------------------------------------------------------------------------------------
async function boot() {
  await store.open(); Object.assign(P, await store.get('kv', 'prefs').catch(() => null) || {});
  SAMPLES.forEach((s, i) => tracks.set(s.id, { id: s.id, sample: s.file, title: s.title, artist: 'Nitya sample', album: 'Made for this app', day: s.day, dayBy: 'you', dur: 48, plays: 0, last: 0, added: i, liked: false }));
  for (const t of await store.all('tracks').catch(() => [])) tracks.set(t.id, t.sample ? { ...tracks.get(t.id), ...t } : t); for (const x of await store.all('lists').catch(() => [])) lists.set(x.id, x); await yt.restore().catch(() => {});
  const probe = new Audio(); probe.volume = .5; if (probe.volume !== .5) $('#volbox').style.display = 'none'; // iPhones only allow the hardware volume keys
  eng.apply({ volume: P.muted ? 0 : P.volume, speed: P.speed, eq: P.eq, eqOn: P.eqOn, leveler: P.leveler, even: P.even, crossfade: P.crossfade, autoResume: P.autoResume }); halo.mode = P.viz; setVol(P.volume, P.muted); renderModes(); if (P.studio) try { await eng.setStudio(true); } catch { P.studio = false; }
  const s = await store.get('kv', 'session').catch(() => null), ids = s?.date === new Date().toDateString() ? s.ids.filter(i => tracks.has(i) && visible(tracks.get(i))) : [];
  if (ids.length && ids.length === s.ids.length) { S.queue = ids.map(entry); S.pos = Math.max(0, Math.min(s.pos, ids.length - 1)); if (s.orig && P.shuffle) { const pool = [...S.queue]; S.orig = s.orig.map(id => pool.splice(pool.findIndex(q => q.id === id), 1)[0]).filter(Boolean); } renderFlow(); eng.load(cur(), { play: false, at: s.time > 2 ? s.time : 0 }); } else cueDay(S.day);
  renderToday(); paint(); if (new URLSearchParams(location.search).get('go') === 'today') startDay(today());
  measure([...tracks.values()].filter(t => t.sample ? visible(t) : true));
  if (!PREVIEW && isSecureContext && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
// The font ships with the app. If a host refuses it, fall back to Google's copy.
document.fonts?.load('16px Anek').then(f => { if (!f.length) throw 0; }).catch(() => document.head.append(h('link', { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Anek+Telugu:wdth,wght@75..125,300..800&display=swap' })));
if (/^(localhost|127\.)/.test(location.hostname)) window.nitya = { eng, S, P, tracks, lists, yt, halo, addFiles }; // for tests only
