# Nitya

A plain music player for your own songs, made for old songs and an iPhone. Songs live on the phone, so they play with no signal and with the screen locked.

- App: `https://yashwanth30-start.github.io/nitya/`
- Song finder, for a computer: `https://yashwanth30-start.github.io/nitya/finder.html`

## Put it on an iPhone

1. Open the app address in Safari. Tap Share, then **Add to Home Screen**.
2. Open Nitya from its new icon. **Do this before adding songs.** An iPhone keeps a Safari tab's songs apart from the installed app's.
3. Tap **+** and choose songs, or a pack from the song finder, in the Files app.

Apple Music downloads cannot be added. They are copy-protected.

## Bring songs from a computer

Open the song finder in Chrome or Edge and choose a folder or a whole drive. It:

1. reads every song's tags and length, and skips system folders, ringtones and voice notes
2. groups copies of the same song and keeps the best one (lossless, then highest bitrate)
3. ticks the old songs: released before 2000, or by a singer or composer of that time
4. packs the ticked songs into a `.zip` the phone app opens in one go

Nothing is uploaded and nothing on the drive is changed.

**Save space** turns files above about 165 kbps into 128 kbps MP3. A recording whose two channels are identical, as most songs before about 1970 are, becomes one channel at 80 kbps. The second channel was only a copy.

## What plays where

| Source | Screen locked | Equalizer | After a call |
|---|---|---|---|
| Your files on iPhone | Yes, in lock-screen mode (on by default) | No | Resumes, or press play |
| Your files on a computer | Yes | Yes | Resumes |
| YouTube | No, YouTube must stay on screen | No | Resumes on screen |

Weekdays (Monday Shiva, Friday Durga and so on) appear in the YouTube screen once your account is linked. The rules are in `src/days.js`.

## Link YouTube (about ten minutes, once)

1. In [Google Cloud](https://console.cloud.google.com/apis/library/youtube.googleapis.com), make a project and enable **YouTube Data API v3**.
2. Set up the consent screen as **External** and add your own Gmail as a test user.
3. Create an OAuth client ID of type **Web application**. Authorised JavaScript origin: `https://yashwanth30-start.github.io`, with no `/nitya` and no slash at the end.
4. Paste the client ID in the app's YouTube screen. A client ID is not a password. Never put a client *secret* in this repository.

## Files

| File | Job |
|---|---|
| `index.html`, `src/app.js` | The player: state, buttons, screens |
| `finder.html`, `src/finder.js` | The song finder |
| `src/library.js` | Song rules: old or not, which copy is best, what is a duplicate |
| `src/engine.js` | All sound: equalizer, crossfade, calls, and the iPhone workarounds |
| `src/shrink.js`, `src/shrink-worker.js` | Makes songs smaller, on background threads |
| `src/pack.js` | Writes and reads the `.zip` packs |
| `src/store.js` | Saves songs and settings on the device (IndexedDB) |
| `src/tags.js` | Reads title, singer, year, cover and lyrics from files |
| `src/youtube.js`, `src/days.js` | YouTube likes and the weekday rules |
| `src/halo.js`, `src/dom.js` | Visualizer, and small page helpers |
| `sw.js` | Lets the app open with no signal |

## Changing it

There is no build step. Edit a file, raise `VERSION` in `sw.js`, and push to `main`. GitHub Pages updates in a minute or two.

- **Forgot to raise `VERSION`?** Phones may keep the old files for one more visit.
- **Opened `index.html` by double-clicking?** Modules need a web address. Run `python3 -m http.server` and open `http://localhost:8000`.
- **Cleared Safari's website data, or deleted the app icon?** The songs go with it. Keep your originals.

## Credits

Typeface: Anek Telugu and Latin by Ek Type (SIL Open Font License). MP3 encoder: [lamejs](https://www.npmjs.com/package/@breezystack/lamejs), a JavaScript port of [LAME](https://lame.sourceforge.io), LGPL 3.0, unmodified in `src/vendor/`.
