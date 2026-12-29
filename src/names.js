// names.js: reads the film, year and song out of a file's name and folder, and decides if two names mean the same song.
// WHY: old collections name things differently. "064_DongaRamudu(1955)_002_Cherasala.mp3" and
// "Old Songs/Donga Ramudu 1955/05 Cherasala Paalaina.mp3" are one song, but no two words in them line up.
import { tidy } from './tags.js';

const YEAR = /(?:^|\D)((?:19[2-9]|20[0-4])\d)(?!\d)/;
/** "ChallaniVennalalo" -> "Challani Vennalalo" */
const camel = s => s.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(\p{L})\(/gu, '$1 (').replace(/\s{2,}/g, ' ').trim();
// Folders that say where songs are kept, not which film they are from.
const SHELF = /^(cd|dis[ck]|vol(ume)?|part)\s*\d*$|^(my )?(music|songs?|audios?|mp3s?|flac|wav|downloads?|old|new|telugu|hindi|tamil|others?|misc|collections?|itunes|media|hits|favou?rites|old songs?|new folder)\W*(\(?\d+\)?|songs?|collections?|hits)?$/i;
const SINGERS = /ghantasala|susheela|suseela|balu|balasubra|janaki|jikki|rafi|kishore|mukesh|lata|asha bhosle|chitra|yesudas/i;

/** Clean a folder name for the screen: "Annamayya (1997) - FLAC - [www.Site.com]" -> {name: 'Annamayya', year: '1997'} */
export function folderName(raw) {
  const s = tidy(String(raw).replace(/[-–\s]*\b(flac|mp3|m4a|wav|acd ?rip|\d{2,3}\s?kbps)\b[-–\s]*/gi, m => m === raw ? m : ' ')), year = YEAR.exec(s)?.[1] || '';
  const name = camel(s.replace(/[([]?(?:19[2-9]|20[0-4])\d(?!\d)[)\]]?/, ' ').replace(/[([]\s*[)\]]/g, ' ').replace(/(\p{L})-(\p{L})/gu, '$1 $2').replace(/[\s\-–'_]+$/g, '').trim());
  return { name: name || s || String(raw), year };
}
/** What a path can tell us before the file is even downloaded. */
export function parsePath(path) {
  const parts = path.split('/').filter(Boolean), raw = parts.pop().replace(/\.[^.]+$/, ''), up = parts.reverse(); let film = '', year = '', title = '', singer = '';
  const m = /^\d{1,4}[\s_.-]+(.+?)[\s_]*\((\d{4})\)[\s_.-]+(?:\d{1,3}[\s_.-]+)*(.+)$/.exec(raw); // 064_DongaRamudu(1955)_002_Cherasala
  if (m) { film = camel(tidy(m[1])); year = m[2]; title = m[3]; }
  else title = tidy(raw).replace(/^(?:track\s*)?\d{1,3}(?:[\s.\-–)]+|(?=\p{Lu}))/iu, '');
  title = camel(tidy(title)) || tidy(raw) || raw;
  for (const d of up) { const f = folderName(d); if (SINGERS.test(d) && !f.year) singer ||= f.name; if (film || SHELF.test(d.trim().replace(/'+$/, '')) || (SINGERS.test(d) && !f.year)) continue; film = f.name; year ||= f.year; }
  if (film) { const cut = title.split(/\s+[-–|]\s+/); if (cut.length > 1) { const rest = cut.filter(c => fold(c) !== fold(film)); if (rest.length && rest.length < cut.length) title = rest.join(' - '); } }
  return { title, film, year, singer: /ghantasala/i.test(singer) ? 'Ghantasala' : singer };
}

/** One spelling for sounds that Telugu and Hindi names spell many ways: Thodi/Todi, Shaavukaru/Savukaru, Neeve/Nive. */
export const fold = s => String(s || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '').replace(/aa+/g, 'a').replace(/ee+|ii+/g, 'i').replace(/oo+|uu+/g, 'u').replace(/([bcdgjkpt])h/g, '$1').replace(/sh/g, 's').replace(/w/g, 'v').replace(/(.)\1+/gu, '$1');
// These words mean a DIFFERENT recording. "Nee Anuragame" and "Nee Anuragame (Pathos)" must never be treated as copies.
const TAKES = /\b(padyam|pathos|sad|happy|slow|fast|female|male|duet|solo|bit|slokam|dialogues?|karaoke|instrumental|remix|reprise|theme|unplugged|live|humming|title|part|version|ver)\b|\b(i{2,3}|iv|\d{1,2})\s*\)?\s*$/gi;
const takes = t => (camel(String(t)).toLowerCase().replace(/[_-]+/g, ' ').match(TAKES) || []).map(x => x.replace(/\W/g, '').replace(/^ver$/, 'version')).sort().join(' ');
const core = t => fold(camel(String(t)).replace(/[([{].*?[)\]}]/g, ' ').replace(/\b(full|video|audio|songs?|lyrical|original|remaster(ed)?|hd|copy)\b/gi, ' ')) || fold(t);

function distance(a, b) { // how many letters must change to turn a into b
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next; } return row[b.length];
}
const near = (a, b, share) => { const n = Math.max(a.length, b.length); return n > 0 && distance(a, b) <= n * share; };
/** 'yes' film and song agree, 'loose' song agrees but a film is not known, '' different. Length is checked separately. */
export function sameSong(a, b) {
  if (takes(a.title) !== takes(b.title)) return ''; const x = core(a.title), y = core(b.title), [s, l] = x.length < y.length ? [x, y] : [y, x];
  if (s.length < 3) return ''; const alike = x === y || (s.length >= 6 && l.startsWith(s)) || (s.length >= 6 && near(x, y, .18)) || (s.length >= 7 && near(s, l.slice(0, s.length), .15)); if (!alike) return '';
  const f = fold(a.film), g = fold(b.film); if (!f || !g) return x === y || s.length >= 8 ? 'loose' : '';
  if (a.year && b.year && Math.abs(a.year - b.year) > 1) return ''; return f === g || near(f, g, .25) || (Math.min(f.length, g.length) >= 6 && (f.startsWith(g) || g.startsWith(f))) ? 'yes' : '';
}
export const songKey = core;
/** One long file that holds many songs. */
export const isJukebox = name => /juke\s*box|non[\s-]?stop|back\s*to\s*back|all\s*songs|full\s*(album|songs)|mashup/i.test(String(name).replace(/_/g, ' '));
