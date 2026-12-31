// app.js: the conductor. It holds the state (what is in the queue, what is liked) and connects the buttons to the engine.
//   SOUND     engine.js (your files), youtube.js (videos)      STORAGE  store.js, google.js, sync.js, cloud.js
//   SCREENS   orbit.js and home.js (Home), lib-view.js (Library, Years), yt-view.js, day.js (weekday start)
//   PICTURE   scene.js, stage.js, cassette.js, cards.js, skies.js, feel.js
import { $, h, icon, setIcon, clock, span, plural, size, toast, chip, ib, sw } from './dom.js';
import * as store from './store.js';
import * as google from './google.js';
import { VERSION } from './config.js';
import { readTags, parseLrc } from './tags.js';
import { AUDIO, isOld, lengthOf } from './library.js';
import { unzip } from './pack.js';
import { shrink, worth, guess } from './shrink.js';
import { Engine, analyse, toWav, BANDS, PRESETS } from './engine.js';
import { YouTube } from './youtube.js';
import { Sync, onPhone, bytes } from './sync.js';
import { parsePath, copyKey, isJukebox, fold } from './names.js';
import { classic } from './classics.js';
import { pick as mix } from './picks.js';
import { digest, sleeve, drawn } from './covers.js';
import { SKIES, skyFor } from './skies.js';
import * as folders from './folders.js';
import { DAYS } from './days.js';
import { Feel } from './feel.js';
import { Scene } from './scene.js';
import { Update } from './update.js';
import { orbitUI } from './orbit.js';
import { libView } from './lib-view.js';
import { cloud } from './cloud.js';
import { home } from './home.js';
import { dayUI } from './day.js';
import { ytView } from './yt-view.js';

const fill = r => r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%');
const shuffled = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const PREVIEW = !!window.claude || self.origin === 'null' || /claude/.test(location.hostname); // inside a Claude artifact
const IN_TAB = IOS && navigator.standalone === false && !PREVIEW; // an iPhone keeps a Safari tab's songs apart from the installed app's
const calm = matchMedia('(prefers-reduced-motion: reduce)');
// Picking a whole folder works on every computer, and on an iPhone from iOS 18.4.
const FOLDERS = 'webkitdirectory' in HTMLInputElement.prototype && (!IOS || (([, a, b]) => a > 18 || (a == 18 && b >= 4))(/OS (\d+)_(\d+)/.exec(navigator.userAgent) || [0, 99, 0]));
const SPLIT = matchMedia('(min-width:900px),(max-height:520px) and (min-width:560px)'), SIDE = matchMedia('(max-height:520px) and (min-width:560px)'); // computer, or phone on its side: the player is always open

// ---- State ----------------------------------------------------------------------------------
const tracks = new Map(), lists = new Map(), vids = new Map(); // vids: YouTube videos that stand in the queue (day.js)
const P = { // preferences, saved to disk
  ver: 4, names: 0, src: '1990-1999', before: 2000, sky: 'auto', motion: true, drive: null, repeat: 'all', shuffle: true, volume: .9, muted: false, speed: 1, eq: [...PRESETS['Car cabin']], eqOn: true, preset: 'Car cabin', custom: {},
  leveler: false, even: true, crossfade: 0, autoResume: true, studio: !IOS, sort: 'year', clientId: '', audioFirst: true, awake: true, dayStart: true, starts: {}, dayDone: '', backLikes: false,
};
const S = { queue: [], pos: -1, orig: null, panel: null, under: null, open: false, tube: null, day: false, cover: false, sky: '', heard: 0, lib: { tab: 'songs', q: '', show: 'all', list: null, dir: '', shown: 60 }, years: { ten: 1990, year: null }, sleep: null, counted: false, k: 0 };
let saveT; const save = now => { clearTimeout(saveT); saveT = setTimeout(() => store.put('kv', 'prefs', P).catch(() => {}), now ? 0 : 250); };
const saveTrack = t => store.put('tracks', t.id, t).catch(() => {});
const saveSession = () => store.put('kv', 'session', { ids: S.queue.map(q => q.id), pos: S.pos, time: eng.time, at: S.heard, orig: S.orig?.map(q => q.id) || null }).catch(() => {});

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
const eng = new Engine(urlFor), yt = new YouTube(), tube = new YouTube(), sync = new Sync(tracks), feel = new Feel(); tube.solo = true; // yt is the YouTube screen. tube is the small player inside Now Playing

const arts = new Map();
/** The full-size picture of a song. No cover in the file? Then its film gets a painted cassette (covers.js). */
async function artOf(t) { const made = t => sleeve(t.album || t.title, t.year || ''); if (!t?.hasArt) return made(t || { title: 'Nitya' }); if (arts.has(t.id)) return arts.get(t.id); const b = await store.get('art', t.id); if (!b) return t.thumb || made(t); const u = URL.createObjectURL(b); arts.set(t.id, u); return u; }
const thumbOf = t => t.thumb || sleeve(t.album || t.title, t.album ? t.year : '', 112), thumbNow = t => t.thumb || drawn(t.album || t.title, t.album ? t.year : '', 112);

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
  if (fresh.length && !on() && !eng.track) cueSrc(); refresh(); if (!IOS) measure(fresh);
}
/** Measure loudness and draw the waveform, one song at a time. An iPhone only measures the song on screen, to save battery. */
let measuring = Promise.resolve();
const heed = (t, r) => { if (!r) return; Object.assign(t, { peaks: r.peaks, gain: r.gain, dur: t.dur || r.dur }); saveTrack(t); if (eng.track?.id === t.id) eng.apply(); };
const measure = l => { for (const t of l) if (!t.peaks && onPhone(t)) measuring = measuring.then(async () => { try { heed(t, await analyse(await blobOf(t))); } catch { /* cannot be measured */ } }); };
/** Read the song that plays, so the picture can move with it (feel.js). Only while you are looking. */
const listen = () => { const t = eng.track; if (t && !document.hidden && P.motion && !calm.matches && onPhone(t)) feel.learn(t, blobOf).then(r => r && !t.peaks && heed(t, r)); };

// ---- Queue ----------------------------------------------------------------------------------
const entry = id => ({ k: ++S.k, id }), get = id => tracks.get(id) || vids.get(id);
const cur = () => get(S.queue[S.pos]?.id);
/** The song on screen: the one you asked for, even while its file is still on the way and the old one plays on. */
const shown = () => S.wait?.t || cur() || eng.track;
/** Is the song on screen a YouTube video, playing in the small player? */
const onTube = () => !!S.tube && S.tube === S.queue[S.pos]?.k;
/** ONE ANSWER for every play button on the page, the lock screen and the car: is music on, or about to be? */
const on = () => onTube() ? tube.want && !/paused|ended/.test(tube.state) : eng.playing || eng.starting || !!S.wait;
const when = () => onTube() ? { t: tube.time, d: tube.duration } : { t: eng.time, d: eng.duration };
/** Can it start right now? A video needs a signal, and Nitya in front of you. */
const can = t => t.yt ? navigator.onLine !== false && !document.hidden && !PREVIEW : sync.can(t), here = t => t.yt ? can(t) : onPhone(t);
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
const SOURCES = () => { const has = id => songsOf(id).length > 0; return [...(dayui.on() ? [{ id: 'day', name: DAYS[new Date().getDay()].en }] : []), ...(has('1990-1999') ? [{ id: '1990-1999', name: '1990s' }] : []), ...(/^\d{4}/.test(P.src) && P.src !== '1990-1999' ? [{ id: P.src, name: yearsName(P.src) }] : []), ...(songsOf('best').length > 11 ? [{ id: 'best', name: 'Best of yours' }] : []), { id: 'old', name: 'Old songs' }, { id: 'liked', name: 'Liked' }, { id: 'all', name: 'All songs' }, ...([...tracks.values()].some(t => !onPhone(t)) ? [{ id: 'here', name: 'Saved here' }] : []), ...(P.src.startsWith('dir:') ? [{ id: P.src, name: folderTitle(P.src.slice(4)) }] : mix(P.src) ? [mix(P.src)] : []), ...[...lists.values()].map(x => ({ id: x.id, name: x.name }))]; };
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
const startAt = l => { const ok = l.map((t, i) => can(t) ? i : -1).filter(i => i >= 0); return !ok.length ? 0 : P.shuffle ? ok[Math.floor(Math.random() * ok.length)] : ok[0]; };
function setQueue(ids, pos = 0) { S.day = false; S.queue = ids.map(entry); S.pos = ids.length ? pos : -1; S.orig = null; if (P.shuffle && ids.length) { S.orig = [...S.queue]; const c = S.queue[pos]; S.queue = [c, ...shuffled(S.queue.filter(q => q !== c))]; S.pos = 0; } }
/** The day's songs in front, your usual list behind them (day.js). They keep their order even when shuffle is on. */
function lineUp(first, rest) { eng.pause(); eng.deck.track = null; dropTube(); S.wait = null; S.queue = [...first.map(id => ({ ...entry(id), first: true })), ...rest.map(entry)]; S.pos = 0; S.orig = null; S.day = true; soonFor = null; orb.draw(); paint(); refresh(); saveSession(); ahead(); warmUp(); }
/** Line up the chosen source without starting it. */
function cueSrc() { const l = songsOf(src()); setQueue(l.map(t => t.id), startAt(l)); orb.draw(); const t = cur(); S.wait = null; if (t && onPhone(t)) eng.load(t, { play: false }); else paint(); }
async function playSrc(id = src(), mixed) {
  if (mixed) P.shuffle = true; P.src = id; save(); const l = songsOf(id); if (!l.length) return toast(id === 'liked' ? 'No liked songs yet. Tap the heart on a song you love.' : 'No songs here yet.'); setQueue(l.map(t => t.id), startAt(l)); orb.draw(); renderHome(); await playAt(S.pos);
}
/** Play these songs in this order, starting at one of them. */
function playList(ids, i, shuffle = P.shuffle && i == null) { const l = ids.map(id => tracks.get(id)).filter(Boolean), was = P.shuffle; if (!l.length) return; if (i == null) i = shuffle ? startAt(l) : Math.max(0, l.findIndex(t => sync.can(t))); P.shuffle = shuffle; setQueue(l.map(t => t.id), i); P.shuffle = was; orb.draw(); return playAt(S.pos); }
async function playAt(i, opt = {}) {
  const q = S.queue[i]; let t = get(q?.id); if (!t) return; if (t.yt && !can(t)) { const s = dayui.spare(t); S.pos = i; if (!s || !sync.can(s)) return next(true); q.id = s.id; t = s; orb.draw(); } if (t.yt) return playVideo(i, t);
  if (!sync.can(t)) { const was = S.pos; if (!on()) { S.pos = i; paint(); orb.centre(i); } else orb.centre(was); return cloudUI.needDrive(t); }
  dropTube(); S.pos = i; S.counted = false; S.wait = onPhone(t) ? null : { t, p: 0, at: Date.now() }; sync.only(soon()); orb.centre(i); paint(); // the screen answers before the file is here
  await eng.load(t, { play: true, ...opt });
}
/** A YouTube song. Its picture has to be on screen, so the player opens. The tap that started it also lets the next song, one of
 *  your own files, begin without another tap (eng.unlock). */
