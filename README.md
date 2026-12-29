# Nitya

A music player that follows your week: opening song first, then the songs for today's deity.
It is plain HTML, CSS and JavaScript. No build step, no framework, no server, no account.

## What plays where

| Source | Screen off / other apps | Equalizer | Needs |
|---|---|---|---|
| Your own audio files | Yes | Yes | Files on the phone (MP3, M4A, FLAC, OGG, Opus, WAV) |
| YouTube likes and playlists | No, the player must be on screen | No | A web address, plus a free Google client ID for likes |

YouTube's developer policy bans background players and bans separating audio from video.
Only YouTube Premium or YouTube Music Premium unlocks those.

## Put it online (GitHub Pages, free)

A phone will only install an app that comes from an `https://` address.

1. Put everything in this folder in a GitHub repository, with `index.html` at the top level. On a free GitHub account the repository must be **public** for Pages to work (Settings, General, Danger Zone, Change visibility). Public means the code is visible. Your songs and client ID are not in it.
2. In the repository: Settings, Pages, Source "Deploy from a branch", branch `main`, folder `/ (root)`, Save.
3. After a minute or two it is live at `https://YOUR-NAME.github.io/REPO-NAME/`.
4. Android: open it in Chrome, menu, "Add to Home screen", Install. iPhone: Safari, Share, "Add to Home Screen".

Your songs are never uploaded. They stay in the browser storage of the device you add them on.
That also means each device needs its own copy, and clearing site data deletes them, so keep the originals.

## Connect your YouTube likes (once, about ten minutes)

1. Google Cloud Console: create a project, then enable **YouTube Data API v3**.
2. Consent screen: External. Add your own Gmail under Test users.
3. Credentials: Create OAuth client ID, type Web application. Authorized JavaScript origin: `https://YOUR-NAME.github.io` (no slash, no folder name).
4. In the app: YouTube, paste the client ID, Connect. Google warns that the app is unverified. That is expected, because it is yours.

The client ID is not a secret. If you ever get a client *secret*, this app does not need it: do not paste or commit it.

## How the code is organised

| File | Job | Why it is separate |
|---|---|---|
| `js/days.js` | Weekday rules, EQ presets | Pure data. Change what Monday means without touching logic |
| `js/store.js` | Saves songs and settings (IndexedDB) | Storage can be swapped later without changing the player |
| `js/tags.js` | Reads title, artist, cover, lyrics from files | Each format has its own layout |
| `js/engine.js` | Sound: EQ, crossfade, call handling | The hard part, kept away from buttons |
| `js/halo.js` | Visualizer | Decoration. If it breaks, music still plays |
| `js/youtube.js` | YouTube sign-in and on-screen player | Different rules from your own files |
| `js/app.js` | Connects buttons, queue and panels to the rest | The only file that knows about all the others |
| `sw.js` | Opens the app with no signal | The browser needs it as its own file |

**The idea worth learning:** `engine.js` tracks two things separately, what you *want* (`want`) and what is *happening* (`el.paused`).
When you want music and it has stopped, something interrupted you, so resume. When you pressed pause, do nothing.
One yes/no flag cannot tell those two apart. This is the same gap as "installed" versus "accepted" on an inspection log.

## Common mistakes

- **Opening `index.html` by double-click.** Browsers block modules on `file://`. Run `python3 -m http.server` in this folder and open `http://localhost:8000`.
- **Editing a file and the phone still shows the old one.** Raise `VERSION` in `sw.js`.
- **Google says "origin mismatch".** The origin in step 3 has a slash or folder name in it.

## Credits

Cover art, icon and the eight sample instrumentals were made for this app. Typeface: Anek Telugu by Ek Type (SIL Open Font License).
