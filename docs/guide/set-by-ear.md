# Set by ear

Set by ear tunes the boost by listening. You pick a few volumes, set how much bass and treble sounds right at each, and Dreepy works out the curve between them. Only the differences between levels matter, so errors in your gear specs cancel out.

Open Settings, **Set by ear**. You need a song loaded in the player (queue it, then pause) and **All effects** switched on. The volume only changes when you press a button that says so.

![Set by ear, start](../screenshots/ear-start.webp)

## 1. Markers

Press **Start Set by ear** (if an old result is shown, press **New** first for a fresh one). Every marker is a step.

1. Press **Loop 10 s from here** to loop a passage.
2. Move the volume slider until the loop sounds right for the first marker, then press **Set to** (it shows the level now). Do this for each marker. Use the quiet markers for your quietest normal volume, and the loud ones for your loudest comfortable volume, not the maximum.
3. Press **Next: map the sound**.

You need at least two markers. The quietest and loudest must be far enough apart, and neighbouring ones too: Dreepy tells you when they are not. **All markers** opens the marker page. The system volume counts too: change it if the slider runs out.

![Markers step](../screenshots/ear-markers.webp)

## 2. Map

1. Change the volume to a level you want to tune. The lines in the graph are your markers.
2. Move the **Bass** and **Treble** sliders until it sounds right at that volume. **Filters** at the bottom changes the frequencies.
3. Press **Plot values**. A dot is added to the graph and to the table.
4. Repeat at other volumes. Use **Go to** in the table to return to a dot, and the cross to remove one.

You need at least two dots to save. ReplayGain is held on during the flow, so changing songs is fine.

![Map step](../screenshots/ear-map.webp)

## 3. Result and saving

Press **Save result**. It goes in the list under **Result** (up to 30, newest first) and shows under Volume boost as Set by ear dots. Go back to Map to change the gains: **Save again** updates the same result. **Done** leaves the flow, **Stop for now** keeps your draft so you can continue or start over later.

![Result step](../screenshots/ear-result.webp)

## Send it to the profile

The saved result has a fit (Power, by default) and a button **Calculate power function** (it names the picked curve). It puts the curve, max gain and Full at into the profile's groups. See them under Volume boost.

![A saved result](../screenshots/ear-saved.webp)

A saved result can be opened again with **Open**, renamed, duplicated or deleted.
