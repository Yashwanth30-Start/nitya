// scene.js: runs the 3D picture (stage.js, made with three.js), the smooth scroll (Lenis) and the motion tied to scrolling.
// EVERYTHING HERE IS DECORATION. If 3D fails to load, or the phone asks for less motion, the app works the same without it.
// BATTERY: it draws 30 times a second, and every frame while you touch it. It stops when the app is hidden, when a page covers it,
// or when you turn it off.
import { Stage } from './stage.js';
const add = f => new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('vendor/' + f, import.meta.url); s.onload = ok; s.onerror = () => no(new Error('3D did not load')); document.head.append(s); });
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ease = t => 1 - (1 - t) ** 3;

export class Scene {
  /** back: element behind everything. scroll: the scrolling box. flow: its content. hero: the first screen. calm(): true for less motion.
   *  view(dt): what the stage should show right now. art(t): a cover's address. changed(): 3D came or went. */
  constructor({ back, scroll, flow, hero, app, calm, view, art, changed }) { Object.assign(this, { back, scroll, flow, hero, app, calm, view, art, changed }); this.held = new Set(); this.tilt = { x: 0, y: 0 }; this.p = 0; this.last = 0; this.shelf = []; this.stir = 0; this.sky = 'dusk';
    scroll.addEventListener('scroll', () => this.#queue(), { passive: true }); new ResizeObserver(() => this.measure()).observe(flow); new ResizeObserver(() => { this.measure(); }).observe(scroll); new ResizeObserver(() => { this.fx?.size(); this.touch(); }).observe(back);
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') this.tilt = { x: e.clientX / innerWidth - .5, y: e.clientY / innerHeight - .5 }; }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.lost) { this.lost = false; this.#open(); } this.#wake(); });
  }
  /** True while the cards on screen are the 3D ones. */
  get live() { return !!this.fx; }
  async start() { if (this.calm()) return this.stop(); this.on = true; try { if (!window.Lenis) await add('lenis.min.js'); this.#glide(); if (!window.THREE) await add('three.min.js'); if (this.on) this.#open(); } catch { /* no 3D here: the painted background and plain cards stay */ } this.#wake(); }
  stop() { this.on = false; this.lenis?.destroy(); this.lenis = null; this.#clear(); this.pose(); }
  #clear() { const f = this.fx; if (!f) return; this.fx = null; this.back.classList.remove('live'); this.app.classList.remove('gl'); try { f.destroy(); } catch { /* already gone */ } this.changed?.(); }
  // Lenis smooths the mouse wheel. A finger keeps the iPhone's own scrolling, which is already smooth and never lags.
  #glide() { if (!this.lenis && window.Lenis) this.lenis = new Lenis({ wrapper: this.scroll, content: this.flow, lerp: .09, wheelMultiplier: .9 }); }
  #open() {
    if (this.fx || !window.THREE) return; let f; try { f = new Stage(this.back, window.THREE, { lost: () => { this.lost = true; this.#clear(); } }); } catch { this.back.replaceChildren(); return; }
    f.art = this.art; f.tone(this.sky, true); this.fx = f; this.last = performance.now(); this.#render(.016); this.back.classList.add('live'); this.app.classList.add('gl'); this.changed?.();
  }
  /** Go to another sky, by name. */
  tone(id) { this.sky = id; this.fx?.tone(id); this.touch(2500); }
  /** Something moved: draw every frame for a moment. */
  touch(ms = 500) { this.stir = Math.max(this.stir, performance.now() + ms); this.#wake(); }
  /** A push through the wave of light. */
  pulse(n) { this.fx?.pulse(n); this.touch(1200); }
  /** Hold the picture still while something covers it. */
  hold(why, on) { on ? this.held.add(why) : this.held.delete(why); this.#wake(); }
  #wake() { if (this.raf || document.hidden || !this.on) return; this.raf = requestAnimationFrame(this.#frame); }
  #render(dt) { this.fx.draw(dt, { ...this.view(dt), p: this.p, y: this.scroll.scrollTop, tilt: this.tilt }); }
  #frame = now => {
    this.raf = 0; if (document.hidden || !this.on) return; this.lenis?.raf(now); const f = this.fx;
    if (f && !this.held.size && (now < this.stir || f.moving || now - this.last > 30)) { const dt = (now - this.last) / 1000; this.last = now; this.#render(dt); }
    this.raf = requestAnimationFrame(this.#frame);
  };

  // ---- Scroll in 3D: the ring opens and flies past you, the sun goes down, and the shelves stand up one by one -----------
  measure() { const top = this.scroll.getBoundingClientRect().top - this.scroll.scrollTop; this.H = this.hero.offsetHeight || 1; this.V = this.scroll.clientHeight; this.shelf = [...this.flow.querySelectorAll('[data-rise]')].map(e => { const was = e.style.transform; e.style.transform = 'none'; const r = e.getBoundingClientRect(); e.style.transform = was; return { e, y: r.top - top, x: r.left }; }); this.pose(); }
  #queue() { this.stir = performance.now() + 300; if (this.q) return; this.q = true; requestAnimationFrame(() => { this.q = false; this.pose(); }); }
  pose() {
    const y = this.scroll.scrollTop; this.p = clamp(y / (this.H * .85)); this.app.classList.toggle('scrolled', y > 24); const still = this.calm() || !this.on, base = this.V - (this.foot?.offsetHeight || 0);
    this.shelf.forEach(({ e, y: top, x }) => { if (still) { e.style.transform = e.style.opacity = ''; return e.style.setProperty('--open', 1); } const t = ease(clamp((y + base - top + 60) / (this.V * .42) - x / 4000)), r = 1 - t; e.style.transform = r > .002 ? `perspective(900px) translate3d(0,${r * 56}px,${r * -190}px) rotateX(${r * -46}deg)` : ''; e.style.opacity = .25 + t * .75; e.style.setProperty('--open', t.toFixed(3)); });
  }
}
/** Lean a card toward the mouse. */
export function lean(el) { el.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const r = el.getBoundingClientRect(); el.style.setProperty('--rx', ((e.clientY - r.top) / r.height - .5) * -11 + 'deg'); el.style.setProperty('--ry', ((e.clientX - r.left) / r.width - .5) * 13 + 'deg'); }); el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); }); return el; }
