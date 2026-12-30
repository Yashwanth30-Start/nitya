// classics.js: songs that everyone who loves old Telugu films knows, used to pick "Best of yours" out of a big library.
// This is general knowledge about film music, not a copy of anyone's collection. A song counts when its name matches AND its
// film agrees. When the folder does not name the film, only a long, unmistakable name counts, and the film is then filled in.
// Format: Film, year: songs. A song that ends in ! is too common a name to trust without its film.
import { fold } from './names.js';

const LIST = `Swarga Seema,1945: Ohoho Pavurama;Oh Naa Raja Gajula Pilla
Bala Raju,1948: Cheliya Kanarava;Teeyani Vennela Reyi
Keelu Gurram,1949: Kadu Suma;Entha Krupamathive;Teliya Vasama
Laila Majnu,1949: Viritavula;Preme Nera
Swapna Sundari,1950: Nijamaye Kala Nijamaye;Kanaga Naitiniga
Shavukaru,1950: Palukaradate Chiluka;Emanane Chinnari
Malleswari,1951: Manasuna Mallela;Akasa Veedhilo Hayiga;Akasa Veedhilo!;Parugulu Teeyali;Nelaraja Vennelaraja;Pilachina Biguvatara;Enduke Neekinta;Avuna Nijamena
Patala Bhairavi,1951: Kalavaramaye Madilo;Entha Ghatu Premayo;Hayiga!;Prema Kosamai;Vinave Bala;Teeyani Oohalu
Pelli Chesi Choodu,1952: Manasa Nenevaro;Ee Jagamanta;Radhanura;Evaro Evaro!;Edukondalavada;Ammaa Noppule
Palletooru,1952: Vachindoy Sankranti;Aa Sankrantiki;Cheyetti
Devadasu,1953: Jagame Maya;Kudi Edamaithe;Pallekupodam;Andala Anandam;Cheliya Ledu Chelimi Ledu;Kala Idani Nijamidani;Oh Devada;Intha Telisi Yundi
Bratuku Teruvu,1953: Andame Anandam
Chandi Rani,1953: O Taraka
Vipra Narayana,1954: Madhura Madhuramee;Palinchara Ranga;Savirahe Thava Deena;Endukoyi Thotamali;Anuragalu Dooramu;Ela Naapai;Ranga Kaveti Ranga
Peddamanushulu,1954: Nandamaya;Siva Siva Murthivi
Kalahasti Mahatyam,1954: Madhuram Siva Mantram;Mahesa Papa Vinasa;Jaya Jaya Mahadeva
Chandraharam,1954: Neeku Neeve Thoduga;Evarivo Echatanuntivo;Enadu Modalidithivo;Idi Naa Cheli
Missamma,1955: Ravoyi Chandamama;Brindavanamadi;Telusukonave Chelli;Telusukonave Yuvathi;Karuninchu Meri Matha;Raga Sudharasa;Avunante Kadanile;Balanura Madana;Emito Ee Maya
Anarkali,1955: Jeevithame Saphalamu;Rajasekhara!;Ravoyi Sakha;Anandame!;Kalise Nelaraju
Donga Ramudu,1955: Cherasala Palainava;Chigurakulalo Chilakamma;Anuragamu Virisena;Telisinda Babu;Bhale Tatha Mana Bapuji
Jayasimha,1955: Ee Nati Ee Hayi;Madiloni Madhura;Manasaina!;Jeevitaminthele
Santhanam,1955: Challani Vennelalo;Devi Sridevi;Kanumoosina;Nidurapora Thammuda
Rojulu Marayi,1955: Idiye Hayi;Randayya;Oliya Oliya;Eruvaka Sagaro
Kanyasulkam,1955: Puttadi Bomma;Chitarukommana
Vadina Gari Gajulu,1955: Nee Anuragame
Ardhangi,1955: Taralinava;Intiki Deepam
Bhale Ramudu,1956: Oho Megha Mala
Maya Bazaar,1957: Lahiri Lahiri;Vivaha Bhojanambu;Aha Naa Pelli Anta;Choopulu Kalisina;Neekosame!;Neeve Naa!;Sundari!;Vinnava Yasodamma;Bhali Bhali;Vardhillavamma
Suvarna Sundari,1957: Hayi Hayiga;Piluvakura;Bangaru Vennela;Nee Needalona;Bommalamma
Panduranga Mahatyam,1957: Jaya Krishna Mukunda;Oh Dari Kaanani;Tholu Thithi Idhi;Neevani Nenani;Hara Hara Shambho;Amma Ani
Thodi Kodallu,1957: Aaduthu Paaduthu;Karulo Shikaru;Karulo!;Kala Kala!;Enthentha Dooram;Neeshoku Choodakunda
Allauddin Adbhuta Deepam,1957: Andala Konetilona;Yavvanamokate
Mangalya Balam,1959: Akasa Veedhilo!;Vadina Poole;Penu Cheekataye Lokam;Hayiga Alumagalai;Teliyani Anandam;Aunantara;Tirupati Venkateswara
Appu Chesi Pappu Koodu,1959: Echatanundi Veecheno;Kasiki Poyanu;Sundarangulanu;Cheyi Cheyi Kaluparave;Moogavaina Emile;Navakala Samithilo;Joharu Gaikonara;Oh Panchavannela
Illarikam,1959: Niluvave!;Nedu Srivariki;Adigindaniki;Chethulu Kalasina;Bhale Chancele;Ekkada Dongalu
Jayabheri,1959: Rasika Raja;Ragamayi Raave;Madi Sarada Devi;Yamuna Teeramuna;Neeventha Nerajana;Sangeetha Sahityame
Jagadeka Veeruni Katha,1961: Siva Sankari;Jalakalatalalo
Seetha Rama Kalyanam,1961: Sri Seetharamula Kalyanam
Gundamma Katha,1962: Sannaga Veeche;Prema Yatralaku;Kolu Koloyamma;Lechindi Nidra Lechindi;Mounamuga Nee
Lava Kusa,1963: Sandehinchaku;Jaya Jaya Ram;Jagadabhi Rama;Ramakathanu Vinarayya
Mooga Manasulu,1964: Muddabanthi Poovulo;Godari Gattundi;Eenati Ee Bandham
Prema Nagar,1971: Manasu Gathi Inthe;Tetateta Telugula
Bhakta Tukaram,1973: Ghana Ghana Sundara;Syama Sundara;Panduranga Namam;Pilupu Vinagaleva;Sari Sari Vagalu
Toorpu Padamara,1976: Sivaranjani Navaragini
Bhakta Kannappa,1976: Akasam Dinchala;Siva Siva Sankara;Ello Enni Ello
Adavi Ramudu,1977: Aresukoboyi Paresukunnanu;Krushi Unte Manushulu;Ku Ku Kokilamma;Ennallakennallaku;Ammathodu Abbathodu;Choodara Choodara
Yamagola,1977: Olammi Thikka;Aadave Andala;Samaraniki Nede;Chilaka Kottudu;Gudivada Vellanu
Padaharella Vayasu,1978: Sirimalle Puvva
Vetagadu,1979: Aku Chatu Pinda;Puttintollu Tharimesaru;Jabilitho Cheppana;Idi Puvvulu Pooyani;Bangaru Bathu Guddu;Konda Meeda Chandamama
Driver Ramudu,1979: Guggu Guggu Gudisundi;Mamilla Thopukada;Vangamaku;Emani Varninchanu
Sankarabharanam,1980: Omkara Nadanu;Samajavaragamana;Dorukuna Ituvanti Seva;Sankara Nada Sareerapara;Manasa Sancharare;Ragam Thanam Pallavi;Brochevarevarura;Manikya Veenam;Ye Teeruga Nanu;Paluke Bangaramayena!
Seethakoka Chilaka,1981: Minneti Sooreedu;Sagara Sangamame;Alalu Kalalu;Maate Mantramu
Subhalekha,1982: Ragala Pallakilo
Justice Chowdary,1982: Nee Toli Choopulone;Chattaniki Nyayaniki;Sri Lakshmi Pelliki;Muddu Meeda Muddu
Sagara Sangamam,1983: Mounamelanoyi;Thakita Thadhimi;Nada Vinodamu;Om Namasivaya!;Vedam Anuvanuvuna;Vevela Gopemmala;Vevela Muvva Gopala;Bala Kanakamaya
Abhilasha,1983: Banti Chamanti;Sande Poddula Kada;Navvindi Malle Chendu;Vela Pala Ledu
Challenge,1984: Induvadana
Sitaara,1984: Kinnerasani;Vennello Godari;Jilibili Palukula;Kukku Koo!
Goonda,1984: Na Geetam Nee Sangeetam;Kommekki Koosindi
Anveshana,1985: Keeravani!;Ekantha Vela;Edalo Laya;Ilalo!
Swathi Muthyam,1986: Manasu Palike;Rama Kanavemira;Suvvi Suvvi;Vatapatra Sayiki
Sirivennela,1986: Vidhata Talapuna;Aadi Bhikshuvu;Ee Gali Ee Vela;Chandamama Rave;Prakruti Kanthaku;Merise Taraladhi;Chinuku Chinuku!;Polimera Dati Potunna;Patallo!
Ladies Tailor,1986: Ekkada Ekkada!;Gopilola;Hayamma Hayamma;Porapatu!
Rakshasudu,1986: Malli Malli Idi;Giliga Gili;Acha Acha!;Jaya Jaya!
Srinivasa Kalyanam,1987: Tummeda Tummeda;Endaka Egiravamma;Kadalika Kavalika;Tholi Poddunna;Jabilli Vachi
Pasivadi Pranam,1987: Andam Sharanam;Idedo Golaga;Satyam Sivam;Kashmiru Loyalo
Rudraveena,1988: Nammaku Nammaku;Tarali Rada Tane;Taralirada;Lalitha Priya;Cheppalani Vundi;Cheppalani;Chuttu Pakkala;Randi Randi!;Neethone!
Abhinandana,1988: Prema Entha Madhuram;Eduta Neeve;Ade Neevu;Manchu Kurise;Rangulalo;Premaledani
Swarna Kamalam,1988: Ghallu Ghallu;Siva Poojaku;Andela Ravamidi;Kothaga Rekkalochena;Akasamlo Asala
Yamudiki Mogudu,1988: Andam Hindolam;Vaanajallu Gilli;Kanne Pilla!;Ekku Bandekku
Geetanjali,1989: Om Namaha!;O Priya Priya;O Papa Lali;Jallantha Kavvintha;Amani Padave
Siva,1989: Botany Class
State Rowdy,1989: Radha Radha!;Chukkala Pallakilo
Jagadeka Veerudu Athiloka Sundari,1990: Abbanee Teeyani;Andalalo Aho;Andalalo!;Priyathama!;Yamaho Nee Yama;Dinaku Tha
Kondaveeti Donga,1990: Subhalekha Rasukunna;Subhaleka!;Chamaku Chamaku;Sri Anjaneyam;Kolo Kolamma
Naari Naari Naduma Murari,1990: Manasuloni!;Epudepudepudani;Dwaparam!;Pelantune
Nirnayam,1991: Hello Guru
April 1 Vidudala,1991: Chukkalu Temmanna;Matante Matenanta;Ompula Vykhari;Okkate Aasa
Pelli Pustakam,1991: Sreerastu Subhamastu;Sree Rastu;Krishnam Kalaya Sakhi;Sarikotta Cheera;Hayi Hayi Sri Ranga;Papa Pappu Dappalam
Gang Leader,1991: Vaana Vaana!;Bhadrachalam;Paala Bugga
Roja,1992: Naa Cheli Rojave;Chinni Chinni Aasa;Paruvam Vaanaga
Aapadbandhavudu,1992: Aura Ammaka Chella;Chukkallara
Swathi Kiranam,1992: Anathineeyara;Telimanchu;Konda Konallo
Brundavanam,1992: Madhurame Sudhaganam;Abbo Emi Vintha
Gentleman,1993: Mudinepalli
Mayalodu,1993: Chinuku!;Nee Mayalodini
Rajendrudu Gajendrudu,1993: Neeli Vennela Jabili;Ku Ku Ku!
Allari Priyudu,1993: Rose Rose;Cheppakane Cheputunnadi;Oka Manasuku;Andama Nee Peremiti;Pranayama!
Bhairava Dweepam,1994: Naruda O Naruda;Naruda!;Sri Tumbura;Virisinadi Vasantha Ganam;Entha Vintha!;Ghatina Prema Ghatana
Hello Brother,1994: Priya Raagale;Kanne Pettaro
Subha Lagnam,1994: Chilaka Ye Thodu Leka;Allari Tummeda
Premikudu,1994: O Cheliya Naa
Bombay,1995: Kannanule;Urike Chilaka;Kuchi Kuchi
Criminal,1995: Telusa Manasa
Pelli Sandadi,1996: Soundarya Lahari;Hrudayamane Kovela;Hrudayamane!;Sarigama Padanisa;Maa Perati Jamchettu;Chemma Chekka;Navamanmadhuda
Prema Desam,1996: Mustafa;Vennela Vennela
Annamayya,1997: Brahma Kadigina Padamu;Adivo Alladivo;Antharyami;Vinaro Bhagyamu;Kondalalo Nelakonna;Nanati Bathuku;Podagantimayya;Ele Ele Maradala;Telugu Padaniki;Sobhaname;Kalaganti Kalaganti;Moosina Mutyalake
Pelli,1997: Jabilamma Neeku;Kondakona Gundello
Murari,2001: Alanati Ramachandrudu
Sri Manjunatha,2001: Om Mahaprana Deepam;Ananda Paramananda;Ee Padam!
Anand,2004: Yamuna Teeram!;Charumathi
Sri Ramadasu,2006: Adigadigo Bhadragiri;Adhigadhigo!;Antha Ramamayam;Dasarathi!;Idigidigo!;Suddha Brahma;Paluke Bangaramayera;Ekshvaku Kula
Godavari,2006: Uppongela Godavari;Ramachakkani Sita;Manasa Vacha
Sri Rama Rajyam,2011: Jagadananda Karaka;Gali Ningi Neeru;Devulle Mechindi;Evadunnadu;Sita Seemantham`;
let all = null;
const list = () => all ||= LIST.split('\n').flatMap(l => { const [, film, year, songs] = /^(.+?),(\d{4}): (.+)$/.exec(l); return songs.split(';').map((s, i) => ({ film, f: fold(film), year, song: s.replace('!', ''), k: fold(s), shy: s.endsWith('!'), i })); });
const like = (a, b) => { // the same song name, allowing for spelling: one begins with the other, or they differ in a letter or two
  if (a === b) return true; const [s, l] = a.length < b.length ? [a, b] : [b, a]; if (s.length >= 5 && l.startsWith(s)) return true; if (s.length < 6 || s[0] !== l[0]) return false;
  const c = l.slice(0, s.length + 1), most = Math.floor(s.length / 5); let row = Array.from({ length: c.length + 1 }, (_, i) => i); for (let i = 1; i <= s.length; i++) { const n = [i]; for (let j = 1; j <= c.length; j++) n[j] = Math.min(n[j - 1] + 1, row[j] + 1, row[j - 1] + (s[i - 1] !== c[j - 1])); row = n; } return Math.min(...row.slice(-3)) <= most;
};
/** With no film to go on: the whole name must match one song only, or be a long, clear start of it. */
function loose(k) { const l = list(), same = l.filter(c => c.k === k); if (same.length) return same.length === 1 && !same[0].shy && k.length >= 8 ? same[0] : null; if (k.length < 9) return null; const at = l.filter(c => !c.shy && c.k.length >= 9 && (c.k.startsWith(k) || k.startsWith(c.k))); return new Set(at.map(c => c.film)).size === 1 ? at[0] : null; }
const memo = new WeakMap();
/** The well-known song this is, or null. */
export function classic(t) {
  const key = t.title + '|' + t.album; let m = memo.get(t); if (m?.key === key) return m.v; const k = fold(t.title.replace(/\(.*?\)/g, '')), f = fold(t.album); let v = null;
  if (k.length > 2) { if (f) { const l = list().filter(c => c.f === f); v = l.find(c => c.k === k) || l.find(c => like(c.k, k)); } else v = loose(k); } memo.set(t, { key, v: v || null }); return v || null;
}
