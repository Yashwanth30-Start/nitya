// orbit.js: the ring of songs on the home screen. Two layers lie on top of each other:
//   THE PICTURE  glass cards, drawn by stage.js with three.js.
//   THE BUTTONS  real page buttons, invisible, each exactly on its card. They make taps, the keyboard and VoiceOver work.
// Both ask the same function, orbit() in stage.js, where a card is, so they can never drift apart. The swipe itself is the
// phone's own sideways scrolling: nothing feels smoother than that. Without 3D the buttons show themselves and are the cards.
import { $, h } from './dom.js';
import { orbit, onScreen } from './stage.js';

export function orbitUI(app) {
  const { S, P, calm, get } = app, flow = $('#flow'), box = $('#shrine'), scroll = $('#scroll');
  let slots = [], ghosts = [], near = new Set(), asked = false, idle, press = false, last = { x: 0, at: 0, v: 0 }, step = 120, G = { cx: 0, cy: 0, rx: 1, ry: 1, rz: 1, w: 0, mid: 0 };
  const at = () => flow.scrollLeft / step, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /** How big the ring is on this screen. */
  function size() {
    const W = box.clientWidth, H = box.clientHeight; if (!W) return; const w = clamp(Math.min(W * .64, H * .74), 120, 340), ry = clamp((H - w * .62) / 2.1, 24, 160), low = H - 8 - ry * 1.22 - w * .295; /* the front card stands on the bottom edge, the ring rises behind it */ step = Math.round(clamp(W * .34, 96, 190)); box.style.setProperty('--w', w + 'px'); box.style.setProperty('--step', step + 'px');
    let y = 0; for (let e = box; e && e !== scroll; e = e.offsetParent) y += e.offsetTop; G = { w, ry, rx: Math.min(W * (app.split.matches ? .33 : .40), w * 1.3), rz: w * 1.25, cx: scroll.offsetLeft + parseFloat(getComputedStyle(scroll).paddingLeft) + W / 2, cy: y + low, mid: y + H / 2 };
  }
  /** Fill the ring from the queue. Every song gets a slot, but only the few near the front get a button: 3,000 at once would choke a phone. */
  function draw() {
    const old = new Map([...flow.children].map(l => [l.dataset.k, l])), n = S.queue.length; $('.none')?.remove(); if (!n) { slots = ghosts = []; near = new Set(); flow.replaceChildren(); return; }
    const slot = (q, i, ghost) => { const key = (ghost ? 'g' : '') + q.k, li = old.get(key) || h('li', { 'data-k': key, class: ghost ? 'ghost' : '', 'aria-hidden': ghost ? 'true' : null }); if (li.id0 !== q.id) { li.replaceChildren(); li.id0 = q.id; } li.at = i; li.q = q; li.track = get(q.id); if (ghost) li.style.setProperty('--i', i); return li; };
    slots = S.queue.map((q, i) => slot(q, i)); ghosts = [];
    if (P.repeat === 'all' && n > 5) for (let j = 1; j <= 4; j++) ghosts.push(slot(S.queue[n - j], -j, true), slot(S.queue[j - 1], n + j - 1, true)); // the queue is a loop, so the last songs show left of the first
    flow.replaceChildren(...slots, ...ghosts); size(); centre(S.pos, true); pose();
  }
  function dress(li) { const t = li.track; li.append(h('button', { class: 'card', tabIndex: -1, 'aria-label': `Play ${t.title}`, onclick: e => tap(li, e) }, h('span', { class: 'cap' }, h('b', {}, t.title), h('span', { class: 'by' }, app.about(t))))); if (!app.scene.live) app.artOf(t).then(u => li.firstChild?.prepend(h('img', { src: u, alt: '', draggable: false }))); }
  /** Throw a song's button away, so it is made again with its new name. */
  const redo = t => { for (const li of [...slots, ...ghosts]) if (!t || li.track === t) li.replaceChildren(); wish(); };
  /** The front card has three painted keys. Anywhere else on it opens the player. Any other card comes to the front and plays. */
  function tap(li, e) {
    const i = S.queue.indexOf(li.q); if (i < 0) return; if (Math.abs(li.at - at()) > .5 || i !== S.pos) return app.playAt(i); if (!e.detail) return app.toggle(); // e.detail is 0 for the Enter key
    const r = li.firstChild.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; if (y < .66) return app.openPlayer(); x < .4 ? app.prev() : x > .6 ? app.next(false) : app.toggle();
  }
  function centre(i, jump) { if (i >= 0) flow.scrollTo({ left: i * step, behavior: jump || calm.matches ? 'instant' : 'smooth' }); }
  const wish = () => { if (!asked) { asked = true; requestAnimationFrame(pose); } };
  /** Put the buttons on their cards. */
  function pose() {
    asked = false; if (!G.w) return; const x = at(), c = Math.round(x), W = innerWidth, H = innerHeight, now = new Set([...slots.slice(Math.max(0, c - 5), c + 6), ...ghosts].filter(li => Math.abs(li.at - x) <= 4.4 && li.track));
    for (const li of near) if (!now.has(li) && li.firstChild) li.firstChild.style.visibility = 'hidden'; near = now;
    for (const li of near) {
      if (!li.firstChild) dress(li); const d = li.at - x, b = li.firstChild, p = orbit(d, G), s = onScreen(p, G, W, H), k = p.size * s.k / G.w; b.style.visibility = 'visible'; li.style.zIndex = Math.round(200 + p.z / 4 + p.near * 40);
      b.style.transform = `translate(${(s.x - G.cx - d * step).toFixed(1)}px,${(s.y - G.mid).toFixed(1)}px) scale(${k.toFixed(3)})`; if (!app.scene.live) { b.style.opacity = p.alpha; b.style.filter = p.far > .02 ? `brightness(${(1 - p.far * .5).toFixed(2)})` : ''; }
    }
    const front = slots[c]; if (front?.firstChild) front.firstChild.setAttribute('aria-label', front.at === S.pos ? 'Open the player' : `Play ${front.track.title}`);
  }
  /** What stage.js must draw of the ring at this moment. */
  function view() {
    const x = at(), t = performance.now(), dt = (t - last.at) / 1000; if (dt > .004) { last.v = dt < .25 ? (x - last.x) / dt : 0; last.x = x; last.at = t; } const on = app.on();
    return { home: G, x, speed: last.v, press, near: [...near].map(li => ({ key: li.dataset.k, at: li.at, t: li.track, info: { title: li.track.title, by: app.about(li.track), tube: !!li.track.yt }, state: li.at !== S.pos ? 'off' : on ? 'on' : 'pause' })) };
  }
  flow.addEventListener('pointerdown', () => { press = true; app.scene.touch(); }); for (const e of ['pointerup', 'pointercancel', 'pointerleave']) flow.addEventListener(e, () => { press = false; });
  flow.addEventListener('scroll', () => { app.scene.touch(); wish(); clearTimeout(idle); idle = setTimeout(() => centre(S.pos), 7000); }, { passive: true }); // look around, and after seven seconds it comes back to the song that plays
  flow.addEventListener('keydown', e => { const c = Math.round(at()), d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (e.shiftKey) return; if (d) { e.preventDefault(); e.stopPropagation(); centre(clamp(c + d, 0, S.queue.length - 1)); } else if (e.key === 'Enter' && e.target === flow) { e.preventDefault(); c === S.pos ? app.toggle() : app.playAt(c); } });
  new ResizeObserver(() => { size(); centre(S.pos, true); pose(); }).observe(box);
  return { draw, centre, pose, redo, view, size };
}
