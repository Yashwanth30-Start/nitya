// google.js: signing in to Google, for Drive and for each YouTube account.
// TWO WAYS IN, and the app picks by itself:
//   WITHOUT A CLIENT SECRET  Google hands over a pass (an access token) that dies after one hour. Then you sign in again.
//   WITH A CLIENT SECRET     Google also hands over a refresh token. It does not run out. Whenever the pass is old, the app swaps
//                            the refresh token for a new pass with one quiet request, even while the phone is locked.
// WHERE THE SECRET LIVES: you paste it into the app once, and it stays in this device's storage. It is never in the code and never
// on GitHub, because this website is public. It goes to one address only: Google's own.
// WHY A FULL PAGE AND NOT A POP-UP: an app on the iPhone Home Screen loses contact with pop-ups, so the answer never arrives.
const S = 'https://www.googleapis.com/auth/', TOKEN = 'https://oauth2.googleapis.com/token';
export const SCOPE = {
  drive: S + 'drive.readonly',     // look and download only
  clean: S + 'drive',              // needed to move extra copies to the bin, and asked for only when you press that button
  youtube: S + 'youtube.readonly', // likes and playlists, look only
};
export const home = () => location.origin + location.pathname.replace(/index\.html$/, ''); // must match the address registered at Google exactly
const box = (s, k, v) => { try { if (v === undefined) return JSON.parse(s.getItem(k) || 'null'); v === null ? s.removeItem(k) : s.setItem(k, JSON.stringify(v)); } catch { return null; } };

// ---- Passes: good for an hour ------------------------------------------------------------------
// The look-only Drive pass stays on this device until its hour is over, because an iPhone closes a sleeping app within minutes and
// everything in sessionStorage goes with it. Passes that can move files (clean) or read YouTube go when the app closes.
const live = p => Object.fromEntries(Object.entries(p || {}).filter(([, v]) => v?.until > Date.now()));
const passes = () => ({ ...live(box(localStorage, 'nitya-pass')), ...live(box(sessionStorage, 'nitya-pass')) });
const keep = p => { const { drive, ...rest } = p; box(localStorage, 'nitya-pass', drive ? { drive } : null); box(sessionStorage, 'nitya-pass', rest); };
const put = (kind, j) => { const p = passes(); p[kind] = { token: j.access_token, until: Date.now() + (+j.expires_in || 3600) * 1000 - 60e3 }; keep(p); return p[kind].token; };

export function token(kind) { const p = passes(), t = kind === 'drive' && !(p.drive?.until > Date.now()) ? p.clean : p[kind]; return t?.until > Date.now() ? t.token : null; }
/** Do we hold a pass for exactly this permission, or can we get one without asking? */
export const has = kind => passes()[kind]?.until > Date.now() || !!tokens()[kind];
export function drop(kind) { const p = passes(); for (const k of kind === 'drive' ? ['drive', 'clean'] : [kind]) delete p[k]; keep(p); }
/** Milliseconds until the music stops being fetchable. With a refresh token: never. */
export const left = kind => stays(kind) ? Infinity : Math.max(0, (passes()[kind]?.until || 0) - Date.now());

// ---- Staying signed in ---------------------------------------------------------------------------
/** {id, secret}: the client secret you pasted, and the client ID it belongs to. */
export const secret = v => { if (v !== undefined) why = ''; return box(localStorage, 'nitya-key', v); };
let why = ''; /** Why renewing stopped: '', 'ended' or 'secret'. */ export const trouble = () => why;
const tokens = v => box(localStorage, 'nitya-stay', v) || {}; // kind -> refresh token. YouTube accounts are kept as "youtube:<channel>"
const from = kind => kind === 'drive' && !tokens().drive && tokens().clean ? 'clean' : kind;
/** Can this permission renew itself? */
export const stays = kind => why !== 'secret' && !!(secret()?.secret && tokens()[from(kind)]);
/** Can we talk to Google for this right now, or after one quiet renewal? */
export const can = kind => !!token(kind) || stays(kind);
/** After reading a YouTube account: file its refresh token under that account, so several accounts can stay linked. */
export const nameAccount = id => { const t = tokens(); if (t.youtube) { t['youtube:' + id] = t.youtube; delete t.youtube; tokens(t); } };
export const forgetAccount = id => { const t = tokens(); if (t['youtube:' + id]) cancel(t['youtube:' + id]); delete t['youtube:' + id]; tokens(t); };
const post = async body => { const r = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }), j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error_description || j.error || 'Google answered with error ' + r.status), { code: j.error || r.status }); return j; };
/** Is this secret the right one? Ask Google to refresh nonsense: a wrong secret is refused for the secret, a right one for the nonsense. */
export async function checkSecret(id, value) { try { await post({ client_id: id, client_secret: value, refresh_token: 'check', grant_type: 'refresh_token' }); return true; } catch (e) { if (e.code === 'invalid_client' || /secret/i.test(e.message)) return false; if (e.code === 'invalid_grant') return true; throw new Error('Google could not be reached. Check the connection and try again.'); } }

