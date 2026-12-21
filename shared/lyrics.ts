// Lyrics: LRC text (or plain text) into lines, and which line plays now. Pure, no DOM.
export interface LyricLine { /** Seconds into the song; null when the lyrics have no times. */ time: number | null; text: string }
export interface Lyrics { synced: boolean; lines: LyricLine[]; source: "file" | "web" }

const TIME = /^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const WORD_TIME = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
const TAG = /^\s*\[([a-z#]+):([^\]]*)\]\s*$/i; // [ar:...], [offset:...]

const trim = (lines: LyricLine[]): LyricLine[] => {
  let a = 0, b = lines.length;
  while (a < b && !lines[a]!.text) a++;
  while (b > a && !lines[b - 1]!.text) b--;
  return lines.slice(a, b);
};

/** Null when there is no text. With at least one time tag only the timed lines count; else every line, without a time. */
export function parseLyrics(text: string, source: Lyrics["source"]): Lyrics | null {
  const timed: { time: number; text: string }[] = [], plain: LyricLine[] = [];
  let offset = 0;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    let rest = raw;
    const times: number[] = [];
    for (let m = TIME.exec(rest); m; m = TIME.exec(rest)) {
      times.push(+m[1]! * 60 + +m[2]! + (m[3] ? +m[3] / 10 ** m[3].length : 0));
      rest = rest.slice(m[0].length);
    }
    if (times.length) { const t = rest.replace(WORD_TIME, "").replace(/\s+/g, " ").trim(); for (const time of times) timed.push({ time, text: t }); continue; }
    const tag = TAG.exec(raw);
    if (tag) { if (tag[1]!.toLowerCase() === "offset") offset = (parseFloat(tag[2]!) || 0) / 1000; continue; }
    plain.push({ time: null, text: raw.trim() });
  }
  if (timed.some((l) => l.text)) {
    // a positive offset shows the lines earlier
    const lines = timed.map((l) => ({ time: Math.max(0, l.time - offset), text: l.text })).sort((a, b) => a.time - b.time);
    return { synced: true, lines, source };
  }
  const lines = trim(plain);
  return lines.length ? { synced: false, lines, source } : null;
}

/** The line that is sung at `sec`: the last one that has started, -1 before the first. */
export function lineAt(lines: LyricLine[], sec: number): number {
  let lo = 0, hi = lines.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if ((lines[mid]!.time ?? Infinity) <= sec) lo = mid + 1; else hi = mid; }
  return lo - 1;
}

/** What music-metadata found in a file: the entry with times first. */
export function embeddedLyrics(tags: { text?: string; timeStampFormat?: number; syncText?: { text: string; timestamp?: number }[] }[] | undefined): Lyrics | null {
  const MS = 2; // ID3v2: the times are milliseconds
  for (const t of tags ?? []) {
    if (!t.syncText?.length || (t.timeStampFormat ?? MS) !== MS) continue;
    const lines = t.syncText.filter((l) => l.timestamp !== undefined).map((l) => ({ time: l.timestamp! / 1000, text: l.text.trim() })).sort((a, b) => a.time - b.time);
    if (lines.some((l) => l.text)) return { synced: true, lines, source: "file" };
  }
  let best: Lyrics | null = null;
  for (const t of tags ?? []) {
    const l = t.text ? parseLyrics(t.text, "file") : null;
    if (l && (!best || (l.synced && !best.synced))) best = l;
  }
  return best;
}
