# Dreepy: Chrome extension (experimental)

Dreepy's equalizer on the audio of the current tab: the same audio chain as the player (`web/core/engine.ts`: preamp, fixed filters,
volume groups, shelves, clip cut) with the same level function (`computeLevel` in `shared/math.ts`). The settings come from the web
version (PWA); the system volume comes from the volume helper. Plan: `docs/next/EXTENSION.md`.

## Build and load

```
bun run build:extension      # bundles into extension/dist
```

Chrome: `chrome://extensions` -> Developer mode -> Load unpacked -> choose `extension/dist`. Open a tab that plays
audio, click the extension's icon, switch **On**. Switch it off in the popup (or close the tab) to stop.

## The extension id

`manifest.json` has a `key`, so every unpacked load gets the same id (`EXTENSION_ID` in `shared/extension.ts`). The PWA pushes its settings to that id (it knows the PWA's origin from `externally_connectable`: `https://dreepy-inky.vercel.app/*`, plus `http://localhost/*` and `http://127.0.0.1/*` for development), and the volume helper allows exactly `chrome-extension://<EXTENSION_ID>`. Open the PWA in Chrome and change a setting (or just load it): the popup's **Profile** line then shows the active profile. Until then the extension uses Dreepy's default settings. Only the web build sends (the desktop app has no Chrome runtime); failures are ignored silently.

The private key is not kept (not needed). The Chrome Web Store assigns its own id: after the first upload, put it in `EXTENSION_ID` and rebuild the PWA and the exe (the helper's allowed origin follows).

## Zip for the Chrome Web Store

```
bun run zip:extension        # builds, then writes dist/dreepy-extension-<version>.zip
```

The zipped manifest has no `key` (the store refuses it). Needs `zip` (or `tar` on Windows). Nothing is uploaded by the script. Bump `version` in `manifest.json` for each upload.

## How it works

- `background.ts` (service worker): on "start" gets the tab's one-time stream id (`tabCapture`) and creates the offscreen document. Receives the PWA's settings (`onMessageExternal`), checks their shape (`cleanSettings` in `settings.ts`: the defaults laid over them, garbage dropped), keeps a copy in `chrome.storage.local` for when the PWA is closed and forwards them to the offscreen document.
- `offscreen.ts`: one `Engine` per captured tab (stream -> preamp -> live correction -> limiter -> EQ -> speakers; capture mutes the tab, so the processed audio is played back). Opens `ws://127.0.0.1:4478/ws` (the volume helper), turns settings + system volume into the level with `computeLevel`, and updates the engines on every change. The tab keeps its own volume (`playerVolumeDb` is forced to 0) and the loudness lab stays off.
- `live-worklet.ts`: the loudness tap of the live correction (K-weighted, gated, `shared/liveCorrection.ts`).
- `popup.ts`: power for the tab, the active profile (read-only: change it in Dreepy), whether the volume helper is running, live readings (loudness, applied correction, limiter reduction; polled while the popup is open), the **live correction** switch (off by default, kept in `chrome.storage.local`), and a button that opens `https://dreepy-inky.vercel.app/` (the page has no address for its settings).

## What needs the volume helper

`Dreepy --volume-helper` (see ARCHITECTURE.md, "Volume helper") serves the system volume on `127.0.0.1:4478`. Without it the volume
counts as unavailable (0 dB, the loudest case, so no volume boost) and the popup says "not running". The extension retries every 10 s while a tab is captured.


### Start the helper with the system

- Windows: `Dreepy.exe --volume-helper --install-startup` (once; `--uninstall-startup` removes it). It writes the value `DreepyVolumeHelper` under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (no admin). The exe is built without a console window, so the helper runs invisibly (stop it in Task Manager).
- macOS: `~/Library/LaunchAgents/dreepy.volume-helper.plist` with `Label` = `dreepy.volume-helper`, `ProgramArguments` = [`/path/to/Dreepy-macos-arm64`, `--volume-helper`], `RunAtLoad` = true; then `launchctl load` it. (The helper only reads the volume there.)
- Linux: `~/.config/autostart/dreepy-volume-helper.desktop` with `[Desktop Entry]`, `Type=Application`, `Name=Dreepy volume helper`, `Exec=/path/to/Dreepy-linux-x64 --volume-helper`.

## Known limits

- Not tested in a real Chrome yet (nothing here runs a browser): the capture and offscreen flow, the PWA -> extension messaging, the helper link from the offscreen page and the `numberOfOutputs: 0` loudness tap are untested.
- The BRIR convolution is off (the extension has no BRIR file); the loudness lab is off.
- No settings page of its own. Stereo only.
- Chrome may close an offscreen document that has played no audio for 30 s (reason AUDIO_PLAYBACK): a paused tab for a long time can end the capture; switch it on again.
- Output-device changes rely on Chrome following the default device; the context is only resumed on `devicechange`.
