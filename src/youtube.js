// youtube.js: your YouTube likes, played by YouTube's own player.
//
// WHAT THIS CAN DO: read your likes and playlists (read-only sign-in), sort them by weekday,
// put audio-only uploads first, and play them in the official player while it is on screen.
// WHAT IT WILL NOT DO: play with the screen off, or strip the audio out of a video. YouTube's developer
// policy forbids both, and tools that try get broken without warning. That is what Premium sells.
import { classify, OPENING } from './days.js';
import * as store from './store.js';

const API = 'https://www.googleapis.com/youtube/v3/', SCOPE = 'https://www.googleapis.com/auth/youtube.readonly', MONTH = 30 * 864e5;
const script = src => new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not reach ' + new URL(src).host)); document.head.append(s); });
const secs = iso => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '') || []; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); };

export class YouTube extends EventTarget {
  items = []; queue = []; pos = -1; state = 'idle'; token = null; player = null; want = false; bad = new Set();
  #say(t, d) { this.dispatchEvent(new CustomEvent(t, { detail: d })); }

  async restore() { // YouTube's rules: saved account data must be refreshed or deleted within 30 days
    const c = await store.get('kv', 'yt'); if (!c) return;
    if (Date.now() - c.at > MONTH) await store.del('kv', 'yt'); else { this.items = c.items; this.at = c.at; }
  }
  async forget() {
    await store.del('kv', 'yt'); if (this.token) try { google.accounts.oauth2.revoke(this.token); } catch { /* already signed out */ }
    this.token = null; this.items = []; this.queue = []; this.pos = -1; this.at = null; this.stop();
  }
  async signIn(clientId) {
    await script('https://accounts.google.com/gsi/client');
    this.token = await new Promise((ok, no) => google.accounts.oauth2.initTokenClient({ client_id: clientId, scope: SCOPE,
      callback: r => r.error ? no(new Error(r.error_description || r.error)) : ok(r.access_token), error_callback: e => no(new Error(e.type === 'popup_closed' ? 'The Google window was closed before you finished.' : e.message || e.type)) }).requestAccessToken());
  }
  async #api(path, params) {
    const r = await fetch(API + path + '?' + new URLSearchParams(params), { headers: { Authorization: 'Bearer ' + this.token } }), j = await r.json().catch(() => ({}));
    if (r.status === 401) { this.token = null; throw new Error('Your Google sign-in expired. Connect again.'); }
    if (!r.ok) throw new Error(j.error?.message?.replace(/<[^>]+>/g, '') || 'YouTube answered with error ' + r.status); return j;
  }
  /** Fetch every liked video. Costs 1 quota unit per 50 songs, and the free daily allowance is 10,000 units. */
  async sync(progress = () => {}) {
    const out = []; let page = '';
    do {
      const j = await this.#api('videos', { part: 'snippet,contentDetails,status', myRating: 'like', maxResults: 50, ...(page && { pageToken: page }) });
      for (const v of j.items || []) {
        const s = v.snippet, topic = / - Topic$/.test(s.channelTitle), day = classify(s.title + ' ' + (s.tags || []).slice(0, 12).join(' '));
        out.push({ id: v.id, title: s.title, by: s.channelTitle.replace(/ - Topic$/, ''), dur: secs(v.contentDetails?.duration), music: s.categoryId === '10' || topic || !!day,
          // "Topic" channels hold label audio over one still picture, so the video part uses almost no data.
          audio: topic ? 2 : /\b(audio|jukebox|lyrical|lyrics?)\b/i.test(s.title) ? 1 : 0, day: day?.day ?? null, opening: OPENING.test(s.title), ok: v.status?.embeddable !== false });
      }
      page = j.nextPageToken || ''; progress(out.length);
    } while (page && out.length < 2000);
    this.items = out; this.at = Date.now(); await store.put('kv', 'yt', { at: this.at, items: out }); return out;
  }
  /** Build a play order. which: 'morning' | 'likes' | 0-6 for one weekday | a test such as isOld. */
  list(which, today, audioFirst) {
    let l = this.items.filter(v => v.music && v.ok && !this.bad.has(v.id));
    if (which === 'morning') { const o = l.filter(v => v.opening).sort((a, b) => b.audio - a.audio).slice(0, 1); l = [...o, ...this.#sort(l.filter(v => v.day === today && v.id !== o[0]?.id), audioFirst)]; }
    else l = this.#sort(typeof which === 'number' ? l.filter(v => v.day === which) : typeof which === 'function' ? l.filter(which) : l, audioFirst);
    return l;
  }
  #sort(l, a) { return a ? [...l].sort((x, y) => y.audio - x.audio) : l; }

  async #ready(host) {
    if (this.player) return;
    await new Promise((ok, no) => { // register the callback BEFORE loading the script, or a cached script can call it too early
      const t = setTimeout(() => no(new Error('YouTube’s player did not load.')), 15000), go = () => { clearTimeout(t); ok(); };
      if (window.YT?.Player) return go(); window.onYouTubeIframeAPIReady = go; script('https://www.youtube.com/iframe_api').catch(no);
    });
    const slot = document.createElement('div'); host.replaceChildren(slot);
    await new Promise(ok => { this.player = new YT.Player(slot, { width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, origin: location.origin }, events: { onReady: ok, onStateChange: e => this.#change(e.data), onError: e => this.#error(e.data) } }); });
  }
  async play(host, list, i = 0) { this.queue = list; this.pos = i; this.pasted = false; await this.#ready(host); this.#cue(); }
  #cue() { const v = this.queue[this.pos]; if (!v) return; this.want = true; this.player.loadVideoById(v.id); this.#say('song', v); }
  /** Any public or unlisted playlist link works without signing in. */
  async playLink(host, link) {
    const u = link.trim(), id = /[?&]list=([\w-]+)/.exec(u)?.[1] || (/^(PL|OL|RD|UU)[\w-]{10,}$/.test(u) ? u : null), v = /(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/.exec(u)?.[1];
    if (!id && !v) throw new Error('That is not a YouTube playlist or video link.');
    if (/^(LL|LM)$/.test(id)) throw new Error('Your likes are private, so a link cannot open them. Connect your account, or copy those songs into an unlisted playlist.');
    await this.#ready(host); this.want = true; this.pasted = true; this.queue = []; this.pos = -1; if (id) this.player.loadPlaylist({ list: id, listType: 'playlist' }); else this.player.loadVideoById(v);
  }
  #change(s) {
    this.state = { '-1': 'loading', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'loading', 5: 'ready' }[s] || 'idle';
    if (s === 1 && this.pasted) { const d = this.player.getVideoData(); this.#say('song', { id: d.video_id, title: d.title, by: d.author.replace(/ - Topic$/, '') }); }
    if (s === 0 && !this.pasted) this.next(); this.#say('state');
  }
  #error(code) { // 101 and 150 mean the owner blocked playback outside YouTube
    const v = this.queue[this.pos]; if (v) this.bad.add(v.id); this.#say('skip', { v, blocked: code === 101 || code === 150 });
    if (this.pasted) this.player.nextVideo(); else if (this.pos < this.queue.length - 1) this.next();
  }
  toggle() { if (!this.player) return; this.want = this.state !== 'playing'; this.want ? this.player.playVideo() : this.player.pauseVideo(); }
  next() { if (this.pasted) return this.player.nextVideo(); if (!this.queue.length) return; this.pos = (this.pos + 1) % this.queue.length; this.#cue(); }
  prev() { if (this.pasted) return this.player.previousVideo(); if (!this.queue.length) return; if (this.player.getCurrentTime?.() > 4) return this.player.seekTo(0, true); this.pos = (this.pos - 1 + this.queue.length) % this.queue.length; this.#cue(); }
  stop() { this.want = false; try { this.player?.pauseVideo(); } catch { /* not ready yet */ } }
  resume() { if (this.want && this.player && this.state !== 'playing') this.player.playVideo(); }

  // Keep the phone awake while the player is on screen (car mount). The screen must stay on for YouTube to play.
  async awake(on) {
    this.keep = on; if (!on) { this.lock?.release().catch(() => {}); this.lock = null; return true; }
    try { this.lock = await navigator.wakeLock.request('screen'); return true; } catch { return false; }
  }
}
