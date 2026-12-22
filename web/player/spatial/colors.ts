import type { IconName } from "../ui/icons";

/** Sub, bass, low-mid, presence, air, in the order of the spectrum. The place in the group says the band too, so colour is never the only sign. */
export const BAND_COLORS = ["#d8604f", "#d9a441", "#6fb573", "#4aa3cf", "#a184e0"] as const;
/** What each stands for, in Hz. */
export const BAND_NAMES = ["Under 60 Hz", "60 to 250", "250 to 2k", "2k to 6k", "Over 6k"] as const;
/** What an object carries (KINDS in shared/spatial/kinds.ts). A mix, the last one, has no logo. */
export const KIND_SIGNS: readonly { name: string; icon: IconName }[] = [
  { name: "Sub-bass", icon: "wave-low" }, { name: "Bass", icon: "bass-clef" }, { name: "Instrument", icon: "guitar" }, { name: "Vocals", icon: "microphone" }, { name: "Shimmer", icon: "sparkle" },
];
