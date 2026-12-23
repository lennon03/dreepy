# Direct to DAC and bit-perfect

Normally the system's mixer handles the sound before it reaches your DAC. With the [helper](helper.md), Dreepy can take the output device for itself (exclusive mode) in two ways. Open Settings, **Advanced**, **Output**.

| | |
|---|---|
| **Off** | The browser and the system's mixer play the sound |
| **Direct to DAC** | Past the mixer, with everything Dreepy does: equalizer, volume boost, spatial audio, room file, even loudness, Dreepy's volume |
| **Bit-perfect** | The song file's own samples at its own sample rate, nothing changed: no effects, no volume, no Atmos |

Both work in Dreepy's player on **Windows and Linux**. They are new: tested with a silent stand-in device, **not yet on a real DAC**.

## Direct to DAC

**Turn your DAC or amplifier down first.**

1. Start the helper (a recent one).
2. In **Output**, choose **Direct to DAC**, read the warning and press **Turn on**.
3. Pick the **Output device**, or leave the system's default. Press play.

- Your computer's volume no longer applies. Dreepy lowers its own volume by as much, so it does not get louder. Where the helper cannot read the computer's volume, Dreepy's volume starts at -40 dB. A lower level for the browser in the system's volume mixer is not counted.
- Turning it off, or leaving the player, gives the volume back: never louder than before you turned it on, and what you turned down stays down. If the computer's volume is muted or cannot be read, Dreepy's volume is not raised.
- A profile that would be louder through its preamp lowers Dreepy's volume by as much.
- The sound arrives about an eighth of a second late. The seek bar, lyrics and visualiser wait for it.
- Other apps cannot use the device while music plays. After 10 seconds of pause it is given back.
- If the helper stops or the device is taken or unplugged, playback pauses and says so. Nothing moves to the speakers.
- It needs Chrome or Edge.

## Bit-perfect

The code that plays the file is [Hummingbird](https://github.com/hummingbird-player/hummingbird)'s.

### Turn it on

**Turn your DAC or amplifier down first.** Songs play at full level, which can be far louder than you are used to.

1. Start the helper (a recent one).
2. In **Output**, choose **Bit-perfect**, read the warning and press **Turn on**.
3. Pick the **Output device**, or leave the system's default.
4. Press play.

### While it is on

| | |
|---|---|
| Volume | Set it on your DAC or amplifier. Dreepy's volume controls, the preamp and the system volume slider are off, and the computer's volume may not apply |
| Volume boost, equalizer, room file, spatial audio, ReplayGain, even loudness | Not applied. The Boost sliders, the Magic finder and Hold for original are off, and Dreepy's volume limit does not apply either |
| Equalizer APO, EasyEffects | Skipped |
| Other apps | Cannot use the same device while Dreepy has it (it keeps it while paused, until you close the tab, switch this off or leave the player) |
| Visualiser, the boost in the sidebar | Nothing to show: the browser does not get the sound. The boost is a flat line |
| Media keys | May not reach Dreepy, because the browser itself is silent |
| Between songs | A short gap |
| The volume tools (Set by ear, Compare, markers), the test song | Play through the browser while they run |

### What the player bar says

- **Bit-perfect**: the device plays the file's samples exactly. Point at it for the sample rate and bit depth.
- **Not bit-perfect**: point at it for why. For example the device cannot take the file's bit depth, or the file is MP3 or another lossy format that has no exact samples to keep.

Before a full-level song that follows quieter sound (an Atmos song, say), Dreepy pauses and asks.

Some songs play through the browser as usual, with Dreepy's volume and sound: Atmos songs, files the helper cannot read (Opus, for example), a sample rate the device cannot do (Dreepy does not resample), and every song while the helper is not running.

If the device is taken by another app, not allowed, or unplugged, playback stops and says so. A device you chose is never replaced by another one.

## Linux

The helper needs the ALSA and PipeWire libraries (PipeWire 0.3.53 or newer; Debian 12, Ubuntu 23.04, Fedora 38 and newer have them).

On Windows, "Allow applications to take exclusive control of this device" must be on (Sound settings, the device's properties, Advanced); it is by default.
