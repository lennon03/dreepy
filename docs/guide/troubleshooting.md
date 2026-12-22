# Troubleshooting

## "Something is missing. Finish the setup."

A part that the place needs is not connected. Settings, **Advanced**, **Where it works** lists it with the steps. See [Where it works](modes.md).

## The helper is not found

- Open `DreepyHelper.exe` (Windows) or start `DreepyHelper-<os>-<arch>` (Linux, macOS) once (see [the helper](helper.md)). On Windows, look for its icon in the tray.
- Under Settings, Advanced, Where it works, press **Connect**.
- Your browser may have asked to allow local network access. Allow it, then press **Connect**.
- "Needs an update": download the newest helper file for your system (see [the helper](helper.md)) and start it.
- The helper uses port 4478. If another helper uses it, close that one.

## The extension is not found

Load it as in [the extension page](extension.md): Developer mode, **Load unpacked**, the unpacked folder. It must be Chrome or Edge, in the same browser you use for Dreepy. If it says "Needs an update", download the newest zip, unpack it over the old folder and reload it on the extensions page.

## No boost

- Is **All effects** on (Settings, Advanced), and the **Boost** switch on the Sound page?
- At 100% and above there is no boost. If the header says "Over 100%", turn the volume down.
- Raise **Boost** on the Sound page.
- Settings from before the setup existed can have markers that never fit your gear. Settings, Advanced, Visualiser, export and lab, **Reset to defaults** gives you the new ones.
- Check the markers and the groups under Volume boost.
- While Whole computer is on, the extension adds nothing of its own: the helper does it all.

## The sound is cut

The system volume is above your volume limit (60% by default, under Loudness, Advanced). Lower the system volume, or raise the limit if you know it is safe for you.

## Double EQ (too much bass, or a doubled sound)

Dreepy never applies its EQ twice itself: while Whole computer is on, the extension is left flat. Check that nothing else applies an EQ too: another EQ in Equalizer APO's `config.txt` or on the same device, a headphone app, or the same profile in two extensions.

## The sound is flat after I quit the helper

That is intended: when the helper quits, Whole computer goes flat. Open `DreepyHelper.exe` again, and open Dreepy's web version once so it can send your EQ again ("Your EQ is not applied yet" otherwise).

## Equalizer APO is "not turned on for your output device"

Open its Configurator (Device Selector) and tick your output device.

## The page forgot my music

The browser forgets picked files when the page reloads. Pick the folder again under Settings, Advanced, Library.