async function playVideo(i, t) {
  eng.pause(); eng.deck.track = null; eng.unlock(); S.pos = i; S.wait = null; S.counted = true; const k = S.tube = S.queue[i].k; openPlayer(); orb.centre(i); paint(); sync.only(soon()); saveSession(); ahead(); if (S.panel === 'queue') refresh(); if (S.day && !S.queue[i].first) S.day = false; say('Loading from YouTube');
  try { await tube.play($('#tube .screen'), [{ id: t.yt, title: t.title, by: t.artist }]); } catch { return S.tube === k && noVideo(t); } clearTimeout(S.hint); S.hint = setTimeout(() => { if (S.tube === k && tube.state !== 'playing' && tube.want) say('Tap the picture once to start it.'); }, 3500);
}
const say = s => { $('#tube p').textContent = s; };
/** Leave the video, because another song is starting. */
function dropTube() { if (!S.tube) return; S.tube = null; tube.stop(); tube.awake(false); }
/** A video is next in line: get YouTube's player ready now. On an iPhone one tap starts a video only if the player is already there. */
const warmUp = () => { if (cur()?.yt && navigator.onLine !== false && !PREVIEW) tube.warm($('#tube .screen'), cur().yt).catch(() => {}); };
addEventListener('online', warmUp);
/** The video will not play: your own copy takes its place, or the next song starts. */
function noVideo(t) { const s = dayui.spare(t); toast(s ? `YouTube did not play “${t.title}”. Here is your own copy.` : `YouTube did not play “${t.title}”. Going on.`, 4000); if (s) { S.queue[S.pos].id = s.id; orb.draw(); return playAt(S.pos); } next(true); }
tube.addEventListener('state', () => { if (!onTube()) return; if (tube.state === 'playing') { clearTimeout(S.hint); say('YouTube plays while this picture is on screen.'); if (P.awake) tube.awake(true); } paintPlay(); paintTime(); });
tube.addEventListener('ended', () => { if (!onTube()) return; if (S.sleep?.song) { S.sleep = null; paintTags(); return pause(); } if (P.repeat === 'one') return tube.seek(0), tube.resume(); next(true); });
tube.addEventListener('skip', () => { const t = cur(); if (onTube() && t) noVideo(t); });
/** The songs coming up. Close to the end of Google's hour, look further ahead, so the music outlives the pass. */
const LOOK = 4, far = () => sync.minutes < 12 ? 15 : LOOK;
const soon = () => { const n = S.queue.length, ids = new Set(); for (let k = 0; k <= Math.min(far(), n - 1); k++) ids.add(S.queue[(S.pos + k) % n].id); return ids; };
/** Where the music goes next: {i} is its place in the queue, {ready} is a song further on that is already here. Songs that are only
 *  in Drive are passed over when there is no signal or no sign-in. i is -1 when no OTHER song can play. */
function look(auto) {
  const n = S.queue.length; let i = -1;
  for (let k = 1; k < n; k++) { const j = S.pos + k; if (j >= n && auto && P.repeat !== 'all') break; const q = S.queue[j % n]; let t = get(q.id); if (t?.yt && !can(t)) { const s = dayui.spare(t); if (s && sync.can(s)) { q.id = s.id; t = s; } } if (!t) continue; if (i < 0 && can(t)) i = j % n; if (i >= 0 && here(t)) return { i, ready: j % n }; } return { i, ready: -1 };
}
const nextIndex = auto => auto && P.repeat === 'one' ? S.pos : (i => i < 0 && auto && P.repeat === 'all' && can(cur()) ? S.pos : i)(look(auto).i);
/** Fetch the next songs while this one plays. Two at a time and in order, so the very next one is always first to arrive. */
let lanes = 0;
async function ahead() {
  if (lanes > 1 || !sync.ready) return; lanes++;
  try { for (;;) { const t = [...soon()].map(id => tracks.get(id)).find(t => t && !onPhone(t) && !sync.wait.has(t.id) && !(t.no > Date.now() - 6e5)); if (!t || !sync.ready) break; if (lanes < 2) ahead(); try { await sync.fetch(t); } catch (e) { if (e.name !== 'AbortError') t.no = Date.now(); } } } finally { lanes--; } // `no`: Drive would not send it, so leave it alone for ten minutes
}
/** Forward. A song that must be fetched makes you wait, so in three cases a ready one further on goes first: the phone is locked, the
 *  queue is shuffled, or a song just ended. The ones passed over keep their turn right after it. The day's songs are not passed over
 *  while you can see the screen. */
