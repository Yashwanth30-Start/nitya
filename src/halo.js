// halo.js: the visualiser. It draws the prabhavali, the ring of flames carved behind a temple deity,
// around whichever song is playing. Low notes move the crown of the arch, high notes run down its sides.
export class Halo {
  constructor(canvas, engine) {
    this.c = canvas; this.x = canvas.getContext('2d'); this.e = engine; this.mode = 'halo'; this.v = new Float32Array(72); this.box = null;
    this.ink = '255,250,240'; this.still = matchMedia('(prefers-reduced-motion: reduce)'); this.f = null; this.on = false;
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(canvas);
  }
  size() { const r = this.c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); this.w = r.width; this.h = r.height; this.c.width = r.width * d; this.c.height = r.height * d; this.x.setTransform(d, 0, 0, d, 0, 0); this.draw(); }
  frame(box) { this.box = box; if (!this.on) this.draw(); }
  run(on) { on = on && !this.still.matches && this.mode !== 'off'; if (on === this.on) return this.draw(); this.on = on; if (on) this.#loop(); }
  #loop = () => { if (!this.on) { if (this.v.some(v => v > .004)) { this.#read(true); this.draw(); requestAnimationFrame(this.#loop); } return; } if (!document.hidden) { this.#read(); this.draw(); } requestAnimationFrame(this.#loop); };
  #read(rest) {
    const n = this.v.length, e = this.e; let get = () => 0;
    if (!rest && e.studio && e.an && e.playing) {
      this.f ||= new Uint8Array(e.an.frequencyBinCount); this.wave ||= new Uint8Array(e.an.fftSize); e.an.getByteFrequencyData(this.f); e.an.getByteTimeDomainData(this.wave);
      const hz = e.ctx.sampleRate / e.an.fftSize; // log spacing: each step is the same musical interval
      get = i => { const a = 55 * 2 ** (i / n * 7.4), b = 55 * 2 ** ((i + 1) / n * 7.4); let m = 0; for (let k = Math.floor(a / hz); k <= Math.ceil(b / hz); k++) m = Math.max(m, this.f[k] || 0); return Math.max(0, m / 255 - .24) * 1.3 * (1.12 - i / n * .3); };
    } else if (!rest && e.playing && e.track?.peaks) { // plain mode has no live spectrum: use this song's measured loudness
      const p = e.track.peaks, q = e.time / e.duration * p.length, k = Math.floor(q), a = ((p[k] || 0) * (1 - q + k) + (p[k + 1] || 0) * (q - k)) / 100; get = i => a * (1 - i / n * .75) * .8;
    }
    for (let i = 0; i < n; i++) { const t = get(i); this.v[i] += (t - this.v[i]) * (t > this.v[i] ? .5 : .12); }
  }
  draw() {
    const { x, w, h, v, box: b } = this; if (!w) return; x.clearRect(0, 0, w, h); if (this.mode === 'off' || !b) return;
    if (this.bare && this.mode === 'halo') return; // the 3D picture draws this one itself
    this[this.mode]?.(x, w, h, v, b);
  }
  halo(x, w, h, v, b) {
    const n = v.length, rx = b.w / 2, ry = b.arch, cx = b.x + rx, top = b.y + ry, len = Math.max(30, Math.min(120, b.w * .38, b.y - 14));
    const q = Math.PI / 2 * Math.sqrt((rx * rx + ry * ry) / 2), side = (b.h - ry) * .72, total = q + side;
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
      const d = (i + .5) / n * total; let px, py, nx, ny;
      if (d < q) { const a = d / q * Math.PI / 2; px = Math.sin(a) * rx; py = -Math.cos(a) * ry; nx = Math.sin(a) / rx; ny = -Math.cos(a) / ry; const l = Math.hypot(nx, ny); nx /= l; ny /= l; } else { px = rx; py = d - q; const k = (d - q) / side; nx = 1; ny = -.35 * k; }
      const taper = 1 - (i / n) ** 2 * .86, l = 5 + v[i] * len * taper + (i % 4 === 0 ? 4 : 0), g = 9, wd = 1.5 + v[i] * 2.2, X = cx + s * (px + nx * g), Y = top + py + ny * g;
      x.fillStyle = `rgba(${this.ink},${.34 + v[i] * .6})`; x.beginPath();
      x.moveTo(X - s * ny * wd, Y + nx * wd); x.quadraticCurveTo(X + s * nx * l * .5 - s * ny * wd * .9, Y + ny * l * .5 + nx * wd * .9, X + s * nx * l, Y + ny * l); x.quadraticCurveTo(X + s * nx * l * .5 + s * ny * wd * .9, Y + ny * l * .5 - nx * wd * .9, X + s * ny * wd, Y - nx * wd); x.fill();
    }
  }
  strings(x, w, h, v, b) { // four tanpura strings, each following its own slice of the spectrum
    const t = performance.now() / 1000; x.lineWidth = 1.4;
    for (let s = 0; s < 4; s++) {
      const y = b.y + b.h * (.3 + s * .14), a = (v[4 + s * 9] + v[8 + s * 9]) * 26; x.strokeStyle = `rgba(${this.ink},${.4 + Math.min(.55, a / 40)})`; x.beginPath();
      for (let i = 0; i <= 120; i++) { const u = i / 120; x.lineTo(u * w, y + Math.sin(u * Math.PI) * Math.sin(u * Math.PI * (3 + s * 2)) * Math.cos(t * (9 + s * 3)) * a); } x.stroke();
    }
  }
  bars(x, w, h, v) {
    if (!this.on && v.every(a => a < .004)) return; const n = v.length, g = w / (n * 2); x.fillStyle = `rgba(${this.ink},.3)`;
    for (let i = 0; i < n; i++) { const l = 2 + v[i] * h * .4; for (const s of [-1, 1]) x.fillRect(w / 2 + (s > 0 ? i * g : -(i + 1) * g) + g * .2, h - l, g * .6, l); }
  }
}
