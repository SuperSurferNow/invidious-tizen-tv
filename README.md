# Invidious TV

A bare-bones, **anonymous YouTube search-and-watch app for Samsung Tizen TVs**, powered by [Invidious](https://invidious.io).

You search. You get results. You press OK. It plays. That's it.

- No home page, no recommendations, no "up next", no autoplay, no end screens
- No accounts, no subscriptions, no history, no cookies — the only thing stored is which Invidious instance you picked
- Thumbnails and video are fetched **through the Invidious instance**, so your TV never talks to Google
- If an instance is down, the app silently tries the next one
- Plain ES5 / flexbox, no frameworks — written to run on old Tizen web runtimes too

Targets **Tizen 5.0+ (2019 TVs and newer)** and is written to also work on older sets
(`required_version="2.3"` → 2015+ TVs; the 2015–2018 range is untested, see below).

## Controls

| Key | Search | Results | Player |
|---|---|---|---|
| ◀ ▶ | move between box / buttons | move | seek ±10 s (hold: 30 s, 60 s) |
| ▲ ▼ | – | move (loads more near the end) | open options (quality · speed · subtitles) |
| OK | opens the TV keyboard / presses button | play | play / pause |
| Play · Pause · ⏪ ⏩ · Stop | | | work as expected |
| Back | exit app | back to search | back to results (same card focused) |

When a video ends you're dropped back on the results list.

## Install on your TV

A `.wgt` is a Tizen widget package. Samsung TVs only install **signed** packages, and the signature is tied
to *your* certificate and TV, so the `.wgt` in Releases / CI is unsigned and must be re-signed once by you.

1. **TV**: Apps → press `1 2 3 4 5` on the remote → enable **Developer mode**, enter your PC's IP, reboot the TV.
2. **PC**: install [Tizen Studio](https://developer.tizen.org/development/tizen-studio/download) (with the *TV Extensions* package) and create a **Samsung certificate** in *Certificate Manager* (include your TV's DUID).
3. Connect: `sdb connect <TV-IP>`  (check with `sdb devices`).
4. Get the app: either grab `InvidiousTV.wgt` from Releases, or `./scripts/build.sh`.
5. Sign + install, using the profile name you created:
   ```sh
   tizen package -t wgt -s <your-profile> -- app/        # signs and writes InvidiousTV.wgt
   tizen install -n InvidiousTV.wgt -t <TV-name-from-sdb-devices>
   ```
   Or in Tizen Studio: *File → Import → Tizen → Tizen Project* → choose `app/`, then right-click → *Run As → Tizen Web Application*.

## Choosing an instance

Press **Instance** on the search screen. The list shows each instance's response time; pick one with OK,
or type your own address at the bottom (works great with a self-hosted instance). Press RED on a custom entry to remove it.

The first launch uses `yewtu.be`; the list in settings is refreshed from `api.invidious.io`.
Public instances come and go — if you see "couldn't reach an instance", pick another.

## Known limitations (honest list)

- **Quality**: playback uses Invidious's combined audio+video streams (`formatStreams`), which are usually
  **360p, sometimes 720p**, depending on what YouTube currently serves that instance. 1080p+ needs DASH
  (separate audio/video) — not implemented yet; Samsung's AVPlay would be the route.
- **Videos only**: channels and playlists are filtered out of results on purpose.
- **Untested on real hardware in this repo's CI**: it was verified in desktop Chromium at 1920×1080 against a mock
  Invidious API (see `test/`). Please open an issue with your TV model / Tizen version if something misbehaves.
- Some public instances rate-limit or block API access; the failover helps but can't fix that.

## Develop

```sh
./scripts/build.sh                       # → dist/InvidiousTV.wgt (unsigned)
npm i playwright && node test/e2e.js     # smoke test against test/mock-invidious.js
```

`app/` is the whole app: `index.html`, `css/style.css`, `js/app.js`, `config.xml`, `icon.png`.
Open `app/index.html` through any static server in a desktop browser to try it with the keyboard (arrows / Enter / Esc).

## Prior art

[`lennartschoch/invidious-tizen`](https://github.com/lennartschoch/invidious-tizen) is a TizenBrew module that adds D-pad
control to the regular Invidious website (needs TizenBrew, Tizen 5.5+). This project is different: a standalone
app with its own minimal UI built on the Invidious JSON API, no recommendations anywhere.

License: MIT