function next(auto, opt) {
  if (!S.queue.length) return; if (auto && P.repeat === 'one' && can(cur())) return playAt(S.pos, opt); let { i, ready } = look(auto);
  if (i < 0) return stuck(auto);
  if (i !== ready && ready >= 0 && (document.hidden || (!S.queue[i].first && (auto || P.shuffle)))) { const [q] = S.queue.splice(ready, 1); if (ready < S.pos) S.pos--; S.queue.splice(i = S.pos + 1, 0, q); soonFor = null; orb.draw(); }
  else if (i === 0 && P.shuffle && S.queue.length > 2 && S.pos > 0) { S.queue = shuffled(S.queue.map(q => (delete q.first, q))); orb.draw(); } return playAt(i, opt);
}
/** No other song in the queue can play now. */
function stuck(auto) {
  const n = S.queue.length, need = n > 1 && get(S.queue[(S.pos + 1) % n].id); if (auto && P.repeat === 'all' && cur() && can(cur())) return playAt(S.pos); if (auto) { eng.pause(); return eng.seek(0); }
  if (!need) return seekTo(0); // the queue is one song long
  if (!document.hidden) return need.yt ? toast('There is no connection right now.') : cloudUI.needDrive(need); const l = [...tracks.values()].filter(t => onPhone(t) && t !== cur()); // locked, so nobody can sign in: any saved song beats silence
  if (l.length) { S.queue.splice(S.pos + 1, 0, entry(l[Math.floor(Math.random() * l.length)].id)); orb.draw(); return playAt(S.pos + 1); } S.locked = true; mediaSession();
}
function prev() { const n = S.queue.length; if (!n || (when().t > 4 && !S.wait)) return seekTo(0); for (let k = 1; k <= n; k++) { const i = (S.pos - k + n) % n, t = get(S.queue[i].id); if (t && can(t)) return playAt(i); } }
/** Play, from any button: carries on with the song on screen, fetching it if it never arrived. */
function play() { const t = cur(); if (S.wait) return; if (t?.yt) { if (!onTube() || !tube.player) return playAt(Math.max(0, S.pos)); openPlayer(); tube.want = true; tube.resume(); return paint(); } if (t && eng.track?.id !== t.id) return playAt(Math.max(0, S.pos)); return eng.play(); }
function pause() { S.wait = null; if (onTube()) tube.stop(); else eng.pause(); paint(); }
function toggle() { if (on()) pause(); else if (cur() || eng.track) play(); else if (S.queue.length) playAt(Math.max(0, S.pos)); else if (tracks.size) playSrc(); else pick(); }
function seekTo(s) { if (onTube()) tube.seek(s); else eng.seek(s); paintTime(); }
function setShuffle(on) {
  P.shuffle = on; const c = S.queue[S.pos];
  if (on) { S.orig = [...S.queue]; S.queue = c ? [c, ...shuffled(S.queue.filter(q => q !== c))] : shuffled(S.queue); S.pos = c ? 0 : -1; }
  else if (S.orig) { const have = new Set(S.queue), o = S.orig.filter(q => have.has(q)); S.queue = [...o, ...S.queue.filter(q => !o.includes(q))]; S.pos = S.queue.indexOf(c); S.orig = null; }
  save(); renderModes(); orb.draw(); refresh(); toast(on ? 'Shuffle on' : 'Shuffle off, original order restored', 1600);
}
function cycleRepeat() { P.repeat = { off: 'all', all: 'one', one: 'off' }[P.repeat]; eng.loopOne = P.repeat === 'one'; save(); renderModes(); orb.draw(); toast({ off: 'Repeat off', all: 'Repeating the queue', one: 'Repeating this song' }[P.repeat], 1600); }
function enqueue(id, now) { const q = entry(id); if (now && S.pos >= 0) S.queue.splice(S.pos + 1, 0, q); else S.queue.push(q); S.orig?.push(q); if (S.pos < 0) { S.pos = 0; eng.load(cur(), { play: false }); } orb.draw(); refresh(); saveSession(); toast(now ? 'Plays next' : 'Added to the queue', 1600); }
function dequeue(i) { const was = i === S.pos, going = on(); const [q] = S.queue.splice(i, 1); if (S.orig) S.orig = S.orig.filter(x => x !== q); if (i < S.pos) S.pos--; if (was) { dropTube(); if (S.pos >= S.queue.length) S.pos = S.queue.length - 1; const t = cur(); if (t && (going || t.yt)) { if (going) playAt(S.pos); else { eng.pause(); eng.deck.track = null; paint(); } } else if (t) eng.load(t, { play: false }); else { eng.pause(); eng.deck.track = null; paint(); } } orb.draw(); refresh(); saveSession(); }
function like(t = shown()) { if (!t || t.yt) return; t.liked = !t.liked; saveTrack(t); if (t.liked) { scene.pulse(1); const b = $('#b-like'); b.classList.remove('beat'); void b.offsetWidth; b.classList.add('beat'); } paint(); mediaSession(); refresh(); toast(t.liked ? 'Liked' : 'Removed from liked', 1400); }

