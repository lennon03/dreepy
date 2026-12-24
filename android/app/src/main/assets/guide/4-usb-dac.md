# USB DAC

Settings, Advanced, "USB DAC output" sends the sound to a USB DAC without Android resampling or mixing it. "USB DAC output" in the sound output menu of Now Playing goes there.

## Volume safety

- A DAC that Dreepy has not seen starts at -20 dB.
- Dreepy never sets a DAC above 0 dB, and never raises or restores its volume by itself.
- When a DAC arrives or leaves, or the output changes, the song pauses.
- Turn your DAC or amplifier down before you switch a route or Pure on: the phone's volume does not reach this output.

## Routes

- Android's bit-perfect mixer (Android 14 and newer): set the volume on the DAC, the volume keys do nothing.
- Dreepy's USB driver: the volume keys move the DAC's own volume.

## Pure

Pure sends the file's samples to the DAC with none of Dreepy's processing: no equalizer, boost, loudness matching, volume limit or player volume.
