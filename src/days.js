// days.js: the weekday routine for YouTube likes, expressed as data and rules. The app uses it only after YouTube is linked.
// WHY A FILE OF ITS OWN: a recommender guesses. A rule does not. "Monday = Shiva"
// is something you decide once, so it lives here as plain data you can read and edit.

// Index = JavaScript's Date.getDay(): 0 is Sunday, 1 is Monday ...
// words: if a song's title, album or filename has one of these, it belongs to that day.
export const DAYS = [
  { key: 'sun', en: 'Sunday',    te: 'ఆదివారం',    deity: 'Surya',        ground: '#a85a00', deep: '#3d1f00',
    words: 'surya, aditya, hrudayam, hridayam, gayatri, arasavalli, సూర్య, ఆదిత్య, గాయత్రి, सूर्य, गायत्री' },
  { key: 'mon', en: 'Monday',    te: 'సోమవారం',    deity: 'Shiva',        ground: '#3f5f7d', deep: '#12202e',
    words: 'shiva, siva, shiv, mahadev, mahadeva, rudra, rudram, shankara, sankara, shambho, sambho, lingashtakam, lingastakam, bilvashtakam, bilvastakam, nataraja, mallikarjuna, srisailam, kedarnath, bholenath, tandava, mrityunjaya, శివ, రుద్ర, శంకర, శంభో, లింగాష్టకం, మహాదేవ, शिव, महादेव, शंकर' },
  { key: 'tue', en: 'Tuesday',   te: 'మంగళవారం',   deity: 'Hanuman',      ground: '#a32608', deep: '#360a02',
    words: 'hanuman, hanumantha, anjaneya, anjaneyam, bajrang, maruti, maruthi, sundarakanda, sundara kanda, హనుమాన్, హనుమంత, ఆంజనేయ, మారుతి, हनुमान, बजरंग' },
  { key: 'wed', en: 'Wednesday', te: 'బుధవారం',    deity: 'Ganesha, Krishna, Ayyappa', ground: '#2c6129', deep: '#0c2410',
    words: 'ganesha, ganesh, ganapati, ganapathi, vinayaka, vighneswara, vigneshwara, vakratunda, gajanana, krishna, krishnashtakam, madhura, guruvayur, ayyappa, ayyappan, sabarimala, harivarasanam, గణేశ, గణపతి, వినాయక, కృష్ణ, అయ్యప్ప, गणेश, गणपति, कृष्ण' },
  { key: 'thu', en: 'Thursday',  te: 'గురువారం',   deity: 'Sai Baba, Guru', ground: '#946000', deep: '#332000',
    words: 'sai, saibaba, sainath, shirdi, guru, datta, dattatreya, raghavendra, dakshinamurthy, సాయి, గురు, దత్త, రాఘవేంద్ర, साईं, गुरु' },
  { key: 'fri', en: 'Friday',    te: 'శుక్రవారం',  deity: 'Durga, Lakshmi', ground: '#97102f', deep: '#33030f',
    words: 'durga, durgamma, devi, lakshmi, laxmi, mahalakshmi, kanakadhara, lalitha, lalita, saraswati, saraswathi, bhavani, kali, aigiri, mahishasura, navaratri, ammavaru, ammavari, దుర్గ, లక్ష్మి, లలిత, దేవి, సరస్వతి, అమ్మవారి, दुर्गा, लक्ष्मी, देवी' },
  { key: 'sat', en: 'Saturday',  te: 'శనివారం',    deity: 'Venkateswara, Rama', ground: '#1f438f', deep: '#081633',
    words: 'venkateswara, venkateshwara, venkatesa, venkatesha, govinda, balaji, srinivasa, tirumala, tirupati, suprabhatam, annamayya, annamacharya, narayana, vishnu, sri rama, srirama, ramayanam, bhadrachalam, వేంకటేశ, వెంకటేశ, గోవింద, శ్రీనివాస, తిరుమల, సుప్రభాతం, అన్నమయ్య, విష్ణు, శ్రీ రామ, వేంకటేశ్వర, गोविन्द, विष्णु' },
];
// Real names that contain deity words. Without this list "Music: Devi Sri Prasad"
// would file every one of that composer's film songs under Friday.
const NAMES = ['devi sri prasad', 'shankar mahadevan', 'shankar ehsaan loy', 'ganesh acharya', 'sai dharam tej', 'sai pallavi',
  'sai madhav', 'shiva nirvana', 'siva karthikeyan', 'sivakarthikeyan', 'koratala siva', 'boyapati srinu', 'surya kiran', 'krishna vamsi',
  'gopala krishna', 'balakrishna', 'ramya krishna', 'vijay devarakonda', 'siva reddy', 'lakshmi manchu', 'manchu lakshmi', 'sirivennela', 'srinivasa reddy', 'mani sharma'];

export const OPENING = /hanuman\s*chal[ie]+sa|హనుమాన్\s*చాలీసా|हनुमान\s*चालीसा/i;

const clean = s => ' ' + String(s || '').normalize('NFC').toLowerCase().replace(/[_\-.,:;|()[\]{}!?'"“”&/\\+~#*]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
const isLatin = w => /^[\x00-\x7f]+$/.test(w);

/** Decide which day a song belongs to. Returns {day, word}, or null if no rule matches. */
export function classify(text, days = DAYS) {
  let t = clean(text);
  for (const n of NAMES) t = t.replaceAll(n, ' ');
  let best = null;
  days.forEach((d, day) => {
    let score = 0, word = '';
    for (const raw of d.words.split(',')) {
      const w = clean(raw).trim(); if (!w) continue;
      // Three letters or fewer must match the whole word ("sai", not "said").
      // Longer Latin words match from the start of a word ("shiva" finds "shivashtakam").
      const hit = isLatin(w) ? t.includes(w.length <= 3 ? ` ${w} ` : ` ${w}`) : t.includes(w);
      if (hit) { score += w.length; if (w.length > word.length) word = w; }
    }
    if (score && (!best || score > best.score)) best = { day, word, score };
  });
  return best && { day: best.day, word: best.word };
}
