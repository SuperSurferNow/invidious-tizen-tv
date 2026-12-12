# Invidious Tizen TV

<p align="center">
  <a href="InvidiousTV.wgt?raw=true"><img alt="Download InvidiousTV.wgt" src="https://img.shields.io/badge/%E2%AC%87%20Download-InvidiousTV.wgt-7aa2ff?style=for-the-badge"></a>
</p>
<p align="center"><sub>Unsigned Tizen package (Tizen 5.0+) &middot; must be signed with your own Samsung certificate before installing &middot; <a href="#install-on-your-tv">how</a></sub></p>


A bare-bones, **anonymous YouTube search-and-watch app for Samsung Tizen TVs**, powered by [Invidious](https://invidious.io).

You search. You get results. You press OK. It plays. That's it.

- No home page, no recommendations, no "up next", no autoplay, no end screens
- No accounts, no recommendations feed, no watch history, no cookies. The only things stored (on the TV, nowhere else) are your instance, a few playback preferences, and the **channels you choose to follow**
- Thumbnails and video are fetched **through the Invidious instance**, so your TV never talks to Google
- If an instance is down, the app silently tries the next one
- **SponsorBlock** built in: sponsors, self-promo, "like & subscribe" reminders, intros and outros are skipped automatically (toast tells you), and shown as coloured marks on the progress bar. Lookups use SponsorBlock's k-anonymity endpoint — only the first 4 characters of a hash of the video id leave the TV, never the id itself. Toggle in the player's options menu.
- **Channels in search results**, with a channel page (newest / popular / oldest videos) and a **Following** list — a plain list of channels you picked yourself, kept only on the TV: no feed, no "new videos" suggestions, no account. Follow with the on-screen button, with RED on any channel or video, or from the player menu.
- **Search filters**: sort (relevance / newest / most viewed / top rated), upload date, length, and result type (videos & channels / videos / channels) — press ▲ from the first row.
- **HD adaptive playback (beta)** through Samsung's native AVPlay player, with automatic fallback to the standard stream if it fails
- Remembers (locally, on the TV) only: instance, followed channels, SponsorBlock on/off, HD on/off, preferred subtitle language
- Plain ES5 / flexbox, no frameworks — written to run on old Tizen web runtimes too

Targets **Tizen 5.0+ (2019 TVs and newer)** and is written to also work on older sets
(`required_version="2.3"` → 2015+ TVs; the 2015–2018 range is untested, see below).

## Controls

| Key | Search | Results | Player |
|---|---|---|---|
| ◀ ▶ | move between box / buttons | move | seek ±10 s (hold: 30 s, 60 s) |
| ▲ ▼ | – | move (loads more near the end); ▲ from the top row = filter bar (OK cycles a filter) | open options (quality · speed · subtitles · SponsorBlock · follow channel · open channel) |
| OK | opens the TV keyboard / presses button | play a video · open a channel | play / pause (in the menu: Channel → open it) |
| RED | – | follow / unfollow the channel of the selected card | – |
| CH ▲▼ | – | jump three rows | – |
| 0–9 | – | – | jump to 0–90 % of the video |
| Play · Pause · ⏪ ⏩ · Stop | | | work as expected |
| Back | press twice to exit | back one step (channel → search → home) | back to the list you came from (same card focused) |

When a video ends you're dropped back on the results list.

## Install on your TV

A `.wgt` is a Tizen widget package. Samsung TVs only install **signed** packages, and the signature is tied
to *your* certificate and TV, so the `.wgt` in Releases / CI is unsigned and must be re-signed once by you.

1. **TV**: Apps → press `1 2 3 4 5` on the remote → enable **Developer mode**, enter your PC's IP, reboot the TV.
2. **PC**: install [Tizen Studio](https://developer.tizen.org/development/tizen-studio/download) (with the *TV Extensions* package) and create a **Samsung certificate** in *Certificate Manager* (include your TV's DUID).
3. Connect: `sdb connect <TV-IP>`  (check with `sdb devices`).
4. Get the app: either grab `InvidiousTV.wgt` from the repo root (or Releases), or `./scripts/build.sh`.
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

- **HD is beta and unverified on hardware.** Standard playback uses Invidious's combined streams, which are usually
  **360p, sometimes 720p**. The *HD adaptive (beta)* entry in the Quality menu hands Invidious's DASH manifest to Samsung's
  AVPlay. The plumbing is tested against a fake AVPlay, but not on a real TV; if your TV can't play it the app drops back to
  the standard stream by itself. Choosing it once makes it the default for later videos. Playback speed isn't available in HD mode.
- **Playlists** are not shown (videos and channels only).
- **Following** is local to one TV: there's no sync between devices, and clearing the app's data clears the list.
- **Not verified on real hardware**: tested in desktop Chromium at 1920×1080 against a mock Invidious + SponsorBlock API (see `test/`).
  Please open an issue with your TV model / Tizen version if something misbehaves.
- Some public instances rate-limit or block API access; the failover helps but can't fix that.
- SponsorBlock needs `sponsor.ajay.app` to be reachable from your network; if it isn't, playback works normally without skipping.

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
