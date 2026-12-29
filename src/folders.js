// folders.js: turns song paths such as "Old Songs/Donga Ramudu 1955/01.mp3" back into folders you can open.
import { folderName } from './names.js';

/** Build the tree. Each node: {path, name, year, kids, songs, all}. `all` counts every song below it. */
export function tree(tracks) {
  const root = { path: '', name: '', kids: new Map(), songs: [], all: [] };
  for (const t of tracks) {
    const parts = (t.path || '').split('/').slice(0, -1); if (!parts.length) continue; let n = root; root.all.push(t);
    for (const p of parts) { const path = n.path ? n.path + '/' + p : p; if (!n.kids.has(p)) n.kids.set(p, { path, ...folderName(p), kids: new Map(), songs: [], all: [] }); n = n.kids.get(p); n.all.push(t); } n.songs.push(t);
  }
  return root;
}
/** Skip levels that hold nothing but one folder, such as "Annamayya/Annamayya". */
export const open = n => { while (n && n.kids.size === 1 && !n.songs.length) n = [...n.kids.values()][0]; return n; };
export function find(root, path) { let n = root; if (path) for (const p of path.split('/')) { n = n?.kids.get(p); if (!n) return null; } return n; }
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const kids = n => [...n.kids.values()].sort((a, b) => byName.compare(a.name, b.name));
export const inOrder = l => [...l].sort((a, b) => byName.compare(a.path, b.path));
/** The folders worth showing first: go down until there is a choice to make. */
export const shelves = root => { const n = open(root); return n ? n.kids.size ? kids(n) : n.path ? [n] : [] : []; };
