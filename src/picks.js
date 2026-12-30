// picks.js: ready-made mixes cut from your own library. Each one is a name and a test that a song passes or fails.
// They work from what is known about a song: the famous-songs list (classics.js), the film, the year, the singer and the file's length.
import { classic } from './classics.js';
import { fold, isJukebox } from './names.js';

const DEVOTIONAL = new Set(['Annamayya', 'Sri Ramadasu', 'Sri Manjunatha', 'Sri Rama Rajyam', 'Lava Kusa', 'Panduranga Mahatyam', 'Kalahasti Mahatyam', 'Bhakta Tukaram', 'Bhakta Kannappa', 'Seetha Rama Kalyanam', 'Vipra Narayana', 'Bhakta Prahlada', 'Bhakta Jayadeva', 'Tyagayya', 'Sri Venkateswara Mahatyam', 'Deepavali', 'Sri Krishna Tulabharam', 'Yogi Vemana', 'Bhakta Potana', 'Bhakta Ramadasu', 'Devullu'].map(fold));
const years = (a, b) => t => t.year >= a && t.year <= b && !!classic(t), by = re => t => re.test(`${t.artist} ${t.path || ''}`) && !isJukebox(t.file || '');
export const PICKS = [
  { id: 'best:gold', name: 'Golden years', of: years(1930, 1969) }, { id: 'best:eighties', name: 'Eighties melodies', of: years(1970, 1989) }, { id: 'best:nineties', name: 'Nineties hits', of: years(1990, 2012) },
  { id: 'best:ghantasala', name: 'Ghantasala', of: by(/ghantasala/i) }, { id: 'best:devotional', name: 'Devotional', of: t => DEVOTIONAL.has(fold(t.album || '')) && !isJukebox(t.file || '') }, { id: 'best:rahman', name: 'A. R. Rahman', of: by(/rahman/i) }, { id: 'best:raja', name: 'Ilaiyaraaja', of: by(/ilai?y?ar?aa?ja/i) },
  { id: 'best:mixes', name: 'Long mixes', of: t => isJukebox(t.file || '') },
];
export const pick = id => PICKS.find(p => p.id === id);
