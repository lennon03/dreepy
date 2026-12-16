// The Equalizer APO / AutoEQ text format: "Preamp: -2 dB" and "Filter 1: ON PK Fc 450 Hz Gain 2 dB Q 0.7". Shelves are written as LSC / HSC:
// Equalizer APO has no LSQ / HSQ and skips such lines (older Dreepy exports have them, so they are still read).
import type { Filter } from "./types";

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function formatPeq(filters: Filter[], preampDb: number): string {
  const lines = filters.map((f, i) =>
    `Filter ${i + 1}: ${f.enabled === false ? "OFF" : "ON"} ${f.type === "lsq" ? "LSC" : f.type === "hsq" ? "HSC" : "PK"} Fc ${+f.freq.toFixed(1)} Hz Gain ${+f.gainDb.toFixed(2)} dB Q ${+f.q.toFixed(3)}`);
  return [`Preamp: ${+preampDb.toFixed(2)} dB`, ...lines].join("\r\n") + "\r\n";
}

/** Peaking and shelf filters only; `skipped` counts the other filter types. At most `max` filters are kept. */
export function parsePeq(text: string, max = 32): { filters: Filter[]; preampDb: number | null; skipped: number } {
  const filters: Filter[] = [];
  let preampDb: number | null = null;
  let skipped = 0;
  for (const line of text.split(/\r?\n/)) {
    const pre = /^\s*Preamp:\s*([+-]?\d+(?:\.\d+)?)\s*dB/i.exec(line);
    if (pre) { preampDb = Number(pre[1]); continue; }
    const head = /^\s*Filter\s*\d*\s*:\s*(ON|OFF)\s+(\S+)/i.exec(line);
    if (!head) continue;
    const get = (re: RegExp) => Number(re.exec(line)?.[1] ?? NaN);
    const freq = get(/\bFc\s+(\d+(?:\.\d+)?)/i);
    const gainDb = get(/\bGain\s+([+-]?\d+(?:\.\d+)?)/i);
    let q = get(/\bQ\s+(\d+(?:\.\d+)?)/i);
    if (!Number.isFinite(q) && /\b(LS|HS|LSC|HSC)\b/i.test(line)) q = 0.707;
    const kind = head[2]!.toUpperCase();
    const type = /^(LSQ|LSC|LS)$/.test(kind) ? "lsq" : /^(HSQ|HSC|HS)$/.test(kind) ? "hsq" : undefined;
    if (!(type || kind === "PK" || kind === "PEQ") || ![freq, gainDb, q].every(Number.isFinite) || filters.length >= max) { skipped++; continue; }
    filters.push({
      freq: clamp(freq, 20, 20000),
      gainDb: clamp(gainDb, -20, 20),
      q: clamp(q, 0.1, 20),
      ...(type ? { type: type as "lsq" | "hsq" } : {}),
      ...(head[1]!.toUpperCase() === "OFF" ? { enabled: false } : {}),
    });
  }
  return { filters, preampDb, skipped };
}
