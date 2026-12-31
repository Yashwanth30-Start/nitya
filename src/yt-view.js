// yt-view.js: the YouTube screen. Three pages: likes sorted by day, playlists, and the linked accounts.
import { $, h, icon, clock, plural, toast, chip, sw } from './dom.js';
import { DAYS, OPENING, classify } from './days.js';
import { isOld } from './library.js';
import { owned } from './youtube.js';
import * as google from './google.js';
import { SignInNeeded } from './google.js';
import * as store from './store.js';

export function ytView(app) {
  const { yt, P, tracks, lists } = app, v = $('#yt'), Y = { tab: 'likes', which: 'morning', busy: '', list: null }; let screen, own = { key: '' };
  const today = () => new Date().getDay(), text = t => [t.title, t.album, t.file].join(' '), playlists = () => yt.accounts.flatMap(a => a.lists.map(l => ({ ...l, who: a.name })));
  const cover = () => { app.layers(); app.scene.hold('yt', !v.hidden); };
  function open(to) { app.pause(); app.closePlayer(); app.closePanel(); if (to?.list) { Y.tab = 'lists'; Y.list = to.list; } else if (to) { Y.tab = to; Y.list = null; } v.hidden = false; cover(); draw(); if (yt.player && P.awake) yt.awake(true); $('#yt h2').focus({ preventScroll: true }); }
  function close() { yt.stop(); yt.awake(false); v.hidden = true; cover(); $('.tab[data-panel=youtube]').focus({ preventScroll: true }); }
  function play(l, i = 0) { if (!l.length) return toast('Nothing to play in this list yet.'); if (P.awake) yt.awake(true); yt.play(screen, l, i).catch(e => toast(e.message, 5000)); }
  /** Play your own files instead: works with the screen locked, and there are no ads. */
  const mineNow = (l, inOrder) => { close(); inOrder ? app.playList(l.map(t => t.id), null, false) : app.playList(l.map(t => t.id)); };
  const savedFor = d => { const l = [...tracks.values()].filter(t => classify(text(t))?.day === d); if (!l.length) return l; const o = [...tracks.values()].find(t => OPENING.test(text(t))); return o ? [o, ...l.filter(t => t !== o)] : l; };
  function mineIn(l, key) { key += '|' + tracks.size + '|' + l.length; if (own.key !== key) { const m = owned(l, [...tracks.values()]); own = { key, m, list: [...new Set(l.map(x => m.get(x.id)).filter(Boolean))] }; } return own; }
  const both = (n, c) => { const i = icon(n); i.setAttribute('class', c); return i; };
  const btn = (label, f, x = {}) => h('button', { class: 'btn' + (x.main ? ' main' : ''), id: x.id, disabled: x.off, onclick: f }, x.icon && icon(x.icon), label);

  /** Read an account after signing in to it. */
  async function read() {
    open('accounts'); Y.busy = 'Reading your account'; draw();
    try { const a = await yt.sync(t => { Y.busy = t; const e = $('#y-say'); if (e) e.textContent = t; }); google.nameAccount(a.id); Y.busy = ''; toast(`${a.name}: ${plural(a.likes.length, 'like')} and ${plural(a.lists.length, 'playlist')}.`, 6000); Y.tab = a.lists.length ? 'lists' : 'likes'; app.refresh(); }
    catch (e) { Y.busy = e instanceof SignInNeeded ? 'The sign-in ran out. Link the account again.' : e.why === 'quotaExceeded' ? 'Google’s daily limit for this app is used up. It starts fresh at midnight Pacific time.' : /accessNotConfigured/i.test(e.why || '') ? 'YouTube Data API v3 is not switched on in your Google project. Enable it, wait a few minutes and try again.' : e.message; } draw();
  }
  const add = () => app.cloud.link('youtube', { go: 'yt' }, { pick: true });
  /** Read an account again. With a client secret set up, no sign-in is needed. */
  const again = async a => { if (!google.stays('youtube:' + a.id)) return add(); try { if (await google.renewPass('youtube:' + a.id)) return read(); } catch (e) { return toast(e.message); } add(); };
  /** Every few days, quietly: new likes and playlists come in by themselves. YouTube's rules want old lists refreshed anyway. */
  async function fresh() { for (const a of [...yt.accounts]) if (Date.now() - a.at > 3 * 864e5 && google.stays('youtube:' + a.id)) try { if (await google.renewPass('youtube:' + a.id)) { await yt.sync(); app.refresh(); } } catch { /* next time */ } }

  function songs(l, key) {
    const m = mineIn(l, key), n = m.list.length;
    return [n > 0 && h('div', { class: 'btns' }, btn(`Play ${n} from my files`, () => mineNow(m.list), { main: true, icon: 'play', id: 'y-own' }), btn('Save as playlist', () => app.ask('Save as playlist', 'Name', playlists().find(p => p.id === Y.list)?.title || 'From YouTube', 'Save playlist', name => { const x = { id: 'l' + Date.now(), name, ids: m.list.map(t => t.id) }; lists.set(x.id, x); store.put('lists', x.id, x); toast(`Saved ${plural(n, 'song')} as ${name}`); app.refresh(); }))), n > 0 && h('p', { class: 'note' }, `You own ${n} of these ${l.length}. Your files keep playing with the screen locked, and have no ads.`),
      h('div', { class: 'btns' }, btn(`${n ? 'Play all on YouTube' : 'Play'} (${l.length})`, () => play(l), { main: !n, icon: 'play', id: 'y-go', off: !l.length }), btn('Shuffle', () => play(app.shuffled(l)), { icon: 'shuffle', off: !l.length })),
      h('ul', { class: 'rows' }, l.slice(0, 200).map((x, i) => h('li', { class: 'row' + (yt.queue[yt.pos]?.id === x.id ? ' on' : '') }, h('button', { class: 't', onclick: () => play(l, i) }, h('b', {}, x.title), h('span', {}, [x.by, x.dur ? clock(x.dur) : '', x.audio == null ? '' : x.audio ? 'audio' : 'video'].filter(Boolean).join(', '))), h('div', { class: 'r' }, m.m.has(x.id) && h('span', { class: 'pill' }, 'Yours'), h('a', { class: 'ib', href: 'https://music.youtube.com/watch?v=' + encodeURIComponent(x.id), target: '_blank', rel: 'noopener', 'aria-label': `Open ${x.title} in YouTube Music` }, icon('yt')))))), !l.length && h('p', { class: 'note' }, 'No liked songs match this yet.')];
  }
  const pages = {
    likes() {
      const d = Y.which === 'morning' ? today() : typeof Y.which === 'number' ? Y.which : null, l = yt.list(Y.which === 'old' ? x => isOld({ title: x.title, artist: x.by }, P.before) === true : Y.which, today(), P.audioFirst), mine = d == null ? [] : savedFor(d), pick = w => () => { Y.which = w; draw(); };
      return [h('nav', { class: 'week', 'aria-label': 'Days of the week' }, [1, 2, 3, 4, 5, 6, 0].map(i => h('button', { class: i === today() ? 'is-today' : '', 'aria-pressed': String(i === d), 'aria-label': `${DAYS[i].en}, ${DAYS[i].deity}${i === today() ? ', today' : ''}`, onclick: pick(i === today() ? 'morning' : i) }, DAYS[i].en.slice(0, 3), h('small', { lang: 'te' }, DAYS[i].te.replace(/వారం$/, ''))))),
        h('div', { class: 'chips' }, chip('Old songs', Y.which === 'old', pick('old')), chip('All likes', Y.which === 'likes', pick('likes'))), d != null && h('h3', {}, `${DAYS[d].en}: ${DAYS[d].deity}`),
        mine.length > 0 && h('div', { class: 'btns' }, btn(`Play ${plural(mine.length, 'saved song')} instead`, () => mineNow(mine, true), { icon: 'play' })), ...songs(l, 'likes' + Y.which)];
    },
    lists() {
      const one = playlists().find(p => p.id === Y.list); if (one) { const l = one.items.filter(x => !yt.bad.has(x.id)); return [h('div', { class: 'btns' }, btn('All playlists', () => { Y.list = null; draw(); }, { icon: 'back' })), h('h3', {}, one.title), h('p', { class: 'note' }, `${plural(one.items.length, 'video')}, ${one.who}`), ...songs(l, one.id)]; }
      return yt.accounts.flatMap(a => [h('h3', {}, a.name), a.lists.length ? h('div', { class: 'lines' }, a.lists.map(l => h('button', { class: 'line', onclick: () => { Y.list = l.id; draw(); $('#y-list').scrollTop = 0; } }, icon('queue'), h('span', {}, h('b', {}, l.title), h('small', {}, plural(l.items.length, 'video')))))) : h('p', { class: 'note' }, 'No playlists with songs in them.')]);
    },
    accounts() {
      const url = h('input', { class: 'field', id: 'y-link', type: 'url', placeholder: 'Paste a playlist link', 'aria-label': 'YouTube playlist link' }), some = yt.accounts.length > 0;
      return [h('h3', {}, some ? 'Linked accounts' : 'Link your YouTube accounts'), some ? h('ul', { class: 'rows' }, yt.accounts.map(a => h('li', { class: 'row acct' }, h('span', { class: 't' }, h('b', {}, a.name), h('span', {}, a.likes.length || a.lists.length ? `${plural(a.likes.length, 'like')}, ${plural(a.lists.length, 'playlist')}` : 'Older than 30 days, so YouTube’s rules had it cleared. Read it again.')), h('div', { class: 'r' }, btn('Read again', () => again(a)), btn('Remove', () => app.confirmIt(`Remove ${a.name}?`, 'Its list is deleted from this device. Nothing changes on YouTube.', 'Remove account', async () => { google.forgetAccount(a.id); await yt.forget(a.id); draw(); app.refresh(); }))))))
        : h('p', { class: 'note' }, 'Reads the likes and every playlist of each account you link. It can look, and it cannot change anything.'),
        h('p', { class: 'note', id: 'y-say', role: 'status' }, Y.busy), h('div', { class: 'btns' }, btn(some ? 'Add another account' : 'Link a YouTube account', add, { main: true, icon: 'add', id: 'y-add', off: app.PREVIEW })),
        h('h3', {}, 'Play a playlist link'), h('p', { class: 'note' }, 'Works for any public or unlisted playlist, with no sign-in.'), h('form', { style: 'margin-top:10px', onsubmit: e => { e.preventDefault(); if (P.awake) yt.awake(true); yt.playLink(screen, url.value).catch(e => toast(e.message, 6000)); } }, url, h('div', { class: 'btns' }, h('button', { class: 'btn', type: 'submit', disabled: app.PREVIEW }, icon('play'), 'Play playlist'))),
        h('h3', {}, 'Playing'), sw('Audio uploads first', 'Still-picture uploads use far less data than music videos.', P.audioFirst, x => { P.audioFirst = x; app.save(); }, 'y-af'), sw('Keep the screen on', 'YouTube only plays while it is on screen.', P.awake, x => { P.awake = x; app.save(); if (yt.player) yt.awake(x); }, 'y-aw'),
        h('p', { class: 'note', style: 'margin-top:14px' }, 'Ads and the screen having to stay on are YouTube’s rules for every app outside YouTube Premium. If you have Premium, the button next to a song opens it in YouTube Music.')];
    },
  };
  function draw() {
    if (!screen) {
      screen = h('div', { class: 'screen', id: 'yt-screen' }, h('p', {}, app.PREVIEW ? 'YouTube cannot load inside this preview. It works at Nitya’s own web address.' : 'YouTube plays here, on screen.'));
      v.replaceChildren(h('header', {}, h('h2', { tabIndex: -1 }, 'YouTube'), h('button', { class: 'btn', onclick: close }, icon('back'), 'Back to my music')), screen, h('div', { class: 'drive' }, h('div', { class: 'names' }, h('b', { id: 'y-t' }, 'Nothing playing'), h('span', { id: 'y-a' })), h('div', { class: 'keys' }, h('button', { class: 'ib big', 'aria-label': 'Previous', onclick: () => yt.prev() }, icon('prev')), h('button', { class: 'playkey two-icons', id: 'y-play', 'aria-label': 'Play', 'data-on': 'false', onclick: () => yt.player ? yt.toggle() : $('#y-go')?.click() }, both('play', 'a'), both('pause', 'b')), h('button', { class: 'ib big', 'aria-label': 'Next', onclick: () => yt.next() }, icon('next')))), h('div', { class: 'ytlist', id: 'y-list' }));
    }
    const any = yt.accounts.some(a => a.likes.length || a.lists.length), tab = any ? Y.tab : 'accounts', go = (n, t) => chip(n, tab === t, () => { Y.tab = t; Y.list = null; draw(); $('#y-list').scrollTop = 0; });
    $('#y-list').replaceChildren(...[any && h('div', { class: 'chips' }, go('Likes by day', 'likes'), go('Playlists', 'lists'), go('Accounts', 'accounts')), ...pages[tab]()].filter(Boolean));
  }
  yt.addEventListener('state', () => { const p = yt.state === 'playing', b = $('#y-play'); if (!b) return; b.dataset.on = p; b.setAttribute('aria-label', p ? 'Pause' : 'Play'); });
  yt.addEventListener('song', e => { $('#y-t').textContent = e.detail.title; $('#y-a').textContent = e.detail.by; if (yt.accounts.length && Y.tab !== 'accounts') { const t = $('#y-list').scrollTop; draw(); $('#y-list').scrollTop = t; } });
  yt.addEventListener('skip', e => toast(e.detail.blocked ? 'Its owner only allows that one on YouTube. Skipping.' : 'That video would not play. Skipping.'));
  document.addEventListener('visibilitychange', () => { if (document.hidden || v.hidden) return; if (P.awake && yt.keep) yt.awake(true); if (P.autoResume) setTimeout(() => yt.resume(), 600); });
  setInterval(() => { if (!v.hidden && Y.tab === 'likes' && Y.which === 'morning') draw(); }, 600000); // a new day after midnight
  return { open, close, read, fresh };
}
