// films.js: well-known Telugu films and the year each came out.
// WHY: half of an old collection has no year in its folder names, and the same film is spelled three ways. With this table
// "Sirivennala", "Sirivennela ~ 320 CBR (1987)" and "SIRIVENNELA" become one film, and old songs are recognised as old.
// A film made more than once is listed once per year. The year in the folder's name then decides which one it is.
import { fold } from './names.js';

const LIST = `1938 Raitu Bidda|1941 Devatha|1942 Balanagamma,Deena Bandhu|1943 Krishna Prema,Chenchu Lakshmi,Bhagya Lakshmi|1945 Swarga Seema|1946 Thyagayya,Gruhapravesam|1947 Yogi Vemana,Palnati Yuddham,Gollabhama|1948 Bala Raju,Ratnamala,Drohi
1949 Keelu Gurram,Laila Majnu,Mana Desam,Guna Sundari Katha,Raksha Rekha|1950 Shavukaru,Samsaram,Swapna Sundari,Palletoori Pilla,Lakshmamma,Aahuti|1951 Malleswari,Patala Bhairavi,Nirdoshi|1952 Pelli Chesi Choodu,Palletooru,Prema,Priyuralu
1953 Devadasu,Paropakaram,Kanna Talli,Bratuku Teruvu,Chandi Rani,Pempudu Koduku,Pichi Pullayya|1954 Vipra Narayana,Peddamanushulu,Chandraharam,Anta Manavalle,Iddaru Pellalu,Menarikam,Raju Peda,Aggi Ramudu,Kalahasti Mahatyam
1955 Missamma,Ardhangi,Anarkali,Donga Ramudu,Jayasimha,Rojulu Marayi,Santhanam,Kanyasulkam,Vadina Gari Gajulu,Santosham,Cherapakura Chedevu,Pasupu Kumkuma|1956 Tenali Ramakrishna,Bhale Ramudu,Chintamani,Kanakatara,Edi Nijam
1957 Maya Bazaar,Suvarna Sundari,Panduranga Mahatyam,Thodi Kodallu,Allauddin Adbhuta Deepam,Bhagya Rekha,Vinayaka Chaviti|1958 Chenchu Lakshmi,Manchi Manasuku Manchi Rojulu,Dongalunnaru Jagratha,Anna Thammudu
1959 Appu Chesi Pappu Koodu,Mangalya Balam,Illarikam,Jayabheri,Maa Inti Mahalakshmi|1960 Mahakavi Kalidasu,Santhi Nivasam,Pelli Kanuka,Sri Venkateswara Mahatyam|1961 Bhakta Jayadeva,Seetha Rama Kalyanam,Jagadeka Veeruni Katha,Bharya Bhartalu,Iddaru Mitrulu
1962 Gundamma Katha,Manchi Manasulu,Aradhana,Rakta Sambandham,Kulagothralu,Gulebakavali Katha,Bhishma,Aatma Bandhuvu|1963 Lava Kusa,Nartanasala,Chaduvukunna Ammayilu,Eedu Jodu,Sri Krishnarjuna Yuddham,Paruvu Prathishta
1964 Mooga Manasulu,Doctor Chakravarthy,Ramudu Bheemudu,Amarasilpi Jakkanna,Babruvahana,Dagudu Moothalu|1965 Devatha,Sumangali,Antasthulu,Manushulu Mamathalu,Pandava Vanavasam,Preminchi Choodu|1966 Sri Krishna Tulabharam,Aastiparulu,Navaratri
1967 Rahasyam,Poola Rangadu,Sakshi,Bhakta Prahlada,Gruhalakshmi|1968 Bandhavyalu,Undamma Bottu Pedatha,Brahmachari|1969 Buddhimanthudu,Aatmiyulu,Ekaveera,Mooga Nomu|1970 Akka Chellelu,Dharma Daatha,Pelli Koothuru|1971 Prema Nagar,Dasara Bullodu,Pavitra Bandham,Sampoorna Ramayanam
1972 Manavudu Danavudu,Badi Panthulu,Bharya Biddalu|1973 Bhakta Tukaram,Desoddharakulu,Jeevana Tarangalu,Andala Ramudu|1974 Alluri Seetarama Raju,Chakravakam,O Seeta Katha|1975 Muthyala Muggu,Soggadu,Jeevana Jyothi,Pooja|1976 Bhakta Kannappa,Siri Siri Muvva,Seetha Kalyanam,Jyothi
1977 Adavi Ramudu,Yamagola,Chilakamma Cheppindi,Daana Veera Soora Karna|1978 Maro Charitra,Pantulamma,Mana Voori Pandavulu,Sita Maalakshmi|1979 Vetagadu,Driver Ramudu,Idi Katha Kaadu,Guppedu Manasu,Tyagayya|1980 Sankarabharanam,Sardar Papa Rayudu,Sri Vinayaka Vijayamu
1981 Seethakoka Chilaka,Premabhishekam,Saptapadi,Aakali Rajyam,Tholi Kodi Koosindi,Kondaveeti Simham|1982 Justice Chowdary,Bobbili Puli,Subhalekha,Megha Sandesam|1983 Sagara Sangamam,Abhilasha,Khaidi,Ananda Bhairavi,Mantri Gari Viyyankudu,Nelavanka|1984 Challenge,Sitaara,Goonda
1985 Anveshana,Mayuri,Swathi,Preminchu Pelladu|1986 Swathi Muthyam,Sirivennela,Ladies Tailor,Rakshasudu,Kondaveeti Raja,Sravana Meghalu|1987 Srinivasa Kalyanam,Pasivadi Pranam,Donga Mogudu,Jebu Donga,Aradhana,Sruthi Layalu,Samsaram Oka Chadarangam
1988 Rudraveena,Yamudiki Mogudu,Swarna Kamalam,Abhinandana,Trinetrudu,Marana Mrudangam,Varasudochadu,Aakhari Poratam|1989 Geetanjali,State Rowdy,Siva,Attaku Yamudu Ammayiki Mogudu,Sutradharulu,Swathi Chinukulu,Prema
1990 Jagadeka Veerudu Athiloka Sundari,Kondaveeti Donga,Naari Naari Naduma Murari,Raja Vikramarka,Kodama Simham,Bobbili Raja,Lorry Driver|1991 April 1 Vidudala,Rowdy Alludu,Gang Leader,Pelli Pustakam,Kshana Kshanam,Aditya 369,Surya IPS,Coolie No 1,Stuartpuram Police Station
1992 Gharana Mogudu,Roja,Swathi Kiranam,Brundavanam,Aapadbandhavudu,Sundarakanda,Killer,Chanti,Ankuram|1993 Allari Priyudu,Mechanic Alludu,Rajendrudu Gajendrudu,Mayalodu,Matru Devo Bhava,Gentleman,Muta Mesthri,Major Chandrakanth
1994 Bhairava Dweepam,Subha Lagnam,Mugguru Monagallu,Govinda Govinda,Hello Brother,Premikudu,Yamaleela,Bobbili Simham|1995 Bombay,Gulabi,Pedarayudu,Subha Sankalpam,Alluda Majaka,Sisindri,Criminal|1996 Pelli Sandadi,Bombay Priyudu,Ninne Pelladata,Little Soldiers,Premalekha,Bharateeyudu,Sahasa Veerudu Sagara Kanya
1997 Annamayya,Pelli,Master,Priya Raagalu,Preminchukundam Raa,Hitler,Merupu Kalalu,Egire Pavurama|1998 Tholi Prema,Suswagatham,Choodalani Vundi,Bavagaru Bagunnara,Antapuram|1999 Samarasimha Reddy,Raja Kumarudu,Oke Okkadu,Premikula Roju|2000 Nuvve Kavali,Sakhi,Manoharam,Azad
2001 Sri Manjunatha,Kushi,Nuvvu Naaku Nachav,Murari,Manasantha Nuvve|2003 Okkadu,Simhadri|2004 Malliswari,Varsham,Anand|2006 Sri Ramadasu,Devadasu,Bommarillu,Godavari|2008 Pandurangadu,Vaana|2011 Sri Rama Rajyam,Dookudu,Anaganaga O Dheerudu`;
let by = null;
const table = () => { if (!by) { by = new Map(); for (const g of LIST.split(/[|\n]/)) for (const name of g.slice(5).split(',')) { const k = fold(name); (by.get(k) || by.set(k, []).get(k)).push({ name, year: +g.slice(0, 4) }); } } return by; };

const off = (a, b, most) => { // how many letters differ, giving up once there are too many
  if (Math.abs(a.length - b.length) > most) return 99; let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next; } return row[b.length];
};
const seen = new Map();
/** Look a film up, forgiving the spelling. Returns {name, year} or null. `year` is what the folder said, or ''. */
export function film(name, year = '') {
  const key = name + '|' + year; if (seen.has(key)) return seen.get(key); const k = fold(name), t = table(), near = f => Math.abs(f.year - year) <= 3; let l = t.get(k);
  if ((!l || (year && !l.some(near))) && k.length >= 6) { let best = 99; for (const [n, v] of t) { const most = n.length >= 10 ? 3 : n.length >= 7 ? 2 : 1, d = off(k, n, most); if (d <= most && d < best && n[0] === k[0] && (!year || v.some(near))) { best = d; l = v; } } }
  let r = null; if (l) { if (year) r = l.find(near) || null; else if (l.length === 1) r = l[0]; } // made twice and no year to go on: say nothing
  seen.set(key, r); return r;
}
