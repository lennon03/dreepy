// Which GitHub release is the update. Pure, so it is tested without a network.
import type { BuildInfo } from "../shared/types";

export interface GhAsset { id: number; name: string; size: number; digest?: string | null; browser_download_url?: string }
export interface GhRelease { tag_name: string; draft: boolean; prerelease: boolean; published_at?: string | null; assets: GhAsset[] }
export interface Pick {
  tag: string;
  label: string; // "0.2.0" or "commit 0fcb7ea"
  version: string | null; // release channel
  sha7: string | null; // commit channel
  time: number; // unix seconds
  asset: GhAsset;
}

const SEMVER = /^v(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/;
const COMMIT = /^commit-(\d{9,11})-([0-9a-f]{7})$/;

function semver(v: string): [number, number, number] | null {
  const m = SEMVER.exec(v.startsWith("v") ? v : "v" + v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/** Negative, 0 or positive, comparing numbers (0.10.0 is newer than 0.9.0). */
const cmp = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

export function pickUpdate(releases: GhRelease[], channel: "release" | "commit", build: BuildInfo, assetName: string): Pick | null {
  let best: Pick | null = null;
  let bestKey: number[] = [];
  for (const r of releases) {
    if (!r || r.draft || typeof r.tag_name !== "string" || !Array.isArray(r.assets)) continue;
    const asset = r.assets.find((a) => a && a.name === assetName && Number.isInteger(a.id));
    if (!asset) continue;
    if (channel === "release" && !r.prerelease) {
      const v = semver(r.tag_name);
      if (!v || r.tag_name[0] !== "v") continue;
      if (!best || cmp(v, bestKey) > 0) {
        best = { tag: r.tag_name, label: r.tag_name.slice(1), version: r.tag_name.slice(1), sha7: null, time: Date.parse(r.published_at ?? "") / 1000 || 0, asset };
        bestKey = v;
      }
    } else if (channel === "commit" && r.prerelease) {
      const m = COMMIT.exec(r.tag_name);
      if (!m) continue;
      const time = Number(m[1]);
      if (!best || time > bestKey[0]) {
        best = { tag: r.tag_name, label: "commit " + m[2], version: null, sha7: m[2]!, time, asset };
        bestKey = [time];
      }
    }
  }
  if (!best) return null;
  if (channel === "release") {
    const cur = semver(build.version);
    return cur && cmp(bestKey, cur) > 0 ? best : null;
  }
  return best.time > build.time && !build.commit.startsWith(best.sha7!) ? best : null;
}
