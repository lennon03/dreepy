# Troubleshooting

## A mode is greyed out in the menu

Something it needs is missing. Press **Set up**, or choose the mode: Settings, **Mode** opens at the row that needs something. See [Modes](modes.md).

## "Helper not connected"

- Open `DreepyHelper.exe` (Windows) or start `DreepyHelper-<os>-<arch>` (Linux, macOS) once (see [the helper](helper.md)). On Windows, look for its icon in the tray.
- In Settings, Mode, press **Start** or **Connect**.
- Your browser may have asked to allow local network access. Allow it, then press **Connect**.
- "The helper needs an update": download the newest helper file for your system (see [the helper](helper.md)) and start it.
- The helper uses port 4478. If another helper uses it, close that one.

## "Extension not installed in this browser"

Load it as in [the extension page](extension.md): Developer mode, **Load unpacked**, the unpacked folder. It must be Chrome or Edge, in the same browser you use for Dreepy. If it says "update it", download the newest zip, unpack it over the old folder and reload it on the extensions page.

## No boost

- Is the **Equalizer** switch on (top right of Settings)?
- At 100% and above there is no boost. If your header number is above 100%, turn the volume down.
- In Music + browser tabs and Whole computer, the system volume must be read. Without a connected helper it counts as full volume, so there is no boost.
- Check the markers and the groups under Volume boost.
- While Whole computer is on, the player and the extension add nothing of their own: the helper does it all.

## The sound is cut

The system volume is above the system volume warning (60% by default, under Gear & volume) and Dreepy can read it. Lower the system volume, or raise the warning if you know it is safe for you.

## Double EQ (too much bass, or a doubled sound)

Dreepy never applies its EQ twice itself: while Whole computer is on, the player and the extension are left flat. Check that nothing else applies an EQ too: another EQ in Equalizer APO's `config.txt` or on the same device, a headphone app, or the same profile in two extensions.

## The sound is flat after I quit the helper

That is intended: when the helper quits, Whole computer goes flat. Open `DreepyHelper.exe` again, and open Dreepy's web version once so it can send your EQ again ("Your EQ is not applied yet" otherwise).

## Equalizer APO is "not turned on for your output device"

Open its Configurator (Device Selector) and tick your output device.

## The page forgot my music

The browser forgets picked files when the page reloads. Pick the folder again under Settings, Library.
