import type { IconName } from "../ui/icons";

/** Sub, bass, low-mid, presence, air: warm for low, cool for high, pale in between. The place in the group says the band too, so colour is never the only sign. */
export const BAND_COLORS = ["#c46a4b", "#dba468", "#e4ddd0", "#8fb5da", "#5a86d0"] as const;
export const BAND_NAMES = ["Sub-bass", "Bass", "Mids", "Presence", "Air"] as const;
/** What each stands for. */
export const BAND_HZ = ["under 60 Hz", "60 to 250 Hz", "250 Hz to 2 kHz", "2 to 6 kHz", "over 6 kHz"] as const;
/** What an object carries (KINDS in shared/spatial/kinds.ts). A mix, the last one, has no logo. */
export const KIND_SIGNS: readonly { name: string; icon: IconName }[] = [
  { name: "Sub-bass", icon: "wave-low" }, { name: "Bass", icon: "bass-clef" }, { name: "Instrument", icon: "guitar" }, { name: "Vocals", icon: "microphone" }, { name: "Shimmer", icon: "sparkle" },
];
