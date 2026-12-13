// The system output volume, read by the reader for this platform. Only Windows can also set it (the user asked for that, for the Equalizer preview).
import type { WindowsVolume as SystemVolume } from "../shared/types";
import { getWindowsVolume, setWindowsVolume, setWindowsVolumeScalar, startWindowsVolume } from "./windows-volume";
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

/** Windows only; false elsewhere or on failure. */
export function setSystemVolume(db: number): boolean {
  return process.platform === "win32" && setWindowsVolume(db);
}

/** Windows only: the 0..1 volume the Windows slider shows. */
export function setSystemVolumeScalar(scalar: number): boolean {
  return process.platform === "win32" && setWindowsVolumeScalar(scalar);
}
