// shelves.js: everything below the player on the home screen. Folders, old films and playlists, stood up in 3D by scene.js.
import { $, h, icon, plural, size, toast } from './dom.js';
import * as folders from './folders.js';
import { onPhone } from './sync.js';
import { sleeve } from './covers.js';
import { lean } from './scene.js';
import { PICKS } from './picks.js';

/** app: the shared things app.js hands to every screen. Returns {draw, job}. */
export function shelves(app) {
  const { tracks, lists, P, sync } = app, box = $('#shelves'); let last = '';

  const face = t => t.hasArt ? t.thumb : sleeve(t.album || t.title, t.album ? t.year : '', 240);
  /** Up to three covers, fanned like records in a crate. Different films first. */
  function fan(songs, name) {
    let n = 0; for (const c of name) n = (n * 31 + c.codePointAt(0)) % 9973; n %= songs.length; const pick = new Map(); for (const t of [...songs.slice(n), ...songs.slice(0, n)]) { // a different place in each folder, so two folders do not look the same
      if (pick.size === 3) break; const k = t.album || t.id; if (!pick.has(k)) pick.set(k, t); } const l = [...pick.values()].reverse();
    return h('span', { class: 'fan' + (l.length === 1 ? ' solo' : ''), 'aria-hidden': 'true' }, l.map(t => { const i = h('img', { src: face(t), alt: '', draggable: false }); if (t.hasArt) app.artOf(t).then(u => { i.src = u; }); return i; }));
  }
  const note = l => { const here = l.filter(onPhone).length; return here === l.length ? plural(l.length, 'song') : here ? `${plural(l.length, 'song')}, ${here} saved` : `${plural(l.length, 'song')} in Drive`; };
  const crate = (name, sub, songs, open, play) => h('article', { class: 'crate', 'data-rise': '' }, lean(h('button', { class: 'in', onclick: open }, fan(songs, name), h('b', {}, name), h('small', {}, sub))), h('button', { class: 'hit', 'aria-label': `Play ${name}`, onclick: play }, icon('play')));
  const shelf = (title, action, ...kids) => h('section', { class: 'shelf', 'aria-label': title }, h('header', {}, h('h2', {}, title), action), ...kids);
  const btn = (label, f, x = {}) => h('button', { class: 'btn' + (x.main ? ' main' : ''), onclick: f }, x.icon && icon(x.icon), label);

  /** Old films, a different eight every day, so songs you forgot about come back up. */
  function films() {
    const by = new Map(); for (const t of tracks.values()) if (t.album && app.old(t)) (by.get(t.album) || by.set(t.album, []).get(t.album)).push(t);
    const day = Math.floor(Date.now() / 864e5), rank = s => { let n = day; for (const c of s) n = (n * 33 ^ c.codePointAt(0)) >>> 0; return n; }; return [...by].filter(([, l]) => l.length > 1).sort((a, b) => rank(a[0]) - rank(b[0])).slice(0, 8);
  }
  /** A row of crates you swipe sideways. The row stands up as one piece, so its cards do not. */
  const strip = l => { for (const c of l) c.removeAttribute('data-rise'); return h('div', { class: 'crates strip', 'data-rise': '' }, l); };
  /** Your own best: the famous songs, cut into a few ready mixes. */
  function best() {
    const all = app.songsOf('best'); if (all.length < 12) return null; const away = all.filter(t => t.drive && t.here !== 2), l = PICKS.map(p => ({ p, l: app.songsOf(p.id) })).filter(x => x.l.length > 4), play = id => () => { app.toTop(); app.playSrc(id); };
    return shelf('Best of yours', away.length ? btn('Save offline', () => app.cloud.saveSheet(all, 'your best songs'), { icon: 'save' }) : null, strip([{ p: { id: 'best', name: 'All of them' }, l: all }, ...l].map(({ p, l }) => crate(p.name, plural(l.length, 'song'), l, () => app.openMix(p.id), play(p.id)))));
  }
  /** A radio dial with your years on it. The taller the line, the more songs you own from that year. */
  let year = 0;
  function dial(all) {
    const n = new Map(); for (const t of all) if (+t.year > 1900) n.set(+t.year, (n.get(+t.year) || 0) + 1); if (n.size < 5) return null;
    const ys = [...n.keys()], a = Math.floor(Math.min(...ys) / 10) * 10, z = Math.max(...ys), most = Math.max(...n.values()), W = 15; if (!n.has(year)) year = +app.S.queue[app.S.pos]?.year || [...n].sort((x, y) => y[1] - x[1])[0][0];
    const big = h('b', {}), sub = h('small', {}), one = h('button', { class: 'btn main', onclick: () => { app.toTop(); app.playSrc(String(year)); } }, icon('play'), h('span', {})), ten = h('button', { class: 'btn', onclick: () => { const d = Math.floor(year / 10) * 10; app.toTop(); app.playSrc(`${d}-${d + 9}`); } });
    const band = h('div', { class: 'band', tabIndex: 0, role: 'slider', 'aria-label': 'Year', 'aria-valuemin': a, 'aria-valuemax': z }, h('ol', {}, Array.from({ length: z - a + 1 }, (_, i) => h('li', { class: (a + i) % 10 ? '' : 'ten', style: `--n:${((n.get(a + i) || 0) / most).toFixed(3)}` }, h('i'), (a + i) % 10 === 0 && h('small', {}, a + i)))));
    const show = y => { year = y; const l = app.songsOf(String(y)), films = [...new Set(l.map(t => t.album).filter(Boolean))], d = Math.floor(y / 10) * 10; big.textContent = y; sub.textContent = l.length ? `${plural(l.length, 'song')}${films.length ? ' from ' + films.slice(0, 2).join(', ') + (films.length > 2 ? ` and ${films.length - 2} more` : '') : ''}` : 'Nothing from this year yet'; one.disabled = !l.length; one.lastChild.textContent = `Play ${y}`; ten.textContent = `All ${d}s`; ten.disabled = ![...n.keys()].some(v => v >= d && v < d + 10); band.setAttribute('aria-valuenow', y); band.setAttribute('aria-valuetext', `${y}, ${plural(l.length, 'song')}`); };
    const to = (y, soft) => band.scrollTo({ left: (Math.max(a, Math.min(z, y)) - a) * W, behavior: soft && app.scene.on ? 'smooth' : 'instant' });
    band.addEventListener('scroll', () => { const y = a + Math.round(band.scrollLeft / W); if (y !== year && y >= a && y <= z) show(y); }, { passive: true });
    band.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1, PageDown: -10, PageUp: 10 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); to(year + d); } }); band.addEventListener('click', e => { const r = band.getBoundingClientRect(); to(year + Math.round((e.clientX - r.left - r.width / 2) / W), true); });
    show(year); requestAnimationFrame(() => to(year)); return shelf('Tune by year', null, h('div', { class: 'tuner', 'data-rise': '' }, h('div', { class: 'read' }, big, sub), h('div', { class: 'window' }, band), h('div', { class: 'both' }, one, ten)));
  }
  function draw() {
    const all = [...tracks.values()]; $('#app').classList.toggle('bare', !all.length); job(); if (!all.length) { last = ''; box.replaceChildren(); return app.scene.measure(); }
    const root = folders.tree(all), top = folders.shelves(root), old = films(), away = all.filter(t => !onPhone(t)), yl = app.yt.accounts.flatMap(a => a.lists.map(l => ({ ...l, who: a.name })));
    const key = JSON.stringify([top.map(n => [n.path, n.all.length, n.all.filter(onPhone).length]), old.map(([n, l]) => [n, l.length]), [...lists.values()].map(x => [x.name, x.ids.length]), yl.map(l => [l.id, l.items.length]), P.drive, away.length, all.reduce((n, t) => n + (+t.year || 0) + (t.album ? 7 : 0), 0), app.yt.accounts.length]); if (key === last) return; last = key;
    const mine = [...lists.values()].map(x => ({ x, l: x.ids.map(i => tracks.get(i)).filter(Boolean) }));
    box.replaceChildren(...[h('div', { id: 'job' }),
      best(), dial(all),
      top.length && shelf('Folders', away.length ? btn('Save all', () => app.cloud.saveSheet(all, 'all your music'), { icon: 'save' }) : btn('Add music', app.addMusic, { icon: 'add' }), h('div', { class: 'crates' }, top.slice(0, 24).map(n => crate(n.name, note(n.all), n.all, () => app.openFolder(n.path), () => app.playSrc('dir:' + n.path)))), top.length > 24 && h('div', { class: 'btns' }, btn(`All ${top.length} folders`, () => app.openFolder(folders.open(root).path)))),
      old.length > 3 && shelf('Old films', btn('All films', () => { app.S.lib.film = app.S.lib.list = app.S.lib.mix = null; app.S.lib.tab = 'films'; app.openPanel('library', 'keep'); }), strip(old.map(([name, l]) => crate(name, [l[0].year, plural(l.length, 'song')].filter(Boolean).join(', '), l, () => app.openFilm(name), () => app.playList(l.map(t => t.id)))))),
      (mine.length || yl.length) && shelf('Playlists', null, h('div', { class: 'lines' }, mine.map(({ x, l }) => h('button', { class: 'line', 'data-rise': '', onclick: () => app.playSrc(x.id) }, icon('play'), h('span', {}, h('b', {}, x.name), h('small', {}, plural(l.length, 'song'))))), yl.slice(0, 12).map(l => h('button', { class: 'line', 'data-rise': '', onclick: () => app.ytView.open({ list: l.id }) }, icon('yt'), h('span', {}, h('b', {}, l.title), h('small', {}, `${plural(l.items.length, 'video')}, ${l.who}`)))), yl.length > 12 && h('button', { class: 'line', 'data-rise': '', onclick: () => app.ytView.open('lists') }, icon('yt'), h('span', {}, h('b', {}, `All ${yl.length} YouTube playlists`))))),
      !P.drive && h('section', { class: 'slab glass', 'data-rise': '' }, h('h2', {}, 'Your music from Google Drive'), h('p', {}, 'Link the folder you upload to, and every song in it shows up here with its folders. Play from Drive, or save folders on this phone for places with no signal.'), h('div', { class: 'btns' }, btn('Link Google Drive', () => app.cloud.drive({ choose: true }), { main: true, icon: 'cloud' }), btn('Add from this device', app.addMusic, { icon: 'add' }))),
      !app.yt.accounts.length && h('section', { class: 'slab glass', 'data-rise': '' }, h('h2', {}, 'Your YouTube playlists'), h('p', {}, 'Link one account or all of them. Songs you already own play from your files, with the screen locked and no ads.'), h('div', { class: 'btns' }, btn('Link YouTube', () => app.ytView.open('accounts'), { icon: 'yt' })))].filter(Boolean));
    job(); app.scene.measure();
  }
  /** The progress card while songs are being saved. Redrawn often, so it is kept apart from the shelves. */
  function job() {
    const slot = $('#job'); if (!slot) return; const j = sync.job, had = !!slot.firstChild; if (!j) { slot.replaceChildren(); if (had) app.scene.measure(); return; }
    const all = j.ids.length, left = sync.left.length, on = !!sync.run, line = on ? 'Keep Nitya open while it saves. You can play music meanwhile.' : sync.error || 'Paused. Nothing is lost: it goes on from here.';
    if (!had) slot.append(h('section', { class: 'slab glass' }, h('h2', {}), h('div', { class: 'gauge thin' }, h('i')), h('p', { role: 'status' }), h('div', { class: 'btns' }, h('button', { class: 'btn main', id: 'job-go', onclick: () => app.cloud.resume() }, 'Go on'), h('button', { class: 'btn', onclick: () => { sync.stop(); toast('Stopped. The songs saved so far stay on this device.'); } }, 'Stop'))));
    $('#job h2').textContent = `Saving ${j.name}: ${all - left} of ${all}`; $('#job i').style.width = (all - left) / all * 100 + '%'; $('#job p').textContent = line; $('#job-go').hidden = on; if (!had) app.scene.measure();
  }
  return { draw, job, note };
}
