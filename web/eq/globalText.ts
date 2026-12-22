import { globalMode } from "../core/global.svelte";

// What to download for this computer, and how it is called.
export const RELEASES = "https://github.com/lennon03/dreepy/releases";
export const APO_URL = "https://sourceforge.net/projects/equalizerapo/";
const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
export const linux = /Linux|X11/.test(ua) && !/Android/.test(ua);
export const mac = /Macintosh|Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua);
export const windows = /Windows/.test(ua);
/** The extension can be loaded: Chrome, Edge and the like on a computer. */
export const canExtend = /Chrome\//.test(ua) && !/Android|Mobile/.test(ua);
/** The extension as a zip with a folder in it, made with this very page (build-pwa.ts), so the two always fit. */
export const EXTENSION_ZIP = "/dreepy-extension.zip";
/** The helper for this computer, straight from the newest release. ARM and Intel variants are on the releases page. */
export const helperFile = linux ? "DreepyHelper-linux-x64" : mac ? "DreepyHelper-macos-arm64" : "DreepyHelper.exe";
export const helperUrl = `${RELEASES}/latest/download/${helperFile}`;
/** The EQ software the helper writes to. */
export const where = linux ? "EasyEffects" : "Equalizer APO";
/** The one the helper found, or what this system would use. */
export const eqName = (): string => { const b = globalMode.status?.backend; return b === "easyeffects" ? "EasyEffects" : b === "equalizerapo" ? "Equalizer APO" : where; };
