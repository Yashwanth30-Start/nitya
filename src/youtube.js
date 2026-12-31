// youtube.js: likes and playlists from any number of YouTube accounts, played by YouTube's own player.
//
// WHAT THIS CAN DO: read likes and playlists (read-only sign-in), sort likes by weekday, spot the songs you already own as
// files, and play the rest in the official player while it is on screen.
// WHAT IT WILL NOT DO: skip ads, play with the screen off, or strip the audio out of a video. YouTube's developer policy
// forbids all three, and an app that tries gets its access switched off. That is what Premium sells.
import { classify, OPENING } from './days.js';
import { ask } from './google.js';
import { fold, songKey } from './names.js';
import * as store from './store.js';

const API = 'https://www.googleapis.com/youtube/v3/', MONTH = 30 * 864e5;
const script = src => new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not reach ' + new URL(src).host)); document.head.append(s); });
const secs = iso => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '') || []; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); };
const label = s => String(s || '').replace(/ - Topic$/, '');

/** Pair videos with songs you own. A video called "Lahiri Lahiri Full Song | Mayabazar | NTR" is your "Lahiri Lahiri" from Mayabazar. */
export function owned(videos, tracks) {
  const by = new Map(), out = new Map(); // songs filed under their first five letters, so 2,000 videos and 3,000 songs take moments
  for (const t of tracks) { const k = songKey(t.title); if (k.length >= 5) { const p = k.slice(0, 5); (by.get(p) || by.set(p, []).get(p)).push({ t, k, f: fold(t.album), a: fold(t.artist) }); } }
  for (const v of videos) {
    const all = fold(v.title), who = fold(v.by); let best = null, top = 0;
    for (let i = 0; i + 5 <= all.length; i++) for (const x of by.get(all.slice(i, i + 5)) || []) { if (!all.startsWith(x.k, i)) continue; const film = x.f.length >= 4 && (all.includes(x.f) || who.includes(x.f)), voice = x.a.length >= 5 && (all.includes(x.a) || who.includes(x.a)), n = x.k.length + (film ? 20 : 0) + (voice ? 10 : 0) + (i ? 0 : 3); if ((film || voice || (!i && x.k.length >= 10)) && n > top) { top = n; best = x.t; } }
    if (best) out.set(v.id, best);
  }
  return out;
}

export class YouTube extends EventTarget {
  accounts = []; queue = []; pos = -1; state = 'idle'; player = null; want = false; bad = new Set();
  #say(t, d) { this.dispatchEvent(new CustomEvent(t, { detail: d })); }
  /** Likes from every linked account, each video once. */
  get items() { const seen = new Set(); return this.accounts.flatMap(a => a.likes).filter(v => !seen.has(v.id) && seen.add(v.id)); }

