// The last scan as the app saw it, to read in Library settings and copy: there is no other way to see what happens on a phone.
import type { ScanReport } from "../core/host";

const KEY = "dreepy.scanReport";
/** Folders of one scan come one after another: within this they are one report. */
const SAME_SCAN_MS = 60_000;

export interface Saved { at: number; folders: ScanReport[] }

export const readReport = (): Saved | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; } };

export function keepReport(r: ScanReport) {
  const was = readReport(), now = Date.now();
  const together = was && now - was.at < SAME_SCAN_MS ? was.folders.filter((f) => f.folder !== r.folder) : [];
  try { localStorage.setItem(KEY, JSON.stringify({ at: now, folders: [...together, { ...r, failed: r.failed.slice(0, 30) }] })); } catch {}
  dispatchEvent(new Event("dreepy:scanned"));
}

const s = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
const each = (ms: number, n: number) => (n ? `, ${Math.round(ms / n)} ms a file` : "");
// (files are read many at once: only the time all of them took together says what one costs)
const PERMISSION: Record<string, string> = {
  granted: "allowed", denied: "refused (Android settings, Apps, Dreepy, Permissions)", "not-asked": "not asked yet", "no-path": "this folder has no path in the index", failed: "the query failed",
};

export function reportText(saved: Saved, covers?: { made: number; none: number; ms: number } | null): string {
  const out = [`Dreepy scan, ${new Date(saved.at).toISOString()}`];
  for (const r of saved.folders) {
    out.push("", `Folder: ${r.folder}`, `Files found: ${r.found} (${r.fresh} new)`);
    if (r.index) out.push(`Music permission: ${PERMISSION[r.index.state] ?? r.index.state}`, `In Android's media index: ${r.index.matched} matched of ${r.fresh} new (${r.index.rows} indexed in this folder)`);
    out.push(
      `Read natively: ${r.native}`, `Read by the web reader: ${r.web}`,
      `Unchanged: ${r.unchanged}`, `Failed: ${r.failed.length}`,
      `Time: listing files ${s(r.ms.list)}, showing rows ${s(r.ms.rows)}, index ${s(r.ms.index)}, reading tags ${s(r.ms.read)}${each(r.ms.read, r.native + r.web)}, total ${s(r.ms.total)}`,
      ...r.failed.map((f) => `  ${f}`),
    );
  }
  if (covers) out.push("", `Covers since the app started: ${covers.made} made, ${covers.none} without a picture${each(covers.ms, covers.made + covers.none)}`);
  return out.join("\n");
}
