# Volume boost

Quiet music sounds thin. Dreepy adds bass and treble as the volume goes down, and adds nothing at full volume. The page for this is Settings, **Advanced**, **Volume boost**.

## Volumes are in %

Everything is shown in % of a range you set with markers:

- **0%** is your quietest marker (by default "Barely audible").
- **100%** is full: the loudest marker (by default "Loudest"), where the boost ends.
- Louder than that there is no boost, and the header says "Over 100%".

The number in the header, next to the **All effects** switch, is the level you hear now on this scale.

## Amount

The **Amount** slider makes the whole boost weaker or stronger, from off to 150%. It is also on the Sound page, as **Boost**. For most people this is the only setting to touch.

## The two previews

Use the switch at the top of the page.

The row above the graph says the volume and how much each group is boosted there.

**By volume** shows how much each group is boosted (in dB) at each volume. The volume runs from quiet on the left to loud on the right. The scale runs from 0 to +12 dB. It goes higher only for a larger boost, and below 0 only for a cut. While the boost or all effects are off, the lines are grey and the row says so. Solid lines are the boost Dreepy uses. The dotted vertical lines are your markers. Their names are under the slider.

![By volume](../screenshots/boost.webp)

**Frequencies** shows the response of your earphones or headphones at one volume: **With boost**, **Without** the volume boost, and the **Target**. The space between the first two is filled in the colour of each group, or in grey when a group cuts.

![Frequencies](../screenshots/response.webp)

### The volume slider

Move the slider under the graph to see the boost at another volume. The graph follows the slider. It ends at 100%, where the boost ends. Press a marker's name, or its tick on the slider, to jump there. When names would run into each other, some markers have only a tick.

![The graph at the loudest: no boost](../screenshots/boost-out.webp)

**Follow what plays** is off by default: the slider only previews, and nothing you hear changes. Turn it on and the preview follows your real volume and the song that plays, and the slider changes the real volume (the player volume, or the Windows volume where the helper can set it).

If you saved a [Set by ear](set-by-ear.md) result, pick it under **Set by ear dots** to see its dots, and pick a **Fit** (Power by default) to see the curve fitted through them (dashed).

## Markers

Markers are levels at your ear that you name yourself. Each [profile](getting-started.md#profiles) has its own. Set them under Settings, **Loudness**, **Volume markers**.

![Volume markers](../screenshots/markers.webp)

- Type a name and a level in %, or press **Measure** while music plays to take the level you hear now.
- **Add marker** adds one, **Defaults** restores the four default ones, **Edit in dB** edits the levels in dB.
- The % scale needs at least two markers. Measure again after you change the gear, the DAC volume or the earphones.
- **Graphs start below the quietest marker by** adds room to the left of 0%.
- The volume limit caps the volume, not a marker.

## Fine-tune: groups

**Fine-tune** at the bottom of the page holds the groups.

![Fine-tune](../screenshots/boost-fine.webp)

The built-in profile has **Bass** and **Treble**. Each has a switch and one slider: the most it adds when you listen quietly.

**Edit** shows the rest. Set by ear and the Magic finder fill these in for you:

![A group's details](../screenshots/boost-edit.webp)

- its filters (type, frequency, Q and max gain);
- a **Curve** (Power by default) and its **Power**: how fast the boost grows as you turn down;
- **Full below**: the second slider, a volume. At and below it the group has its full boost, above it the boost shrinks to nothing at 100%. It takes a marker when you come near one, shows its name and moves with that marker.

**Add group** adds one. Changes apply at once. A Set by ear result sets the amount back to 100%.

## Magic finder

A card on the Sound page works the group values out from how hearing changes with volume (ISO 226). It asks for three things:

1. **Your IEM (or headphones, or speakers) and amp**: sensitivity in dB/Vrms, or in dB/mW with the impedance, and the amp's output in Vrms. Or type the loudest level in dB if you know it.
2. **System volume**: it has to be read, which takes the [helper](helper.md). The card shows the level at your ear now.
3. **The volume that sounds right to you**, in dB at your ear. **Use the volume now** takes the level playing now.

**Find my values** puts the result in the profile in use and sets the amount back to 100%; **Undo** takes it back. A boost that grows comes in over a few seconds. It is an estimate and may be inaccurate: your ears decide. It needs a computer, not a phone.

## Loud

Your loud (100%) is where the boost ends. Say what it is under Settings, **Loudness** (see [Getting started](getting-started.md)), before you measure markers or run Set by ear. The percentages on this page run over your markers, so they are not the same numbers as "% of loud".
