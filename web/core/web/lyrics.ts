// Where lyrics come from: an .lrc or .txt file next to the song, the song's own tags, and (only when asked for) lrclib.net.
import { embeddedLyrics, parseLyrics, type Lyrics } from "../../../shared/lyrics";
import { RAW_EAC3_EXTENSIONS } from "../../../shared/tags";
import type { Track } from "../../../shared/types";
import { ext, type DirHandle } from "./files";

export const LYRIC_EXTS = ["lrc", "txt"];

/** The lyrics file next to `path` in a remembered folder. */
export async function besideSong(root: DirHandle, path: string): Promise<Lyrics | null> {
  const parts = path.split("/"), name = parts.pop()!.replace(/\.[^.]+$/, "");
  let dir = root;
  try { for (const p of parts) dir = await dir.getDirectoryHandle(p); } catch { return null; }
  for (const e of LYRIC_EXTS) {
    try { const l = parseLyrics(await (await (await dir.getFileHandle(`${name}.${e}`)).getFile()).text(), "file"); if (l) return l; } catch {}
  }
  return null;
}

export async function insideSong(file: File, name: string): Promise<Lyrics | null> {
  if (RAW_EAC3_EXTENSIONS.has(ext(name))) return null; // no tags
  const { parseBlob } = await import("music-metadata");
  return embeddedLyrics((await parseBlob(file, { skipCovers: true })).common.lyrics);
}

interface Hit { duration?: number; syncedLyrics?: string | null; plainLyrics?: string | null }
const MAX_OFF_SEC = 3; // another length is another version: its times would not fit

/** The LRC or plain text lrclib.net has for the song; null when it has none. Throws when it cannot be reached. Sends the title, artist, album and length. */
export async function searchLrclib(t: Track): Promise<string | null> {
  const get = async (path: string, q: Record<string, string>) => {
    const res = await fetch(`https://lrclib.net/api/${path}?${new URLSearchParams(q)}`, { signal: AbortSignal.timeout(15_000), referrerPolicy: "no-referrer" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`lrclib.net answered ${res.status}`);
    return res.json();
  };
  const song = { track_name: t.title, artist_name: t.artist };
  const exact = (await get("get", { ...song, album_name: t.album, duration: String(Math.round(t.durationSec)) })) as Hit | null;
  if (exact?.syncedLyrics) return exact.syncedLyrics;
  const near = (((await get("search", song)) ?? []) as Hit[]).filter((h) => Math.abs((h.duration ?? 0) - t.durationSec) <= MAX_OFF_SEC);
  return near.find((h) => h.syncedLyrics)?.syncedLyrics ?? exact?.plainLyrics ?? near.find((h) => h.plainLyrics)?.plainLyrics ?? null;
}
