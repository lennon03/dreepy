// What a song is, as far as a DAC cares.

export interface SongFormat {
  rate: number;
  /** The file's integer bits; 0 when it has no integer samples of its own (lossy, float, an Atmos render). */
  bits: number;
  channels: number;
}

/** From music-metadata's `format`; null when the rate is not told. */
export function formatOf(f: { sampleRate?: number; bitsPerSample?: number; lossless?: boolean; numberOfChannels?: number; codec?: string }): SongFormat | null {
  const opus = /opus/i.test(f.codec ?? ""); // always decoded at 48 kHz, whatever the file says it was made from
  const rate = opus ? 48000 : f.sampleRate;
  if (!rate) return null;
  const integer = f.lossless === true && !/float/i.test(f.codec ?? "");
  return { rate, bits: integer ? (f.bitsPerSample ?? 0) : 0, channels: f.numberOfChannels ?? 2 };
}

export const khz = (rate: number) => `${rate / 1000} kHz`;
