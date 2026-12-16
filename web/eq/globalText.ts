// Bits shared by the All system sound page (desktop) and Settings, Mode (web).
export const RELEASES = "https://github.com/lennon03/dreepy/releases";
export const APO_URL = "https://sourceforge.net/projects/equalizerapo/";
export const linux = typeof navigator !== "undefined" && /Linux|X11/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
/** The EQ software the helper writes to. */
export const where = linux ? "EasyEffects" : "Equalizer APO";
