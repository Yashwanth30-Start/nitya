// sync.js: keeps the library in step with Google Drive and saves folders on the phone.
// A Drive song has two states. LINKED: the app knows its name and where it is. SAVED: the file itself is on this phone.
// A linked song you play is fetched first and kept for a while. A saved song needs no signal and no sign-in.
import * as store from './store.js';
import * as drive from './drive.js';
import { can, left, SignInNeeded } from './google.js';
import { parsePath, folderName, isShelf, fold } from './names.js';
import { film } from './films.js';
import { classic } from './classics.js';
import { readTags } from './tags.js';
import { lengthOf } from './library.js';
import { shrink, worth } from './shrink.js';
import { digest } from './covers.js';

export const onPhone = t => !t.drive || t.here > 0; // here: 0 linked, 1 kept for a while, 2 saved on purpose
export const bytes = t => t.drive ? (t.here ? t.kept || 0 : 0) : t.size || 0;
const big = t => /\.(flac|wav|aiff?)$/i.test(t.file || ''), KEEP = 150; // songs played from Drive that stay until newer ones push them out
/** About how much a song takes when saved small. The length is not known yet, so this goes by the kind of file. */
export const small = t => big(t) ? t.size * .16 : t.size > 7e6 ? t.size * .45 : t.size > 4.5e6 ? t.size * .65 : t.size;

export class Sync extends EventTarget {
  constructor(tracks) { super(); this.tracks = tracks; this.job = null; this.run = null; this.wait = new Map(); this.squeeze = Promise.resolve(); }
  #say(t, d) { this.dispatchEvent(new CustomEvent(t, { detail: d })); }
  get ready() { return navigator.onLine !== false && can('drive'); }
  /** Can this song start right now? */
  can(t) { return onPhone(t) || this.ready; }
  /** Minutes until Google's pass runs out. Endless once the app can renew it by itself. */
  get minutes() { return left('drive') / 60e3; }
  /** How much of a song has arrived, 0 to 1. */
  part(t) { return this.wait.get(t.id)?.part || 0; }
  /** Stop fetching songs that are no longer coming up. Songs being saved on purpose go on. */
  only(ids) { for (const [id, w] of this.wait) if (!w.save && !ids.has(id)) w.ctrl.abort(); }

  /** Give up on a song that stopped arriving. The one who asked for it gets an error and moves on. */
  cut(t) { this.wait.get(t.id)?.ctrl.abort(new Error('Drive stopped answering.')); }

  /** Match the library to the folder in Drive. Likes, play counts and playlists stay with their songs. */
  async merge(files, root) {
    const byDrive = new Map([...this.tracks.values()].filter(t => t.drive).map(t => [t.drive.id, t])), seen = new Set(), put = [], twin = new Map([...this.tracks.values()].filter(t => !t.drive).map(t => [t.file + '|' + t.size, t])); let fresh = 0, n = 0; const base = root.split('/').slice(0, -1).join('/');
    for (const f of files) {
      if (root && !f.path.startsWith(root + '/')) continue; const path = base ? f.path.slice(base.length + 1) : f.path, id = 'd-' + f.id, was = byDrive.get(f.id) || twin.get(f.name + '|' + f.size); n++;
      if (was) { seen.add(was.id); if (!was.drive) { was.drive = { id: f.id, md5: f.md5 }; was.here = 2; was.kept = was.size; } if (was.path !== path || was.drive.md5 !== f.md5) { was.path = path; was.drive = { id: f.id, md5: f.md5 }; } put.push([was.id, was]); continue; }
      const p = parsePath(path), t = { id, title: p.title, artist: p.singer, album: p.film, year: p.year, genre: '', dur: 0, liked: false, plays: 0, last: 0, added: f.at || Date.now(), lyrics: '', synced: null, file: f.name, path, size: f.size, drive: { id: f.id, md5: f.md5 }, here: 0 };
      this.#place(t); this.tracks.set(id, t); seen.add(id); put.push([id, t]); fresh++;
    }
    const out = [], gone = [...this.tracks.values()].filter(t => t.drive && !seen.has(t.id)); // removed from Drive: a saved copy stays yours
    for (const t of gone) if (t.here === 2) { t.size = t.kept || t.size; delete t.drive; put.push([t.id, t]); } else { this.tracks.delete(t.id); out.push(t); }
    await store.delMany('tracks', out.map(t => t.id)); await store.delMany('blobs', out.filter(t => t.here).map(t => t.id)); await store.delMany('art', out.filter(t => t.hasArt).map(t => t.id));
    await store.putMany('tracks', put); return { total: n, fresh, gone: gone.filter(t => !t.drive || t.here !== 2).length };
  }