  async restore() { // YouTube's rules: saved account data must be refreshed or deleted within 30 days
    const old = await store.get('kv', 'yt'); if (old) { if (Date.now() - old.at < MONTH) this.accounts = [{ id: 'first', name: 'My YouTube', at: old.at, likes: old.items, lists: [] }]; await store.del('kv', 'yt'); await this.#keep(); }
    const c = await store.get('kv', 'yt-accounts'); if (!c) return; this.accounts = c; let changed = false; for (const a of c) if (Date.now() - a.at > MONTH && (a.likes.length || a.lists.length)) { a.likes = []; a.lists = []; changed = true; } if (changed) await this.#keep();
  }
  #keep() { return store.put('kv', 'yt-accounts', this.accounts); }
  async forget(id) { this.accounts = this.accounts.filter(a => a.id !== id); await this.#keep(); this.queue = []; this.pos = -1; this.stop(); }
  async #api(path, params) { return (await ask('youtube', API + path + '?' + new URLSearchParams(params))).json(); }
  async #pages(path, params, each, max = 5000) { let page = '', n = 0; do { const j = await this.#api(path, { ...params, maxResults: 50, ...(page && { pageToken: page }) }); for (const x of j.items || []) { each(x); n++; } page = j.nextPageToken || ''; } while (page && n < max); }

  /** Read the account you just signed in to: its name, likes and every playlist. One quota unit per 50 songs. */
  async sync(progress = () => {}) {
    const me = (await this.#api('channels', { part: 'snippet', mine: true })).items?.[0]; if (!me) throw new Error('That Google account has no YouTube channel, so it has no playlists to read.');
    const likes = [], lists = [];
    await this.#pages('videos', { part: 'snippet,contentDetails,status', myRating: 'like' }, v => {
      const s = v.snippet, topic = / - Topic$/.test(s.channelTitle), day = classify(s.title + ' ' + (s.tags || []).slice(0, 12).join(' '));
      likes.push({ id: v.id, title: s.title, by: label(s.channelTitle), dur: secs(v.contentDetails?.duration), music: s.categoryId === '10' || topic || !!day,
        // "Topic" channels hold label audio over one still picture, so the video part uses almost no data.
        audio: topic ? 2 : /\b(audio|jukebox|lyrical|lyrics?)\b/i.test(s.title) ? 1 : 0, day: day?.day ?? null, opening: OPENING.test(s.title), ok: v.status?.embeddable !== false }); if (likes.length % 50 === 0) progress(`Read ${likes.length} likes`);
    }, 2000);
    await this.#pages('playlists', { part: 'snippet,contentDetails', mine: true }, p => lists.push({ id: p.id, title: p.snippet.title, n: p.contentDetails?.itemCount || 0, items: [] }));
    let at = 0, done = 0; await Promise.all([1, 2, 3, 4].map(async () => { while (at < lists.length) { const l = lists[at++]; try { await this.#pages('playlistItems', { part: 'snippet', playlistId: l.id }, x => { const s = x.snippet; if (s.resourceId?.videoId && !/^(Deleted|Private) video$/.test(s.title)) l.items.push({ id: s.resourceId.videoId, title: s.title, by: label(s.videoOwnerChannelTitle), ok: true }); }); } catch (e) { if (e.kind) throw e; l.failed = true; } progress(`Read ${++done} of ${lists.length} playlists`); } }));
    const a = { id: me.id, name: me.snippet.title, pic: me.snippet.thumbnails?.default?.url || '', at: Date.now(), likes, lists: lists.filter(l => l.items.length) }; this.accounts = [...this.accounts.filter(x => x.id !== a.id && x.id !== 'first'), a]; await this.#keep(); return a;
  }
  /** Build a play order. which: 'morning' | 'likes' | 0-6 for one weekday | a test such as isOld. */
  list(which, today, audioFirst) {
    let l = this.items.filter(v => v.music && v.ok && !this.bad.has(v.id));
    if (which === 'morning') { const o = l.filter(v => v.opening).sort((a, b) => b.audio - a.audio).slice(0, 1); l = [...o, ...this.#sort(l.filter(v => v.day === today && v.id !== o[0]?.id), audioFirst)]; }
    else l = this.#sort(typeof which === 'number' ? l.filter(v => v.day === which) : typeof which === 'function' ? l.filter(which) : l, audioFirst);
    return l;
  }
  #sort(l, a) { return a ? [...l].sort((x, y) => y.audio - x.audio) : l; }

  /** Get the player ready. Ahead of time if you can: an iPhone starts a video from a tap only if the player is already there. */
  warm(host, id) { return this.made ||= this.#make(host, id).catch(e => { this.made = null; throw e; }); }
  async #make(host, id) {
    await new Promise((ok, no) => { // register the callback BEFORE loading the script, or a cached script can call it too early
      const t = setTimeout(() => no(new Error('YouTube’s player did not load.')), 15000), go = () => { clearTimeout(t); ok(); };
      if (window.YT?.Player) return go(); window.onYouTubeIframeAPIReady = go; script('https://www.youtube.com/iframe_api').catch(no);
    });
    const slot = document.createElement('div'); host.replaceChildren(slot);
    await new Promise(ok => { this.player = new YT.Player(slot, { width: '100%', height: '100%', ...(id && { videoId: id }), playerVars: { playsinline: 1, rel: 0, origin: location.origin }, events: { onReady: ok, onStateChange: e => this.#change(e.data), onError: e => this.#error(e.data) } }); });
  }
  async play(host, list, i = 0) { this.queue = list; this.pos = i; this.pasted = false; await this.warm(host, list[i]?.id); this.#cue(); }
  #cue() { const v = this.queue[this.pos]; if (!v) return; this.want = true; this.player.loadVideoById(v.id); this.#say('song', v); }
  /** Any public or unlisted playlist link works without signing in. */
  async playLink(host, link) {
    const u = link.trim(), id = /[?&]list=([\w-]+)/.exec(u)?.[1] || (/^(PL|OL|RD|UU)[\w-]{10,}$/.test(u) ? u : null), v = /(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/.exec(u)?.[1];
    if (!id && !v) throw new Error('That is not a YouTube playlist or video link.');
    if (/^(LL|LM)$/.test(id)) throw new Error('Your likes are private, so a link cannot open them. Connect your account, or copy those songs into an unlisted playlist.');
    await this.warm(host, v); this.want = true; this.pasted = true; this.queue = []; this.pos = -1; if (id) this.player.loadPlaylist({ list: id, listType: 'playlist' }); else this.player.loadVideoById(v);
  }
  #change(s) {
    this.state = { '-1': 'loading', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'loading', 5: 'ready' }[s] || 'idle';
    if (s === 1 && this.pasted) { const d = this.player.getVideoData(); this.#say('song', { id: d.video_id, title: d.title, by: d.author.replace(/ - Topic$/, '') }); }
    this.#say('state'); if (s === 0 && !this.pasted) this.solo ? this.#say('ended') : this.next(); // solo: one video at a time, and app.js decides what comes next
  }
  #error(code) { // 101 and 150 mean the owner blocked playback outside YouTube
    const v = this.queue[this.pos]; if (v) this.bad.add(v.id); this.#say('skip', { v, blocked: code === 101 || code === 150 });
    if (this.pasted) this.player.nextVideo(); else if (this.pos < this.queue.length - 1) this.next();
  }
  toggle() { if (!this.player) return; this.want = this.state !== 'playing'; this.want ? this.player.playVideo() : this.player.pauseVideo(); }
  next() { if (this.pasted) return this.player.nextVideo(); if (!this.queue.length) return; this.pos = (this.pos + 1) % this.queue.length; this.#cue(); }
  prev() { if (this.pasted) return this.player.previousVideo(); if (!this.queue.length) return; if (this.player.getCurrentTime?.() > 4) return this.player.seekTo(0, true); this.pos = (this.pos - 1 + this.queue.length) % this.queue.length; this.#cue(); }
  get time() { return this.player?.getCurrentTime?.() || 0; }
  get duration() { return this.player?.getDuration?.() || 0; }
  seek(s) { this.player?.seekTo?.(Math.max(0, s), true); }
  /** Pause because the picture went out of sight. `want` stays, so it goes on when the picture is back. */
  held() { this.player?.pauseVideo?.(); }
  stop() { this.want = false; try { this.player?.pauseVideo(); } catch { /* not ready yet */ } }
  resume() { if (this.want && this.player && this.state !== 'playing') this.player.playVideo(); }

  // Keep the phone awake while the player is on screen (car mount). The screen must stay on for YouTube to play.
  async awake(on) {
    this.keep = on; if (!on) { this.lock?.release().catch(() => {}); this.lock = null; return true; }
    try { this.lock = await navigator.wakeLock.request('screen'); return true; } catch { return false; }
  }
}
