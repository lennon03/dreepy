// Android's media index (SongIndexPlugin.java) as host.quickTags: what it already knows about the songs of a picked folder.
import type { QuickTags } from "../../core/host";
import type { DirHandle, Found } from "../../core/web/files";

export interface Row {
  path: string; size: number; /** seconds */ mtime: number;
  title?: string; artist?: string; albumArtist?: string; album?: string; /** disc * 1000 + track */ track?: number; year?: number; /** ms */ duration?: number;
}
export interface SongIndexNative {
  /** Songs under a folder of shared storage (paths inside it). Empty: no permission, or the folder is not on this phone's storage. */
  songs(o: { tree: string; id: string; ask: boolean }): Promise<{ songs: Row[] }>;
}

const known = (s: string | undefined) => (s && s !== "<unknown>" ? s : undefined);

export function songIndex(native: SongIndexNative) {
  return async (root: DirHandle, files: Found[], ask: boolean): Promise<Map<string, QuickTags>> => {
    const { tree, id } = root as DirHandle & { tree: string; id: string };
    const rows = new Map((await native.songs({ tree, id, ask })).songs.map((r) => [r.path, r]));
    const out = new Map<string, QuickTags>();
    for (const f of files) {
      const r = rows.get(f.path), h = f.handle as unknown as { size: number; mtime: number };
      // the same path, and still the file the index read: size and date
      if (!r || r.size !== h.size || Math.abs(Math.floor(h.mtime / 1000) - r.mtime) > 1) continue;
      out.set(f.path, {
        title: known(r.title), artist: known(r.artist), albumArtist: known(r.albumArtist), album: known(r.album), year: r.year || undefined,
        trackNo: r.track ? r.track % 1000 || undefined : undefined, discNo: r.track && r.track >= 1000 ? Math.floor(r.track / 1000) : undefined,
        durationSec: r.duration ? r.duration / 1000 : undefined,
      });
    }
    return out;
  };
}
