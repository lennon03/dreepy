# Dreepy: Chrome extension (experimental)

User guide: `docs/guide/extension.md`.

Dreepy's equalizer on the audio of the current tab: the same audio chain as the player (`web/core/engine.ts`: preamp, fixed filters,
volume groups, shelves, clip cut) with the same level function (`computeLevel` in `shared/math.ts`). The settings come from the web
version (PWA). A tab follows the system volume (from the volume helper) or, where that is not followed, a volume of its own kept here. The PWA also pushes its mode (`shared/mode.ts`). Plan: `docs/next/EXTENSION.md`.

## Build and load

```
bun run build:extension      # bundles into extension/dist
```

Chrome: `chrome://extensions` -> Developer mode -> Load unpacked -> choose `extension/dist`. Open a tab that plays
audio, click the extension's icon, switch **On**. Switch it off in the popup (or close the tab) to stop.

## The extension id

`manifest.json` has a `key`, so every unpacked load gets the same id (`EXTENSION_ID` in `shared/extension.ts`). The PWA pushes its settings to that id (it knows the PWA's origin from `externally_connectable`: `https://dreepy-inky.vercel.app/*`, plus `http://localhost/*` and `http://127.0.0.1/*` for development), and the volume helper allows exactly `chrome-extension://<EXTENSION_ID>`. Open the PWA in Chrome and change a setting (or just load it): the popup's **Profile** and **Mode** lines then show the active profile and mode. Until then the extension uses Dreepy's default settings. Only the web build sends (the desktop app has no Chrome runtime); failures are ignored silently.

The private key is not kept (not needed). The Chrome Web Store assigns its own id: after the first upload, put it in `EXTENSION_ID` and rebuild the PWA and the exe (the helper's allowed origin follows).

## Zip for the Chrome Web Store

```
bun run zip:extension        # builds, then writes dist/dreepy-extension-<version>.zip
```

The zip keeps the manifest's `key`, so an unpacked load has the id the web version looks for. For the Chrome Web Store run `bun extension/zip.ts --store`: that one has no `key` (the store refuses it). The web version also offers the extension itself, as `/dreepy-extension.zip` (made by `build-pwa.ts`). Needs `zip` (or `tar` on Windows). Nothing is uploaded by the script. Bump `version` in `manifest.json` for each upload.

## How it works

- `background.ts` (service worker): on "start" gets the tab's one-time stream id (`tabCapture`) and creates the offscreen document. Receives the PWA's settings (`onMessageExternal`), checks their shape (`cleanSettings` in `settings.ts`), keeps a copy in `chrome.storage.local` (also the mode and the web volume) and forwards them; answers the PWA's `status`, `live` (live correction) and `webVolume` requests. It is also the PWA's way to the volume helper (a port named `volume`, the PWA's production origin only: read and set the system volume, start-with-Windows), so the browser asks no local-network question for the page.
- `helper-link.ts`: the WebSocket and HTTP routes of the helper.
- `offscreen.ts`: one `Engine` per captured tab (stream -> preamp -> live correction -> limiter -> EQ -> speakers; capture mutes the tab, so the processed audio is played back). Opens `ws://127.0.0.1:4478/ws` (the volume helper), turns settings + volume into the level with `computeLevel`, and updates the engines on every change. A tab follows the web volume (as `playerVolumeDb`, with the gear counted as estimated) where the system volume is not followed or not read; otherwise the system volume, and the tab keeps its own volume (`playerVolumeDb` is 0). Over the system volume warning the sound is cut. The loudness lab stays off.
- `live-worklet.ts`: the loudness tap of the live correction (K-weighted, gated, `shared/liveCorrection.ts`).
- `popup.ts` / `popup.css` (the app's look): power for the tab, the active profile, the **Volume** slider (in %, shown while the system volume is not followed and when no system volume is read), track loudness, correction, the live-correction switch (also on the website), the helper's system volume with a **Start** button (hidden while the tab follows the web volume), details (value the capture uses, last 10 s, limiter, helper link), and **Settings**, which opens Where it works in the web version (`/settings/where`). On Dreepy's own pages (the `externally_connectable` list, `own-pages.ts`) the switch is off with one line saying why, and `background.ts` refuses the capture.

## Whole computer (global mode)

The extension also carries the web version's global mode requests to the tray helper (same port and origin check as the volume): `GET /api/global`, `PUT /api/global` and `PUT /api/global/table` (the table is about 40 KB, the one large message), and passes the helper's `global` status pushes on. While the helper reports `active`, the offscreen document makes every captured tab neutral (no EQ, preamp or live correction; the tab's own volume stays) through `neutralLevel` in `shared/global.ts`, and goes back at once when it stops or the helper is gone.

## The volume helper

It serves the system volume on `127.0.0.1:4478`. Without it no system volume can be read, so the tabs follow the web volume instead.

On Windows use the tray program, `bun run build:helper` -> `dist/DreepyHelper.exe` (`helper/DreepyHelper.cs`, built with the C# compiler that ships with Windows). Opening it once installs it to `%LOCALAPPDATA%\Dreepy` (it asks first), registers `dreepy-helper:` so the extension and the website can start it (the browser asks before it does), and optionally starts it with Windows. The tray menu has Start with Windows, Uninstall and Quit. It is not signed, so SmartScreen may warn. `--portable` runs it without installing.

macOS and Linux use the helper binary built by `bun run build linux macos` (`DreepyHelper-<os>-<arch>` in the release; ARCHITECTURE.md). It runs as the helper with no flag (`--volume-helper` still works):

- macOS: `~/Library/LaunchAgents/dreepy.volume-helper.plist` with `Label` = `dreepy.volume-helper`, `ProgramArguments` = [`/path/to/DreepyHelper-macos-arm64`], `RunAtLoad` = true; then `launchctl load` it.
- Linux: `~/.config/autostart/dreepy-volume-helper.desktop` with `[Desktop Entry]`, `Type=Application`, `Name=Dreepy volume helper`, `Exec=/path/to/DreepyHelper-linux-x64`.

## Known limits

- Not tested in a real Chrome yet (nothing here runs a browser): the capture and offscreen flow, the PWA -> extension messaging, the helper link from the offscreen page and the `numberOfOutputs: 0` loudness tap are untested.
- The BRIR convolution is off (the extension has no BRIR file); the loudness lab is off.
- Settings are on the website (Settings, Where it works). Stereo only.
- Not tried yet: installing the tray helper, starting it from a link, and the website reaching the volume through the extension.
- Live correction (`shared/liveCorrection.ts`) estimates each track's loudness as it plays. A new track is noticed only after 1.5 s of silence, so gapless albums and crossfades count as one. The site's own volume slider acts before the capture and looks like a quieter or louder track.
- Chrome may close an offscreen document that has played no audio for 30 s (reason AUDIO_PLAYBACK): a paused tab for a long time can end the capture; switch it on again.
- Output-device changes rely on Chrome following the default device; the context is only resumed on `devicechange`.
