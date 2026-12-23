// Android's media index (SongIndexPlugin.java) as host.quickTags: what it already knows about the songs of a picked folder.
import type { QuickIndex, QuickTags } from "../../core/host";
import type { DirHandle, Found } from "../../core/web/files";

export interface Row {
  path: string; size: number; /** seconds */ mtime: number;
  title?: string; artist?: string; albumArtist?: string; album?: string; /** disc * 1000 + track */ track?: number; year?: number; /** ms */ duration?: number;
}
export interface SongIndexNative {
  /** Songs under a folder of shared storage (paths inside it). Empty: no permission, or the folder is not on this phone's storage. */
  songs(o: { tree: string; id: string; ask: boolean }): Promise<{ songs: Row[]; /** granted, denied, not-asked, no-path or failed */ state?: string }>;
}

const known = (s: string | undefined) => (s && s !== "<unknown>" ? s : undefined);

export function songIndex(native: SongIndexNative) {
  // an SD card is FAT: names compare without case, and in one form of the accents
  const key = (path: string) => path.normalize("NFC").toLowerCase();
  return async (root: DirHandle, files: Found[], ask: boolean): Promise<QuickIndex> => {
    const { tree, id } = root as DirHandle & { tree: string; id: string };
    const answer = await native.songs({ tree, id, ask });
    const rows = new Map(answer.songs.map((r) => [key(r.path), r]));
    const out = new Map<string, QuickTags>();
    for (const f of files) {
      const r = rows.get(key(f.path)), h = f.handle as unknown as { size: number };
      // Still the file the index read: the same size. Not the date, which a card's file system and the index may tell hours apart;
      // what is shown from here is replaced as soon as the file itself is read.
      if (!r || r.size !== h.size) continue;
      out.set(f.path, {
        title: known(r.title), artist: known(r.artist), albumArtist: known(r.albumArtist), album: known(r.album), year: r.year || undefined,
        trackNo: r.track ? r.track % 1000 || undefined : undefined, discNo: r.track && r.track >= 1000 ? Math.floor(r.track / 1000) : undefined,
        durationSec: r.duration ? r.duration / 1000 : undefined,
      });
    }
    return { tags: out, state: answer.state ?? "granted", rows: answer.songs.length };
  };
}
