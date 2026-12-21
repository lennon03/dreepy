# Better binaural sound

Two outside projects can make headphone sound closer to your own head and room. Both are optional.

## Your own head model

[apple-personalized-audio-to-sofa](https://github.com/computablee/apple-personalized-audio-to-sofa) turns the personalised spatial audio profile of an iPhone head scan into a SOFA file. A SOFA file holds a head model (HRIR) that binaural software can use. Dreepy's default head model for spatial songs was made this way.

To make your own:

1. On your iPhone, set up Personalized Spatial Audio and do the head scan. The iPhone and your AirPods must be connected to your Mac.
2. On the Mac, the profiles are the `.dat` files in `~/Library/com.apple.bluetooth.services.cloud/CachedRecords/SoundProfileAsset`. Copy them to another folder.
3. Build the converter from the repository (it needs Xcode or the Command Line Tools), drop the `.dat` files into it and press Convert.

The files describe your head and ears, so keep them to yourself.

Dreepy cannot load your own SOFA file yet. For now the file is for other tools, such as the one below.

## Room sound for stereo music

[dsp.kamikami.eu](https://dsp.kamikami.eu/) is a browser tool that builds a 4-channel impulse response (a BRIR) from a SOFA head model and room settings. Make one there, for example from the SOFA file above. Then load it in Dreepy: Settings, **Volume boost** (the Equalizer box on the start page opens it), **Stereo convolution**, **Load file**, and turn **Convolution** on. The WAV needs 4 channels in the order LL, LR, RL, RR.

It applies to normal stereo music only. Spatial (Atmos) songs are already mixed for headphones by [OpenJOC](https://github.com/chyinan/OpenJOC), and Dreepy does not run them through the BRIR. See [Spatial audio](spatial-audio.md).

Back to the [guide](README.md).
