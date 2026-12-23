// What the player's controls do, shared by the player bar (PlayerBar.svelte) and the phone's Now Playing (web/android/shell):
// the gain modes, repeat and the player volume. An entry added here shows on both.
import { PLAYER_MIN_DB } from "../../shared/defaults";
import { GAIN_MODES, gainModeOf, setGainMode } from "../../shared/gain";
import { app, player } from "../core";
import { systemDb } from "../eq/gain.svelte";
import { fmtPlayerVolume, foldCap } from "../eq/util";
import { nav, type Menu } from "./nav.svelte";

// Gain modes: the preamp as High / Mid / Low, or the custom value set under Headphones & volume.
export function gainLabel(): string {
  const m = gainModeOf(app.settings, systemDb());
  return GAIN_MODES.find((x) => x.id === m)?.label ?? `${app.settings.preampDb.toFixed(1)} dB`;
}
export function gainMenu(): Menu {
  const mode = gainModeOf(app.settings, systemDb());
  return [
    ...GAIN_MODES.map((m) => ({ label: m.label, checked: mode === m.id, run: () => { foldCap(); setGainMode(app.settings, m.id, systemDb()); } })),
    "sep" as const,
    { label: mode === "custom" ? `Custom: ${app.settings.preampDb.toFixed(1)} dB` : "Custom…", checked: mode === "custom", run: () => { nav.main.page = "gear"; nav.openTab("main"); } },
  ];
}

export const cycleRepeat = () => (player.repeat = player.repeat === "off" ? "all" : player.repeat === "all" ? "one" : "off");
export const repeatName = () => (player.repeat === "off" ? "Repeat: Off" : player.repeat === "all" ? "Repeat" : "Repeat One");
export function repeatMenu(): Menu {
  const rep = player.repeat;
  return [
    { label: "Off", checked: rep === "off", run: () => (player.repeat = "off") },
    { label: "Repeat", checked: rep === "all", run: () => (player.repeat = "all") },
    { label: "Repeat One", checked: rep === "one", run: () => (player.repeat = "one") },
  ];
}

// The player volume: the bottom of the slider is mute, and mute goes back to what it was.
export const muted = () => app.settings.playerVolumeDb <= PLAYER_MIN_DB;
let before = -40;
export function setPlayerDb(v: number) {
  if (!Number.isFinite(v)) return;
  v = Math.min(0, Math.max(PLAYER_MIN_DB, v));
  if (v > PLAYER_MIN_DB) before = v;
  app.settings.playerVolumeDb = v;
}
export function toggleMute() {
  if (muted()) setPlayerDb(before);
  else { before = app.settings.playerVolumeDb; app.settings.playerVolumeDb = PLAYER_MIN_DB; }
}
export const volumeText = () => (muted() ? "Muted" : fmtPlayerVolume(app.settings.playerVolumeDb));
