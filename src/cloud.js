// cloud.js: the Google Drive screens. Linking, choosing the music folder, saving folders on the phone, clearing extra copies.
import { $, h, icon, plural, size, clock, toast } from './dom.js';
import { CLIENT_ID } from './config.js';
import * as google from './google.js';
import { listSongs, lengthOf, toBin, isThere, musicFolder, whose } from './drive.js';
import { small, onPhone, bytes } from './sync.js';
import { findCopies } from './dupes.js';
import * as store from './store.js';

export function cloud(app) {
  const { tracks, lists, P, sync, sheet, confirmIt, dlg } = app; let busy = false, D = null, shown = 40;
  const btn = (label, f, x = {}) => h('button', { class: 'btn' + (x.main ? ' main' : ''), onclick: f, disabled: x.off, id: x.id }, x.icon && icon(x.icon), label), close = f => () => { dlg.close(); f?.(); };
  const clientId = () => CLIENT_ID || P.clientId, /* the built-in ID wins, so a mistyped one on a phone cannot get stuck */
    ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : m < 2880 ? `${plural(Math.round(m / 60), 'hour')} ago` : `${Math.round(m / 1440)} days ago`; };

  // ---- Signing in ------------------------------------------------------------------------------
  /** Go to Google. `then` says what to do on return. */
  async function link(kind, then, opt = {}) {
    if (app.PREVIEW) return toast('Google cannot be linked inside this preview. Open Nitya at its own web address.', 6000); if (app.IN_TAB && !opt.anyway) return inTab(() => link(kind, then, { ...opt, anyway: true }));
    if (!clientId()) return setup(kind, then, opt); if (navigator.onLine === false) return toast('There is no connection right now.'); await app.leave(); /* leaving the page cancels unfinished writes, so wait for them */ google.signIn(kind, clientId(), { then, hint: kind !== 'youtube' && !opt.pick ? P.drive?.mail : '', ...opt });
  }
  const inTab = go => sheet('Add Nitya to your Home Screen first', h('p', { class: 'note' }, 'An iPhone keeps a Safari tab apart from the app on your Home Screen, so a link made here would not be there. Tap Share, then Add to Home Screen, and open Nitya from its icon.'), h('div', { class: 'btns' }, btn('OK', close(), { main: true }), btn('Link here anyway', close(go))));
  /** Google only answers apps that carry an ID. Whoever runs the app makes one, once, and it is free. */
  function setup(kind, then, opt) {
    const id = h('input', { class: 'field', id: 'g-id', value: clientId(), placeholder: 'xxxx.apps.googleusercontent.com', autocomplete: 'off', spellcheck: false }), a = (t, u) => h('a', { href: 'https://console.cloud.google.com/' + u, target: '_blank', rel: 'noopener' }, t), copy = v => h('span', {}, h('code', {}, v), ' ', h('button', { class: 'chip', type: 'button', onclick: () => navigator.clipboard.writeText(v).then(() => toast('Copied', 1200), () => toast('Press and hold the text to copy it.')) }, 'Copy'));
    sheet('Set up Google once', h('p', { class: 'note' }, 'Google only answers apps that carry an ID. You make one, it is free, and it serves all your Gmail accounts. A computer is easiest.'),
      h('ol', { class: 'steps' }, h('li', {}, a('Create a project', 'projectcreate'), ' and call it Nitya.'), h('li', {}, 'Press Enable on ', a('Google Drive API', 'apis/library/drive.googleapis.com'), ' and on ', a('YouTube Data API v3', 'apis/library/youtube.googleapis.com'), '.'), h('li', {}, 'Under ', a('Audience', 'auth/audience'), ', choose External. Leave it in testing, and add every Gmail you use under Test users.'),
        h('li', {}, 'Under ', a('Clients', 'auth/clients'), ', create a client of type Web application. Authorized JavaScript origin: ', copy(location.origin), ' Authorized redirect URI: ', copy(google.home())), h('li', {}, 'Paste the client ID here.')),
      h('form', { onsubmit: e => { e.preventDefault(); const v = id.value.trim(); if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(v)) return toast('A client ID ends in .apps.googleusercontent.com'); P.clientId = v; app.save(true); dlg.close(); link(kind, then, opt); } }, h('label', {}, 'Client ID', id), h('p', { class: 'note' }, 'Google then warns that it has not verified this app. That is because you made it. Press Continue.'), h('div', { class: 'btns' }, h('button', { class: 'btn main', type: 'submit' }, 'Save and sign in'), h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Later'))));
  }
  /** Something failed while talking to Google: either sign in again, or say what went wrong. */
  function failed(e, kind, then) { if (e instanceof google.SignInNeeded) return sheet('Sign in to Google again', h('p', { class: 'note' }, reason()), h('div', { class: 'btns' }, ...ways(kind, then))); toast(e.message, 8000); }

  /** Why Google is asking again, in one sentence. */
  const reason = () => google.trouble() === 'ended' ? 'Google ended the sign-in. That happens after 7 days while your Google project is still set to Testing. Publish it once and it stops.' : google.trouble() === 'secret' ? 'Google no longer accepts the client secret on this device. Copy a new one.' : 'Without a client secret, Google ends the sign-in every hour. Set it up once and it never asks again.';
  const ways = (kind, then) => [btn('Stay signed in for good', close(() => forGood(then)), { main: true }), btn('Just for an hour', close(() => link(kind, then)))];
  /** The one-time setup that ends the hourly sign-in. The secret is checked with Google before it is kept. */
  function forGood(then = { go: 'drive' }) {
    if (app.PREVIEW) return toast('Google cannot be linked inside this preview. Open Nitya at its own web address.', 6000); if (app.IN_TAB && !forGood.anyway) return inTab(() => { forGood.anyway = true; forGood(then); }); if (!clientId()) return setup('drive', then, {});
    const id = clientId(), page = p => `https://console.cloud.google.com/auth/${p}?project=${id.split('-')[0]}`, a = (t, p) => h('a', { href: page(p), target: '_blank', rel: 'noopener' }, t), v = h('input', { class: 'field', id: 'g-secret', placeholder: 'GOCSPX-…', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, required: true }), say = h('p', { class: 'note', role: 'status' }), go = h('button', { class: 'btn main', type: 'submit' }, 'Save and sign in');
    sheet('Stay signed in for good', h('p', { class: 'note' }, 'Two changes at Google, once. Use the Gmail that made the Nitya project.'), h('ol', { class: 'steps' },
      h('li', {}, 'Open ', a('Audience', 'audience'), '. Under Publishing status, press Publish app, then Confirm. If it stays in Testing, Google signs you out every 7 days.'),
      h('li', {}, 'Open ', a('Clients', 'clients'), ' and tap your Nitya client. Next to Client secrets, press Add secret and copy it. It starts with GOCSPX.'), h('li', {}, 'Come back here and paste it.')),
      h('form', { onsubmit: async e => { e.preventDefault(); const s = v.value.trim().replace(/\s+/g, ''); if (s.length < 20 || /googleusercontent/.test(s)) return void (say.textContent = 'That is not a client secret. It starts with GOCSPX and sits below the client ID.'); go.disabled = true; say.textContent = 'Checking it with Google';
        try { if (!await google.checkSecret(id, s)) { say.textContent = 'Google says this secret does not belong to your client. Copy it again. A new one can take a few minutes to start working.'; return; } google.secret({ id, secret: s }); dlg.close(); link('drive', then); } catch (x) { say.textContent = x.message; } finally { go.disabled = false; } } }, h('label', {}, 'Client secret', v), say,
        h('p', { class: 'note' }, 'It is a password, so it stays on this device and goes only to Google. Do not post it in a chat or an email. Google will warn that it has not verified this app. That is because you made it. Press Advanced, then Go to Nitya.'), h('div', { class: 'btns' }, go, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Later'))));
  }

  // ---- Linking the music folder ------------------------------------------------------------------
  async function drive({ choose = false } = {}) {
    if (!google.can('drive')) return link('drive', { go: 'drive', choose }); if (busy) return; busy = true; toast('Reading your Drive', 90000);
    try {
      const files = await listSongs(n => n && toast(`Found ${plural(n, 'song')} in Drive`, 90000)); toast('', 1);
      if (!files.length) return sheet('No songs in this Drive', h('p', { class: 'note' }, 'You may have signed in with a different Gmail from the one you upload to.'), h('div', { class: 'btns' }, btn('Use another account', close(() => { google.drop('drive'); link('drive', { go: 'drive', choose: true }, { pick: true }); }), { main: true }), btn('Close', close())));
      if (!choose && P.drive) return await adopt(files, P.drive.root); const best = musicFolder(files), n = p => files.filter(f => !p || f.path.startsWith(p + '/')).length, tops = [...new Set(files.map(f => f.path.split('/')).filter(p => p.length > 1).map(p => p[0]))], opts = [...new Set([best, ...tops, ''])].slice(0, 12);
      sheet('Which folder is your music?', h('div', { class: 'opts' }, opts.map(p => h('button', { onclick: close(() => adopt(files, p)) }, h('span', {}, h('b', {}, p || 'All of Drive'), h('small', { style: 'display:block;font-weight:400' }, plural(n(p), 'song') + (p === best && p ? ', the most music' : '')))))));
    } catch (e) { toast('', 1); failed(e, 'drive', { go: 'drive', choose }); } finally { busy = false; }
  }
  async function adopt(files, root) {
    const first = P.drive?.root !== root, r = await sync.merge(files, root); P.drive = { root, at: Date.now(), n: r.total, mail: P.drive?.mail || await whose().catch(() => '') }; setTimeout(() => sync.names(), 4000); app.save(); app.prune(); if (!app.eng.track) app.cueSrc(); app.refresh(); const away = [...tracks.values()].filter(t => !onPhone(t));
    if (sync.job) return resume(); if (first && away.length) return saveSheet(away, 'your music', `Linked ${plural(r.total, 'song')}. ${google.stays('drive') ? 'They play from Drive whenever you are online. Saving them is only for places with no signal.' : 'They play from Drive while you are signed in. Save them and they play anywhere.'}`); toast(r.fresh || r.gone ? `${plural(r.fresh, 'new song')}${r.gone ? `, ${r.gone} removed` : ''}.` : 'Nothing new in Drive.', 5000);
  }

  // ---- Saving on the phone -------------------------------------------------------------------------
  async function saveSheet(list, name, intro) {
    const need = list.filter(t => t.drive && t.here !== 2); if (!need.length) return toast('Those songs are already on this device.'); const full = need.reduce((n, t) => n + t.size, 0), slim = need.reduce((n, t) => n + small(t), 0), u = await store.usage(), free = Math.max(0, (u?.quota || 0) - (u?.usage || 0)), worth = slim < full * .9;
    const go = s => close(async () => { await sync.plan(need.map(t => t.id), name, s); app.shelves.job(); resume(); });
    sheet(`Save ${name}?`, h('p', { class: 'note' }, intro || `${plural(need.length, 'song')} from Drive. Once saved they play with no signal.`), h('div', { class: 'opts' }, worth && h('button', { onclick: go(true) }, h('span', {}, h('b', {}, `Save small, about ${size(slim)}`), h('small', { style: 'display:block;font-weight:400' }, 'Recommended. 128 kbps MP3, made on this device. In a car or on earbuds, old recordings sound the same.'))), h('button', { onclick: go(false) }, h('span', {}, h('b', {}, `Save as they are, ${size(full)}`)))),
      free && free < (worth ? slim : full) && h('p', { class: 'note' }, `This device allows about ${size(free)} more, so it will not all fit. Save a few folders instead.`), h('div', { class: 'btns' }, btn('Not now', close())));
  }
  function resume() { if (!sync.job) return; if (!google.can('drive')) return link('drive', { go: 'job' }); sync.go(); app.shelves.job(); }
  /** You tapped a song that is still in Drive and cannot be fetched now. */
  function needDrive(t) {
    const saved = [...tracks.values()].some(onPhone); if (navigator.onLine === false) return toast(`“${t.title}” is still in Drive, and there is no signal. Saved songs play.`, 5000);
    sheet('Sign in to play from Drive', h('p', { class: 'note' }, `“${t.title}” is in Drive. ${reason()}`), h('div', { class: 'btns' }, ...ways('drive', { go: 'play' }), saved && btn('Play saved songs', close(() => app.playSrc('here')))));
  }

  // ---- Settings block --------------------------------------------------------------------------------
  function settings() {
    if (!P.drive) return [h('h3', {}, 'Google Drive'), h('p', { class: 'note' }, 'Link your upload folder and its songs show up here, folder by folder.'), h('div', { class: 'btns' }, btn('Link Google Drive', () => drive({ choose: true }), { icon: 'cloud', main: true }))];
    const l = [...tracks.values()].filter(t => t.drive), kept = l.filter(t => t.here === 2), got = kept.reduce((n, t) => n + bytes(t), 0);
    return [h('h3', {}, 'Google Drive'), h('p', { class: 'note' }, `${P.drive.root || 'All of Drive'}: ${plural(l.length, 'song')}, ${kept.length} saved here (${size(got)}). Checked ${ago(P.drive.at)}.`), google.stays('drive') ? h('p', { class: 'ok' }, icon('check'), 'Signed in for good. It renews itself.') : h('div', { class: 'slab warn' }, h('b', {}, 'Google signs you out every hour'), h('p', {}, reason()), btn('Stay signed in for good', () => forGood(), { main: true, id: 'b-stay' })),
      h('div', { class: 'btns' }, btn('Check for new songs', () => drive(), { main: true }), btn('Find duplicates', openDupes, { id: 'b-dupes' }), kept.length < l.length && btn('Save all here', () => saveSheet(l, 'all your music'))),
      h('div', { class: 'btns' }, btn('Change folder', () => drive({ choose: true })), kept.length > 0 && btn('Remove saved songs', () => confirmIt(`Remove ${plural(kept.length, 'saved song')}?`, `Frees ${size(got)} on this device. They stay in Drive and in your library.`, 'Remove saved songs', async () => { for (const t of kept) if (app.eng.track !== t) await sync.forget(t); app.refresh(); })), btn('Unlink Drive', () => confirmIt('Unlink Google Drive?', 'Saved songs stay on this device. Songs that are only in Drive leave the library. Nothing in Drive changes.', 'Unlink Drive', async () => { google.revoke('drive'); google.drop('clean'); await sync.stop(); await sync.merge([], ''); P.drive = null; app.save(); app.prune(); app.refresh(); })))];
  }

  // ---- Extra copies ---------------------------------------------------------------------------------
  const keep = () => store.put('kv', 'dupes', D ? { ...D, on: [...D.on] } : null).catch(() => {});
  async function openDupes() { if (!D) { const was = await store.get('kv', 'dupes').catch(() => null); if (was) D = { ...was, on: new Set(was.on) }; } app.openPanel('dupes', 'keep'); if (!D) scan(); }
  const status = (t, p) => { const e = $('#dup-say'); if (e) { e.textContent = t; $('#dup-bar').style.width = (p || 0) * 100 + '%'; } };
  async function scan() {
    if (!google.can('drive')) return link('drive', { go: 'dupes' }); if (busy) return; busy = true; D = null; shown = 40; app.refresh();
    try {
      const root = P.drive?.root || '', files = (await listSongs(n => status(`Found ${plural(n, 'song')} in Drive`))).filter(f => !root || f.path.startsWith(root + '/')); if (!files.length) throw new Error('No songs in that folder.');
      const r = await findCopies(files, lengthOf, (a, b) => status(`Comparing lengths: ${a} of ${b}`, a / b)); D = { at: Date.now(), n: files.length, newest: Math.max(...files.map(f => f.at)), ...r, on: new Set(r.groups.flatMap(g => g.extra.filter(e => e.on).map(e => e.f.id))) }; await keep();
    } catch (e) { failed(e, 'drive', { go: 'dupes' }); } finally { busy = false; app.refresh(); }
  }
  const everything = () => [...D.groups.flatMap(g => g.extra.map(e => ({ ...e, g }))), ...D.jukebox.map(j => ({ f: j.f, g: null }))], ticked = () => everything().filter(e => D.on.has(e.f.id));
  function pDupes(b) {
    if (busy || !D) return b.replaceChildren(...(busy ? [h('p', { id: 'dup-say', role: 'status' }, 'Reading your Drive'), h('div', { class: 'gauge thin' }, h('i', { id: 'dup-bar' })), h('p', { class: 'note' }, 'Nothing is downloaded or changed. Lengths come from the first few kilobytes of each song.')] : [h('p', { class: 'note' }, 'Compares every song in your Drive folder: the exact file, then film, song name and length. You see the list before anything moves.'), h('div', { class: 'btns' }, btn('Check for duplicates', scan, { main: true }))]));
    const sum = l => l.reduce((n, e) => n + e.f.size, 0), extra = D.groups.reduce((n, g) => n + g.extra.length, 0), foot = h('div', { class: 'bar2' }), info = f => `${f.path.split('/').slice(0, -1).join(' / ')}`, kb = f => f.size < 1e7 ? (f.size / 1e6).toFixed(1) + ' MB' : size(f.size);
    const total = () => { const l = ticked(); foot.replaceChildren(btn(l.length ? `Move ${plural(l.length, 'file')} to Drive’s bin (${kb({ size: sum(l) })})` : 'Nothing ticked', bin, { main: true, off: !l.length, id: 'b-bin' })); }, tick = f => h('input', { type: 'checkbox', class: 'tick', checked: D.on.has(f.id), 'aria-label': `Remove ${f.name}`, onchange: e => { e.target.checked ? D.on.add(f.id) : D.on.delete(f.id); keep(); total(); } });
    const line = (f, why, dur) => h('label', {}, tick(f), h('span', {}, f.name, h('small', {}, [why, dur ? clock(dur) : '', info(f)].filter(Boolean).join(', '))), h('span', {}, kb(f)));
    b.replaceChildren(h('p', {}, extra ? `${plural(extra, 'extra file')} of ${plural(D.groups.length, 'song')}, among ${D.n.toLocaleString()} files. The biggest copy stays, and lossless beats MP3.` : `No duplicates among ${plural(D.n, 'song')}.`), Date.now() - D.newest < 45 * 60e3 && D.at - D.newest < 45 * 60e3 && h('p', { class: 'note' }, `The newest file arrived ${ago(D.newest)}. If your upload is still running, wait for it to end and check again.`) || '', h('div', { class: 'btns' }, btn('Check again', scan)),
      ...D.groups.slice(0, shown).map(g => h('div', { class: 'dup' }, h('b', {}, g.title + (g.film ? `, ${g.film}` : '') + (g.year ? ` (${g.year})` : '')), h('div', { class: 'kept' }, icon('check'), h('span', {}, g.keep.name, h('small', {}, ['Stays', g.dur ? clock(g.dur) : '', info(g.keep)].filter(Boolean).join(', '))), h('span', {}, kb(g.keep))), g.extra.map(e => line(e.f, e.why, e.dur)))), D.groups.length > shown ? btn(`Show ${D.groups.length - shown} more`, () => { shown += 100; app.refresh(); }) : '',
      ...(D.jukebox.length ? [h('h3', {}, 'Jukeboxes and long files'), h('p', { class: 'note' }, 'One file with many songs inside. I cannot tell which songs, so none are ticked. Tick the ones you do not want.'), h('div', { class: 'dup', style: 'border:0' }, D.jukebox.map(j => line(j.f, j.single ? `${plural(j.single, 'separate song')} from ${j.film} in Drive` : 'No separate songs found', j.dur)))] : []), D.apart ? h('p', { class: 'note' }, `${plural(D.apart, 'pair')} had the same name but a different length, so they are different recordings. Both stay.`) : '', foot); total();
  }
  function bin() {
    const l = ticked(); if (!l.length) return; if (!google.has('clean')) return sheet('Google will ask once more', h('p', { class: 'note' }, 'So far Nitya can only look at your Drive. Moving files needs permission to edit it. Nitya uses that only for the files you ticked.'), h('div', { class: 'btns' }, btn('Continue to Google', close(async () => { await keep(); link('clean', { go: 'bin' }); }), { main: true }), btn('Not now', close())));
    confirmIt(`Move ${plural(l.length, 'file')} to the bin?`, 'Drive keeps them in its bin for 30 days, and you can restore them there. The best copy of each song stays. Files on your computer are not touched, unless that folder syncs with Drive for desktop: then the copies there go too.', 'Move to bin', () => clear(l));
  }
  async function clear(l) {
    if (busy) return; busy = true; let done = 0, lost = 0, at = 0, end = null, again = []; const safe = new Map(), out = new Set(); app.refresh();
    await Promise.all([1, 2, 3, 4].map(async () => { while (at < l.length && !end) { const e = l[at++]; try {
      if (e.g) { const k = e.g.keep.id; if (!safe.has(k)) safe.set(k, isThere(k)); if (!await safe.get(k)) { lost++; continue; } } // the copy that should stay is gone: leave this one alone
      await toBin(e.f.id); out.add(e.f.id); done++; const t = tracks.get('d-' + e.f.id) || [...tracks.values()].find(t => t.drive?.id === e.f.id); if (t) { const k = e.g && [...tracks.values()].find(x => x.drive?.id === e.g.keep.id); if (t.here === 2 && k && k.here !== 2) again.push(k.id); await absorb(t, k); }
    } catch (x) { if (x.kind) end = x; else lost++; } status(`Moved ${done} of ${l.length}`, done / l.length); } }));
    for (const g of D.groups) g.extra = g.extra.filter(e => !out.has(e.f.id)); D.groups = D.groups.filter(g => g.extra.length); D.jukebox = D.jukebox.filter(j => !out.has(j.f.id)); D.n -= done; D.on = new Set([...D.on].filter(i => !out.has(i))); await keep(); busy = false; app.prune(); app.refresh();
    if (again.length) { await sync.plan(again, 'the best copies', true); resume(); } if (end) return failed(end, 'clean', { go: 'bin' }); toast(`Moved ${plural(done, 'file')} to Drive’s bin.${lost ? ` ${lost} could not be moved.` : ''}`, 7000);
  }
  /** The best copy takes over likes, plays and playlist places from the copy that leaves. */
  async function absorb(t, k) {
    if (k) { k.liked ||= t.liked; k.plays = (k.plays || 0) + (t.plays || 0); k.last = Math.max(k.last || 0, t.last || 0); k.lyrics ||= t.lyrics; k.synced ||= t.synced; if (t.old != null) k.old ??= t.old; await store.put('tracks', k.id, k); }
    for (const x of lists.values()) if (x.ids.includes(t.id)) { x.ids = [...new Set(x.ids.map(i => i === t.id && k ? k.id : i))].filter(i => i !== t.id); store.put('lists', x.id, x); } app.swap(t.id, k?.id); tracks.delete(t.id); for (const s of ['tracks', 'blobs', 'art']) store.del(s, t.id);
  }

  /** Back from Google: carry on with whatever sent you there. */
  async function back(r) {
    if (r?.kind === 'drive' && !r.error && google.can('drive') && P.drive && !P.drive.mail) whose().then(m => { if (P.drive) { P.drive.mail = m; app.save(); } }).catch(() => {}); if (google.can('drive')) setTimeout(() => sync.names(), 5000);
    if (!r || r.quiet) { if (r && sync.job && google.can('drive')) resume(); return; } if (r.error) return toast(r.error, 10000); if (r.stays) toast('Done. You stay signed in from now on.', 5000); const t = r.then || {}; if (r.kind === 'youtube') return app.ytView.read();
    if (t.go === 'dupes') { D = null; app.openPanel('dupes', 'keep'); return scan(); } if (t.go === 'bin') { await openDupes(); return bin(); } if (t.go === 'drive') return drive(t); if (t.go === 'play' && !r.stays) toast('Signed in. Tap play.', 5000); if (sync.job) resume();
  }
  /** At start, without a secret: get a new pass without a question, when the old one has run out. Resolves true when the page is leaving. */
  const renew = async () => !google.stays('drive') && !!P.drive?.mail && !app.PREVIEW && navigator.onLine !== false && !!clientId() && !google.can('drive') && google.renew(clientId(), P.drive.mail);
  return { renew, link, drive, forGood, saveSheet, resume, needDrive, settings, pDupes, openDupes, back, setup };
}
