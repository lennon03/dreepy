// The native side of a scan and of the player screen (MediaScanPlugin.java, Covers.java): tags, cover addresses, seek bar levels.
import type { IAudioMetadata } from "music-metadata";
import type { FileHandle } from "../../core/web/files";
import { toMetadata, type NativeTags } from "./nativetags";

export interface MediaScanNative {
  tags(o: { files: { uri: string; ext: string }[] }): Promise<{ results: (NativeTags | null)[] }>;
  /** base64; absent: this phone cannot. */
  wave(o: { uri: string; duration: number }): Promise<{ wave?: string }>;
  stats(): Promise<{ made: number; none: number; ms: number }>;
}

type Saf = FileHandle & { uri: string; size: number; mtime: number };
const BATCH = 16;

export function mediaScan(native: MediaScanNative) {
  type Want = { uri: string; ext: string; give: (md: IAudioMetadata | null) => void };
  let waiting: Want[] = [];
  /** What was asked for in one go crosses the bridge in one call. */
  function send() {
    const batch = waiting.splice(0, BATCH);
    if (waiting.length) queueMicrotask(send);
    native.tags({ files: batch.map(({ uri, ext }) => ({ uri, ext })) }).then(
      ({ results }) => batch.forEach((w, i) => w.give(results[i] ? toMetadata(results[i]!) : null)),
      () => batch.forEach((w) => w.give(null)),
    );
  }
  return {
    readTags(song: FileHandle, ext: string): Promise<IAudioMetadata | null> {
      return new Promise((give) => {
        if (waiting.push({ uri: (song as Saf).uri, ext, give }) === 1) queueMicrotask(send);
      });
    },
    coverUrl(song: FileHandle, cover: FileHandle | undefined, px: number): string {
      const s = song as Saf;
      return `/_dreepy_cover?u=${encodeURIComponent(s.uri)}${cover ? `&f=${encodeURIComponent((cover as Saf).uri)}` : ""}&v=${s.size}-${s.mtime}&s=${px}`;
    },
    async waveform(song: FileHandle, durationSec: number): Promise<Uint8Array | null> {
      const { wave } = await native.wave({ uri: (song as Saf).uri, duration: durationSec });
      return wave ? Uint8Array.from(atob(wave), (c) => c.charCodeAt(0)) : null;
    },
  };
}
