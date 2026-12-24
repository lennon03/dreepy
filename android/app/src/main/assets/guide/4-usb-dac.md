# USB DAC

Settings, Advanced, “USB DAC output” sends the sound to a DAC without Android resampling or mixing.

## Volume safety

- A new DAC starts at -20 dB.
- Dreepy never sets a DAC above 0 dB, and never raises or restores its volume by itself.
- When a DAC arrives or leaves, or the output changes, the song pauses.
- Turn your DAC or amplifier down before you switch a route or Pure on: the phone’s volume does not reach this output.

## Routes

- Android’s bit-perfect mixer (Android 14+): set the volume on the DAC; volume keys do nothing.
- Dreepy’s USB driver: volume keys move the DAC’s volume.

## Pure

No equalizer, boost, loudness matching, volume limit or player volume.