// ---- Engine events --------------------------------------------------------------------------
eng.addEventListener('track', () => { S.wait = null; S.locked = false; if (S.day && !S.queue[S.pos]?.first) S.day = false; paint(); renderHome(); if (eng.starting || eng.playing) scene.pulse(.7); mediaSession(); orb.centre(S.pos); listen(); ahead(); if (['queue', 'library', 'years', 'lyrics'].includes(S.panel)) refresh(); saveSession(); });
eng.addEventListener('state', () => { paintPlay(); position(); if (!eng.playing && eng.track) saveSession(); }); // save now: a phone may close the app without telling it
eng.addEventListener('meta', () => { const t = eng.track; if (t && !t.dur) { t.dur = eng.duration; saveTrack(t); } paintTime(); position(); });
let lastSave = 0;
eng.addEventListener('time', () => {
  paintTime(); const t = eng.track; if (!t) return; if (eng.playing) S.heard = Date.now();
  if (!S.counted && (eng.time > 30 || eng.time > eng.duration / 2) && eng.playing) { S.counted = true; t.plays++; t.last = Date.now(); saveTrack(t); }
  // The sleep timer compares clock times because browsers slow down timers while the screen is off.
  if (S.sleep?.at && Date.now() >= S.sleep.at) { S.sleep = null; eng.fadeAndPause(10); paintTags(); }
  if (Date.now() - lastSave > 5000) { lastSave = Date.now(); saveSession(); position(); google.stay('drive').then(ok => ok && ahead()).catch(() => {}); } if (S.panel === 'lyrics') followLyrics(); // this event also comes with the screen locked, so it is where the Google pass gets renewed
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
/** Draw the lists again soon, for example when a song arrived from Drive. Never under your finger: the row you are pressing would be
 *  replaced by a new one, and your tap would be lost. */
let drawT, finger = false, moved = 0; const soonDraw = () => { clearTimeout(drawT); drawT = setTimeout(() => finger || Date.now() - moved < 700 ? soonDraw() : refresh(), 700); };
addEventListener('pointerdown', () => { finger = true; }, true); for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => { finger = false; moved = Date.now(); }, true); addEventListener('scroll', () => { moved = Date.now(); }, { capture: true, passive: true });
sync.addEventListener('part', e => { if (S.wait?.t === e.detail) paintTime(); }); sync.addEventListener('named', () => { orb.redo(); orb.draw(); paint(); refresh(); });
sync.addEventListener('song', e => { if (!IOS) measure([e.detail]); orb.redo(e.detail); if (eng.track === e.detail) paint(); soonDraw(); });
sync.addEventListener('job', () => homeUI.job()); sync.addEventListener('saved', e => { const d = e.detail; toast(`Saved ${d.name}: ${plural(d.n, 'song')} on this device.${d.lost ? ` ${d.lost} could not be fetched.` : ''}`, 6000); refresh(); });
eng.addEventListener('fail', async e => {
  const t = e.detail; if (!t) return; S.wait = null; paint(); if (!onPhone(t)) { if (!sync.ready && !document.hidden) { eng.pause(); return cloudUI.needDrive(t); } toast(`Drive did not send “${t.title}”.`, 4000); if (++fails < 4) next(true); else { eng.pause(); fails = 0; } return; }
  if (!t.repacked && t.size < 60 << 20) { // format fallback: decode it ourselves and store a WAV copy
    t.repacked = true; toast(`Converting “${t.title}” to a format this device can play`, 8000);
    try { const w = await toWav(await blobOf(t)); await store.put('blobs', t.id, w); URL.revokeObjectURL(urls.get(t.id)); urls.delete(t.id); saveTrack(t); toast('Converted'); return eng.load(t, { play: true }); } catch { /* cannot decode either */ }
  }
  toast(`This device cannot play “${t.title}”. Convert it to MP3 or M4A and add it again.`, 6000); if (++fails < Math.min(4, S.queue.length)) next(true); else { eng.pause(); fails = 0; }
});
/** Once a second, while you look: whatever happened outside the page, the buttons say what the sound does. */
function beat() {
  if (document.hidden) return; paintPlay(); if (onTube()) paintTime(); else if (MS && eng.track && MS.playbackState !== (eng.playing ? 'playing' : 'paused')) position();
  const w = S.wait; if (w) { const p = sync.part(w.t); if (p !== w.p) { w.p = p; w.at = Date.now(); } else if (p < 1 && Date.now() - w.at > 20e3) { w.at = Date.now(); sync.cut(w.t); } } // Drive went silent halfway: give up on this one
}
setInterval(beat, 1000); setInterval(() => google.stay('drive').catch(() => {}), 60e3);

// ---- Lock screen, car display and headset buttons ---------------------------------------------
const MS = navigator.mediaSession;
async function mediaSession() {
  const t = eng.track; if (!MS || !t || !window.MediaMetadata) return; const by = S.locked ? 'Open Nitya to sign in to Drive' : t.artist || t.album || 'Nitya'; const src = new URL(await artOf(t), location.href).href; if (eng.track !== t) return;
  MS.metadata = new MediaMetadata({ title: (t.liked ? '♥ ' : '') + t.title, artist: by, album: t.album || 'Nitya', artwork: [{ src, sizes: '600x600', type: 'image/jpeg' }] });
}
function position() { if (!MS || onTube()) return; MS.playbackState = eng.playing ? 'playing' : eng.track ? 'paused' : 'none'; const d = eng.duration; if (d > 0) try { MS.setPositionState({ duration: d, playbackRate: P.speed, position: Math.min(eng.time, d) }); } catch { /* old browser */ } }
/** A car gives a web app five buttons: play, pause, next, previous and the timeline. A heart is not one of them. So, if you switch it
 *  on, Previous likes the song. On a song you already like, it goes back as usual. */
const carBack = () => { const t = eng.track; if (P.backLikes && t && !t.liked) return like(t); prev(); };
/** Play from the lock screen or the car. The first time on a weekday it starts the day's songs, if the first one is on this phone. */
const carPlay = () => { if (dayui.due() && rested()) { const f = dayui.first(); if (f && onPhone(f)) return dayui.line(true); } play(); };
const rested = () => Date.now() - S.heard > 3 * 36e5; // three hours without music. So midnight does not cut into a long evening
/** iPhones show either skip buttons or previous/next, never both, and may forget them until sound is running. So: no skip
 *  buttons there, and register again each time a song starts. */
const keys = () => { if (MS) for (const [a, f] of Object.entries({ play: carPlay, pause, stop: pause, nexttrack: () => next(false), previoustrack: carBack, seekto: d => eng.seek(d.seekTime), seekforward: IOS ? null : d => eng.seek(eng.time + (d.seekOffset || 10)), seekbackward: IOS ? null : d => eng.seek(eng.time - (d.seekOffset || 10)) })) try { MS.setActionHandler(a, f); } catch { /* not supported here */ } };
keys(); eng.addEventListener('state', () => { if (IOS && eng.playing) keys(); });

// ---- Painting -------------------------------------------------------------------------------
const HOLY = /devotional|bhakti|stotra|suprabhat|chalisa|ashtakam|govinda/i;
/** The sky follows the song, unless you chose one. Its colours also tint the glass. */
function paintSky() {
  const t = shown(), id = SKIES[P.sky] ? P.sky : skyFor(t, !!t && (t.yt || mix('best:devotional').of(t) || HOLY.test(`${t.path || ''} ${t.title}`))); if (S.sky === id) return; S.sky = id; const s = SKIES[id], r = document.documentElement.style; for (const [k, v] of Object.entries({ tint: s.glass, c0: s.c[0], c1: s.c[1], c2: s.c[2], c3: s.c[3], c6: s.c[6], va: s.voices[0], vb: s.voices[1], vc: s.voices[2] })) r.setProperty('--' + k, v); $('meta[name=theme-color]').content = s.c[6]; scene.tone(id);
}
function paint() {
  const t = shown(), box = $('#app'), by = t ? about(t) : '', a = $('#n-art'); $('#n-title').textContent = t?.title || 'Nothing playing'; $('#n-artist').textContent = by || (t ? '' : 'Pick a song and it shows up here.'); $('#m-title').textContent = t?.title || ''; $('#m-artist').textContent = by; $('#mini').hidden = !t; if (t) $('#m-art').src = thumbOf(t); const n = $('.ctl .names'); n.classList.remove('long'); n.classList.toggle('long', $('#n-title').scrollWidth > $('#n-title').clientWidth + 1);
  box.classList.toggle('busy', !!S.wait); box.classList.toggle('tubing', onTube()); $('#tube').hidden = !onTube(); S.cover = !!t?.hasArt && !t.yt; a.classList.toggle('made', !S.cover); a.hidden = !t; if (t && a.of !== t.id + S.cover) { a.of = t.id + S.cover; artOf(t).then(u => { if (a.of === t.id + S.cover) a.src = u; }); }
  $('#b-like').setAttribute('aria-pressed', !!t?.liked); $('#b-like').hidden = !t || !!t.yt; $('#np-more').disabled = !t; paintSky(); paintTime(); paintPlay(); paintTags();
}
/** "Missamma, 1955": who sings it when that is known, then the film. */
const about = t => t.yt ? `${t.artist}, on YouTube` : [t.artist, t.album && fold(t.album) !== fold(t.artist) ? t.album : '', t.year].filter(Boolean).slice(0, 2).join(', ');
/** Every play button shows the same truth: on(). The two pictures are both inside the button, and CSS shows one of them. */
function paintPlay() { const p = on(), t = shown(); for (const b of [$('#b-play'), $('#m-play')]) if (b.dataset.on !== String(p)) { b.dataset.on = p; b.setAttribute('aria-label', p ? 'Pause' : 'Play'); } const s = t && p ? `${t.title} · Nitya` : 'Nitya'; if (document.title !== s) document.title = s; }
const seek = $('#seek'); let dragging = false;
/** The clock, the seek line and the thread under the small player. */
function paintTime() {
  const w = S.wait, c = cur(); let { t, d } = when(); if (!w && c && !c.yt && eng.track?.id !== c.id) { t = 0; d = c.dur || 0; } if (dragging) t = seek.value / 1000 * d; const p = w ? 0 : d ? Math.min(1, t / d) : 0, got = w ? sync.part(w.t) : 0;
  $('#t-now').textContent = w ? got ? `From Drive, ${Math.round(got * 100)}%` : 'Getting it from Drive' : clock(t); $('#t-end').textContent = w ? w.t.dur ? clock(w.t.dur) : '' : d ? clock(d) : ''; if (!dragging) seek.value = p * 1000; seek.style.setProperty('--p', (dragging ? seek.value / 10 : p * 100) + '%'); seek.setAttribute('aria-valuetext', `${clock(t)} of ${clock(d)}`); $('#app').style.setProperty('--got', got); $('#m-line').style.setProperty('--at', w ? got : p);
}
function paintTags() { const a = []; if (P.speed !== 1) a.push(P.speed + '×'); if (S.sleep) a.push(S.sleep.song ? 'Stops after this song' : `Stops in ${Math.max(1, Math.ceil((S.sleep.at - Date.now()) / 60e3))} min`); $('#t-tags').textContent = a.join(', '); }
function renderModes() { const s = $('#b-shuffle'), r = $('#b-repeat'); s.setAttribute('aria-pressed', P.shuffle); s.setAttribute('aria-label', 'Shuffle: ' + (P.shuffle ? 'on' : 'off')); r.setAttribute('aria-pressed', P.repeat !== 'off'); r.setAttribute('aria-label', 'Repeat: ' + { off: 'off', all: 'queue', one: 'this song' }[P.repeat]); setIcon(r, P.repeat === 'one' ? 'repeat1' : 'repeat'); }
function renderHome() {
  homeUI.draw(); const id = S.day ? 'day' : src(), has = tracks.size > 0, l = S.day ? dayui.songs() : songsOf(id), sec = l.reduce((n, t) => n + (t.dur || 0), 0); $('#home').hidden = $('#sources').hidden = !has; if (!has) return; const list = lists.get(id), dir = id.startsWith('dir:') ? folderTitle(id.slice(4)) : mix(id)?.name || (/^\d{4}/.test(id) ? yearsName(id) : ''), ys = l.map(t => +t.year).filter(Boolean);
  $('#b-day').hidden = !S.day; $('#src-name').textContent = S.day ? DAYS[new Date().getDay()].en : list ? list.name : dir ? dir : id === 'best' ? `Your best ${l.length}` : plural(l.length, { old: 'old song', liked: 'liked song', all: 'song', here: 'saved song' }[id] || 'song');
  $('#src-note').textContent = S.day ? dayui.names(l) : !l.length ? 'Tap the heart on a song and it shows up here.' : [(list || dir) && plural(l.length, 'song'), id === 'best' && ys.length > 1 && `${Math.min(...ys)} to ${Math.max(...ys)}`, l.every(onPhone) ? span(sec) : l.some(onPhone) ? `${l.filter(onPhone).length} saved here` : 'from Google Drive'].filter(Boolean).join(', ');
  $('#b-start').disabled = !l.length; const x0 = $('#sources').scrollLeft; $('#sources').replaceChildren(...SOURCES().map(x => { if (x.id === 'day') return chip(x.name, S.day, () => { S.day = true; if (!on()) dayui.line(false); renderHome(); }); const n = songsOf(x.id).length; return n || x.id === 'liked' ? chip(x.name, x.id === id, () => { S.day = false; P.src = x.id; save(); if (!on() && n) cueSrc(); renderHome(); $('#sources [aria-pressed=true]')?.focus({ preventScroll: true }); }) : ''; })); $('#sources').scrollLeft = x0;
}
/** Nothing in the queue: say what to do about it. */
function emptyRing() {
  $('.none')?.remove(); if (S.queue.length) return; if (tracks.size) return void $('#shrine').append(h('div', { class: 'none' }, h('p', {}, 'Nothing is lined up. Press Play to start.')));
  const phone = matchMedia('(pointer:coarse)').matches; $('#shrine').append(h('div', { class: 'none' }, h('h2', {}, 'Put your songs in here'), h('p', {}, IN_TAB ? 'First tap Share, then Add to Home Screen, and open Nitya from its icon. Songs added here in Safari do not move over.' : 'Link the Drive folder you upload to, or add songs that are on this device.'), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => cloudUI.drive({ choose: true }) }, icon('cloud'), 'Link Google Drive'), h('button', { class: 'btn', onclick: pick }, icon('folder'), FOLDERS ? 'Add a folder or songs' : 'Add songs'), !phone && h('a', { class: 'btn', href: 'finder.html' }, icon('search'), 'Find songs on this computer'))));
}
/** What the 3D picture should show at this moment. dt: seconds since the last one. */
function view(dt) {
  const t = shown(), n = when(), snd = onTube() ? tube.state === 'playing' : eng.playing, r = e => e.getBoundingClientRect(), f = r($('#frame')), s = r($('#seekbox')), w = SPLIT.matches;
  return { ...orb.view(), music: feel.step(onTube() ? '' : eng.track?.id, n.t, snd, dt), row: feel.row, open: S.open, wide: w, bar: w ? r($('#np')).left : 1e5, win: f.width ? { x: f.left, y: f.top, w: f.width, h: f.height } : null, seek: s.width ? { x: s.left, y: s.top + s.height / 2, w: s.width } : null, cover: S.cover || onTube(), at: n.d ? Math.min(1, n.t / n.d) : 0, on: snd, song: { title: t?.title || 'Nitya', by: t?.yt ? t.artist : t?.album || t?.artist || '', year: t?.year || '' } };
}