const asking = new Map(); // one renewal at a time: ten songs asking at once share one answer
/** Get a new pass with the refresh token. Resolves to the pass, or null when you must sign in. Throws only when there is no signal. */
export function renewPass(kind) {
  const k = from(kind), key = secret(), t = tokens()[k]; if (!key?.secret || !t) return Promise.resolve(null); if (asking.has(k)) return asking.get(k);
  const go = post({ client_id: key.id, client_secret: key.secret, refresh_token: t, grant_type: 'refresh_token' }).then(j => { why = ''; return put(k.split(':')[0], j); }, e => {
    if (e.code === 'invalid_grant') { const all = tokens(); delete all[k]; tokens(all); why = 'ended'; return null; } // you took the permission back at Google, or the app is still in "Testing", where Google ends it after 7 days
    if (e.code === 'invalid_client') { why = 'secret'; return null; } throw new Error('No connection to Google.');
  }).finally(() => asking.delete(k)); asking.set(k, go); return go;
}
/** Called often. Renews when less than ten minutes are left, so a song never has to wait for it. */
export const stay = async kind => { if (stays(kind) && navigator.onLine !== false && (passes()[from(kind)]?.until || 0) - Date.now() < 6e5) await renewPass(kind).catch(() => {}); };

// ---- Signing in ----------------------------------------------------------------------------------
const url64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** Leave for Google. `then` is handed back when you return, so the app can carry on where it was. */
export async function signIn(kind, clientId, { hint, then = null, pick = false, quiet = false } = {}) {
  const state = crypto.randomUUID(), key = secret(), code = !quiet && !!key?.secret && key.id === clientId, proof = code ? url64(crypto.getRandomValues(new Uint8Array(48))) : null;
  box(localStorage, 'nitya-ask', { state, kind, then, quiet, proof, at: Date.now() });
  // PKCE: we send a fingerprint of `proof` now and `proof` itself later, so a stolen code is worth nothing to anyone else.
  const more = code ? { response_type: 'code', access_type: 'offline', prompt: pick ? 'select_account consent' : 'consent', code_challenge: url64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(proof))), code_challenge_method: 'S256' } : { response_type: 'token', ...(pick ? { prompt: 'select_account' } : quiet ? { prompt: 'none' } : {}) };
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: clientId, redirect_uri: home(), scope: SCOPE[kind], state, ...more, ...(hint ? { login_hint: hint } : {}) }));
}
/** Without a secret: a new pass without a question. Google sends you straight back when you are still signed in there and said yes
 *  before. It leaves the page for a second, so it is only done as the app opens. If Google ever fails to send you back, or says no,
 *  this remembers it and stops trying, so it can never lock you out of the app. */
