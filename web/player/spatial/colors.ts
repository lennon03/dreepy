/** Sub, bass, low-mid, presence, air, in the order of the spectrum. The place in the group says the band too, so colour is never the only sign. */
export const BAND_COLORS = ["#d8604f", "#d9a441", "#6fb573", "#4aa3cf", "#a184e0"] as const;
/** What each stands for, in Hz. */
export const BAND_NAMES = ["Under 60 Hz", "60 to 250", "250 to 2k", "2k to 6k", "Over 6k"] as const;
/** What an object carries (KINDS in shared/spatial/kinds.ts): the bands' colours in the same order, and a neutral one for a mix. */
export const KIND_COLORS = [...BAND_COLORS, "#cbccd4"] as const;
export const KIND_NAMES = ["Sub-bass", "Bass", "Instrument", "Vocals", "Shimmer", "Mix"] as const;
