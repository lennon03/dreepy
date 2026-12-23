// Names that come from the other device are not trusted: what may be read or written, and which files belong together.
// The phone's server checks the same in Java (android/.../sync/SyncServer.java): keep the two in step.
import { AUDIO_EXTENSIONS, COVER_EXTS, COVER_NAMES } from "../../../shared/tags";

/** Characters that Android's shared storage and Windows cannot hold, and control characters. */
const BAD = /[\x00-\x1f\x7f"*:<>?\\|]/;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/** A path inside the music folder that either side can hold. Hidden names (also our own temporary files) are not synced. */
export function safePath(path: unknown): path is string {
  if (typeof path !== "string" || !path || path.length > 1000) return false;
  const parts = path.split("/");
  return parts.length <= 16 && parts.every((p) => p !== "" && !p.startsWith(".") && !/[. ]$/.test(p) && !BAD.test(p) && !RESERVED.test(p) && new TextEncoder().encode(p).length <= 240);
}

const split = (path: string) => {
  const slash = path.lastIndexOf("/") + 1, dot = path.lastIndexOf(".");
  const cut = dot > slash ? dot : path.length;
  return { dir: path.slice(0, slash), stem: path.slice(slash, cut), ext: path.slice(cut) };
};
const extOf = (path: string) => split(path).ext.slice(1).toLowerCase();

export type FileKind = "song" | "lyrics" | "cover";
/** What a file is to the library; null: not synced. */
export function kindOf(path: string): FileKind | null {
  const e = extOf(path);
  if (AUDIO_EXTENSIONS.has(e)) return "song";
  if (e === "lrc" || e === "txt") return "lyrics";
  return COVER_EXTS.includes(e) && COVER_NAMES.includes(bare(split(path).stem).toLowerCase()) ? "cover" : null;
}

/** Both sides treat names that differ only in case or in how accents are stored as one: the phone's storage does. */
export const key = (path: string) => path.normalize("NFC").toLowerCase();

const SUFFIX = / \((web|phone)( \d+)?\)$/i;
const bare = (name: string) => name.replace(SUFFIX, "");
/** A file and its "keep both" copies are one family. */
export const family = (path: string) => { const { dir, stem, ext } = split(path); return key(dir + bare(stem) + ext); };
/** The same for playlist names. */
export const nameFamily = (name: string) => key(bare(name.trim()));
/** The lyrics of "a.lrc" belong to "a.flac". */
export const stemKey = (path: string) => { const { dir, stem } = split(path); return key(dir + stem); };

/** "a.flac" → "a (phone).flac", or "(phone 2)" when that is taken. */
export function copyName(path: string, from: "web" | "phone", taken: (key: string) => boolean): string {
  const { dir, stem, ext } = split(path);
  for (let n = 1; ; n++) {
    const out = `${dir}${bare(stem)} (${from}${n > 1 ? ` ${n}` : ""})${ext}`;
    if (!taken(key(out))) return out;
  }
}
/** The same for a playlist. */
export function copyListName(name: string, from: "web" | "phone", taken: (key: string) => boolean): string {
  for (let n = 1; ; n++) {
    const out = `${bare(name.trim())} (${from}${n > 1 ? ` ${n}` : ""})`;
    if (!taken(key(out))) return out;
  }
}
