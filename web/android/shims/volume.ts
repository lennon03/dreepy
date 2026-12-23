// The phone's volume, given to the app as the helper's system volume is (web/core/helper.svelte.ts): the same message, so the boost,
// the markers and the follow switch are the web's. Read only: the plugin has no way to set it.
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { ServerMessage, WindowsVolume } from "../../../shared/types";
import { host } from "../../core/host";
import { systemVolumeSeen } from "../../core/mode.svelte";

interface VolumeNative {
  read(): Promise<WindowsVolume>;
  addListener(event: "change", listener: (volume: WindowsVolume) => void): Promise<PluginListenerHandle>;
}

// While the sound goes to a USB DAC past Android (usb/), the phone's volume does not reach it: it is told as not readable.
let unused = false, last: WindowsVolume | null = null, tell: ((v: WindowsVolume) => void) | null = null;
export function volumeUnused(on: boolean): void {
  if (on === unused) return;
  unused = on;
  if (last) tell?.(last);
}

export function startPhoneVolume(): void {
  const native = registerPlugin<VolumeNative>("PhoneVolume");
  // a phone's volume can always be read: said at once, so exact gear is not taken for estimated while the first reading is on its way
  systemVolumeSeen(true);
  host.listen = (on: (m: ServerMessage) => void) => {
    const got = (volume: WindowsVolume) => {
      last = volume;
      systemVolumeSeen(volume.available);
      on({ type: "windowsVolume", volume: unused ? { ...volume, available: false } : volume });
    };
    tell = got;
    void native.addListener("change", got);
    native.read().then(got, () => systemVolumeSeen(false));
  };
}
