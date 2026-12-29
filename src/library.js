// library.js: decisions about songs. Is it an old song? How good is this copy? Are two files the same song?
import { readTags } from './tags.js';

const clean = s => ' ' + String(s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim() + ' ';

// Voices and composers whose work is nearly all from before 2000. They matter because a 1965 song on a
// 2012 "hits" album is often tagged 2012, so the year alone would miss it.
const OLD_NAMES = ['ghantasala', 'p susheela', 'p suseela', 'susheela', 'jikki', 'p leela', 'a m rajah', 'a m raja', 'p b sreenivas', 'p b srinivas', 'pb srinivas', 'jamuna rani', 'madhavapeddi', 'pithapuram', 's varalakshmi',
  'l r eswari', 'bhanumathi', 's janaki', 'pendyala', 's rajeswara rao', 'saluri rajeswara rao', 't v raju', 'master venu', 'k v mahadevan', 'mohammed rafi', 'mohammad rafi', 'mohd rafi', 'kishore kumar', 'mukesh', 'hemant kumar', 'talat mahmood',
  'geeta dutt', 'k l saigal', 'manna dey', 'shamshad begum', 'suraiya', 'ఘంటసాల', 'సుశీల', 'జానకి', 'जानकी', 'मुकेश', 'किशोर कुमार', 'मोहम्मद रफ़ी'];
const OLD_WORDS = /\b(old|oldies|golden|evergreen|classics?|retro|vintage|black\s*(and|n)\s*white|(19)?[3-9]0\s?s)\b|పాత|पुरान/i;

/** true, false, or null when there is nothing to go on. `before` is the cut-off year. */
export function isOld(t, before = 2000) {
  const who = clean([t.artist, t.album, t.title, t.path].join(' ')), y = parseInt(t.year);
  if (OLD_NAMES.some(n => who.includes(` ${n} `))) return true;
  if (y >= 1920 && y <= 2100) return y < before;
  return OLD_WORDS.test(clean([t.album, t.path, t.genre].join(' '))) ? true : null;
}

const KINDS = { mp3: 'MP3', m4a: 'AAC', m4b: 'AAC', aac: 'AAC', mp4: 'AAC', flac: 'FLAC', wav: 'WAV', aif: 'AIFF', aiff: 'AIFF', ogg: 'OGG', oga: 'OGG', opus: 'Opus', webm: 'WebM', wma: 'WMA' };
export const AUDIO = /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|webm|wma|aiff?|mp4)$/i;

/** Length in seconds, asked from the browser, which only reads the file's header. */
export const lengthOf = blob => new Promise(ok => {
  const a = new Audio(), u = URL.createObjectURL(blob), done = v => { clearTimeout(t); a.removeAttribute('src'); URL.revokeObjectURL(u); ok(v); }, t = setTimeout(() => done(0), 6000);
  a.preload = 'metadata'; a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration : 0); a.onerror = () => done(0); a.src = u;
});

/** Everything the finder needs to know about one file on the drive. */
export async function inspect(file, path = file.path || file.webkitRelativePath || file.name) {
  const g = await readTags(file), dur = await lengthOf(file), ext = file.name.split('.').pop().toLowerCase();
  const kbps = dur ? Math.round((file.size - (g.art?.size || 0)) * 8 / dur / 1000) : 0, kind = KINDS[ext] || ext.toUpperCase();
  const lossless = /FLAC|WAV|AIFF/.test(kind) || (kind === 'AAC' && kbps > 500);
  return { file, path, title: g.title, artist: g.artist || '', album: g.album || '', year: g.year || '', genre: g.genre || '', hasArt: !!g.art, dur, kbps, kind, lossless, size: file.size };
}
/** Ringtones, voice notes and call recordings share a drive with songs. Leave them out. */
export const notSong = s => (s.dur > 0 && s.dur < 60) || /voice.?(notes?|memos?|recorder)|call.?rec|sound.?recorder|ringtones?|notifications?\/|\bptt-/i.test(s.path);
/** Every iPhone plays these. Anything else is turned into MP3 on the computer. */
export const plays = s => /MP3|AAC|FLAC|WAV|AIFF/.test(s.kind);
/** Below this a song sounds thin. AAC, OGG and Opus need fewer bits than MP3 for the same sound. */
export const poor = s => !s.lossless && s.kbps > 0 && s.kbps < (s.kind === 'MP3' ? 96 : 64);
export const quality = s => s.lossless ? 'Lossless' : s.kbps ? `${s.kbps} kbps` : 'Unknown';
/** Higher is better. AAC and Opus sound better than MP3 at the same bitrate, so they get a lift. */
export const score = s => (s.lossless ? 2000 : Math.min(330, s.kbps) * (/AAC|Opus/.test(s.kind) ? 1.3 : 1)) + (s.artist ? 8 : 0) + (s.hasArt ? 6 : 0) + (s.year ? 3 : 0);

// "Song (From Movie) [320kbps] - Copy (2)" and "song" should count as the same title.
const titleKey = t => clean(String(t).replace(/[([{].*?[)\]}]/g, ' ').replace(/\b(full|video|audio|song|lyrical|official|remaster(ed)?|hd|copy|\d{2,3}\s?kbps)\b/gi, ' ')).trim() || clean(t).trim();
const words = s => new Set(clean(s).trim().split(' ').filter(w => w.length > 2));
const sameArtist = (a, b) => { if (!a || !b) return true; const B = words(b); return [...words(a)].some(w => B.has(w)); };

/** Group copies of the same song: same cleaned title and the same length. Within 1.5 seconds the artist is ignored, because
 *  download sites often write their own name there. Up to 4 seconds apart, the artists must not contradict. Best copy first. */
export function groupCopies(list) {
  const by = new Map(), out = [];
  for (const s of list) { const k = titleKey(s.title); (by.get(k) || by.set(k, []).get(k)).push(s); }
  for (const l of by.values()) {
    const sets = []; for (const s of l.sort((a, b) => score(b) - score(a))) { const g = sets.find(g => { const d = Math.abs(g[0].dur - s.dur); return d <= 1.5 || (d <= 4 && sameArtist(g[0].artist, s.artist)); }); g ? g.push(s) : sets.push([s]); }
    out.push(...sets);
  }
  return out;
}
