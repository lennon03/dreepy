# Bit-perfect playback

Normally your browser and the system's mixer handle the sound before it reaches your DAC. With bit-perfect playback on, the [helper](helper.md) plays the song itself: it takes the output device for itself (exclusive mode) and sends the file's own samples at the file's own sample rate, with nothing changed. The code that does this is [Hummingbird](https://github.com/hummingbird-player/hummingbird)'s.

It works on **Windows and Linux**, in Dreepy's player. It is new: it has been tested with a silent stand-in device, **not yet on a real DAC**.

## Turn it on

**Turn your DAC or amplifier down first.** Songs play at full level, which can be far louder than you are used to.

1. Start the helper (a recent one).
2. Open Settings, **Where it works**, and switch on **Bit-perfect playback**. Read the warning and press **Turn on**.
3. Pick the **Output device**, or leave the system's default.
4. Press play.

## While it is on

| | |
|---|---|
| Volume | Set it on your DAC or amplifier. Dreepy's volume controls, "your loud", the preamp and the system volume slider are off, and the computer's volume may not apply |
| Volume boost, equalizer, convolution, spatial audio, ReplayGain, even loudness | Not applied. The Boost slider, the Magic finder and Hold for original are off, and Dreepy's volume limit does not apply either |
| Equalizer APO, EasyEffects | Skipped |
| Other apps | Cannot use the same device while Dreepy has it (it keeps it while paused, until you close the tab, switch this off or leave the player) |
| Visualiser, the boost in the sidebar | Nothing to show: the browser does not get the sound. The boost is a flat line |
| Media keys | May not reach Dreepy, because the browser itself is silent |
| Between songs | A short gap |
| The volume tools (Set by ear, Compare, markers), the test song | Play through the browser while they run |

## What the player bar says

- **Bit-perfect**: the device plays the file's samples exactly. Point at it for the sample rate and bit depth.
- **Not bit-perfect**: point at it for why. For example the device cannot take the file's bit depth, or the file is MP3 or another lossy format that has no exact samples to keep.

Some songs play through the browser as usual, with Dreepy's volume and sound: Atmos songs, files the helper cannot read (Opus, for example), a sample rate the device cannot do (Dreepy does not resample), and every song while the helper is not running.

If the device is taken by another app, not allowed, or unplugged, playback stops and says so. A device you chose is never replaced by another one.

## Linux

The helper needs the ALSA and PipeWire libraries (PipeWire 0.3.53 or newer; Debian 12, Ubuntu 23.04, Fedora 38 and newer have them).

On Windows, "Allow applications to take exclusive control of this device" must be on (Sound settings, the device's properties, Advanced); it is by default.
