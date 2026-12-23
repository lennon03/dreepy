# Direct to DAC and bit-perfect

Normally the system's mixer handles the sound before it reaches your DAC. With the [helper](helper.md), Dreepy can take the output device for itself (exclusive mode) in two ways. Open Settings, **Advanced**, **Output**.

| | |
|---|---|
| **Off** | The browser and the system's mixer play the sound |
| **Direct to DAC** | Past the mixer, with everything Dreepy does: equalizer, volume boost, spatial audio, room file, even loudness, Dreepy's volume |
| **Bit-perfect** | The song file's own samples at its own sample rate, nothing changed: no effects, no volume, no Atmos |

Both work in Dreepy's player on **Windows and Linux**. They are new: tried only briefly, on one real DAC on Windows. Linux has only run with a silent stand-in device.

## Direct to DAC

**Turn your DAC or amplifier down first.**

1. Start the helper (a recent one).
2. In **Output**, choose **Direct to DAC**, read the warning and press **Turn on**.
3. Pick the **Output device**, or leave the system's default. Press play.

- Your computer's volume keeps working, so turning Direct to DAC on or off changes nothing you hear, and Dreepy's volume stays where it is. A DAC with a volume control of its own applies the computer's volume itself; for any other device Dreepy applies it. The **Direct** line says which: **Volume by the DAC** or **Volume by Dreepy**. A lower level for the browser in the system's volume mixer is not counted.
- It is the volume of the device you play to. If you chose another one than the system's default, your volume keys change the default one, not this one.
- If the volume of the device, or what it can do, cannot be checked, the sound plays at -40 dB and the card says so.
- On Linux, Dreepy always applies it. While the device is held, the system no longer shows it: turning the system volume down and back up still works, but not above where it was. A sound card whose own mixer also follows the system volume gets it twice, and plays quieter.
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
