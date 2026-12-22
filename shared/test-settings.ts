// For the tests: settings with exactly known gear, the check values of roadmap.txt (Kasier, 121 dB/Vrms, on a Dawn Pro 2 with 4.1 Vrms).
import { DEFAULT_SETTINGS } from "./defaults";
import type { Settings } from "./types";

const gear = { ...DEFAULT_SETTINGS.gear, estimated: false, startingGainDb: 133.3, sensitivityDb: 121, ampVrms: 4.1 };
const markers = [
  { id: "zero", name: "Absolute zero", db: 40 }, { id: "low", name: "Low", db: 54 },
  { id: "high", name: "High", db: 62 }, { id: "max", name: "Dangerously high", db: 67 },
];
export const KNOWN_GEAR: Settings = {
  ...structuredClone(DEFAULT_SETTINGS), fixedEnabled: true, gear, markers,
  profiles: [{ ...structuredClone(DEFAULT_SETTINGS.profiles[0]!), gear: structuredClone(gear), markers: structuredClone(markers), fixedEnabled: true }],
};
