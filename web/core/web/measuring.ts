// The small rules of measuring a song in the page (web/core/backend-web.ts). Pure, so they are unit-tested.

/** A mono song is heard in both ears, so it is measured as both channels: BS.1770 adds the channels up, one alone reads 3 dB low. */
export const asHeard = (channels: Float32Array[]): Float32Array[] => (channels.length === 1 ? [channels[0]!, channels[0]!] : channels);
