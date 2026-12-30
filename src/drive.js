// drive.js: the few things the app asks of Google Drive: list the songs, read one, and move one to the bin.
import { ask } from './google.js';
import { AUDIO } from './library.js';
import { probe } from './probe.js';

const API = 'https://www.googleapis.com/drive/v3/files', FOLDER = 'application/vnd.google-apps.folder';
/** Every song you own in Drive, with its folder path. A thousand files per request, so 2,000 songs take three. */
export async function listSongs(progress = () => {}) {
  const files = [], dirs = new Map(); let page = '';
  do {
    const q = new URLSearchParams({ q: `trashed=false and 'me' in owners and (mimeType contains 'audio/' or mimeType='${FOLDER}')`, fields: 'nextPageToken,files(id,name,mimeType,size,md5Checksum,parents,createdTime)', pageSize: 1000, orderBy: 'folder,name', ...(page && { pageToken: page }) }), j = await (await ask('drive', API + '?' + q)).json();
    for (const f of j.files || []) if (f.mimeType === FOLDER) dirs.set(f.id, f); else if (AUDIO.test(f.name) || f.mimeType.startsWith('audio/')) files.push(f);
    page = j.nextPageToken || ''; progress(files.length);
  } while (page);
  const where = new Map(), path = (id, deep = 0) => { if (where.has(id)) return where.get(id); const d = dirs.get(id); if (!d || deep > 40) return ''; const up = path(d.parents?.[0], deep + 1), p = (up ? up + '/' : '') + d.name.replace(/\//g, '-'); where.set(id, p); return p; };
  return files.map(f => { const d = path(f.parents?.[0]), name = f.name.replace(/\//g, '-'); return { id: f.id, name, path: (d ? d + '/' : '') + name, size: +f.size || 0, md5: f.md5Checksum || '', type: f.mimeType, at: Date.parse(f.createdTime) || 0 }; });
}
/** The whole song. `got` hears how many bytes have arrived, so the screen can show it. */
export async function download(id, signal, got) {
  const r = await ask('drive', `${API}/${encodeURIComponent(id)}?alt=media`, { signal }); if (!got || !r.body?.getReader) return r.blob();
  const parts = [], from = r.body.getReader(); let n = 0; for (;;) { const { done, value } = await from.read(); if (done) return new Blob(parts, { type: r.headers.get('content-type') || '' }); parts.push(value); got(n += value.length); }
}
/** Just the start of a file, where the song's own name and film are written. */
export const peek = async (id, n = 12288) => (await ask('drive', `${API}/${encodeURIComponent(id)}?alt=media`, { headers: { Range: `bytes=0-${n - 1}` } })).blob();
/** Which Gmail this is, so the next sign-in needs no choosing. It stays on this device. */
export const whose = async () => (await (await ask('drive', 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).json()).user?.emailAddress || '';
/** Song length, from the first few kilobytes. */
export const lengthOf = f => probe(async (a, b) => new Uint8Array(await (await ask('drive', `${API}/${encodeURIComponent(f.id)}?alt=media`, { headers: { Range: `bytes=${a}-${b - 1}` } })).arrayBuffer()), f.size).catch(e => { if (e.kind) throw e; return 0; });
/** Is this file still in Drive, and not in the bin? Asked before the other copies of a song leave. */
export const isThere = async id => { try { return (await (await ask('clean', `${API}/${encodeURIComponent(id)}?fields=id,trashed`)).json()).trashed === false; } catch (e) { if (e.kind) throw e; return false; } };
/** Move to the bin. Drive keeps it there for 30 days, so this can be undone at drive.google.com. */
export const toBin = id => ask('clean', `${API}/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' });
/** The folder that holds most of the music: go down while one folder still has nine tenths of the songs. */
export function musicFolder(files) {
  let at = ''; for (;;) { const n = new Map(), here = files.filter(f => !at || f.path.startsWith(at + '/')); for (const f of here) { const rest = f.path.slice(at ? at.length + 1 : 0).split('/'); if (rest.length > 1) n.set(rest[0], (n.get(rest[0]) || 0) + 1); }
    const top = [...n].sort((a, b) => b[1] - a[1])[0]; if (!top || top[1] < here.length * .9) return at; at = at ? at + '/' + top[0] : top[0]; if (n.size === 1 && here.every(f => f.path.slice(at.length + 1).indexOf('/') < 0)) return at; }
}
