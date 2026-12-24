# Kinglet

[![Status: in planning](https://img.shields.io/badge/status-in%20planning-8F7BE0)](#roadmap)
[![Chrome · Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-2A1B4D)](#how-it-will-work)
[![Network requests: none](https://img.shields.io/badge/network%20requests-none-8F7BE0)](#privacy)
[![License: MIT](https://img.shields.io/badge/license-MIT-BBAAF5)](LICENSE)

A crowned pixel mascot that lives in your browser. It walks along the bottom of the page, naps, wants to be **fed and petted**, and does small jobs for you on **Twitch**, **YouTube** and **GitHub**: it collects the channel points chest, dances to your music, and tells you when your checks went green. It is a cheeky little tyrant about all of it.

<p align="center">
  <img src="docs/img/hero.gif" alt="Concept art: the name KINGLET in pixel type inside a browser window, and a crowned purple pixel mascot with red eyes walking in along the bottom edge and holding up a sign that says BROWSE, PEASANT." width="100%">
</p>

<p align="center"><b>In planning: nothing to install yet.</b> · The pictures on this page are concept art drawn from the real mascot sprite; they will be replaced by captures of the extension as each part ships.</p>

The mascot is the one from the wallpaper behind [MascotClock](https://github.com/GaryCharbel/rainmeter-widget) and the buddy in [Touchbar Customizations](https://github.com/GaryCharbel/macos-touchbar-customizations), with the same look: Silkscreen pixel type, violet and lavender, red only for what is live.

## What it will do

<p align="center">
  <img src="docs/img/sites.gif" alt="Concept art: three panels. On Twitch the mascot cheers beside a gold chest under a sign saying CHEST SEIZED. On YouTube it dances with music notes under a sign saying DECENT TUNE. On GitHub it holds a sign saying ALL GREEN." width="100%">
</p>

| Site | Job | What happens |
|---|---|---|
| **Twitch** | Bonus chest | Collects the channel points bonus when it appears, and cheers |
| | Stream clock | Click the mascot to see how long the stream has been live and how long you have watched |
| | Live-now sign | Runs in with a sign when a channel you follow goes live, while a Twitch tab is open |
| **YouTube** | Player reactions | Dances to music, watches other videos, naps when you pause, and gives one nudge after a long session |
| | Playlist time left | Tells you how much watch time remains in a playlist |
| | Resume point | Remembers where you stopped in long videos and offers a **jump back** button |
| **GitHub** | CI watcher | Cheers or sulks when a pull request's checks finish, with a desktop notification if the tab is in the background |
| | Metadata sign | Holds up a sign listing what a pull request is missing: labels, milestone, assignee, project, linked issue |
| | Mailbag | Carries a full mailbag when you have unread notifications |

Every job has its own switch. On other sites the mascot stays away unless you turn on **roam everywhere**, and there it is only a pet.

## The pet

<p align="center">
  <img src="docs/img/moods.gif" alt="Concept art: four moods of the mascot. Idle and breathing, fed and sparkling, hungry with a flat mouth, and asleep with small Z letters." width="100%">
</p>

- **Pet it** with a click. **Feed it** treats, which it earns from chests and passing checks.
- It has a **mood** and a **hunger** level. Ignore it and it sulks; nothing worse. The jobs keep working whatever its mood.
- Mark sites as **time-wasters** and it gets grumpier the longer you stay. It complains; it never blocks anything.
- The popup shows **today's counters**: chests, watch time, pull requests that went green.
- **Sound effects** in pixel-game style, off by default.
- It speaks in short, bossy lines. You are a loyal subject.

## Two promises

### It never gets in the way

Extensions often break each other. This one is designed so it cannot:

- Everything it draws sits inside **one isolated element** of its own. No site and no other extension can restyle it, and it cannot restyle them.
- It **reads the page and changes nothing**, with exactly two exceptions: one click on the Twitch bonus chest, and one seek of the video at the moment you press *jump back*.
- **No keyboard shortcuts**, so it cannot steal a key from a site or another extension.
- It never plays, pauses or changes the volume or speed of a video, and never touches your media keys.
- It does not block or rewrite network requests, replace your new tab page or add right-click menu entries.
- When another extension has rearranged the page and a job cannot find what it needs, that job goes quiet instead of breaking.
- It never covers the video player, the chat box or a text field, and it disappears in fullscreen.

Automated tests will run it next to a second extension that rearranges the same pages, and check that the page is identical with and without Kinglet.

### Privacy

- **No network requests.** Nothing it sees is sent anywhere: no analytics, no accounts, no remote code.
- **No status sharing.** What you watch, read or work on is never shown to other people.
- It keeps only its own settings, the pet's mood and a few daily counters, on your PC. The counters are numbers: no video titles, channel names or repository names.

## Permissions

| Permission | Why |
|---|---|
| Storage | Your settings, the pet's mood and the daily counters |
| Notifications | Telling you when checks finish or a channel goes live |
| Twitch, YouTube, GitHub | The only sites it runs on |
| Other sites *(optional)* | Asked for only if you switch on **roam everywhere**, and given back when you switch it off |

## How it will work

<p align="center">
  <img src="docs/architecture.svg" alt="Architecture: a site adapter reads the Twitch, YouTube or GitHub page and emits events to the helpers. The helpers and the care rules drive the mascot engine, which draws in its own shadow root. A service worker handles notifications and relays events between tabs, a popup and settings page control everything, and all state is kept in local storage. A Windows companion is planned later as an optional local addition." width="100%">
</p>

- **Site adapters** are the only code that knows a site's layout. Each turns the page into plain events ("the chest appeared", "checks finished"), so a site redesign is fixed in one file.
- **Helpers** are the nine jobs. They receive events and decide what the mascot does; they never look at the page themselves.
- **Care** holds the mood, hunger, treats and counters as plain rules.
- **The mascot engine** knows nothing about any website. It animates only while something moves and is still the rest of the time.
- **Twitch, YouTube and GitHub change pages without reloading**, so each adapter watches for in-site navigation and starts or stops its jobs.

Built with Chrome Manifest V3, [WXT](https://wxt.dev/), TypeScript, Vitest and Playwright.

## Roadmap

Built one part at a time: a part ships only when it is finished and tested.

| | Phase | What it covers |
|:-:|---|---|
| ⏳ | **0 · Foundation** | Project setup, tests, CI, the isolated element, the coexistence test harness |
| 🗓️ | **1 · The mascot** | Sprite and animations, dragging, mood, feeding and petting, the popup |
| 🗓️ | **2 · YouTube** | Player reactions, playlist time left, resume point |
| 🗓️ | **3 · Twitch** | Bonus chest, stream clock, live-now sign |
| 🗓️ | **4 · GitHub** | Metadata sign, CI watcher, mailbag |
| 🗓️ | **5 · Extras** | Time-wasters, daily counters, sound effects |
| 🗓️ | **6 · Settings and polish** | Full settings page, roam everywhere, reduced motion, accessibility |
| 🗓️ | **7 · Release** | Packaged release with install steps |

### Later: a Windows companion

An optional local app the extension can talk to, for things a browser cannot know. The extension works fully without it, and nothing travels over the internet.

- **Game awareness**: the mascot goes quiet while a game is running.
- **Real away detection**: it sleeps when you have left the PC, not just the browser.
- **Local code**: on GitHub it can mention unpushed commits, a branch that is behind, or a finished local build.
- **Stream overlay**: the mascot as a browser source for streaming software, showing poses only.
- **Wallpaper mood**: an animated wallpaper mascot mirrors the pet's mood.
- **PC health**: it reacts when the PC runs hot or the browser uses a lot of memory.
- **Summon key**: a system-wide hotkey that calls the mascot.
- **Save file**: mood and counters kept on disk, shared between Chromium browsers.

## About the pictures

The illustrations are generated by [`tools/art/readme_art.py`](tools/art/readme_art.py) from the mascot's sprite atlas, on a small pixel grid scaled up without smoothing. The typeface is [Silkscreen](https://github.com/googlefonts/silkscreen) (SIL Open Font License).