  /** Bring one song onto the phone. keep: 1 for a while, 2 for good. Two callers asking at once share one download. */
  async fetch(t, keep = 1, slim = false) {
    if (onPhone(t)) { if (keep === 2 && t.here === 1) { t.here = 2; store.put('tracks', t.id, t); } return; }
    const on = this.wait.get(t.id); if (on) { on.save ||= keep === 2; await on.go; return this.fetch(t, keep, slim); }
    const ctrl = new AbortController(), w = { ctrl, part: 0, save: keep === 2 }; if (keep === 2) this.stopper?.signal.addEventListener('abort', () => ctrl.abort(), { once: true });
    w.go = (async () => {
      let blob = await drive.download(t.drive.id, ctrl.signal, n => { w.part = Math.min(1, n / (t.size || n)); const now = Date.now(); if (now - (w.said || 0) > 150) { w.said = now; this.#say('part', t); } }); const g = await readTags(blob, t.file).catch(() => ({}));
      if (g.art && !t.hasArt) try { const a = await digest(g.art); await store.put('art', t.id, a.cover); Object.assign(t, { thumb: a.thumb, hasArt: true }); } catch { /* unreadable cover */ }
      this.#tag(t, g);
      if (!blob.type.startsWith('audio/')) blob = new Blob([blob], { type: /\.flac$/i.test(t.file) ? 'audio/flac' : /\.m4[ab]$/i.test(t.file) ? 'audio/mp4' : 'audio/mpeg' });
      t.dur = await lengthOf(blob) || t.dur; if (slim && worth(blob.size, t.dur) && t.dur < 1500) await (this.squeeze = this.squeeze.then(async () => { try { const s = await shrink(blob); if (s.blob.size < blob.size) { blob = s.blob; t.small = true; } } catch { /* cannot be read here: keep it as it is */ } })); // one at a time: a decoded song needs about 100 MB of memory
      await this.#store(t, blob); t.kept = blob.size; t.here = keep; t.got = Date.now(); await store.put('tracks', t.id, t);
    })();
    this.wait.set(t.id, w); try { await w.go; } finally { this.wait.delete(t.id); } if (keep === 1) this.#tidy(); this.#say('song', t);
  }
  /** Write a song down. When the phone is full, songs that were only kept for a while make room first. */
  async #store(t, blob) {
    try { return await store.put('blobs', t.id, blob); } catch { /* full */ }
    for (const o of [...this.tracks.values()].filter(o => o.here === 1 && o !== t).sort((a, b) => (a.got || 0) - (b.got || 0)).slice(0, 25)) await this.forget(o);
    try { await store.put('blobs', t.id, blob); } catch { throw new Error('This device is out of space.'); }
  }
  /** Better names. The rules in names.js improve over time, so names that came from the file's path are read again. A name you
   *  typed yourself, or one that came from inside the file, cannot be found in the path, and stays. */
  async rename() {
    const put = [], had = (v, path) => !v || v.split(/[\s\-,.()]+/).every(w => path.includes(fold(w)));
    for (const t of this.tracks.values()) { if (!t.path || t.edited) continue; const p = parsePath(t.path), f = fold(t.path), was = [t.title, t.album, t.year, t.artist].join('|');
      if (had(t.title, f)) t.title = p.title; if (had(t.album, f)) { if (p.film || !t.album || !t.here) { t.album = p.film; t.year = p.year || t.year; } } if (had(t.artist, f)) t.artist = p.singer || t.artist; this.#place(t);
      if ([t.title, t.album, t.year, t.artist].join('|') !== was) put.push([t.id, t]); }
    if (put.length) await store.putMany('tracks', put); return put.length;
  }
  /** Songs whose folder says nothing ("Track 04.mp3" in "SONGS") often carry their film inside the file. Read only the first
   *  12 KB of each, so 400 songs cost about 5 MB and not 2 GB. */
  async names() {
    if (this.naming || !this.ready) return; const l = [...this.tracks.values()].filter(t => t.drive && !t.here && !t.peeked && (!t.album || /^track \d+$/i.test(t.title))); if (!l.length) return; this.naming = true; let at = 0, stop = false; const put = [];
    await Promise.all([1, 2, 3].map(async () => { while (at < l.length && !stop) { const t = l[at++]; try {
      const g = await readTags(await drive.peek(t.drive.id), t.file); this.#tag(t, g); t.peeked = 1; put.push([t.id, t]); } catch (e) { if (e instanceof SignInNeeded || /connection/i.test(e.message)) stop = true; else t.peeked = 1; } } }));
    if (put.length) await store.putMany('tracks', put); this.naming = false; if (put.length) this.#say('named', put.length);
  }
  /** A famous song with no film gets its film and year. */
  #place(t) { const c = !t.album && classic(t); if (c) { t.album = c.film; t.year ||= c.year; } }
  /** Fill the gaps from what the file says about itself. Sites that stamp their address over the film are ignored. */
  #tag(t, g) {
    if (/^(track|audio|song|unknown)?\s*\d*$/i.test(t.title) && g.titled && g.title.length > 2) t.title = parsePath(g.title.replace(/\//g, '-') + '.mp3').title;
    if (!t.album && g.album) { const a = folderName(g.album); if (!a.maker && !isShelf(a.name) && !/unknown|^album|\.\w+$/i.test(a.name)) { const y = g.year || a.year, k = film(a.name, y) || film(a.name); t.album = k?.name || a.name; t.year ||= String(k?.year || y || ''); } }
    if (/^(misc|various|unknown|artist|track)|\.(com|net|in|org|info)\b|www\./i.test(g.artist || '')) g.artist = ''; for (const k of ['artist', 'year', 'genre', 'lyrics']) if (!t[k] && g[k]) t[k] = g[k]; t.synced ||= g.synced || null; this.#place(t);
  }
  /** Songs only kept for a while make room for newer ones. */
  #tidy() { const l = [...this.tracks.values()].filter(t => t.here === 1).sort((a, b) => (b.got || 0) - (a.got || 0)); for (const t of l.slice(KEEP)) this.forget(t); }
  async forget(t) { t.here = 0; t.kept = 0; await store.del('blobs', t.id); await store.put('tracks', t.id, t); }

  /** Save many songs. The list is written down first, so closing the app only pauses it. go() does the work. */
  async plan(ids, name, slim) { const old = this.job?.ids || []; this.job = { ids: [...new Set([...old, ...ids])], name: old.length && this.job.name !== name ? 'your songs' : name, slim, at: Date.now() }; await store.put('kv', 'job', this.job); }
  async restore() { this.job = await store.get('kv', 'job').catch(() => null) || null; }
  get left() { return this.job ? this.job.ids.map(i => this.tracks.get(i)).filter(t => t && t.drive && t.here !== 2) : []; }
  async stop() { this.stopper?.abort(); this.job = null; await store.del('kv', 'job'); this.#say('job'); }
  async go() {
    if (!this.job || this.run) return this.run; this.error = null; this.stopper = new AbortController(); const lost = new Set();
    this.run = (async () => {
      const lock = await navigator.wakeLock?.request('screen').catch(() => null); let end = null;
      const one = async () => { for (;;) { const t = this.left.find(t => !this.wait.has(t.id) && !lost.has(t.id)); if (!t || end || !this.job) return; try { await this.fetch(t, 2, this.job?.slim); } catch (e) { if (e.name === 'AbortError') return; if (e instanceof SignInNeeded || /connection|quota|space/i.test(e.name + e.message)) { end = e; return; } lost.add(t.id); } this.#say('job'); } };
      this.#say('job'); await Promise.all([one(), one(), one()]); lock?.release().catch(() => {});
      if (end) this.error = /quota|space/i.test(end.name + end.message) ? 'This device is out of space.' : end.message; else if (this.job) { const n = this.job.ids.length - lost.size, name = this.job.name; this.job = null; await store.del('kv', 'job'); this.#say('saved', { n, name, lost: lost.size }); }
    })().finally(() => { this.run = null; this.#say('job'); });
    return this.run;
  }
}
