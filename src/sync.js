// sync.js: keeps the library in step with Google Drive and saves folders on the phone.
// A Drive song has two states. LINKED: the app knows its name and where it is. SAVED: the file itself is on this phone.
// A linked song you play is fetched first and kept for a while. A saved song needs no signal and no sign-in.
import * as store from './store.js';
import * as drive from './drive.js';
import { token, SignInNeeded } from './google.js';
import { parsePath } from './names.js';
import { readTags } from './tags.js';
import { lengthOf } from './library.js';
import { shrink, worth } from './shrink.js';
import { digest } from './covers.js';

export const onPhone = t => !t.drive || t.here > 0; // here: 0 linked, 1 kept for a while, 2 saved on purpose
export const bytes = t => t.drive ? (t.here ? t.kept || 0 : 0) : t.size || 0;
const big = t => /\.(flac|wav|aiff?)$/i.test(t.file || ''), KEEP = 60; // songs played from Drive that stay until newer ones push them out
/** About how much a song takes when saved small. The length is not known yet, so this goes by the kind of file. */
export const small = t => big(t) ? t.size * .16 : t.size > 7e6 ? t.size * .45 : t.size > 4.5e6 ? t.size * .65 : t.size;

export class Sync extends EventTarget {
  constructor(tracks) { super(); this.tracks = tracks; this.job = null; this.run = null; this.wait = new Map(); this.squeeze = Promise.resolve(); }
  #say(t, d) { this.dispatchEvent(new CustomEvent(t, { detail: d })); }
  get ready() { return navigator.onLine !== false && !!token('drive'); }
  /** Can this song start right now? */
  can(t) { return onPhone(t) || this.ready; }

  /** Match the library to the folder in Drive. Likes, play counts and playlists stay with their songs. */
  async merge(files, root) {
    const byDrive = new Map([...this.tracks.values()].filter(t => t.drive).map(t => [t.drive.id, t])), seen = new Set(), put = [], twin = new Map([...this.tracks.values()].filter(t => !t.drive).map(t => [t.file + '|' + t.size, t])); let fresh = 0, n = 0; const base = root.split('/').slice(0, -1).join('/');
    for (const f of files) {
      if (root && !f.path.startsWith(root + '/')) continue; const path = base ? f.path.slice(base.length + 1) : f.path, id = 'd-' + f.id, was = byDrive.get(f.id) || twin.get(f.name + '|' + f.size); n++;
      if (was) { seen.add(was.id); if (!was.drive) { was.drive = { id: f.id, md5: f.md5 }; was.here = 2; was.kept = was.size; } if (was.path !== path || was.drive.md5 !== f.md5) { was.path = path; was.drive = { id: f.id, md5: f.md5 }; } put.push([was.id, was]); continue; }
      const p = parsePath(path), t = { id, title: p.title, artist: p.singer, album: p.film, year: p.year, genre: '', dur: 0, liked: false, plays: 0, last: 0, added: f.at || Date.now(), lyrics: '', synced: null, file: f.name, path, size: f.size, drive: { id: f.id, md5: f.md5 }, here: 0 };
      this.tracks.set(id, t); seen.add(id); put.push([id, t]); fresh++;
    }
    const gone = [...this.tracks.values()].filter(t => t.drive && !seen.has(t.id)); // removed from Drive: a saved copy stays yours
    for (const t of gone) if (t.here === 2) { t.size = t.kept || t.size; delete t.drive; put.push([t.id, t]); } else { this.tracks.delete(t.id); for (const s of ['tracks', 'blobs', 'art']) store.del(s, t.id); }
    await store.putMany('tracks', put); return { total: n, fresh, gone: gone.filter(t => !t.drive || t.here !== 2).length };
  }

  /** Bring one song onto the phone. keep: 1 for a while, 2 for good. Two callers asking at once share one download. */
  async fetch(t, keep = 1, slim = false) {
    if (onPhone(t)) { if (keep === 2 && t.here === 1) { t.here = 2; store.put('tracks', t.id, t); } return; }
    if (this.wait.has(t.id)) { await this.wait.get(t.id); return this.fetch(t, keep, slim); }
    const go = (async () => {
      let blob = await drive.download(t.drive.id, this.stopper?.signal); const g = await readTags(blob, t.file).catch(() => ({}));
      if (g.art && !t.hasArt) try { const a = await digest(g.art); await store.put('art', t.id, a.cover); Object.assign(t, { thumb: a.thumb, hasArt: true }); } catch { /* unreadable cover */ }
      if (/^(track|audio|song|unknown)?\s*\d*$/i.test(t.title) && g.titled) t.title = g.title; for (const k of ['artist', 'album', 'year', 'genre', 'lyrics']) if (!t[k] && g[k]) t[k] = g[k]; t.synced ||= g.synced || null;
      if (!blob.type.startsWith('audio/')) blob = new Blob([blob], { type: /\.flac$/i.test(t.file) ? 'audio/flac' : /\.m4[ab]$/i.test(t.file) ? 'audio/mp4' : 'audio/mpeg' });
      t.dur = await lengthOf(blob) || t.dur; if (slim && worth(blob.size, t.dur) && t.dur < 1500) await (this.squeeze = this.squeeze.then(async () => { try { const s = await shrink(blob); if (s.blob.size < blob.size) { blob = s.blob; t.small = true; } } catch { /* cannot be read here: keep it as it is */ } })); // one at a time: a decoded song needs about 100 MB of memory
      await store.put('blobs', t.id, blob); t.kept = blob.size; t.here = keep; t.got = Date.now(); await store.put('tracks', t.id, t);
    })();
    this.wait.set(t.id, go); try { await go; } finally { this.wait.delete(t.id); } if (keep === 1) this.#tidy(); this.#say('song', t);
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
