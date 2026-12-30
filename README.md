# Nitya

A music player for your own songs, made for old songs and an iPhone. Songs come from Google Drive, a folder or single files. Saved songs play with no signal and with the screen locked.

- App: `https://yashwanth30-start.github.io/nitya/`
- Song finder, for a computer: `https://yashwanth30-start.github.io/nitya/finder.html`

## Put it on an iPhone

1. Open the app address in Safari. Tap Share, then **Add to Home Screen**.
2. Open Nitya from its new icon. **Do this before adding songs or linking Google.** An iPhone keeps a Safari tab's songs apart from the installed app's.
3. Tap **+** and choose Google Drive, a folder (iOS 18.4 or newer) or song files.

Apple Music downloads cannot be added. They are copy-protected.

## Set up Google (once)

Google only answers apps that carry an ID. One ID serves Drive, YouTube and all your Gmail accounts. A computer is easiest.

1. [Create a project](https://console.cloud.google.com/projectcreate).
2. Enable the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) and the [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com).
3. Under [Audience](https://console.cloud.google.com/auth/audience), choose **External**, leave it in testing, and add every Gmail you use as a test user.
4. Under [Clients](https://console.cloud.google.com/auth/clients), create a client of type **Web application**:
   - Authorized JavaScript origin: `https://yashwanth30-start.github.io` (nothing after it)
   - Authorized redirect URI: `https://yashwanth30-start.github.io/nitya/` (with the slash at the end)
5. Put the client ID in `src/config.js`, so no device has to ask. This copy already has one. If the line is empty, the app asks you to paste it. A client ID is not a password. Never put a client *secret* in this repository.

Google warns that it has not verified the app, because you made it. Press Continue. A sign-in lasts one hour. The look-only Drive pass stays on the phone for that hour, so closing the app does not end it, and Nitya asks Google for a fresh one when you open it. While the project is in testing, Google asks for consent again every 7 days. Saved songs need neither.

## Google Drive

- **Link** the folder you upload to. Every song in it joins the library with its folders.
- **Play** from Drive while signed in. The next four songs are fetched ahead, so Forward is quick and works with the screen locked. The last 150 played are kept, and make room first when the phone is full.
- **Save** a folder or everything on the phone. *Save small* makes 128 kbps copies. Closing the app only pauses it.
- **Find duplicates** (Settings) compares the exact file, then film, song name and length. The best copy stays: lossless first, then the biggest. You see the list first, and extras go to Drive's bin, where they stay for 30 days. Jukebox files are listed and never ticked for you.

The app asks to *look at* Drive. It asks to *edit* only when you move duplicates.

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

## YouTube

Link one account or several. The app reads each one's likes and playlists, and spots the songs you already own, so a playlist can play from your files. The rest play in YouTube's own player.

It does not skip ads or play YouTube in the background. YouTube's rules forbid both, and an app that tries loses its access. It cannot read your recommendations either, because YouTube does not share them with apps. Saved YouTube data is cleared after 30 days, also by rule: press *Read again* to bring it back.

The weekday rules (Monday Shiva, Friday Durga and so on) are in `src/days.js`.

## Files

| File | Job |
|---|---|
| `index.html`, `src/app.js` | The player: state, buttons, screens |
| `src/scene.js` | Decides when 3D runs, and moves the page in 3D as you scroll |
| `src/stage.js` | The three.js drawing: silk, sleeves, the record, light rays and petals |
| `src/shelves.js` | The home shelves: best mixes, tune by year, folders, old films, playlists |
| `src/films.js`, `src/classics.js`, `src/picks.js` | Which film a song is from, the famous old songs, and the ready-made mixes |
| `src/cloud.js` | The Google Drive screens, and the duplicate list |
| `src/google.js`, `src/config.js` | Signing in, and your client ID |
| `src/drive.js`, `src/sync.js` | Talks to Drive, and saves its songs on the device |
| `src/names.js`, `src/folders.js` | Reads film, year and song from file names, and builds the folder tree |
| `src/dupes.js`, `src/probe.js` | Decides what is a copy, and reads a song's length from its first few kilobytes |
| `src/covers.js` | Cover pictures, and a printed sleeve for films without one |
| `finder.html`, `src/finder.js` | The song finder |
| `src/library.js` | Song rules: old or not, which copy is best, what is a duplicate |
| `src/engine.js` | All sound: equalizer, crossfade, calls, and the iPhone workarounds |
| `src/shrink.js`, `src/shrink-worker.js` | Makes songs smaller, on background threads |
| `src/pack.js` | Writes and reads the `.zip` packs |
| `src/store.js` | Saves songs and settings on the device (IndexedDB) |
| `src/tags.js` | Reads title, singer, year, cover and lyrics from files |
| `src/youtube.js`, `src/yt-view.js`, `src/days.js` | YouTube accounts, their screen, and the weekday rules |
| `src/halo.js`, `src/dom.js` | Visualizer, and small page helpers |
| `sw.js` | Lets the app open with no signal |

## Changing it

There is no build step. Edit a file, raise `VERSION` in `sw.js`, and push to `main`. GitHub Pages updates in a minute or two.

- **Forgot to raise `VERSION`?** Phones may keep the old files for one more visit.
- **Opened `index.html` by double-clicking?** Modules need a web address. Run `python3 -m http.server` and open `http://localhost:8000`.
- **Cleared Safari's website data, or deleted the app icon?** The songs go with it. Keep your originals.

## Credits

Typeface: Anek Telugu and Latin by Ek Type (SIL Open Font License). MP3 encoder: [lamejs](https://www.npmjs.com/package/@breezystack/lamejs), a JavaScript port of [LAME](https://lame.sourceforge.io), LGPL 3.0, unmodified in `src/vendor/`. 3D: [three.js](https://threejs.org). Smooth scrolling: [Lenis](https://lenis.dev). Both are MIT licensed and unmodified in `src/vendor/`.
