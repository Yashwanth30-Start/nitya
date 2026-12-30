// google.js: signing in to Google, for Drive and for each YouTube account.
// HOW IT WORKS: the app sends you to Google's own page. You choose an account there and Google sends you back here with a
// pass (an access token) in the address after the #. The app never sees your password. The pass lasts about one hour.
// WHY A FULL PAGE AND NOT A POP-UP: an app on the iPhone Home Screen loses contact with pop-ups, so the answer never arrives.
const S = 'https://www.googleapis.com/auth/';
export const SCOPE = {
  drive: S + 'drive.readonly',     // look and download only
  clean: S + 'drive',              // needed to move extra copies to the bin, and asked for only when you press that button
  youtube: S + 'youtube.readonly', // likes and playlists, look only
};
export const home = () => location.origin + location.pathname.replace(/index\.html$/, ''); // must match the address registered at Google exactly
const box = (s, k, v) => { try { if (v === undefined) return JSON.parse(s.getItem(k) || 'null'); v === null ? s.removeItem(k) : s.setItem(k, JSON.stringify(v)); } catch { return null; } };
// WHERE THE PASS IS KEPT. An iPhone closes a sleeping app within minutes, and with it everything in sessionStorage. That is why
// the next song could not be fetched after reopening. So the look-only Drive pass stays on this device until its hour is over.
// The passes that can move files (clean) or read YouTube still go when the app closes.
const live = p => Object.fromEntries(Object.entries(p || {}).filter(([, v]) => v?.until > Date.now()));
const passes = () => ({ ...live(box(localStorage, 'nitya-pass')), ...live(box(sessionStorage, 'nitya-pass')) });
const keep = p => { const { drive, ...rest } = p; box(localStorage, 'nitya-pass', drive ? { drive } : null); box(sessionStorage, 'nitya-pass', rest); };

export function token(kind) { const p = passes(), t = kind === 'drive' && !(p.drive?.until > Date.now()) ? p.clean : p[kind]; return t?.until > Date.now() ? t.token : null; }
/** Do we hold a pass for exactly this permission? */
export const has = kind => passes()[kind]?.until > Date.now();
export function drop(kind) { const p = passes(); for (const k of kind === 'drive' ? ['drive', 'clean'] : [kind]) delete p[k]; keep(p); }
/** Milliseconds until the pass runs out. */
export const left = kind => Math.max(0, (passes()[kind]?.until || 0) - Date.now());
/** Leave for Google. `then` is handed back when you return, so the app can carry on where it was. */
export function signIn(kind, clientId, { hint, then = null, pick = false, quiet = false } = {}) {
  const state = crypto.randomUUID(); box(localStorage, 'nitya-ask', { state, kind, then, quiet, at: Date.now() });
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: home(), response_type: 'token', scope: SCOPE[kind], state, ...(pick ? { prompt: 'select_account' } : quiet ? { prompt: 'none' } : {}), ...(hint ? { login_hint: hint } : {}) });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
}
/** A new pass without a question. Google sends you straight back when you are still signed in there and said yes before.
 *  It leaves the page for a second, so it is only done as the app opens. If Google ever fails to send you back, or says no,
 *  this remembers it and stops trying, so it can never lock you out of the app. */
export async function renew(clientId, hint) {
  const was = box(localStorage, 'nitya-quiet'); if (was?.off > Date.now()) return false;
  if (was?.gone) { box(localStorage, 'nitya-quiet', { off: Date.now() + 30 * 864e5 }); return false; } // left last time and never came back
  try { await fetch('https://accounts.google.com/generate_204', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout?.(1500) }); } catch { return false; } // no real signal: stay in the app
  box(localStorage, 'nitya-quiet', { gone: Date.now() }); signIn('drive', clientId, { hint, quiet: true }); return true;
}
/** Call once at start. Returns null, or {kind, then, error}. */
export function returned() {
  const h = new URLSearchParams(location.hash.slice(1)); if (!h.has('state') || !(h.has('access_token') || h.has('error'))) return null;
  history.replaceState(null, '', location.pathname + location.search); // take the pass out of the address bar at once
  const ask = box(localStorage, 'nitya-ask'); box(localStorage, 'nitya-ask', null);
  // `state` proves this answer belongs to a question WE asked. Without the check, a stranger's link could plant their account here.
  if (!ask || ask.state !== h.get('state') || Date.now() - ask.at > 15 * 60e3) return { error: 'That sign-in did not start in this window, so it was ignored. Open Nitya from its icon and try again.' };
  const { kind, then } = ask; if (ask.quiet) { box(localStorage, 'nitya-quiet', h.has('error') ? { off: Date.now() + 12 * 36e5 } : null); if (h.has('error')) return { kind, then, quiet: true }; } if (h.has('error')) return { kind, then, error: h.get('error') === 'access_denied' ? 'Google was not given permission. If it said access is blocked, add that Gmail under Test users.' : 'Google said: ' + h.get('error') };
  if (!(h.get('scope') || SCOPE[kind]).split(' ').includes(SCOPE[kind])) return { kind, then, error: 'The box next to the permission was not ticked at Google. Link again and tick it.' };
  const p = passes(); p[kind] = { token: h.get('access_token'), until: Date.now() + (+h.get('expires_in') || 3600) * 1000 - 60e3 }; keep(p); if (!ask.quiet) box(localStorage, 'nitya-quiet', null); return { kind, then, quiet: ask.quiet };
}
/** Tell Google to cancel the pass. */
export function revoke(kind) { const t = token(kind); if (t) fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(t) }).catch(() => {}); drop(kind); }

export class SignInNeeded extends Error { constructor(kind) { super('Sign in to Google again to go on.'); this.kind = kind; } }
/** fetch() with the pass attached. Waits and tries again when Google is busy or the signal drops. */
export async function ask(kind, url, opt = {}, tries = 4) {
  for (let i = 0; ; i++) {
    const t = token(kind); if (!t) throw new SignInNeeded(kind); let r = null;
    try { r = await fetch(url, { ...opt, headers: { ...opt.headers, Authorization: 'Bearer ' + t } }); } catch (e) { if (e.name === 'AbortError' || i >= tries - 1) throw e.name === 'AbortError' ? e : new Error('No connection to Google.'); }
    if (r?.ok) return r; if (r?.status === 401) { drop(kind); throw new SignInNeeded(kind); }
    if (r) { const j = await r.json().catch(() => ({})), why = j.error?.errors?.[0]?.reason || '', busy = r.status === 429 || r.status >= 500 || /rateLimit/i.test(why); if (!busy || i >= tries - 1) { const e = new Error((j.error?.message || 'Google answered with error ' + r.status).replace(/<[^>]+>/g, '')); e.status = r.status; e.why = why; throw e; } }
    await new Promise(ok => setTimeout(ok, 500 * 2 ** i + Math.random() * 300));
  }
}