// ---- Drag to reorder: mouse, touch and keyboard --------------------------------------------------
function sortable(ul, onMove) {
  ul.addEventListener('pointerdown', e => {
    const g = e.target.closest('.grip'); if (!g || e.button) return; e.preventDefault(); const row = g.closest('.row'), rows = [...ul.querySelectorAll('.row')], from = rows.indexOf(row), H = row.offsetHeight, box = $('#p-body'), y0 = e.clientY, s0 = box.scrollTop; let to = from, y = y0, live = true;
    row.classList.add('drag'); rows.forEach(r => r !== row && r.classList.add('move')); try { g.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const step = () => { if (!live) return; const b = box.getBoundingClientRect(); const Z = Math.min(56, b.height * .13), up = b.top + Z - y, down = y - b.bottom + Z; if (up > 0) box.scrollTop -= Math.min(9, 1 + up * .3); else if (down > 0) box.scrollTop += Math.min(9, 1 + down * .3); /* near an edge the list scrolls, faster the closer you get */ const dy = y - y0 + box.scrollTop - s0; row.style.transform = `translateY(${dy}px)`; to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / H))); rows.forEach((r, i) => { if (r !== row) r.style.transform = i > from && i <= to ? `translateY(${-H}px)` : i < from && i >= to ? `translateY(${H}px)` : ''; }); requestAnimationFrame(step); };
    const mv = e => { y = e.clientY; }, up = e => { live = false; g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); rows.forEach(r => { r.classList.remove('move', 'drag'); r.style.transform = ''; }); if (e.type === 'pointerup' && to !== from) onMove(from, to); };
    g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up); step();
  });
  ul.addEventListener('keydown', e => { const g = e.target.closest('.grip'), d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!g || !d) return; e.preventDefault(); e.stopPropagation(); const rows = [...ul.querySelectorAll('.row')], i = rows.indexOf(g.closest('.row')), j = i + d; if (j < 0 || j >= rows.length) return; onMove(i, j); requestAnimationFrame(() => $('#p-body').querySelectorAll('.grip')[j]?.focus()); toast(`Moved to position ${j + 1}`, 1200); });
}
const move = (a, i, j) => { a.splice(j, 0, a.splice(i, 1)[0]); return a; };

// ---- Now Playing, pages and sheets --------------------------------------------------------------
const TITLES = { library: 'Library', years: 'Years', queue: 'Queue', sound: 'Sound', lyrics: 'Lyrics', look: 'Look', settings: 'Settings', dupes: 'Duplicate songs' }, SHEETS = ['queue', 'sound', 'lyrics', 'look'];
/** What can be reached right now. Whatever lies underneath is switched off for the keyboard and VoiceOver. */
function layers() {
  const o = S.open && !SPLIT.matches, sheet = SHEETS.includes(S.panel), page = !!S.panel && !sheet, film = !$('#yt').hidden; $('#app').classList.toggle('npopen', o); $('#np').inert = film || (!o && !SPLIT.matches); $('#scroll').inert = o || film || page || (sheet && SIDE.matches); $('#foot').inert = o || film || (sheet && SIDE.matches); $('#b-like').inert = sheet && !SIDE.matches; $('#panel').inert = film || (o && !sheet); scene.hold('panel', page && !o && !SPLIT.matches); scene.touch(1200);
  document.querySelectorAll('.tab').forEach(b => { const p = b.dataset.panel; b.setAttribute('aria-expanded', String(p === 'home' ? !page : p === S.panel)); });
}
function openPlayer() { if (S.open || SPLIT.matches) return; S.open = true; layers(); $('#np-h').focus({ preventScroll: true }); if (S.held && onTube()) tube.resume(); S.held = false; }
function closePlayer() {
  if (!S.open) return; if (SHEETS.includes(S.panel)) closePanel(); S.open = false; layers(); $('#m-open').focus({ preventScroll: true }); if (onTube() && on() && !SPLIT.matches) { S.held = true; tube.held(); paintPlay(); toast('YouTube pauses while its picture is closed.', 2600); }
}
function openPanel(p, focus) {
  if (p === 'youtube') { closePlayer(); return ytUI.open(); } if (p === 'home') { closePanel(); return $('#scroll').scrollTo({ top: 0, behavior: calm.matches ? 'instant' : 'smooth' }); } const sheet = SHEETS.includes(p), same = S.panel === p;
  if (same && focus !== 'keep') { if (sheet) return closePanel(); const L = S.lib; if (p === 'library' && (L.list || L.film || L.mix || L.dir)) { L.list = L.film = L.mix = null; L.dir = ''; pages.clear(); refresh(); } return void $('#p-body').scrollTo({ top: 0, behavior: calm.matches ? 'instant' : 'smooth' }); } // the same tab again: back to its beginning
  if (sheet) { if (S.panel && !SHEETS.includes(S.panel)) S.under = { p: S.panel, y: $('#p-body').scrollTop, n: S.lib.shown }; openPlayer(); } else { S.under = null; if (S.open) closePlayer(); }
  S.panel = p; pages.clear(); const e = $('#panel'); e.className = 'panel ' + (sheet ? 'sheet' : 'page') + (p === 'library' || p === 'years' ? ' bare' : ''); e.hidden = false; $('#p-title').textContent = TITLES[p]; $('#p-body').scrollTop = 0; layers(); refresh(); if (focus !== 'keep') $('#p-title').focus({ preventScroll: true });
}
/** Close it. A page that was open under a sheet comes back where you left it. */
function closePanel() {
  if (!S.panel) return; const was = S.panel, u = S.under; S.panel = S.under = null; $('#panel').hidden = true; pages.clear(); if (u) { S.panel = u.p; S.lib.shown = u.n; const e = $('#panel'); e.className = 'panel page' + (u.p === 'library' || u.p === 'years' ? ' bare' : ''); e.hidden = false; $('#p-title').textContent = TITLES[u.p]; refresh(); $('#p-body').scrollTop = u.y; }
  layers(); document.querySelector(`.tab[data-panel=${was}]`)?.focus({ preventScroll: true });
}
function refresh() { renderHome(); const b = $('#p-body'), top = b.scrollTop; ({ library: pages.library, years: pages.years, queue: pQueue, sound: pSound, lyrics: pLyrics, look: pLook, settings: pSettings, dupes: b => cloudUI.pDupes(b) })[S.panel]?.(b); b.scrollTop = top; }
const openLib = x => { Object.assign(S.lib, { list: null, film: null, mix: null, up: 0 }, x); S.panel = S.panel === 'library' ? null : S.panel; openPanel('library', 'keep'); $('#p-title').focus({ preventScroll: true }); };
const openMix = id => openLib({ mix: id }), openFilm = name => openLib({ tab: 'films', film: name }), openFolder = path => openLib({ tab: 'folders', dir: path }), openSearch = q => openLib({ tab: 'songs', show: 'all', q });
const openYears = (ten, year = null) => { Object.assign(S.years, { ten, year }); S.panel = S.panel === 'years' ? null : S.panel; openPanel('years'); };
const back = (label, f) => h('button', { class: 'btn', onclick: f }, icon('back'), label);
function keepList(x, ids) { if (typeof x === 'string') { x = { id: 'l' + Date.now(), name: x, ids }; lists.set(x.id, x); } store.put('lists', x.id, x); refresh(); return x; }
function dropList(x) { lists.delete(x.id); store.del('lists', x.id); refresh(); }
/** What a set of songs says about itself: "24 songs, 6 saved". */
const note = l => { const k = l.filter(onPhone).length; return k === l.length ? plural(l.length, 'song') : k ? `${plural(l.length, 'song')}, ${k} saved` : `${plural(l.length, 'song')} in Drive`; };

