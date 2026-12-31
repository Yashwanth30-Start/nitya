// lib-view.js: the Library and Years pages.
// FREEZE PANES: every page here has two parts. head() fills #p-fix, which never scrolls: switches, search, filters, Play. list() fills
// #p-body, which does. The top part is built once per page and only its numbers change after that, so typing in the search is never cut off.
import { $, h, icon, ib, clock, plural, size, chip } from './dom.js';
import * as folders from './folders.js';
import { fold, isJukebox } from './names.js';
import { onPhone, bytes } from './sync.js';
import { pick as mix } from './picks.js';
import { sleeve } from './covers.js';

const SHOW = [['all', 'All'], ['best', 'Best'], ['old', 'Old'], ['new', 'Newer'], ['liked', 'Liked']], SORT = [['year', 'By year'], ['title', 'By title'], ['added', 'Newest first'], ['plays', 'Most played']], TABS = [['songs', 'Songs'], ['folders', 'Folders'], ['films', 'Films'], ['lists', 'Playlists']], CHUNK = 60;
export function libView(app) {
  const { tracks, lists, P, S, sync } = app, L = S.lib, fix = $('#p-fix'), body = $('#p-body'); let key = '', grow = null;
  const refresh = () => app.refresh(), top = (y = 0) => { body.scrollTop = y; }, go = f => () => { f(); L.shown = CHUNK; refresh(); top(); };
  const head = (k, make) => { if (key !== k || !fix.firstChild) { key = k; fix.replaceChildren(...make().filter(Boolean)); } };
  const clear = () => { key = ''; fix.replaceChildren(); body.replaceChildren(); L.shown = CHUNK; };

  // ---- Parts -----------------------------------------------------------------------------------
  /** A picture that is made when it scrolls into view. Drawing 1,500 at once would freeze the list. */
  const eye = new IntersectionObserver(l => { for (const { target: i, isIntersecting } of l) if (isIntersecting) { eye.unobserve(i); i.src = i.make(); delete i.make; } }, { root: body, rootMargin: '300px' });
  const later = (make, now) => { const i = h('img', { alt: '' }); if (now) { i.src = now; return i; } /* drawn before: no wait, no flicker */ i.make = make; eye.observe(i); return i; };
  /** A list that never ends: 60 songs at first, 60 more each time you get near the bottom. make(from, to) returns the next rows. */
  const end = new IntersectionObserver(l => { if (l.some(e => e.isIntersecting)) grow?.(); }, { root: body, rootMargin: '900px' });
  function endless(ul, n, make) { let at = 0; const tail = h('li', { style: 'height:1px', 'aria-hidden': 'true' }), put = to => { to = Math.min(n, to); tail.before(...make(at, to)); at = L.shown = to; if (at >= n) { end.unobserve(tail); tail.remove(); } }; ul.append(tail); put(Math.max(CHUNK, L.shown)); grow = () => { put(at + CHUNK); if (at < n) { end.unobserve(tail); end.observe(tail); } }; if (at < n) end.observe(tail); return ul; }
  function row(t, { onplay, right = [], on, sub }) { return h('li', { class: 'row' + (on ? ' on' : ''), 'aria-current': on ? 'true' : null }, t.yt ? h('span', { class: 'th num' }, icon('yt')) : later(() => app.thumbOf(t), app.thumbNow(t)), h('button', { class: 't', onclick: onplay, 'aria-label': `Play ${t.title}` }, h('b', {}, t.title), h('span', {}, t.drive && onPhone(t) && h('i', { class: 'kept', title: 'Saved on this device' }, icon('check')), sub ?? [app.about(t), t.dur ? clock(t.dur) : ''].filter(Boolean).join(', '))), h('div', { class: 'r' }, right)); }
  const song = (t, ids, i, sub) => row(t, { on: app.shown()?.id === t.id, sub, onplay: () => app.playList(ids, i, P.shuffle), right: [ib('more', `More for ${t.title}`, () => app.menu(t))] });
  const shuffle = f => { P.shuffle = true; app.save(); app.renderModes(); f(true); };
  const playKeys = (f, off, name = '') => [ib('shuffle', `Shuffle ${name}`.trim(), () => shuffle(f)), h('button', { class: 'btn main', disabled: off, onclick: () => f() }, icon('play'), 'Play')];
  const seg = () => h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Library' }, TABS.map(([k, n]) => h('button', { role: 'tab', 'aria-selected': String(L.tab === k), onclick: go(() => { L.tab = k; L.dir = ''; }) }, n)));
  const crumb = (name, leave, f) => h('div', { class: 'crumb' }, ib('back', 'Back', leave), h('h3', {}, name), f && playKeys(f, false, name));

  // ---- Library ---------------------------------------------------------------------------------
  function library() {
    if (L.list) return oneList(); if (L.film) return oneFilm(); if (L.mix) return oneMix(); ({ songs, folders: dirs, films, lists: playlists })[L.tab]();
  }
  function songs() {
    head('songs', () => [seg(), h('div', { class: 'find' }, icon('search'), h('input', { class: 'field', id: 'lib-q', type: 'search', placeholder: 'Song, film, singer or folder', value: L.q, 'aria-label': 'Search your songs', oninput: e => { L.q = e.target.value; L.shown = CHUNK; songs(); top(); } })), h('div', { class: 'chips', id: 'lib-show' }), h('div', { class: 'tally' }, h('span', { id: 'lib-n' }), h('select', { 'aria-label': 'Sort by', onchange: e => { P.sort = e.target.value; app.save(); L.shown = CHUNK; songs(); top(); } }, SORT.map(([v, n]) => h('option', { value: v, selected: P.sort === v }, n))), playKeys(sh => app.playList(L.ids, null, sh || P.shuffle)))]); // the frozen part
    $('#lib-show').replaceChildren(...SHOW.filter(([k]) => k !== 'best' || app.songsOf('best').length > 11).map(([k, n]) => chip(n, L.show === k, go(() => { L.show = k; }))));
    const w = L.q.toLowerCase().trim(), k = fold(w); let l = L.show === 'best' ? app.songsOf('best') : [...tracks.values()]; if (w) l = l.filter(t => { const s = `${t.title} ${t.artist} ${t.album} ${t.year} ${t.path || t.file || ''}`; return s.toLowerCase().includes(w) || (k.length > 3 && fold(`${t.title} ${t.album}`).includes(k)); }); // the second test forgives spelling: Mayabazar finds Maya Bazaar
    if (L.show === 'liked') l = l.filter(t => t.liked); else if (L.show === 'old') l = l.filter(app.old); else if (L.show === 'new') l = l.filter(t => !app.old(t));
    l.sort({ added: (a, b) => b.added - a.added, title: (a, b) => a.title.localeCompare(b.title), year: (a, b) => (parseInt(a.year) || 9999) - (parseInt(b.year) || 9999) || a.title.localeCompare(b.title), plays: (a, b) => b.plays - a.plays || b.last - a.last }[P.sort]); const ids = L.ids = l.map(t => t.id);
    $('#lib-n').textContent = plural(l.length, 'song'); for (const b of fix.querySelectorAll('.tally button')) b.disabled = !l.length;
    body.replaceChildren(l.length ? endless(h('ul', { class: 'rows' }), l.length, (a, z) => l.slice(a, z).map((t, i) => song(t, ids, a + i))) : h('p', { class: 'note' }, w ? `Nothing matches “${L.q}”.` : L.show === 'liked' ? 'Songs you like appear here. Tap the heart in the player.' : L.show === 'old' ? 'No old songs found. Open the three dots on a song and mark it as one.' : 'No songs here yet.'));
  }
  /** Every film in the library as a wall of covers, oldest decade first. */
  function films() {
    head('films', () => [seg()]); const by = new Map(); for (const t of tracks.values()) if (t.album) { const k = fold(t.album); (by.get(k) || by.set(k, []).get(k)).push(t); }
    const all = [...by.values()].map(l => ({ name: l[0].album, year: +(l.find(t => t.year)?.year || 0), l: app.once(l) })).sort((a, b) => (a.year || 9999) - (b.year || 9999) || a.name.localeCompare(b.name)), eras = new Map(); for (const f of all) { const d = f.year ? Math.floor(f.year / 10) * 10 : 0; (eras.get(d) || eras.set(d, []).get(d)).push(f); }
    if (!all.length) return body.replaceChildren(h('p', { class: 'note' }, 'Films show up here once a song names its film, in its folder or inside the file.'));
    body.replaceChildren(...[...eras].flatMap(([d, l]) => [h('h3', { class: 'stick' }, d ? `${d}s` : 'Year not known', h('small', {}, plural(l.length, 'film'))), h('div', { class: 'wall' }, l.map(f => h('button', { class: 'film', 'aria-label': `${f.name}, ${plural(f.l.length, 'song')}`, onclick: () => { L.film = f.name; L.up = body.scrollTop; L.shown = CHUNK; refresh(); top(); } }, later(() => f.l.find(t => t.hasArt)?.thumb || sleeve(f.name, f.year || '', 240)), h('b', {}, f.name), h('small', {}, plural(f.l.length, 'song')))))]));
  }
  /** The songs of one film or one mix. */
  function page(name, l, { year, leave, play, k }) {
    const ids = l.map(t => t.id), away = l.filter(t => t.drive && t.here !== 2), start = play || (sh => app.playList(ids, null, sh || P.shuffle)); head(k + name, () => [crumb(name, leave, start)]);
    body.replaceChildren(h('p', { class: 'note' }, [year, plural(l.length, 'song')].filter(Boolean).join(', ')), endless(h('ul', { class: 'rows' }), l.length, (a, z) => l.slice(a, z).map((t, i) => song(t, ids, a + i, play ? null : [t.artist, t.dur ? clock(t.dur) : ''].filter(Boolean).join(', ') || t.album))), away.length ? h('div', { class: 'btns' }, h('button', { class: 'btn wide', onclick: () => app.cloud.saveSheet(away, name) }, icon('save'), 'Save offline')) : '');
  }
  function oneFilm() {
    const k = fold(L.film), l = app.once([...tracks.values()].filter(t => t.album && fold(t.album) === k)).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true })), leave = () => { L.film = null; refresh(); top(L.up || 0); }; if (!l.length) return leave(); page(l[0].album, l, { year: l.find(t => t.year)?.year, leave, k: 'film:' });
  }
  function oneMix() { const l = app.songsOf(L.mix), leave = go(() => { L.mix = null; }); if (!l.length) return leave(); page(mix(L.mix)?.name || 'Best of yours', l, { leave, play: () => app.playSrc(L.mix), k: 'mix:' }); }
  /** Folders, the way they are in Drive or on the computer. */
  function dirs() {
    const root = folders.tree(tracks.values()), base = folders.open(root), n = folders.open(folders.find(root, L.dir)) || base; if (!root.kids.size) { head('dirs', () => [seg()]); return body.replaceChildren(h('p', { class: 'note' }, 'No folders yet. Songs keep their folders when they come from Google Drive, or when you add a whole folder.'), h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: app.addMusic }, icon('add'), 'Add music'))); }
    const at = n !== base && n.path, here = folders.inOrder(n.songs), kids = folders.kids(n), away = n.all.filter(t => t.drive && t.here !== 2), kept = n.all.filter(t => t.here === 2), ids = folders.inOrder(n.all).map(t => t.id), up = at ? n.path.split('/').slice(0, -1).join('/') : '', play = () => n.path ? app.playSrc('dir:' + n.path) : app.playList(ids);
    head('dirs:' + n.path, () => [seg(), at ? crumb(n.name, go(() => { L.dir = up.length > (base.path || '').length ? up : ''; }), play) : h('div', { class: 'tally' }, h('span', {}, plural(kids.length || 1, 'folder')), playKeys(play))]);
    const line = k => h('li', { class: 'row' }, later(() => app.thumbOf(k.all[0])), h('button', { class: 't', onclick: go(() => { L.dir = k.path; }) }, h('b', {}, folders.open(k).name || k.name), h('span', {}, [k.year, app.note(k.all)].filter(Boolean).join(', '))), h('div', { class: 'r' }, ib('play', `Play ${k.name}`, () => app.playSrc('dir:' + k.path)))), sids = here.map(t => t.id);
    body.replaceChildren(h('p', { class: 'note' }, [n.year, app.note(n.all)].filter(Boolean).join(', ')), away.length + kept.length ? h('div', { class: 'btns' }, away.length > 0 && h('button', { class: 'btn', id: 'b-save', onclick: () => app.cloud.saveSheet(n.all, at ? n.name : 'all your music') }, icon('save'), 'Save here'), kept.length > 0 && h('button', { class: 'btn', onclick: () => app.confirmIt(`Remove ${plural(kept.length, 'saved song')}?`, `Frees ${size(kept.reduce((x, t) => x + bytes(t), 0))} on this device. They stay in Drive and in your library.`, 'Remove saved songs', async () => { for (const t of kept) if (app.eng.track !== t) await sync.forget(t); refresh(); }) }, 'Remove saved')) : '',
      endless(h('ul', { class: 'rows' }), kids.length + here.length, (a, z) => Array.from({ length: z - a }, (_, i) => { const j = a + i; return j < kids.length ? line(kids[j]) : song(here[j - kids.length], sids, j - kids.length); })));
  }
  const newList = ids => app.ask('New playlist', 'Name', '', 'Create playlist', v => app.keepList(v, ids));
  function playlists() {
    head('lists', () => [seg(), h('div', { class: 'tally' }, h('span', { id: 'lib-n' }), h('button', { class: 'btn main', onclick: () => newList([]) }, icon('add'), 'New playlist'))]); $('#lib-n').textContent = plural(lists.size, 'playlist');
    body.replaceChildren(h('ul', { class: 'rows' }, [...lists.values()].map(x => { const l = x.ids.map(i => tracks.get(i)).filter(Boolean); return h('li', { class: 'row' }, later(() => l[0] ? app.thumbOf(l[0]) : sleeve(x.name, '', 112)), h('button', { class: 't', onclick: go(() => { L.list = x.id; }) }, h('b', {}, x.name), h('span', {}, plural(l.length, 'song'))), h('div', { class: 'r' }, l.length > 0 && ib('play', `Play ${x.name}`, () => app.playSrc(x.id)))); })), !lists.size ? h('p', { class: 'note' }, 'Make one for the morning drive. It then shows on the home screen.') : '');
  }
  function oneList() {
    const x = lists.get(L.list); if (!x) { L.list = null; return library(); } const ids = x.ids.filter(i => tracks.has(i)), keep = v => { x.ids = v; app.keepList(x); }; head('list:' + x.id + x.name, () => [crumb(x.name, go(() => { L.list = null; }), () => app.playSrc(x.id))]);
    const ul = h('ul', { class: 'rows' }, ids.map((id, i) => { const t = tracks.get(id); return row(t, { on: app.eng.track?.id === id, onplay: () => app.playList(ids, i, P.shuffle), right: [ib('close', `Remove ${t.title} from this playlist`, () => keep(ids.filter((_, j) => j !== i))), ib('grip', `Move ${t.title}. Use up and down arrows`, null, { class: 'grip' })] }); })); app.sortable(ul, (i, j) => keep(app.move([...ids], i, j)));
    body.replaceChildren(ids.length ? ul : h('p', { class: 'note' }, 'Empty. In Songs, open the three dots on a song and choose Add to playlist.'), h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => app.ask('Rename playlist', 'Name', x.name, 'Rename', v => { x.name = v; app.keepList(x); }) }, 'Rename'), h('button', { class: 'btn', onclick: () => app.confirmIt(`Delete “${x.name}”?`, 'The songs stay in your library.', 'Delete playlist', () => { L.list = null; app.dropList(x); }) }, 'Delete')));
  }

  // ---- Years -----------------------------------------------------------------------------------
  const Y = S.years; let memo = { key: '' };
  /** How many songs you own from each year, one copy of each. */
  function count() { let sum = 0; for (const t of tracks.values()) sum += +t.year || 0; const k = tracks.size + '|' + sum; if (memo.key === k) return memo.n; const by = new Map(), n = new Map(); for (const t of tracks.values()) if (+t.year > 1900 && !isJukebox(t.file || '')) (by.get(+t.year) || by.set(+t.year, []).get(+t.year)).push(t); for (const [y, l] of by) n.set(y, app.once(l).length); memo = { key: k, n }; return n; }
  const era = () => Y.year ? String(Y.year) : `${Y.ten}-${Y.ten + 9}`;
  /** The decades, and the ten years of the chosen one. pick(year or null) is called when you tap one. */
  function dial(pick, live = true) {
    const n = count(), tens = [...new Set([...n.keys()].map(y => Math.floor(y / 10) * 10))].sort((a, b) => a - b); if (!tens.length) return null; if (!tens.includes(Y.ten)) Y.ten = tens.includes(1990) ? 1990 : tens.reduce((a, b) => Math.abs(b - 1990) < Math.abs(a - 1990) ? b : a);
    const ys = Array.from({ length: 10 }, (_, i) => Y.ten + i), most = Math.max(...ys.map(y => n.get(y) || 0)), sum = d => { let s = 0; for (let y = d; y < d + 10; y++) s += n.get(y) || 0; return s; };
    return [h('div', { class: 'decades', role: 'group', 'aria-label': 'Decades' }, tens.map(d => chip(`${d}s`, d === Y.ten && !(live && Y.year), () => { Y.ten = d; Y.year = null; pick(null); }, { 'data-ten': d })).map((c, i) => (c.append(h('small', {}, sum(tens[i]))), c))),
      h('div', { class: 'ten', role: 'group', 'aria-label': `Years of the ${Y.ten}s` }, ys.map(y => h('button', { type: 'button', disabled: !n.get(y), 'aria-pressed': live ? String(Y.year === y) : null, 'aria-label': `${live ? '' : 'Play '}${y}, ${plural(n.get(y) || 0, 'song')}`, onclick: () => { if (live) Y.year = Y.year === y ? null : y; pick(y); } }, h('b', {}, y), h('small', {}, plural(n.get(y) || 0, 'song')), h('i', { style: `--n:${(n.get(y) || 0) / (most || 1)}` }))))];
  }
  /** Bring the chosen decade into view in its row. */
  const nudge = box => { const c = box?.querySelector('[aria-pressed=true]') || box?.querySelector(`[data-ten="${Y.ten}"]`); if (c) box.scrollLeft = Math.max(0, c.offsetLeft - (box.clientWidth - c.offsetWidth) / 2); };
  function years() {
    const d = dial(() => { L.shown = CHUNK; years(); top(); }); key = ''; if (!d) { fix.replaceChildren(); return body.replaceChildren(h('p', { class: 'note' }, 'Years show up here once your songs name them, in a folder such as “Siva 1989” or inside the file.')); }
    const l = app.songsOf(era()), ids = l.map(t => t.id), name = Y.year ? String(Y.year) : `${Y.ten}s`, old = fix.querySelector('.decades')?.scrollLeft; // l is sorted by year
    fix.replaceChildren(...d, h('div', { class: 'tally' }, h('span', {}, h('b', { style: 'color:var(--ink)' }, name), `, ${plural(l.length, 'song')}`), playKeys(sh => app.playSrc(era(), sh), !l.length, name))); const row = fix.querySelector('.decades'); if (old != null) row.scrollLeft = old; else nudge(row);
    const rows = []; let y = 0; const n = count(); l.forEach((t, i) => { if (!Y.year && +t.year !== y) { y = +t.year; rows.push(() => h('li', { class: 'stick' }, String(y0(t)), h('small', {}, plural(n.get(+t.year) || 0, 'song')))); } rows.push(() => song(t, ids, i, [t.album, t.artist, t.dur ? clock(t.dur) : ''].filter(Boolean).slice(0, 2).join(', '))); });
    body.replaceChildren(endless(h('ul', { class: 'rows years' }), rows.length, (a, z) => rows.slice(a, z).map(f => f())));
  }
  const y0 = t => t.year;
  return { library, years, clear, row, later, dial, era, nudge, newList };
}
