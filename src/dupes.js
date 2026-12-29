// dupes.js: finds extra copies among files in Google Drive. It only DECIDES. Nothing here can delete.
//   1. SAME FILE   Drive keeps a fingerprint (MD5) of every file. Equal fingerprints mean equal files, whatever the name.
//   2. SAME SONG   film and song names agree AND the lengths agree. Both are needed: a sad version shares the name, not the length.
// The best copy stays: lossless first, then the biggest file.
import { parsePath, sameSong, songKey, isJukebox } from './names.js';

const lossless = f => /\.(flac|wav|aiff?)$/i.test(f.name), copyName = f => /\(\d+\)\.\w+$|\bcopy\b/i.test(f.name);
const better = (a, b) => lossless(b) - lossless(a) || b.size - a.size || copyName(a) - copyName(b) || a.path.length - b.path.length || a.path.localeCompare(b.path);
const LONG = 15 * 60; // seconds. Longer than this is a jukebox, not a song

/** files: [{id, name, path, size, md5}]. length(file) -> seconds. Returns {groups, jukebox, apart}. */
export async function findCopies(files, length, progress = () => {}) {
  const twins = new Map(); for (const f of files) { const k = f.md5 ? f.md5 + f.size : f.id; (twins.get(k) || twins.set(k, []).get(k)).push(f); }
  const units = [...twins.values()].map(l => { l.sort(better); return { f: l[0], same: l.slice(1), ...parsePath(l[0].path), long: isJukebox(l[0].name) || (!lossless(l[0]) && l[0].size > 34e6) }; });
  const shelf = new Map(), pairs = []; // only songs that start alike can match, so compare within those shelves
  for (const u of units) { if (u.long) continue; const k = songKey(u.title).slice(0, 2); (shelf.get(k) || shelf.set(k, []).get(k)).push(u); }
  for (const l of shelf.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const how = sameSong(l[i], l[j]); if (how) pairs.push([l[i], l[j], how]); }
  const ask = [...new Set(pairs.flatMap(p => [p[0], p[1]]))]; let at = 0, done = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (at < ask.length) { const u = ask[at++]; u.dur = await length(u.f); progress(++done, ask.length); } }));
  for (const u of ask) if (u.dur > LONG) u.long = true;
  const links = new Map(units.map(u => [u, []])); let apart = 0;
  for (const [a, b, how] of pairs) { if (a.long || b.long) continue; const known = a.dur && b.dur, gap = Math.abs(a.dur - b.dur), fits = known && gap <= (how === 'yes' ? Math.max(4, a.dur * .03) : 1.5); if (known && !fits) { apart++; continue; } links.get(a).push([b, fits]); links.get(b).push([a, fits]); }
  // The best copy leads. Others join only if they match the leader itself, so A~B and B~C cannot drag in a C unlike A.
  const taken = new Set(), groups = [];
  for (const u of [...units].sort((a, b) => better(a.f, b.f))) {
    if (taken.has(u)) continue; taken.add(u); const extra = u.same.map(f => ({ f, why: 'Same file', on: true }));
    for (const [v, sure] of links.get(u)) if (!taken.has(v)) { taken.add(v); extra.push({ f: v.f, dur: v.dur, why: sure ? 'Same song' : 'Looks the same, length unknown', on: sure }, ...v.same.map(f => ({ f, why: sure ? 'Same song' : 'Looks the same, length unknown', on: sure }))); }
    if (extra.length) groups.push({ keep: u.f, title: u.title, film: u.film, year: u.year, dur: u.dur, extra });
  }
  const songsOf = film => units.filter(u => !u.long && u.film && u.film === film).length;
  return { groups, apart, jukebox: units.filter(u => u.long).map(u => ({ f: u.f, dur: u.dur, film: u.film, single: songsOf(u.film) })) };
}
