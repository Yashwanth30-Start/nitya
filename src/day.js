// day.js: what each weekday starts with. The rules are in days.js. This file finds the songs, lines them up and lets you change them.
// A YouTube video becomes a "vid": an entry that can stand in the queue next to your own songs. app.js plays it with YouTube's
// player inside the Now Playing screen. Vids never enter the library, so they cannot be saved, counted or shuffled in.
import { $, h, icon, plural, toast, ib, sw } from './dom.js';
import { DAYS, OPENER, STARTS } from './days.js';
import { onPhone } from './sync.js';

const KNOWN = [OPENER, ...Object.values(STARTS).flat()];
const date = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
export function dayUI(app) {
  const { tracks, vids, P, S, sync } = app, words = t => `${t.path || t.file || ''} ${t.title} ${t.album || ''}`;
  const vid = x => { const id = 'yt:' + x.yt; if (!vids.has(id)) vids.set(id, { id, yt: x.yt, title: x.name, artist: x.by || 'YouTube', album: '', year: '', dur: 0 }); return vids.get(id); };
  /** Your best copy of a song that a rule describes. One on this phone wins, then a normal-sized MP3. */
  const find = (re, skip = new Set()) => [...tracks.values()].filter(t => re.test(words(t)) && !skip.has(t.id)).sort((a, b) => app.rank(b) - app.rank(a))[0] || null;
  /** What a weekday (0 is Sunday) starts with, as rules. What you changed yourself comes first. */
  const rules = d => P.starts[d] || (d > 0 && d < 6 ? [OPENER, ...STARTS[d]] : []);
  /** The songs of a day: tracks and vids, each once. A vid carries its stand-in. */
  function songs(d = new Date().getDay()) {
    const out = [], used = new Set(), add = t => { if (t && !used.has(t.id)) { used.add(t.id); out.push(t); } };
    for (let r of rules(d)) {
      r = { ...KNOWN.find(k => k.yt && k.yt === r.yt), ...r }; // a day you changed keeps the stand-ins of the videos it still has
      if (r.id) add(tracks.get(r.id)); else if (r.more) for (let i = 0; i < r.n; i++) add(find(r.more, used));
      else { const mine = r.own && find(r.own); if (mine) add(mine); else if (r.yt) { const v = vid(r); v.spare = r.spare || null; add(v); } else if (r.spare) add(find(r.spare, used)); }
    } return out;
  }
  /** Something of yours to play in place of a vid that cannot play now, and that is not in line anyway. */
  const spare = v => v.spare ? find(v.spare, new Set(S.queue.map(q => q.id))) : null;
  const on = (d = new Date().getDay()) => P.dayStart && tracks.size > 0 && songs(d).length > 0, due = () => on() && P.dayDone !== date();
  /** Put today's songs in front of your usual list. play: start now. Otherwise they only wait for you to press play. */
  function line(play) {
    const l = songs(); if (!l.length) return false; P.dayDone = date(); app.save(); const have = new Set(l.map(t => t.id)), rest = app.songsOf(app.src()).filter(t => !have.has(t.id));
    app.lineUp(l.map(t => t.id), (P.shuffle ? app.shuffled(rest) : rest).map(t => t.id)); if (play) app.playAt(0); return true;
  }
  /** The first of today's songs that can play with the phone locked. In the car, Play on the wheel starts the day with it. */
  const first = () => songs().map(t => t.yt ? spare(t) : t).find(Boolean);
  /** Bring your own songs for today and tomorrow onto the phone, so the day also starts without a signal. */
  async function ready() {
    if (!P.dayStart || !sync.ready) return; const d = new Date().getDay();
    for (const t of [...songs(d), ...songs((d + 1) % 7)]) { const x = t.yt ? t.spare && find(t.spare) : t; if (x && !onPhone(x)) try { await sync.fetch(x); } catch { return; } }
  }

  const names = l => l.slice(0, 2).map(t => t.title).join(', then ') + (l.length > 2 ? `, and ${l.length - 2} more` : '');

  // ---- Changing a day ----------------------------------------------------------------------------
  const clean = r => r.id ? { id: r.id } : { name: r.name, by: r.by, yt: r.yt };
  function edit(d) {
    // The rules become a plain list the first time you change something, so what you see is exactly what plays.
    const list = () => songs(d).map(t => t.yt ? clean({ yt: t.yt, name: t.title, by: t.artist }) : { id: t.id }), put = l => { P.starts = { ...P.starts, [d]: l }; app.save(); edit(d); app.refresh(); }, l = songs(d);
    const q = h('input', { class: 'field', type: 'search', placeholder: 'Find one of your songs', 'aria-label': 'Find one of your songs', oninput: () => { const w = q.value.toLowerCase().trim(); hits.replaceChildren(...(w.length < 2 ? [] : [...tracks.values()].filter(t => words(t).toLowerCase().includes(w)).slice(0, 6).map(t => h('button', { type: 'button', onclick: () => put([...list(), { id: t.id }]) }, h('span', {}, h('b', {}, t.title), h('small', {}, app.about(t))), icon('add'))))); } }), hits = h('div', { class: 'opts' });
    const u = h('input', { class: 'field', type: 'url', placeholder: 'Or paste a YouTube link', 'aria-label': 'YouTube link', onchange: async () => { const id = /(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/.exec(u.value)?.[1]; if (!id) return u.value && toast('That is not a YouTube video link.'); const j = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`).then(r => r.json()).catch(() => ({})); put([...list(), { yt: id, name: (j.title || 'YouTube video').split(/\s[|(]/)[0], by: j.author_name }]); } });
    app.sheet(`${DAYS[d].en} starts with`, h('div', { class: 'chips' }, [1, 2, 3, 4, 5, 6, 0].map(i => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(i === d), 'aria-label': DAYS[i].en, onclick: () => edit(i) }, DAYS[i].en.slice(0, 3)))),
      l.length ? h('ol', { class: 'rows' }, l.map((t, i) => h('li', { class: 'row' }, h('span', { class: 'th num' }, i + 1), h('span', { class: 't' }, h('b', {}, t.title), h('span', {}, [t.artist || t.album, t.yt ? 'YouTube, on screen' : 'your file'].filter(Boolean).join(', '))), h('div', { class: 'r' }, i > 0 && ib('up', `Move ${t.title} up`, () => { const a = list(); a.splice(i - 1, 0, a.splice(i, 1)[0]); put(a); }), ib('close', `Take out ${t.title}`, () => put(list().filter((_, j) => j !== i))))))) : h('p', { class: 'note' }, `${DAYS[d].en} has no start songs. It begins with your usual list.`),
      q, hits, u, h('p', { class: 'note' }, 'A YouTube song stops when you lock the phone. From a locked phone or the car, your own file is used instead. Put the MP3 in your Drive folder and Nitya finds it by its name and stops using YouTube for it.'),
      h('div', { class: 'btns' }, h('button', { class: 'btn main', onclick: () => app.dlg.close() }, 'Done'), P.starts[d] && h('button', { class: 'btn', onclick: () => { const s = { ...P.starts }; delete s[d]; P.starts = s; app.save(); edit(d); app.refresh(); } }, 'Back to the original')));
  }
  const settings = () => [h('h3', {}, 'Weekday start'), sw('Begin weekdays with their songs', 'The first play of the day starts with them. After that, your usual list goes on.', P.dayStart, v => { P.dayStart = v; app.save(); app.refresh(); }, 'daystart'), h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => edit(new Date().getDay() || 1) }, 'Change the songs'))];
  return { songs, spare, line, due, first, ready, names, edit, settings, on, today: date };
}
