// What the search finds, for the web's palette and the phone's search page.
import { app } from "../core";
import { lib } from "./library.svelte";

export const searchTerms = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** Up to `max` of each kind that has every term. No terms: everything matches, so ask only with some. */
export function searchLibrary(terms: string[], max = 30) {
  function take<T>(list: T[], text: (x: T, i: number) => string): T[] {
    const out: T[] = [];
    for (let i = 0; i < list.length && out.length < max; i++) { const s = text(list[i]!, i); if (terms.every((t) => s.includes(t))) out.push(list[i]!); }
    return out;
  }
  // getters: a list nobody reads is not searched
  return {
    get artists() { return take(lib.artists, (a) => a.name.toLowerCase()); },
    get albums() { return take(lib.albums, (a) => `${a.title} ${a.artist}`.toLowerCase()); },
    get tracks() { return take(app.tracks, (_, i) => lib.haystack[i]!); },
    get playlists() { return take(app.playlists, (p) => p.name.toLowerCase()); },
  };
}
