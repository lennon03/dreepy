# Volume boost

Quiet music sounds thin. Dreepy adds bass and treble as the volume goes down, and adds nothing at full volume. The page for this is Settings, **Volume boost**.

## Volumes are in %

Everything is shown in % of a range you set with markers:

- **0%** is your quietest marker (by default "Absolute zero").
- **100%** is full: the loudest marker (by default "Dangerously high"), where the boost ends.
- Above 100% there is no boost. The graph then shows 0 dB, and the number can be higher than 100%.

The number in the header, next to the **Equalizer** switch, is the level you hear now on this scale.

## The two previews

Use the switch at the top of the page.

**Volume change preview** shows how much each group is boosted (in dB) at each volume. The volume runs from loud on the left to quiet on the right. Solid lines are the boost Dreepy uses. The vertical lines are your markers.

![Volume change preview](../screenshots/boost.webp)

**Frequency response preview** shows the response of your EQ at one volume.

![Frequency response preview](../screenshots/response.webp)

### The preview level slider

Move the **Preview level** slider to see the boost at another volume. The graph follows the slider. Its range follows the level too: drag the slider past 100% and the graph grows to show it (and goes back when you return).

![The graph at 262%: no boost above 100%](../screenshots/boost-out.webp)

**Sync with volume** is off by default: the slider only previews, and nothing you hear changes. Turn it on and the preview follows your real volume and the song that plays, and the slider changes the real volume (the player volume, or the Windows volume where the helper can set it).

If you saved a [Set by ear](set-by-ear.md) result, pick it under **Set by ear dots** to see its dots, and pick a **Fit** (Power by default) to see the curve fitted through them (dashed).

## Markers

Markers are levels at your ear that you name yourself. Set them under Settings, **Gear & volume**, **Volume markers**.

![Volume markers](../screenshots/markers.webp)

- Type a name and a level in %, or press **Measure** while music plays to take the level you hear now.
- **Add marker** adds one, **Defaults** restores the four default ones, **Edit in dB** edits the levels in dB.
- The % scale needs at least two markers. Measure again after you change the gear, the DAC volume or the earphones.
- **Graphs start below the quietest marker by** adds room to the left of 0%.
- The system volume warning caps the volume, not a marker.

## Profile: groups

The **Profile** section of the Volume boost page holds the profile's groups. The default profile has **Bass** and **Treble**. Each group has:

- an on switch, a name, and its filters (type, frequency, Q and max gain);
- a **Curve** (Power by default) and its **Power**: how fast the boost grows as you turn down;
- **Full at**: the marker (or a custom level) where the group reaches its full boost. Below it the boost stays at its maximum, above it the boost shrinks to nothing at 100%.

**Add group** adds one. Changes apply at once.

## Gain

The Gain button in the player bar sets how loud the music is at full volume (see [Getting started](getting-started.md)). Set it before you measure markers or run Set by ear.