function pQueue(b) { // what plays now, then what comes next. Songs already played stay out of the way until you ask for them
  const n = S.queue.length, from = S.before ? 0 : Math.max(0, S.pos), upTo = Math.min(n, Math.max(from, S.pos) + 200), go = Math.max(0, S.pos), item = i => { const t = get(S.queue[i].id); return pages.row(t, { on: i === S.pos, sub: about(t), onplay: () => i === S.pos ? toggle() : playAt(i), right: [ib('close', `Remove ${t.title} from the queue`, () => dequeue(i)), ib('grip', `Move ${t.title}. Use up and down arrows`, null, { class: 'grip' })] }); };
  if (!n) { $('#p-fix').replaceChildren(); return b.replaceChildren(h('div', { class: 'blank' }, h('h3', {}, 'Nothing lined up'), h('p', { class: 'note' }, 'Pick a song, a film or a folder and it fills up from there.'), h('button', { class: 'btn main', onclick: () => openPanel('library') }, 'Open the library'))); }
  $('#p-fix').replaceChildren(h('div', { class: 'tally' }, h('span', {}, `Song ${go + 1} of ${n.toLocaleString()}`), h('button', { class: 'btn', onclick: () => ask('Save as playlist', 'Name', 'Morning drive', 'Save playlist', v => { keepList(v, S.queue.map(q => q.id).filter(i => tracks.has(i))); toast('Playlist saved'); }) }, 'Save'), h('button', { class: 'btn', onclick: () => { const c = S.queue[S.pos]; S.queue = c ? [c] : []; S.pos = c ? 0 : -1; S.orig = null; orb.draw(); refresh(); saveSession(); } }, 'Clear the rest')));
  const ul = h('ul', { class: 'rows' }, Array.from({ length: upTo - from }, (_, k) => item(from + k))); sortable(ul, (i, j) => { const c = S.queue[S.pos]; move(S.queue, from + i, from + j); S.pos = S.queue.indexOf(c); soonFor = null; orb.draw(); refresh(); saveSession(); ahead(); });
  b.replaceChildren(...[go > 0 && h('button', { class: 'chip', style: 'margin:4px 0', onclick: () => { S.before = !S.before; refresh(); } }, S.before ? 'Hide earlier songs' : `Show ${plural(go, 'earlier song')}`), ul].filter(Boolean));
}
/** Where the music plays: the sky, and whether it moves. */
const skies = () => [h('div', { class: 'looks' }, h('button', { 'aria-pressed': String(!SKIES[P.sky]), style: `background:conic-gradient(from 210deg,${['dusk', 'clouds', 'wave', 'garden', 'dusk'].map(k => SKIES[k].c[2]).join(',')})`, onclick: () => { P.sky = 'auto'; save(); S.sky = ''; paintSky(); refresh(); } }, 'Follow the song'), Object.entries(SKIES).map(([k, s]) => h('button', { 'aria-pressed': String(P.sky === k), style: `background:linear-gradient(${s.c.slice(0, 4).join(',')},${s.c[6]})`, onclick: () => { P.sky = k; save(); S.sky = ''; paintSky(); refresh(); } }, s.name))),
  h('p', { class: 'note', style: 'margin-top:12px' }, 'Follow the song: dusk for the 1990s, clouds and sea for older ones, deep blue for newer ones, and a garden for devotional songs.'), sw('3D and motion', 'The cassette, the ring of songs and the waves of light. Drums, voice and strings each have a colour. Turn it off to save battery.', P.motion, v => { P.motion = v; save(); v ? scene.start().then(listen) : scene.stop(); }, 'motion')];
function pLook(b) { $('#p-fix').replaceChildren(); b.replaceChildren(...skies()); }
function slider(name, note, min, max, step, val, fmt, f, id) { const o = h('output', {}, fmt(val)), r = h('input', { type: 'range', min, max, step, value: val, id, 'aria-label': name, oninput: e => { fill(r); o.textContent = fmt(+r.value); f(+r.value); } }); fill(r); return h('div', { class: 'set' }, h('b', {}, name, note && h('small', {}, note)), o, r); }
function pSound(b) {
  $('#p-fix').replaceChildren(); const on = P.studio, all = { ...PRESETS, ...P.custom }, cv = h('canvas', { class: 'curve', 'aria-hidden': 'true' }), outs = [], ins = [], INK = '255,255,255';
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
    h('h3', {}, 'Playback'), sw('Resume after calls', 'Picks up where it stopped when a call or another app lets go of the audio. Stays quiet if your car or headphones disconnected.', P.autoResume, v => { P.autoResume = v; eng.apply({ autoResume: v }); save(); }, 'ar'), sw('Lock-screen mode', IOS ? 'Recommended on iPhone. Turns the equalizer off so songs survive the lock screen.' : 'Plays without the equalizer. Turn on only if music stops when your screen locks.', !on, v => studio(!v), 'plain'));
  requestAnimationFrame(curve);
}
let lyrOn = -1;
function pLyrics(b) {
  const t = eng.track; lyrOn = -1; if (!t) return b.replaceChildren(h('div', { class: 'blank' }, h('h3', {}, 'No song yet'), h('p', { class: 'note' }, 'Play a song to see its words here.')));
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
  $('#p-fix').replaceChildren(); b.replaceChildren(...cloudUI.settings(), ...dayui.settings(),
    h('h3', {}, 'In the car'), h('p', { class: 'note' }, 'CarPlay gives a web app five buttons: play, pause, next, previous and the timeline. Apple keeps the heart for apps from its store.'), sw('Previous likes the song', 'In the car and on the lock screen, the first press of Previous puts a heart on the song. On a song you already like, it goes back.', P.backLikes, v => { P.backLikes = v; save(); }, 'backlikes'),
    h('h3', {}, 'Storage'), bar, room,
    big.length ? h('div', { class: 'btns' }, h('button', { class: 'btn main', id: 'b-small', disabled: !!squeezing, onclick: () => confirmIt(`Make ${plural(big.length, 'song')} smaller?`, `Saves about ${size(saves)}. The copies in this app become 128 kbps MP3, or 80 kbps for one-channel recordings, which most very old songs are. Your original files are not touched. Keep the app open while it works.`, 'Make them smaller', () => squeeze(big)) }, `Free up about ${size(saves)}`)) : all.length ? h('p', { class: 'note' }, 'Every song is already a sensible size.') : '',
    h('h3', {}, 'Songs on a computer'), h('p', { class: 'note' }, 'The song finder checks a folder or a whole drive, keeps the best copy of each song and packs them for your phone. On the computer, open:'), h('p', {}, h('a', { href: web.href, style: 'overflow-wrap:anywhere;font-weight:600' }, web.host + web.pathname)),
    h('h3', {}, 'Old songs'), h('p', { class: 'note' }, `Released before ${P.before}, or sung by the voices of that time. You can also mark a song by hand from its three dots.`), h('div', { class: 'chips' }, [1980, 1990, 2000].map(y => chip('Before ' + y, P.before === y, () => { P.before = y; save(); refresh(); }))),
    h('h3', {}, 'Look'), ...skies(),
    h('h3', {}, 'This app'), h('p', { class: 'note', id: 'ver' }, `Version ${VERSION}. New versions arrive by themselves. You never have to delete Nitya or add it again.`), h('div', { class: 'btns' }, h('button', { class: 'btn', id: 'b-check', onclick: async e => { const x = e.currentTarget; x.disabled = true; const got = await update.check(true); x.disabled = false; got ? update.ready ? update.apply() : toast('A new version is coming in. Nitya restarts when it is here.', 5000) : toast(`Version ${VERSION} is the newest.`); } }, 'Check for an update'), !IOS && h('button', { class: 'btn', onclick: shortcuts }, 'Keyboard shortcuts'), installEvt && h('button', { class: 'btn main', onclick: async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; refresh(); } }, 'Install the app')));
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
    opt('Edit title and artist', () => details(t)), t.drive ? t.here === 2 ? opt('Remove the saved copy', () => { if (eng.track === t) return toast('That song is playing. Try again after it.'); sync.forget(t).then(refresh); toast('It stays in Drive.', 1800); }) : opt('Save on this device', () => cloudUI.saveSheet([t], `“${t.title}”`)) : opt('Remove from this device', () => confirmIt(`Remove “${t.title}”?`, 'Its file is deleted from this app. The original on your phone or computer is not touched.', 'Remove song', async () => { const at = S.queue.findIndex(q => q.id === t.id); if (at >= 0) dequeue(at); S.queue = S.queue.filter((q, i) => q.id !== t.id || (i < S.pos && S.pos--, false)); tracks.delete(t.id); for (const x of lists.values()) if (x.ids.includes(t.id)) { x.ids = x.ids.filter(i => i !== t.id); store.put('lists', x.id, x); } for (const s of ['tracks', 'blobs', 'art']) store.del(s, t.id); orb.draw(); refresh(); }), { class: 'danger' })));
}
function details(t) { const f = (l, k, x) => h('label', {}, l, h('input', { class: 'field', name: k, id: 'd-' + k, value: t[k] || '', ...x })); sheet('Song details', h('form', { onsubmit: e => { e.preventDefault(); const d = new FormData(e.target); t.edited = true; for (const k of ['title', 'artist', 'album', 'year']) t[k] = d.get(k).trim() || (k === 'title' ? t.title : ''); saveTrack(t); dlg.close(); orb.redo(t); orb.draw(); paint(); mediaSession(); refresh(); } }, f('Title', 'title'), f('Artist', 'artist'), f('Album', 'album'), f('Year', 'year', { inputMode: 'numeric', maxLength: 4 }), h('p', { class: 'note' }, [t.path || t.file, size(t.size), t.genre, plural(t.plays, 'play')].filter(Boolean).join(', ')), h('div', { class: 'btns' }, h('button', { class: 'btn main', type: 'submit' }, 'Save details')))); }
const KEYS = [['Space', 'Play or pause'], ['← →', 'Back or forward 5 seconds'], ['Shift ← →', 'Previous or next song'], ['↑ ↓', 'Volume'], ['0 to 9', 'Jump to that tenth of the song'], ['[ ]', 'Slower or faster'], ['S', 'Shuffle'], ['R', 'Repeat'], ['F', 'Like'], ['M', 'Mute'], ['O', 'Play old songs'], ['N', 'Open or close the player'], ['L Y', 'Library, years'], ['Q E W', 'Queue, sound, lyrics'], ['/', 'Search'], ['Esc', 'Close']];
function shortcuts() { sheet('Keyboard shortcuts', h('div', { class: 'kb' }, KEYS.flatMap(([k, d]) => [h('kbd', {}, k), h('span', {}, d)]))); }

