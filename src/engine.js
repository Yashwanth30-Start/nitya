// engine.js: everything that makes sound.
//
// SIGNAL PATH (studio mode), the same order a mixing desk uses:
//   deck A / deck B -> track trim -> headroom -> 10-band EQ -> road leveler -> limiter -> analyser -> volume -> speakers
// Two decks exist so one song can fade out while the next fades in.
//
// PLAIN MODE skips all of that and plays straight from an <audio> element.
// WHY: iPhones can suspend the Web Audio path when the screen locks, but keep a plain <audio> element going.
//
// THREE IPHONE TRAPS this file works around, all in plain mode:
//   1. When a song reaches its natural end, iOS can close the audio session, and a locked phone may not reopen it.
//      So the element loops (it never "ends") and we switch songs a quarter second before the finish.
//   2. A reopened home-screen app can "play" with no sound (WebKit bug 295518). Attaching the file again fixes it.
//   3. Pausing between two songs also risks the session, so the next file replaces the current one without a pause.
export const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const PRESETS = {
  'Flat':          [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Car cabin':     [3, 2, 0, -2.5, -2, 0, 2, 3, 2.5, 1.5],
  'Voice forward': [-4, -3, -1.5, 0, 2, 4, 4, 2.5, 0.5, -1],
  'Bright':        [-2, -1, 0, 0, -1, 0, 1.5, 3.5, 5, 5],
  'Drums':         [5, 6, 4, 1, -1.5, -1, 1, 2.5, 1.5, 0],
  'Old recording': [-9, -5, 0, 2, 2.5, 3, 3, 0.5, -4, -8],
  'Phone speaker': [-10, -8, -3, 2, 3, 2, 2.5, 3, 1, -1],
  'Late night':    [-5, -4, -2, 0, 1, 2, 1, 0, -2, -3],
};

const db2lin = d => 10 ** (d / 20);
const silent = p => p?.catch?.(() => {});

export class Engine extends EventTarget {
  constructor(urlFor) {
    super();
    this.urlFor = urlFor;              // async (track) => blob: URL
    this.ctx = null; this.studio = false;
    this.decks = [this.#deck()]; this.i = 0;
    this.loopOne = false;              // repeat-one: let the element loop by itself
    this.want = false;                 // what the LISTENER wants. The core of "resume after a call".
    this.cut = null;                   // {at, unplugged} while something else has taken the audio away
    this.s = { volume: .9, speed: 1, eq: Array(10).fill(0), eqOn: true, leveler: false, even: true, crossfade: 0, autoResume: true };
    this.#watchInterruptions();
  }
  get deck() { return this.decks[this.i]; }
  get el() { return this.deck.el; }
  get track() { return this.deck.track; }
  get time() { return this.el.currentTime || 0; }
  get duration() { const d = this.el.duration; return isFinite(d) && d > 0 ? d : this.track?.dur || 0; }
  /** Is sound coming out? ONE SOURCE OF TRUTH: the <audio> element itself, never a note we keep on the side.
   *  An iPhone, a car or a headset can start and stop the element without asking us. A note would then be wrong. */
  get playing() { return !this.el.paused && !this.el.ended && !!this.track; }
  /** On its way: you asked for sound and it is about to start. The buttons treat this like playing. */
  get starting() { return this.want && Date.now() < (this.due || 0); }
  #say(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  #deck() {
    const el = new Audio(); el.preload = 'auto'; el.preservesPitch = true;
    const d = { el, track: null, fade: null, trim: null };
    const mine = () => this.deck === d;
    el.loop = !this.studio; let was = 0;
    el.addEventListener('timeupdate', () => {
      if (!mine()) return; const t = el.currentTime, n = el.duration, wrapped = el.loop && was > n - 2 && t < 1 && n > 4; was = t; this.#say('time'); this.#maybeCrossfade();
      if (el.loop && this.want && !this.loopOne && !d.loading && !el.paused && n > 4 && (wrapped || n - t < .3)) { was = 0; this.#say('ended'); }
      else if (wrapped && this.loopOne) this.#say('looped');
    });
    el.addEventListener('loadedmetadata', () => mine() && this.#say('meta'));
    // Sound has started. If you paused a moment ago, this is a late answer to an older tap, so stop it. Otherwise the phone or
    // the car started it by itself (after a call, or from a button we never heard about). Then that is what you want: go along.
    el.addEventListener('playing', () => { if (!mine()) return; if (!d.track) return el.pause(); /* only the silence from unlock() */ if (!this.want) { if (Date.now() - (this.stopped || 0) < 900) return el.pause(); this.want = true; } this.cut = null; this.due = 0; this.#say('state'); });
    el.addEventListener('play', () => mine() && this.want && this.#say('state'));
    el.addEventListener('ended', () => mine() && this.want && this.#say('ended'));
    el.addEventListener('error', () => { if (mine() && d.track && el.src) this.#say('fail', d.track); });
    el.addEventListener('pause', () => {
      // We asked for sound, the song has not finished, yet it stopped: a call, Siri, or another app took over.
      // Wait a moment first, because changing songs also fires a brief 'pause'.
      const at = Date.now(), tr = d.track, ours = !tr || !this.want || at - (this.stopped || 0) < 400; // we stopped it ourselves, or it was only the silence from unlock()
      setTimeout(() => { if (!ours && d.track === tr && mine() && this.want && el.paused && !el.ended && !d.loading && !this.starting && !this.cut) { this.cut = { at, unplugged: false }; this.#say('cut'); } if (mine()) this.#say('state'); }, 250);
    });
    return d;
  }

  /** Build or tear down the studio path. Call from a tap: browsers only start audio from a user action. */
  async setStudio(on) {
    if (on === this.studio) return;
    const { track, time, want } = { track: this.track, time: this.time, want: this.want };
    this.want = false; for (const d of this.decks) { d.el.pause(); d.track = null; }
    this.studio = on; this.i = 0;
    if (on) { this.#build(); this.decks = [this.#wire(this.#deck()), this.#wire(this.#deck())]; }
    else { this.ctx?.suspend(); this.decks = [this.#deck()]; }
    this.apply();
    if (track) await this.load(track, { at: time, play: want });
  }
  #build() {
    if (this.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext, c = this.ctx = new C({ latencyHint: 'playback' });
    this.sum = c.createGain(); this.head = c.createGain();
    this.bands = BANDS.map((f, i) => { const b = c.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.1; return b; });
    // Road leveler: squeezes loud and quiet parts together so soft verses survive tyre noise.
    this.lev = c.createDynamicsCompressor(); this.levGain = c.createGain();
    const L = this.limit = c.createDynamicsCompressor(); L.threshold.value = -1.5; L.knee.value = 0; L.ratio.value = 20; L.attack.value = .002; L.release.value = .12;
    this.an = c.createAnalyser(); this.an.fftSize = 2048; this.an.smoothingTimeConstant = .78;
    this.vol = c.createGain();
    [this.sum, this.head, ...this.bands, this.lev, this.levGain, L, this.an, this.vol, c.destination].reduce((a, b) => (a.connect(b), b));
    c.addEventListener('statechange', () => { if (c.state === 'running') this.tryResume('audio is back'); else if (this.want && this.studio) this.#say('state'); });
  }
  #wire(d) {
    const c = this.ctx; d.fade = c.createGain(); d.trim = c.createGain();
    c.createMediaElementSource(d.el).connect(d.fade).connect(d.trim).connect(this.sum); return d;
  }

  /** Push every setting into the audio nodes. Safe to call at any time. */
  apply(patch) {
    Object.assign(this.s, patch); const s = this.s, loud = s.volume ** 2; // squared: ears hear loudness on a curve
    for (const d of this.decks) { d.el.playbackRate = d.el.defaultPlaybackRate = s.speed; if (!this.studio) d.el.volume = loud; }
    if (!this.studio || !this.ctx) return;
    const t = this.ctx.currentTime, set = (p, v) => p.setTargetAtTime(v, t, .03), g = s.eqOn ? s.eq : Array(10).fill(0);
    this.bands.forEach((b, i) => set(b.gain, g[i]));
    set(this.head.gain, db2lin(-Math.max(0, ...g) * .8)); // boosting a band needs headroom, or it distorts
    set(this.lev.threshold, s.leveler ? -30 : 0); set(this.lev.ratio, s.leveler ? 4 : 1); set(this.lev.knee, s.leveler ? 18 : 0); set(this.levGain.gain, s.leveler ? db2lin(5) : 1);
    set(this.vol.gain, loud);
    for (const d of this.decks) if (d.track) set(d.trim.gain, this.#trim(d.track));
  }
  #trim(t) { return this.s.even && t.gain != null ? db2lin(t.gain) : 1; }
  /** EQ curve in dB at the given frequencies, asked from the real filters. */
  curve(freqs) {
    const n = freqs.length, sum = new Float32Array(n), mag = new Float32Array(n), ph = new Float32Array(n), c = this.ctx || (this.probe ||= new OfflineAudioContext(1, 1, 44100));
    BANDS.forEach((f, i) => {
      const b = c.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.1; b.gain.value = this.s.eq[i];
      b.getFrequencyResponse(freqs, mag, ph); for (let k = 0; k < n; k++) sum[k] += 20 * Math.log10(mag[k]);
    });
    return sum;
  }

  async #cue(d, track, at, url) {
    d.loading = true; url ||= await this.urlFor(track); d.el.src = url; d.track = track; d.el.playbackRate = this.s.speed;
    if (d.trim) d.trim.gain.value = this.#trim(track);
    if (at > 0) await new Promise(r => { const go = () => { d.el.currentTime = at; r(); }; d.el.readyState ? go() : d.el.addEventListener('loadedmetadata', go, { once: true }); setTimeout(r, 3000); });
    d.loading = false;
  }
  async load(track, { play = true, at = 0, fade = 0 } = {}) {
    const token = this.token = {}; if (play) { this.want = true; this.cut = null; silent(this.studio && this.ctx.resume()); } else { this.want = false; this.stopped = Date.now(); }
    // Get the file first. It may have to come from Drive, and until it is here the old song plays on. Only the newest tap counts:
    // without that check, three quick taps on Forward would each drop their file into the player as they arrived.
    if (!play) this.deck.el.pause(); let url; try { url = await this.urlFor(track); } catch (e) { if (this.token === token) this.#say('fail', track); return; } if (this.token !== token) return;
    if (play && this.want) this.due = Date.now() + 4000; const old = this.deck, spare = this.studio ? this.decks[1 - this.i] : null;
    const ready = spare && spare.track?.id === track.id && at === 0; let d = old;
    try {
      if (spare && (ready || fade)) { if (!ready) await this.#cue(spare, track, at, url); d = spare; }
      else { old.loading = true; if (this.studio) old.el.pause(); await this.#cue(old, track, at, url); }
    } catch (e) { if (this.token !== token) return; d.loading = old.loading = false; this.#say('fail', track); return; }
    if (this.token !== token) return;                        // a newer tap won
    if (d !== old) { this.i = 1 - this.i; }
    if (d.fade) {
      const t = this.ctx.currentTime; d.fade.gain.cancelScheduledValues(t);
      if (fade && d !== old) {
        d.fade.gain.setValueAtTime(0, t); d.fade.gain.setValueCurveAtTime(CURVE_IN, t, fade);
        old.fade.gain.cancelScheduledValues(t); old.fade.gain.setValueCurveAtTime(CURVE_OUT, t, fade);
        clearTimeout(this.off); this.off = setTimeout(() => { if (this.deck !== old) { old.el.pause(); old.track = null; } }, fade * 1000 + 80);
      } else { d.fade.gain.setValueAtTime(1, t); if (d !== old) { old.el.pause(); old.track = null; } }
    }
    this.fading = false; this.#say('track', track);
    if (play && this.want) { this.started = true; await this.#go(d); }
    this.#say('state');
  }
  async #go(d = this.deck) {
    this.due = Date.now() + 4000; // if nothing has started by then, the button goes back to Play instead of lying
    const as = navigator.audioSession; if (as && as.type !== 'playback') try { as.type = 'playback'; } catch { /* older Safari */ }
    try { if (this.studio && this.ctx.state !== 'running') await Promise.race([this.ctx.resume(), new Promise(r => setTimeout(r, 400))]); await d.el.play(); this.due = 0; this.#checkMoving(d); }
    catch (e) { this.due = 0; if (e.name === 'NotAllowedError' && !this.cut) { this.want = false; this.#say('blocked'); } else if (e.name === 'NotSupportedError') this.#say('fail', d.track); }
  }
  /** Trap 2: play() said yes, but is the clock moving? If not, attach the file again and retry once. */
  #checkMoving(d) {
    if (this.studio) return; const t0 = d.el.currentTime, tr = d.track; clearTimeout(this.mv);
    this.mv = setTimeout(async () => {
      if (this.deck !== d || d.track !== tr || !this.want || d.el.paused || d.el.currentTime !== t0 || d.retried === tr) return;
      d.retried = tr; try { await this.#cue(d, tr, t0); await d.el.play(); } catch { d.loading = false; }
    }, 1600);
  }
  /** Load the next song early, so the change needs no disk read while the phone is asleep. */
  async prepare(track) {
    if (!track) return; if (!this.studio) return void this.urlFor(track).catch(() => {});
    const d = this.decks[1 - this.i]; if (d.track?.id === track.id || d.loading || (d.track && !d.el.paused)) return;
    try { await this.#cue(d, track, 0); } catch { d.loading = false; }
  }
  #maybeCrossfade() {
    const x = this.s.crossfade, left = (this.duration - this.time) / this.s.speed;
    if (left < 25 && this.want) this.#say('soon');
    if (this.studio && x > 0 && this.want && !this.fading && left <= x && left > .3 && this.duration > x * 3) { this.fading = true; this.#say('crossfade', Math.max(.5, left - .15)); }
  }
  async play() { if (!this.track) return; this.want = true; this.cut = null; silent(this.studio && this.ctx.resume()); if (this.el.ended) this.el.currentTime = 0;
    if (!this.studio && !this.started) { const t = this.time; await this.#cue(this.deck, this.track, t); } // first play since the app opened: trap 2
    this.started = true; await this.#go(); this.#say('state'); }
  /** Call this inside a tap when something else (a video) plays first. An iPhone lets a page start sound only from a tap, but once this
   *  element has been started it may start again by itself. So start it on a moment of silence, and the next song needs no tap. */
  unlock() { if (this.started || this.track) return; const el = this.el; el.src = hush(); el.play().then(() => { if (!this.track) el.pause(); }).catch(() => {}); }
  pause() { this.want = false; this.cut = null; this.token = null; this.due = 0; this.stopped = Date.now(); for (const d of this.decks) if (!d.el.paused) d.el.pause(); this.#say('state'); }
  seek(t) { if (!this.track) return; this.el.currentTime = Math.min(Math.max(0, t), Math.max(0, this.duration - .25)); this.fading = false; this.#say('time'); }
  /** Lower the sound over a few seconds, then pause. Used by the sleep timer. */
  async fadeAndPause(sec = 8) {
    if (this.studio) { const t = this.ctx.currentTime; this.vol.gain.cancelScheduledValues(t); this.vol.gain.setTargetAtTime(0, t, sec / 4); }
    await new Promise(r => setTimeout(r, this.studio ? sec * 1000 : 0)); this.pause(); this.apply();
  }

  // ---- Calls, Siri, other apps -------------------------------------------------------------
  #watchInterruptions() {
    const back = why => () => { if (document.visibilityState === 'visible') this.tryResume(why); };
    document.addEventListener('visibilitychange', back('you came back')); addEventListener('focus', back('you came back')); addEventListener('pageshow', back('you came back'));
    // Headphones or car Bluetooth vanished: never restart out loud on the phone speaker.
    navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (this.cut && Date.now() - this.cut.at < 4000) this.cut.unplugged = true; this.lastDevice = Date.now(); });
    const as = navigator.audioSession; // Safari 16.4+: declares this page a music player, and reports when a call ends
    if (as) { try { as.type = 'playback'; as.addEventListener?.('statechange', () => as.state === 'active' && this.tryResume('the call ended')); } catch { /* older Safari */ } }
  }
  async tryResume(why) {
    if (!this.want || !this.cut || !this.s.autoResume || this.busy) return;
    if (this.cut.unplugged || Math.abs((this.lastDevice || 0) - this.cut.at) < 4000 || Date.now() - this.cut.at > 45 * 60e3) return;
    this.busy = true;
    try { if (this.studio) await Promise.race([this.ctx.resume(), new Promise(r => setTimeout(r, 400))]); if (this.want) { await Promise.race([this.el.play(), new Promise((_, no) => setTimeout(() => no(new Error('no answer')), 4000))]); /* during a call an iPhone may never answer, and then every later try would be blocked */ this.cut = null; this.#say('resumed', why); this.#say('state'); } }
    catch { /* still in the call: the next signal tries again */ } finally { this.busy = false; }
  }
}
/** A tenth of a second of silence, as a WAV file: 44 bytes of header, then the middle value 800 times. */
let quiet; const hush = () => { if (quiet) return quiet; const b = new Uint8Array(844).fill(128), v = new DataView(b.buffer), w = (at, s) => [...s].forEach((c, i) => { b[at + i] = c.charCodeAt(0); }); w(0, 'RIFF'); v.setUint32(4, 836, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, 800, true); return quiet = URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); };
// Equal-power curves: a straight-line crossfade dips in the middle, this one does not.
const N = 33, CURVE_IN = Float32Array.from({ length: N }, (_, i) => Math.sin(i / (N - 1) * Math.PI / 2)), CURVE_OUT = CURVE_IN.slice().reverse();

/** Measure one song once: loudness (to even out volume), 160 peaks (to draw the seek bar) and `env`, how its low, middle and high
 *  notes move (to drive the picture, see feel.js). */
export async function analyse(blob) {
  if (blob.size > 24 << 20) return null; // a very long file would need too much memory on a phone
  const o = new OfflineAudioContext(1, 1, 11025), buf = await o.decodeAudioData(await blob.arrayBuffer());
  const a = buf.getChannelData(0), b = buf.numberOfChannels > 1 ? buf.getChannelData(1) : a, n = 160, step = Math.max(1, Math.floor(a.length / n)), peaks = [], blocks = [];
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = i * step; k < (i + 1) * step && k < a.length; k += 3) { const v = (a[k] + b[k]) / 2; s += v * v; c++; } peaks.push(Math.sqrt(s / (c || 1))); }
  const w = 4410; for (let i = 0; i + w <= a.length; i += w) { let s = 0; for (let k = i; k < i + w; k += 2) s += (a[k] * a[k] + b[k] * b[k]) / 2; blocks.push(s / (w / 2)); }
  const loud = blocks.filter(v => v > 1e-5), mean = loud.reduce((x, y) => x + y, 0) / (loud.length || 1), gate = loud.filter(v => v > mean * .1);
  const rms = 10 * Math.log10(gate.reduce((x, y) => x + y, 0) / (gate.length || 1) || 1e-4), max = Math.max(...peaks, 1e-4);
  return { peaks: peaks.map(p => Math.round(p / max * 100)), gain: Math.max(-9, Math.min(9, -17 - rms)), dur: buf.duration, env: envelope(a, b, buf.sampleRate) };
}

export const FPS = 24;
/** Split a song into three voices and note how strong each one is, 24 times a second.
 *  low: drums and bass. mid: the singer. high: strings, bells and consonants. hit: the moments a drum lands. Four bytes per step. */
function envelope(a, b, rate) {
  const step = Math.round(rate / FPS), n = Math.floor(a.length / step), raw = new Float32Array(n * 4), kl = 1 - Math.exp(-2 * Math.PI * 170 / rate), km = 1 - Math.exp(-2 * Math.PI * 1500 / rate); let l = 0, l2 = 0, m = 0, was = 0;
  for (let i = 0; i < n; i++) { let L = 0, M = 0, H = 0; for (let k = i * step, z = k + step; k < z; k++) { const v = (a[k] + b[k]) / 2; l += (v - l) * kl; l2 += (l - l2) * kl; m += (v - m) * km; const x = m - l2, y = v - m; L += l2 * l2; M += x * x; H += y * y; } raw[i * 4] = Math.sqrt(L / step); raw[i * 4 + 1] = Math.sqrt(M / step); raw[i * 4 + 2] = Math.sqrt(H / step); raw[i * 4 + 3] = Math.max(0, raw[i * 4] - was * .92); was = raw[i * 4]; }
  const out = new Uint8Array(n * 4); for (let c = 0; c < 4; c++) { const s = Float32Array.from({ length: n }, (_, i) => raw[i * 4 + c]).sort(), top = s[Math.floor(n * .97)] || 1e-6; for (let i = 0; i < n; i++) out[i * 4 + c] = Math.min(255, Math.pow(raw[i * 4 + c] / top, c < 3 ? .8 : 1.1) * 235); } return out; // each voice against its own loudest moments, so a quiet 1950s recording moves as much as a new one
}

/** Format fallback: if <audio> refuses a file but the decoder can read it, repack it as WAV. */
export async function toWav(blob) {
  const o = new OfflineAudioContext(2, 1, 44100), b = await o.decodeAudioData(await blob.arrayBuffer()), ch = Math.min(2, b.numberOfChannels), n = b.length, v = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (p, s) => [...s].forEach((c, i) => v.setUint8(p + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, b.sampleRate, true); v.setUint32(28, b.sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * ch * 2, true);
  const d = Array.from({ length: ch }, (_, i) => b.getChannelData(i)); let p = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++, p += 2) v.setInt16(p, Math.max(-1, Math.min(1, d[c][i])) * 32767, true);
  return new Blob([v], { type: 'audio/wav' });
}
