// names.js: reads the film, year and song out of a file's name and folder, and decides if two names mean the same song.
// WHY: old collections name things differently. "064_DongaRamudu(1955)_002_Cherasala.mp3" and
// "Old Songs/Donga Ramudu 1955/05 Cherasala Paalaina.mp3" are one song, but no two words in them line up.
import { tidy as basic } from './tags.js';
import { film as known } from './films.js';

const YEAR = /(?:^|\D)((?:19[2-9]|20[0-4])\d)(?!\d)/;
/** "ChallaniVennalalo" -> "Challani Vennalalo". But "kEsavAmAdhavA" is one word typed with odd capitals, so it stays whole. */
const camel = s => s.replace(/\p{L}+/gu, w => { const p = w.replace(/(\p{Ll})(\p{Lu})/gu, '$1\n$2').split('\n'); return p.length < 2 ? w : p.some(x => x.length < 2) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : p.join(' '); }).replace(/(\p{L})\(/gu, '$1 (').replace(/\s{2,}/g, ' ').trim();
// What download sites and rippers leave behind: "[iSongs.info]", "~ 320 CBR", "[DRGM]", "{R}", "-SenSongsMp3.Com", "SEETHA~1".
const JUNK = [/\.(mp3|flac|m4a|wav|wma)$/i, /\s*[-–~]?\s*[[(]?\s*(www\s*\.\s*)?\w*(songs?|mp3|mp3z|tamilan|musiq|melody|mazaa?)\w*\s*\.\s*(blogspot|com?|info|audio|in|org|net|me|cc)(\.\w{2,3})?\s*[\])]?/gi, /\s*[-–]?\s*\bwww\.\w*(\.\w+)*/gi, /[[{(][^\])}]*\b(cbr|vbr|acd|kbps|drgm|tolly\w*|musi ?q)\b[^\])}]*[\])}]?/gi, /[[{](r|\d{1,2}|hd|hq)[\]}]/gi, /~\s*\d{2,3}\s*(cbr|vbr|kbps)?|\b\d{2,3}\s*(cbr|vbr)\b/gi, /~\d$/, /!+s?\b|!{2,}/g, /\s\d{6,}$/, /[[{(]\s*$/];
const decode = s => { try { return /%[0-9a-f]{2}/i.test(s) ? decodeURIComponent(s) : s; } catch { return s; } };
const tidy = s => { s = decode(String(s || '')).replace(/_+/g, ' ').replace(/\+/g, ' '); for (const j of JUNK) s = s.replace(j, ' '); return basic(s).replace(/[[{(]\s*[\])}]/g, ' ').replace(/^[\s\-–.,]+|[\s\-–,~]+$/g, '').trim(); };
/** SHOUTED or all-small names become Like This. Mixed ones are left as they are. */
const caps = (s, least = 3) => { const l = s.replace(/[^A-Za-z]/g, ''); return (l.length >= least || l === l.toLowerCase()) && (l === l.toUpperCase() || l === l.toLowerCase()) ? s.toLowerCase().replace(/(^|[\s(\-./])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : s.replace(/^[a-z]/, c => c.toUpperCase()); };
// Folders that say where songs are kept, not which film they are from.
const SHELF = /^(cd|dis[ck]|vol(ume)?|part)\s*\d*$|^(my )?(music|songs?|audios?|mp3?s?\W*|flac|wav|downloads?|old|new|telugu|hindi|tamil|others?|misc|collections?|itunes|media|hits|favou?rites|mix(es)?|jukebox(es)?|sandisk|usb|pen ?drive|sd ?card|car|phone|mobile|old songs?|new folder)\W*(\(?\d+\)?|songs?|collections?|hits)?$|\b(songs|hits|collections?|bhajans?)$/i;
export const isShelf = n => SHELF.test(String(n).trim().replace(/'+$/, ''));
const SINGERS = /ghantasala|susheela|suseela|balu|balasubra|janaki|jikki|rafi|kishore|mukesh|lata|asha bhosle|chitra|yesudas/i;
const MAKERS = [[/^a\W*r\W*rah?man$/i, 'A. R. Rahman'], [/^ilai?y?a\w*raa?ja\w*$/i, 'Ilaiyaraaja'], [/^m\W*m\W*keeravani$/i, 'M. M. Keeravani'], [/^ghantasala$/i, 'Ghantasala']];

/** Clean a folder name for the screen: "Annamayya (1997) - FLAC - [www.Site.com]" -> {name: 'Annamayya', year: '1997'} */
export function folderName(raw) {
  const s = tidy(String(raw).replace(/[-–\s]*\b(flac|mp3|m4a|wav|acd ?rip|\d{2,3}\s?kbps)\b[-–\s]*/gi, m => m === raw ? m : ' ')), year = YEAR.exec(s)?.[1] || '', maker = MAKERS.find(([re]) => re.test(s))?.[1]; if (maker) return { name: maker, year: '', maker: true };
  const name = caps(camel(s.replace(/[([]?(?:19[2-9]|20[0-4])\d(?!\d)[)\]]?/, ' ').replace(/^0\d[\s\-_.]*(?=\p{L})/u, '').replace(/[([]\s*[)\]]|[([]\s*$/g, ' ').replace(/(\p{L})-(\p{L})/gu, '$1 $2').replace(/(\p{L}{3,})\s+[-–]\s+.*$/u, '$1').replace(/[\s\-–'_(]+$/g, '').trim()), 5); // FLAC, VCD: short capitals are names
  return { name: name || s || String(raw), year };
}
/** Titles saved from YouTube run on: "Song  Film  Singer  Channel". Two spaces are where the bars were, so keep the first parts. */
const shorten = raw => { const cut = decode(raw).split(/\s{2,}|\s*[|►]\s*|\s+!\s+/).map(x => x.trim()).filter(Boolean); if (raw.length < 45 || cut.length < 2) return raw; let s = cut[0]; for (const c of cut.slice(1)) { if (s.length > 24) break; s += ', ' + c.replace(/^[-–\s]+/, ''); } return s; };
/** What a path can tell us before the file is even downloaded. */
export function parsePath(path) {
  const parts = path.split('/').filter(Boolean), raw = parts.pop().replace(/\.[^.]+$/, ''), up = parts.reverse(); let film = '', year = '', title = '', singer = '';
  const m = /^\d{1,4}[\s_.-]+(.+?)[\s_]*\((\d{4})\)[\s_.-]+(?:\d{1,3}[\s_.-]+)*(.+)$/.exec(raw); // 064_DongaRamudu(1955)_002_Cherasala
  const bare = t => tidy(t).replace(/^(?:track\s*)?\d{1,3}(?:[\s.\-–)]+(?=.)|(?=\p{Lu}))/iu, '');
  if (m) { film = caps(camel(tidy(m[1]))); year = m[2]; title = tidy(m[3]); } else title = bare(bare(shorten(raw)));
  for (const d of up) { const f = folderName(d); if (f.maker || (SINGERS.test(d) && !f.year)) { singer ||= f.name; continue; } if (film || isShelf(d) || isShelf(f.name)) continue; film = f.name; year ||= f.year; }
  const k = film && known(film, year); if (k) { film = k.name; year = String(k.year); }
  if (!/\s/.test(title) && (title.match(/\./g) || []).length > 0 && !/\.\w?$/.test(title)) title = title.replace(/\./g, ' '); // Anweshana.Ekantha.Vela
  if (film) { // "Vaana.07.Aakasha Ganga", "sirivennala-04Aadhi Bhikshuvu": the film again, then a number, then the song
    const w = title.split(/[\s\-–.]+/); for (let n = Math.min(4, w.length - 1); n > 0; n--) { const a = fold(w.slice(0, n).join('')), b = fold(film); if (a.length > 3 && (a === b || known(w.slice(0, n).join(' '), year)?.name === film)) { const rest = title.slice(title.indexOf(w[n], w.slice(0, n).join(' ').length)); if (fold(rest).length > 2 && !/^(title|theme|song|bgm|bit)\b/i.test(rest)) title = bare(rest); break; } }
    const cut = title.split(/\s+[-–|]\s+/); if (cut.length > 1) { const rest = cut.filter(c => fold(c) !== fold(film)); if (rest.length && rest.length < cut.length) title = rest.join(' - '); }
  }
  title = title.replace(/^(?:misc|artist|unknown|audio)?\s*[-–]?\s*track\s*0*(\d{1,3})$/i, 'Track $1'); title = title.replace(/^O(?=[A-Z][a-z])/, 'O '); title = (caps(camel(tidy(title))) || tidy(raw) || raw).replace(/(\S)[\s.…]+$/, '$1');
  return { title, film, year, singer };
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
/** Two files with the same key are copies of one song. "(Pathos)" or "Part 2" makes it a different one. */
export const copyKey = t => fold(t.album) + '|' + core(t.title) + '|' + takes(t.title);
/** One long file that holds many songs. */
export const isJukebox = name => /juke\s*box|non[\s-]?stop|back\s*to\s*back|all\s*songs|full\s*(album|songs)|mashup/i.test(String(name).replace(/_/g, ' '));