// ---- The other screens -------------------------------------------------------------------------
// Each one gets this same bundle, so a screen never reaches into another one's insides.
const scene = new Scene({ back: $('#back'), scroll: $('#scroll'), flow: $('#flowin'), hero: $('#stage'), app: $('#app'), calm: () => calm.matches || !P.motion, view, art: t => artOf(t), changed: () => { orb.redo(); orb.pose(); } }); scene.foot = $('#foot');
/** Songs left the library: take them out of the queue too. */
function prune() { const c = S.queue[S.pos], gone = c && !get(c.id); S.queue = S.queue.filter(q => get(q.id)); if (S.orig) S.orig = S.orig.filter(q => get(q.id)); S.pos = Math.min(Math.max(0, S.queue.indexOf(c)), S.queue.length - 1); if (gone) { eng.pause(); eng.deck.track = null; } if (!S.queue.length && tracks.size) cueSrc(); else { orb.draw(); emptyRing(); } paint(); saveSession(); }
/** One copy of a song replaces another wherever it was lined up. */
function swap(from, to) { for (const q of [...S.queue, ...(S.orig || [])]) if (q.id === from && to) q.id = to; }
const app = { eng, yt, sync, scene, tracks, vids, lists, P, S, PREVIEW, IN_TAB, calm, split: SPLIT, save, refresh, prune, swap, cueSrc, playSrc, playList, playAt, lineUp, next, prev, play, pause, toggle, on, get, shown, about, note, rank, once, old, artOf, thumbOf, thumbNow, shuffled, src, songsOf, openPlayer, closePlayer, openPanel, closePanel, layers, openFolder, openSearch, openFilm, openMix, openYears, sheet, ask, confirmIt, menu, dlg, renderModes, keepList, dropList, sortable, move, addMusic: pick, leave: () => Promise.all([saveSession(), store.put('kv', 'prefs', P)]).catch(() => {}) };
const pages = app.pages = libView(app), orb0 = orbitUI(app), orb = { ...orb0, draw: () => { orb0.draw(); emptyRing(); } }, homeUI = app.shelves = home(app), dayui = app.day = dayUI(app), cloudUI = app.cloud = cloud(app), ytUI = app.ytView = ytView(app);
$('#tube').append(h('div', { class: 'screen' }), h('p', { role: 'status' }));

// ---- Updates -----------------------------------------------------------------------------------
const update = new Update({ quiet: () => !on() && !dlg.open && $('#yt').hidden && !document.activeElement?.matches('input,textarea') && !sync.run, save: app.leave });
update.addEventListener('ready', () => { $('#fresh').hidden = false; }); $('#b-fresh').onclick = () => update.apply();

