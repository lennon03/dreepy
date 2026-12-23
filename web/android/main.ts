// The Android app (build-android.ts): the same pages as the website, opening straight on the player.
// No install offer, no update toast and no precache: the files come with the app.
import "./shims/folders"; // first: files.ts looks for showDirectoryPicker when it loads
import "./shims/media";
import { mount } from "svelte";
import Root from "../Root.svelte";
import { host } from "../core/host";
import { install } from "../core/install.svelte";
import PhoneVolume from "./shell/PhoneVolume.svelte";
import SoundRows from "./shell/SoundRows.svelte";
import UsbOutput from "./shell/UsbOutput.svelte";
import SyncRow from "./shell/SyncRow.svelte";
import ScanReport from "./shell/ScanReport.svelte";
import { keepReport } from "./report";
import { startPhoneVolume } from "./shims/volume";
import { noVolumeLimit } from "./limit";
import { startUsb } from "./usb/usb.svelte";

Object.assign(host, { app: true, onboarding: false, lastfm: false, player: () => import("./shell/Shell.svelte"), volumeSettings: PhoneVolume, bitPerfect: UsbOutput, soundRows: SoundRows, librarySync: SyncRow, libraryReport: ScanReport, scanned: keepReport });
noVolumeLimit(localStorage);
startPhoneVolume();
startUsb();
install.show = false;

mount(Root, { target: document.getElementById("app")! });

// for Atmos songs only (web/android/sw.js)
if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