export async function renew(clientId, hint) {
  const was = box(localStorage, 'nitya-quiet'); if (was?.off > Date.now()) return false;
  if (was?.gone) { box(localStorage, 'nitya-quiet', { off: Date.now() + 30 * 864e5 }); return false; } // left last time and never came back
  try { await fetch('https://accounts.google.com/generate_204', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout?.(1500) }); } catch { return false; } // no real signal: stay in the app
  box(localStorage, 'nitya-quiet', { gone: Date.now() }); signIn('drive', clientId, { hint, quiet: true }); return true;
}
/** Call once at start. Resolves to null, or {kind, then, error}. The first line runs at once, so the pass leaves the address bar immediately. */
export function returned() {
  const code = new URLSearchParams(location.search), h = code.has('state') && (code.has('code') || code.has('error')) ? code : new URLSearchParams(location.hash.slice(1)); if (!h.has('state') || !(h.has('access_token') || h.has('error') || h.has('code'))) return null;
  history.replaceState(null, '', location.pathname);
  const ask = box(localStorage, 'nitya-ask'); box(localStorage, 'nitya-ask', null);
  // `state` proves this answer belongs to a question WE asked. Without the check, a stranger's link could plant their account here.
  if (!ask || ask.state !== h.get('state') || Date.now() - ask.at > 15 * 60e3) return { error: 'That sign-in did not start in this window, so it was ignored. Open Nitya from its icon and try again.' };
  const { kind, then } = ask; if (ask.quiet) { box(localStorage, 'nitya-quiet', h.has('error') ? { off: Date.now() + 12 * 36e5 } : null); if (h.has('error')) return { kind, then, quiet: true }; } if (h.has('error')) return { kind, then, error: h.get('error') === 'access_denied' ? 'Google was not given permission. If it said access is blocked, add that Gmail under Test users.' : 'Google said: ' + h.get('error') };
  if (!(h.get('scope') || SCOPE[kind]).split(' ').includes(SCOPE[kind])) return { kind, then, error: 'The box next to the permission was not ticked at Google. Link again and tick it.' };
  if (!ask.quiet) box(localStorage, 'nitya-quiet', null);
  if (h.has('code')) return swap(h.get('code'), ask); put(kind, { access_token: h.get('access_token'), expires_in: h.get('expires_in') }); return { kind, then, quiet: ask.quiet };
}
/** Trade the code for a pass and a refresh token. */
async function swap(code, { kind, then, proof }) {
  const key = secret(); try { const j = await post({ client_id: key.id, client_secret: key.secret, code, code_verifier: proof, redirect_uri: home(), grant_type: 'authorization_code' }); put(kind, j); if (j.refresh_token) tokens({ ...tokens(), [kind]: j.refresh_token }); why = ''; return { kind, then, stays: !!j.refresh_token }; }
  catch (e) { return { kind, then, error: e.code === 'invalid_client' ? 'Google did not accept the client secret. Copy it again in Settings.' : 'The sign-in did not finish: ' + e.message }; }
}
const cancel = t => fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(t) }).catch(() => {});
/** Tell Google to cancel the permission, and forget it here. */
export function revoke(kind) { const all = tokens(), ks = kind === 'drive' ? ['drive', 'clean'] : [kind], t = ks.map(k => all[k]).find(Boolean) || token(kind); if (t) cancel(t); for (const k of ks) delete all[k]; tokens(all); drop(kind); }

export class SignInNeeded extends Error { constructor(kind) { super('Sign in to Google again to go on.'); this.kind = kind; } }
/** fetch() with the pass attached. Renews an old pass, and tries again when Google is busy or the signal drops. */
export async function ask(kind, url, opt = {}, tries = 4) {
  for (let i = 0, fresh = false; ; i++) {
    let t = token(kind), r = null; if (!t) try { t = await renewPass(kind); } catch (e) { if (i >= tries - 1) throw e; } if (opt.signal?.aborted) throw opt.signal.reason; if (!t && !stays(kind)) throw new SignInNeeded(kind);
    if (t) try { r = await fetch(url, { ...opt, headers: { ...opt.headers, Authorization: 'Bearer ' + t } }); } catch (e) { if (e.name === 'AbortError' || opt.signal?.aborted || i >= tries - 1) throw e.name === 'AbortError' ? e : new Error('No connection to Google.'); }
    if (r?.ok) return r; if (r?.status === 401) { drop(kind); if (fresh || !stays(kind)) throw new SignInNeeded(kind); fresh = true; continue; } // the pass ended early: get another one, once
    if (r) { const j = await r.json().catch(() => ({})), why = j.error?.errors?.[0]?.reason || '', busy = r.status === 429 || r.status >= 500 || /rateLimit/i.test(why); if (!busy || i >= tries - 1) { const e = new Error((j.error?.message || 'Google answered with error ' + r.status).replace(/<[^>]+>/g, '')); e.status = r.status; e.why = why; throw e; } }
    if (!t && i >= tries - 1) throw new SignInNeeded(kind); await new Promise(ok => setTimeout(ok, 500 * 2 ** i + Math.random() * 300));
  }
}