// ---- Wiring ------------------------------------------------------------------------------------
const choose = () => $('#files').click();
function addMenu() {
  const o = (ic, name, note, f) => h('button', { onclick: () => { dlg.close(); f(); } }, h('span', { class: 'two' }, icon(ic), h('span', {}, h('b', {}, name), h('small', {}, note))));
  sheet('Add music', h('div', { class: 'opts' }, o('cloud', P.drive ? 'Check Google Drive' : 'Google Drive', P.drive ? 'Bring in songs you uploaded since last time.' : 'All your folders. Play from Drive, or save them here.', () => cloudUI.drive({ choose: !P.drive })), FOLDERS && o('folder', 'A folder on this device', 'Every song in it, with its folders.', () => $('#folder').click()), o('note', 'Song files', 'Pick songs, or a pack from the song finder.', choose), !IOS && o('search', 'Find songs on this computer', 'Checks a drive and keeps the best copy of each.', () => { location.href = 'finder.html'; })));
}
function pick() { if (!IN_TAB) return addMenu(); sheet('Add Nitya to your Home Screen first', h('p', { class: 'note' }, 'An iPhone keeps songs added in Safari apart from the app on your Home Screen, and may delete them after a week without a visit. Tap Share, then Add to Home Screen, open Nitya from its icon and add your songs there.'), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => dlg.close() }, 'OK'), h('button', { class: 'btn', onclick: () => { dlg.close(); addMenu(); } }, 'Add here anyway'))); }
$('#folder').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
$('#files').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
$('#b-add').onclick = pick; $('#b-start').onclick = e => { if (e.detail) e.currentTarget.blur(); if (!S.day) return playSrc(); S.queue[S.pos]?.first ? on() ? openPlayer() : play() : dayui.line(true); }; // blur, or the space bar would press it again
$('#b-day').onclick = () => dayui.edit(new Date().getDay()); $('#m-open').onclick = openPlayer; $('#np-close').onclick = closePlayer; $('#np-more').onclick = () => { const t = shown(); if (t) t.yt ? dayui.edit(new Date().getDay()) : menu(t); };
$('#b-play').onclick = $('#m-play').onclick = toggle; $('#b-next').onclick = $('#m-next').onclick = () => next(false); $('#b-prev').onclick = prev; $('#b-shuffle').onclick = () => setShuffle(!P.shuffle); $('#b-repeat').onclick = cycleRepeat; $('#b-like').onclick = () => like(); $('#p-close').onclick = closePanel;
document.querySelectorAll('.tab').forEach(b => { b.onclick = () => openPanel(b.dataset.panel); });
seek.addEventListener('input', () => { dragging = true; paintTime(); }); seek.addEventListener('change', () => { dragging = false; seekTo(seek.value / 1000 * when().d); saveSession(); });
// Pull the player down to close it, as in every music app. Not from a slider or a list, which need the same movement.
let pull = null; $('#np').addEventListener('touchstart', e => { pull = e.touches.length === 1 && !e.target.closest('input,.tube') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true }); $('#np').addEventListener('touchend', e => { if (!pull) return; const t = e.changedTouches[0], dy = t.clientY - pull.y, dx = t.clientX - pull.x; pull = null; if (dy > 90 && dy > Math.abs(dx) * 1.6) closePlayer(); else if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.8 && e.target.closest('.art')) dx < 0 ? next(false) : prev(); }, { passive: true });
const vol = $('#volume'), setVol = (v, m = false) => { P.volume = Math.max(0, Math.min(1, v)); P.muted = m; eng.apply({ volume: m ? 0 : P.volume }); vol.value = m ? 0 : P.volume * 100; fill(vol); setIcon($('#b-mute'), m || !P.volume ? 'mute' : 'vol'); $('#b-mute').setAttribute('aria-label', m ? 'Unmute' : 'Mute'); save(); };
vol.addEventListener('input', () => setVol(vol.value / 100)); $('#b-mute').onclick = () => setVol(P.volume || .5, !P.muted);
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || dlg.open) return; const el = e.target, typing = el.matches?.('input:not([type=range]):not([type=checkbox]),textarea,select'); if (e.key === 'Escape') { if (!$('#yt').hidden) ytUI.close(); else if (SHEETS.includes(S.panel)) closePanel(); else if (S.open) closePlayer(); else closePanel(); return; } if (typing || !$('#yt').hidden) return;
  const k = e.key, range = el.matches?.('input[type=range]'); if (k === ' ' && el.matches?.('button,input,summary,a')) return; if (range && k.startsWith('Arrow')) return;
  const f = { ' ': toggle, ArrowLeft: () => e.shiftKey ? prev() : seekTo(when().t - 5), ArrowRight: () => e.shiftKey ? next(false) : seekTo(when().t + 5), ArrowUp: () => setVol(P.volume + .05), ArrowDown: () => setVol(P.volume - .05), s: () => setShuffle(!P.shuffle), r: cycleRepeat, f: () => like(), m: () => setVol(P.volume || .5, !P.muted), o: () => playSrc('old'), l: () => openPanel('library'), y: () => openPanel('years'), n: () => S.open ? closePlayer() : openPlayer(), q: () => openPanel('queue'), e: () => openPanel('sound'), w: () => openPanel('lyrics'), '/': () => { openLib({ tab: 'songs' }); $('#lib-q')?.focus(); }, '?': shortcuts,
    '[': () => bump(-.05), ']': () => bump(.05) }[k.length === 1 ? k.toLowerCase() : k] || (/^\d$/.test(k) ? () => seekTo(when().d * k / 10) : null); if (f) { e.preventDefault(); f(); }
});
const bump = d => { P.speed = +Math.max(.5, Math.min(2, P.speed + d)).toFixed(2); eng.apply({ speed: P.speed }); save(); paintTags(); toast(`Speed ${P.speed}×`, 1000); if (S.panel === 'sound') refresh(); };
let depth = 0; const hasFiles = e => e.dataTransfer?.types?.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; $('#drop').hidden = false; } }); addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } }); addEventListener('dragover', e => hasFiles(e) && e.preventDefault());
addEventListener('drop', async e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; $('#drop').hidden = true; const out = [], roots = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), flat = [...e.dataTransfer.files]; const walk = async n => { if (n.isFile) { const f = await new Promise((a, b) => n.file(a, b)); f.path = n.fullPath.slice(1); out.push(f); } else { const r = n.createReader(); for (let l; (l = await new Promise((a, b) => r.readEntries(a, b))).length;) for (const c of l) await walk(c); } }; try { for (const r of roots) await walk(r); } catch { /* use the flat list */ } addFiles(out.length ? out : flat); });
let installEvt = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S.panel === 'settings') refresh(); });
addEventListener('pagehide', saveSession); setInterval(() => { if (S.sleep) paintTags(); }, 20000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (eng.track || onTube()) saveSession(); return; } beat(); google.stay('drive').then(() => ahead()).catch(() => {}); listen(); if (onTube() && tube.want && (S.open || SPLIT.matches) && P.autoResume) setTimeout(() => tube.resume(), 600);
  if (S.booted && dayui.due() && rested() && !on() && !dlg.open) dayui.line(false); else renderHome(); // a new weekday began while the app was asleep
});
// How much room the bottom bar and the player's buttons take. The pages and sheets keep clear of both.
const fit = () => { const a = $('#app'), r = document.documentElement.style; r.setProperty('--footh', a.clientHeight - $('#foot').offsetTop + 'px'); r.setProperty('--ctl', $('#np').clientHeight - $('#ctl').offsetTop + 'px'); };
for (const e of ['#foot', '#ctl']) new ResizeObserver(fit).observe($(e)); addEventListener('resize', fit); SPLIT.addEventListener('change', () => { if (SPLIT.matches) S.open = false; if (SHEETS.includes(S.panel) && !SPLIT.matches) S.open = true; layers(); fit(); orb.draw(); }); calm.addEventListener('change', () => calm.matches ? scene.stop() : scene.start());

// ---- Start ---------------------------------------------------------------------------------------
async function boot() {
  const signed = google.returned(); // first of all, so the answer from Google leaves the address bar. It can be a promise: with a secret, the pass itself still has to be fetched
  await store.open(); const was = await store.get('kv', 'prefs').catch(() => null); // settings from version 1 keep only what still exists
  if (was) for (const k of Object.keys(P)) if (k in was && k !== 'ver' && (was.ver >= 2 || k !== 'shuffle') && (was.ver >= 4 || !['src', 'sort'].includes(k))) P[k] = was[k]; eng.loopOne = P.repeat === 'one';
  for (const t of await store.all('tracks').catch(() => [])) if (!/^s-/.test(t.id)) tracks.set(t.id, t); for (const x of await store.all('lists').catch(() => [])) lists.set(x.id, x); if (!signed && await cloudUI.renew()) await new Promise(r => setTimeout(r, 5000)); /* off to Google and back, about a second. Still here after five? Then open as usual */ if (P.names < 2) { await sync.rename().catch(() => {}); P.names = 2; save(); } await yt.restore().catch(() => {}); await sync.restore();
  if (was && was.ver < 4 && !songsOf(P.src).length) P.src = was.src || 'old'; await Promise.race([Promise.all(['800 40px Anek', '500 40px Anek'].map(f => document.fonts?.load(f))), new Promise(r => setTimeout(r, 900))]).catch(() => {}); // the labels are drawn with this font
  const probe = new Audio(); probe.volume = .5; if (probe.volume !== .5) $('#volbox').style.display = 'none'; // iPhones only allow the hardware volume keys
  eng.apply({ volume: P.muted ? 0 : P.volume, speed: P.speed, eq: P.eq, eqOn: P.eqOn, leveler: P.leveler, even: P.even, crossfade: P.crossfade, autoResume: P.autoResume }); setVol(P.volume, P.muted); renderModes(); if (P.studio) try { await eng.setStudio(true); } catch { P.studio = false; }
  const s = await store.get('kv', 'session').catch(() => null); S.heard = s?.at || 0; if (s?.ids?.some(i => /^yt:/.test(i))) for (let d = 0; d < 7; d++) dayui.songs(d); const ids = (s?.ids || []).filter(get), going = () => ids.length > 0;
  if (dayui.due() && rested()) dayui.line(false);
  else if (going()) {
    S.queue = ids.map(entry); S.pos = Math.max(0, ids.indexOf(s.ids[s.pos])); if (dayui.on() && P.dayDone === dayui.today()) { const l = dayui.songs(); l.forEach((t, i) => { if (S.queue[i]?.id === t.id) S.queue[i].first = true; }); S.day = !!S.queue[S.pos]?.first; }
    if (s.orig && P.shuffle) { const pool = [...S.queue]; S.orig = s.orig.map(id => { const i = pool.findIndex(q => q.id === id); return i < 0 ? null : pool.splice(i, 1)[0]; }).filter(Boolean); } orb.draw(); const c = cur(); if (!c.yt && sync.can(c)) eng.load(c, { play: false, at: s.time > 2 ? s.time : 0 });
  } else cueSrc();
  paint(); renderHome(); layers(); emptyRing(); if (new URLSearchParams(location.search).get('go') === 'old') playSrc('old');
  if (!IOS) measure([...tracks.values()]); fit(); setTimeout(() => scene.start(), 60); /* the music first, the 3D after */ update.start(); S.booted = true; cloudUI.back(await signed); setTimeout(warmUp, 600); setTimeout(() => ytUI.fresh(), 8000); setTimeout(() => dayui.ready(), 12000);
}
boot();
// The font ships with the app. If a host refuses it, fall back to Google's copy.
document.fonts?.load('16px Anek').then(f => { if (!f.length) throw 0; }).catch(() => document.head.append(h('link', { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Anek+Telugu:wdth,wght@75..125,300..800&display=swap' })));
if (/^(localhost|127\.)/.test(location.hostname)) window.nitya = { eng, S, P, tracks, lists, yt, tube, addFiles, old, sync, scene, app, orb, on, google, update, feel }; // for tests only
