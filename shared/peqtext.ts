// The Equalizer APO / AutoEQ text format: "Preamp: -2 dB" and "Filter 1: ON PK Fc 450 Hz Gain 2 dB Q 0.7". Shelves are written as LSC / HSC:
// Equalizer APO has no LSQ / HSQ and skips such lines (older Dreepy exports have them, so they are still read).
import type { Filter } from "./types";

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function formatPeq(filters: Filter[], preampDb: number): string {
  const lines = filters.map((f, i) =>
    `Filter ${i + 1}: ${f.enabled === false ? "OFF" : "ON"} ${f.type === "lsq" ? "LSC" : f.type === "hsq" ? "HSC" : "PK"} Fc ${+f.freq.toFixed(2)} Hz Gain ${+f.gainDb.toFixed(3)} dB Q ${+f.q.toFixed(4)}`);
  return [`Preamp: ${+preampDb.toFixed(3)} dB`, ...lines].join("\r\n") + "\r\n";
}

/** "1.5" or "1,5"; NaN for anything else. */
const num = (t: string | undefined) => (t ? Number(t.replace(/\s/g, "").replace(",", ".")) : NaN);
/** REW writes thousands as "1,237" or "1 237": three digits after the mark are read as Equalizer APO does, as long as that can be heard. */
function hz(t: string | undefined): number {
  const f = num(t);
  return t && /^\d+[.,]\d{3}$/.test(t) && f <= 24 ? Math.round(f * 1000) : f;
}

/**
 * Peaking and shelf filters only, for both channels; `skipped` counts the others. At most `max` filters are kept. Preamp lines add up.
 * A shelf without a Q has a slope (0.9 of the steepest when it says none): "LSC 9 dB" around its centre, "LS 9 dB" from its corner.
 */
export function parsePeq(text: string, max = 32): { filters: Filter[]; preampDb: number | null; skipped: number } {
  const filters: Filter[] = [];
  let preampDb: number | null = null;
  let skipped = 0, oneSide = false;
  for (const line of text.split(/\r?\n/)) {
    const channel = /^\s*Channel\s*:\s*(.*?)\s*$/i.exec(line);
    if (channel) { oneSide = !/^(all|l\s+r|1\s+2)$/i.test(channel[1]!); continue; }
    if (/^\s*GraphicEQ\s*:/i.test(line)) { skipped++; continue; }
    const pre = num(/^\s*Preamp\s*:\s*([+-]?[\d.,]*\d)\s*dB/i.exec(line)?.[1]);
    if (Number.isFinite(pre) && !oneSide) { preampDb = (preampDb ?? 0) + pre; continue; }
    const head = /^\s*Filter\s*\d*\s*:\s*(ON|OFF)\s+([a-z]+)(.*)/i.exec(line);
    if (!head) continue;
    const kind = head[2]!.toUpperCase(), rest = head[3]!;
    if (kind === "NONE") continue; // an empty place in REW's list
    let freq = hz(/\bFc\s*(\d[\d.,\s]*?)\s*Hz/i.exec(rest)?.[1]);
    const gainDb = num(/\bGain\s*([+-]?[\d.,]*\d)\s*dB/i.exec(rest)?.[1]);
    let q = num(/\bQ\s*([\d.,]*\d)(?![\w.,])/i.exec(rest)?.[1]);
    const type = /^(LSQ|LSC|LS)$/.test(kind) ? "lsq" : /^(HSQ|HSC|HS)$/.test(kind) ? "hsq" : undefined;
    const slope = num(/^\s*([\d.,]*\d)\s*dB/i.exec(rest)?.[1]);
    if (type && (slope > 0 || !Number.isFinite(q))) { // as Equalizer APO does it
      const s = slope > 0 ? slope / 12 : 0.9, a = 10 ** (gainDb / 40);
      q = +(1 / Math.sqrt((a + 1 / a) * (1 / s - 1) + 2)).toFixed(3);
      if (slope > 0 && !kind.endsWith("C")) freq = +(freq * 10 ** (((type === "lsq" ? 1 : -1) * Math.abs(gainDb)) / 80 / s)).toFixed(1);
    }
    if (oneSide || !(type || kind === "PK" || kind === "PEQ") || ![freq, gainDb, q].every(Number.isFinite) || filters.length >= max) { skipped++; continue; }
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
