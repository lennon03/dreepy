// Bits for Settings, Mode (All system sound).
export const RELEASES = "https://github.com/lennon03/dreepy/releases";
export const APO_URL = "https://sourceforge.net/projects/equalizerapo/";
export const linux = typeof navigator !== "undefined" && /Linux|X11/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
const mac = typeof navigator !== "undefined" && /Macintosh|Mac OS X/.test(navigator.userAgent) && !/iPhone|iPad/.test(navigator.userAgent);
/** The helper file to download for this computer (the Windows tray program, or the helper binary of Linux / macOS). */
export const helperFile = linux ? "DreepyHelper-linux-x64 (DreepyHelper-linux-arm64 on ARM)" : mac ? "DreepyHelper-macos-arm64 (DreepyHelper-macos-x64 on an Intel Mac)" : "DreepyHelper.exe";
/** How the helper is opened once. */
export const helperOpen = linux || mac ? "run it in a terminal (chmod +x first)" : "open it";
/** The EQ software the helper writes to. */
export const where = linux ? "EasyEffects" : "Equalizer APO";
