// The tags of one song file. music-metadata, except that it is spared reading a whole MP3 just for its length.
import type { IAudioMetadata } from "music-metadata";
import { RAW_EAC3_EXTENSIONS, eac3Metadata } from "../../../shared/tags";

export async function readTags(file: File, ext: string): Promise<IAudioMetadata> {
  if (RAW_EAC3_EXTENSIONS.has(ext)) return eac3Metadata(new Uint8Array(await file.arrayBuffer()));
  const { parseBlob } = await import("music-metadata");
  return parseBlob(file, { duration: true, ...(ext === "mp3" && (await steadyWithoutHeader(file)) ? { estimateCbrDuration: true } : {}) });
}

const KBPS1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const KBPS2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];

/** A Layer III frame header at `i`: its size, and what a constant bitrate file repeats in every one. */
function frame(b: Uint8Array, i: number): { size: number; kind: number } | null {
  if (b[i] !== 0xff || i + 4 > b.length) return null;
  const b1 = b[i + 1]!, b2 = b[i + 2]!, version = (b1 >> 3) & 3, rate = [44100, 48000, 32000][(b2 >> 2) & 3];
  if ((b1 & 0xe0) !== 0xe0 || version === 1 || ((b1 >> 1) & 3) !== 1 || !rate) return null;
  const kbps = (version === 3 ? KBPS1 : KBPS2)[b2 >> 4]!;
  if (!kbps) return null;
  const hz = rate / (version === 3 ? 1 : version === 2 ? 2 : 4);
  return { size: Math.floor(((version === 3 ? 144 : 72) * kbps * 1000) / hz) + ((b2 >> 1) & 1), kind: (version << 8) | (b2 & 0xfc) };
}

/** The bitrate and rate of the frames around `at`; null when there are none, or they differ. */
async function kindAt(file: File, at: number): Promise<{ kind: number; first: number; bytes: Uint8Array } | null> {
  const bytes = new Uint8Array(await file.slice(at, at + 8192).arrayBuffer());
  for (let first = 0; first + 4 <= bytes.length; first++) {
    const head = frame(bytes, first);
    if (!head) continue;
    let i = first, n = 0;
    for (let f = head; f && f.kind === head.kind; n++) { i += f.size; const next = frame(bytes, i); if (next && next.kind !== head.kind) return null; f = next!; }
    if (n >= 3) return { kind: head.kind, first, bytes };
  }
  return null;
}

/**
 * No Xing / Info / VBRI header, and the same bitrate at the start, in the middle and near the end: then size / bitrate is the length.
 * (With a header the parser stops early by itself. A VBR file that starts with silence differs further on.)
 */
export async function steadyWithoutHeader(file: File): Promise<boolean> {
  try {
    const id3 = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    const start = String.fromCharCode(...id3.subarray(0, 3)) === "ID3" ? 10 + ((id3[6]! << 21) | (id3[7]! << 14) | (id3[8]! << 7) | id3[9]!) : 0;
    const head = await kindAt(file, start);
    if (!head) return false;
    if (/Xing|Info|VBRI/.test(String.fromCharCode(...head.bytes.subarray(head.first, head.first + 200)))) return false;
    for (const part of [0.5, 0.9]) if ((await kindAt(file, start + Math.floor((file.size - start) * part)))?.kind !== head.kind) return false;
    return true;
  } catch { return false; } // the parser says what is wrong with the file
}
