# YT Music

`yt-music`: the player at the foot of the sidebar, for the YouTube Music tab in Chrome. macOS only.

## Good to know

- `daemon.js` is the only program that talks to Chrome. Its queue is in [workdeck-yt-queue](../workdeck-yt-queue/README.md).

## Files

| File | What it does |
|---|---|
| `main.js` | yt-music: the YT Music tab playing in Google Chrome, at the foot of the side panel: the track, its time, and previous, back 10 s, play/pause, forward 10 s and next |
| `daemon.js` | yt-music daemon: the one process that talks to Chrome, for every copy of the mod |

This mod has no tests here.

## Where it comes from

A copy from cybertron288's herdr-mods. Changed: previous and next, and the queue. Credits and licence: [NOTICE](../../NOTICE).
