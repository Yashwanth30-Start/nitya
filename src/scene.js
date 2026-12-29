// scene.js: the moving orange surface (Vanta waves on three.js), the smooth scroll (Lenis) and the 3D motion tied to it.
// EVERYTHING HERE IS DECORATION. If 3D fails to load, or the phone asks for less motion, the app looks calmer and works the same.
// BATTERY: the surface draws 30 times a second, not 60, and stops when the app is hidden, a panel covers it, or you turn it off.
const add = f => new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('vendor/' + f, import.meta.url); s.onload = ok; s.onerror = () => no(new Error('3D did not load')); document.head.append(s); });
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ease = t => 1 - (1 - t) ** 3;

export class Scene {
  /** back: element behind everything. scroll: the scrolling box. flow: its content. hero: the first screen. calm(): true for less motion. */
  constructor({ back, scroll, flow, hero, app, calm, level }) { Object.assign(this, { back, scroll, flow, hero, app, calm, level }); this.held = new Set(); this.ink = [[.96, .53, .22], [1, .65, .32], [1, .84, .67]]; this.tilt = { x: 0, y: 0 }; this.p = 0; this.last = 0; this.shelf = [];
    scroll.addEventListener('scroll', () => this.#queue(), { passive: true }); new ResizeObserver(() => this.measure()).observe(flow); new ResizeObserver(() => this.measure()).observe(scroll);
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') this.tilt = { x: e.clientX / innerWidth - .5, y: e.clientY / innerHeight - .5 }; }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.lost) { this.lost = false; this.#waves(); } this.#wake(); });
  }
  async start() { if (this.calm()) return this.stop(); this.on = true; try { if (!window.Lenis) await add('lenis.min.js'); this.#glide(); if (!window.THREE) await add('three.min.js'); if (!window.VANTA?.WAVES) await add('vanta.waves.min.js'); if (this.on) this.#waves(); } catch { /* no 3D here: the painted background stays */ } this.#wake(); }
  stop() { this.on = false; this.lenis?.destroy(); this.lenis = null; this.#clear(); this.pose(); }
  #clear() { const f = this.fx; this.fx = null; this.back.classList.remove('live'); try { f?.destroy(); } catch { /* already gone */ } }
  // Lenis smooths the mouse wheel. A finger keeps the iPhone's own scrolling, which is already smooth and never lags.
  #glide() { if (!this.lenis && window.Lenis) this.lenis = new Lenis({ wrapper: this.scroll, content: this.flow, lerp: .09, wheelMultiplier: .9 }); }
  #waves() {
    if (this.fx || !window.VANTA?.WAVES) return; const f = VANTA.WAVES({ el: this.back, THREE: window.THREE, waveHeight: 17, waveSpeed: .8, zoom: innerWidth < 700 ? .78 : .92, mouseControls: false, touchControls: false, gyroControls: false, minHeight: 100, minWidth: 100, scale: 1.25, scaleMobile: 2 });
    if (!f.renderer || !f.plane) return this.#clear(); this.fx = f; cancelAnimationFrame(f.req); this.step = f.animationLoop; f.animationLoop = () => {}; // we call each frame ourselves, so we can slow down and stop
    this.#silk(f);
    f.at = { cam: f.cameraPosition.clone(), look: f.cameraTarget.clone() }; f.renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; this.#clear(); }); f.dt = 0; this.back.classList.add('live');
  }
  /** Vanta's own water is choppy and faceted, like crumpled foil. Keep its scene, camera and mesh, and replace the water with
   *  long, slow swells. Each fold is painted from three chosen colours, because plain light turns orange yellow. */
  #silk(f) {
    const T = window.THREE, g = f.plane.geometry, p = g.attributes.position, xyz = p.array, rgb = new Float32Array(xyz.length), W = [[.0150, .0085, .55, .5], [-.0105, .0190, .4, .32], [.0290, -.0130, .8, .15], [.0110, .0370, .65, .1]]; // each swell: direction x, z, speed, share of the height
    const tri = [], G = f.gg; for (let i = 1; i < G.length; i++) for (let j = 1; j < G[i].length; j++) { const a = G[i - 1][j - 1], b = G[i][j - 1], c = G[i - 1][j], d = G[i][j]; tri.push(a, b, c, b, d, c); } g.setIndex(tri);
    g.deleteAttribute('normal'); g.setAttribute('color', new T.BufferAttribute(rgb, 3).setUsage(T.DynamicDrawUsage)); p.setUsage(T.DynamicDrawUsage); f.plane.material.dispose(); f.plane.material = new T.MeshBasicMaterial({ vertexColors: true });
    // sin(place + time) = sin(place)cos(time) + cos(place)sin(time). The place part never changes, so work it out once. That
    // leaves eight sines a frame instead of 65,000, which is what keeps a phone cool.
    const N = xyz.length / 3, L = W.length, sn = new Float32Array(N * L), cs = new Float32Array(N * L), st = new Float32Array(L), ct = new Float32Array(L); for (let n = 0; n < N; n++) W.forEach(([a, b], w) => { const q = xyz[n * 3] * a + xyz[n * 3 + 2] * b; sn[n * L + w] = Math.sin(q); cs[n * L + w] = Math.cos(q); });
    let t = 40; f.onUpdate = () => {
      const c = f.camera, o = f.options, H = o.waveHeight * 3.7, [lo, mid, hi] = this.ink; c.ox = f.cameraPosition.x / o.zoom; c.oy = f.cameraPosition.y / o.zoom; c.oz = f.cameraPosition.z / o.zoom; for (const k of ['x', 'y', 'z']) if (c['t' + k] != null) c.position[k] += (c['t' + k] - c.position[k]) * .06; c.lookAt(f.cameraTarget); t += f.dt * o.waveSpeed; const deep = (15 + (this.pulse || 0) * 7) / o.waveHeight; W.forEach(([, , v], w) => { st[w] = Math.sin(t * v); ct[w] = Math.cos(t * v); });
      for (let n = 0, i = 0; n < N; n++, i += 3) {
        let y = -10, dx = 0, dz = 0; for (let w = 0, k = n * L; w < L; w++, k++) { const a = W[w], h = a[3] * H, d = (cs[k] * ct[w] - sn[k] * st[w]) * h; y += (sn[k] * ct[w] + cs[k] * st[w]) * h; dx += d * a[0]; dz += d * a[1]; } xyz[i + 1] = y; dx *= deep; dz *= deep; // paint the slope steeper than it is
        const lit = (dx * .8 + .5 - dz * .25) / Math.sqrt(dx * dx + 1 + dz * dz), k = clamp((lit + .12) / 1.15), u = k < .5 ? k * 2 : (k - .5) * 2, from = k < .5 ? lo : mid, to = k < .5 ? mid : hi, s = u * u * (3 - 2 * u); for (let j = 0; j < 3; j++) rgb[i + j] = from[j] + (to[j] - from[j]) * s;
      }
      p.needsUpdate = g.attributes.color.needsUpdate = true;
    };
  }
  /** Three hex colours: the shadow of a fold, the cloth, and its lit side. */
  tone(...hex) { this.ink = hex.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)); this.#wake(); }
  /** Hold the surface still while something covers it. */
  hold(why, on) { on ? this.held.add(why) : this.held.delete(why); this.#wake(); }
  #wake() { if (this.raf || document.hidden || !this.on) return; this.raf = requestAnimationFrame(this.#frame); }
  #frame = now => {
    this.raf = 0; if (document.hidden || !this.on) return; this.lenis?.raf(now); const f = this.fx;
    if (f && !this.held.size && now - this.last > 30) {
      const dt = Math.min(100, now - this.last), v = this.level(); this.last = now; this.pulse = (this.pulse || 0) + ((v || 0) - (this.pulse || 0)) * .08; f.options.waveHeight = 7; // kept low: taller, and one fold hides the next, which shows as a hard edge
      f.dt = dt / 1000 * (.55 + this.pulse * .7); // so a loud song shows as quicker waves and deeper colour instead
      const c = f.camera, p = this.p; f.cameraTarget.y = f.at.look.y - p * 46; f.cameraPosition.y = f.at.cam.y + p * 70; // scrolling lifts you above the water
      if (c.oy) { c.tx = c.ox + this.tilt.x * 90; c.ty = c.oy - this.tilt.y * 60; c.tz = c.oz - this.tilt.x * 40; } this.step();
    }
    this.raf = requestAnimationFrame(this.#frame);
  };

  // ---- Scroll in 3D: the first screen leans back into the water while the folders stand up in front of you -----------
  measure() { const top = this.scroll.getBoundingClientRect().top - this.scroll.scrollTop; this.H = this.hero.offsetHeight || 1; this.V = this.scroll.clientHeight; this.shelf = [...this.flow.querySelectorAll('[data-rise]')].map(e => { const was = e.style.transform; e.style.transform = 'none'; const r = e.getBoundingClientRect(); e.style.transform = was; return { e, y: r.top - top, x: r.left }; }); this.pose(); }
  #queue() { if (this.q) return; this.q = true; requestAnimationFrame(() => { this.q = false; this.pose(); }); }
  pose() {
    const y = this.scroll.scrollTop, p = this.p = clamp(y / (this.H * .8)), s = this.hero.style; this.app.classList.toggle('mini', y > this.H * .42); this.app.classList.toggle('scrolled', y > 24);
    if (this.calm() || !this.on) { s.transform = s.opacity = ''; s.pointerEvents = ''; for (const { e } of this.shelf) { e.style.transform = e.style.opacity = ''; e.style.setProperty('--open', 1); } return; }
    s.transform = p ? `translate3d(0,${y * .42}px,0) rotateX(${p * 30}deg) scale(${1 - p * .2})` : ''; s.opacity = clamp(1.12 - p * 1.6); s.pointerEvents = p > .7 ? 'none' : '';
    const base = this.V - this.floor(); this.shelf.forEach(({ e, y: top, x }) => { const t = ease(clamp((y + base - top + 60) / (this.V * .42) - x / 4000)), r = 1 - t; e.style.transform = r > .002 ? `perspective(900px) translate3d(0,${r * 56}px,${r * -190}px) rotateX(${r * -46}deg)` : ''; e.style.opacity = .25 + t * .75; e.style.setProperty('--open', t.toFixed(3)); });
  }
  /** Room taken by the player at the bottom. On a sideways phone the player sits beside the page and takes none. */
  floor() { const r = this.dock?.getBoundingClientRect(); return r && r.top > innerHeight * .3 ? innerHeight - r.top : 0; }
}
/** Lean a card toward the mouse. */
export function lean(el) { el.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const r = el.getBoundingClientRect(); el.style.setProperty('--rx', ((e.clientY - r.top) / r.height - .5) * -11 + 'deg'); el.style.setProperty('--ry', ((e.clientX - r.left) / r.width - .5) * 13 + 'deg'); }); el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); }); return el; }
