// The system output volume, READ ONLY, from the reader for this platform. No reader ever sets it.
import type { WindowsVolume as SystemVolume } from "../shared/types";
import { getWindowsVolume, startWindowsVolume } from "./windows-volume";
import { getLinuxVolume, startLinuxVolume } from "./linux-volume";
import { getMacVolume, startMacVolume } from "./mac-volume";

export function getSystemVolume(): SystemVolume {
  if (process.platform === "linux") return getLinuxVolume();
  if (process.platform === "darwin") return getMacVolume();
  return getWindowsVolume();
}

export function startSystemVolume(onChange: (v: SystemVolume) => void): void {
  if (process.platform === "linux") startLinuxVolume(onChange);
  else if (process.platform === "darwin") startMacVolume(onChange);
  else startWindowsVolume(onChange);
}
