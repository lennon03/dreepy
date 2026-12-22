// `bun scripts/gen-global-vectors.ts`: writes helper/global-vectors.json, the shared test vectors of the loudness tracker, the
// meter, the table lookup and the applied gain. shared/global.test.ts checks the TypeScript code against it, and
// `DreepyHelper.exe --self-test helper/global-vectors.json` checks the C# port. Run it again when shared/liveCorrection.ts changes.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { appliedGain, lookupRow, type GlobalTable } from "../shared/global";
import { LiveMeter, LiveTracker } from "../shared/liveCorrection";
import { lufsToEnergy } from "../shared/loudness";

const REF = -18;
const EVERY = 50; // blocks (5 s) between two checks
const r = (v: number) => +v.toFixed(9);

// segments: [lufs or null for digital silence, seconds]
const scenarios: Record<string, [number | null, number][]> = {
  loudTrack: [[-8, 30]],
  quietIntroThenChorus: [[-28, 20], [-10, 10]],
  breakdownKeepsGain: [[-10, 90], [-24, 20]],
  smallDrift: [[-10, 30], [-10.8, 25]],
  silenceThenNext: [[-8, 30], [null, 60], [-20, 5]],
  loudAfterQuiet: [[-18, 30], [null, 2], [-6, 30]],
  clampLoud: [[0, 30]],
  clampQuiet: [[-50, 400]],
  loudThenLongQuiet: [[-8, 30], [-24, 420]], // the loud part leaves the last 5 minutes
  shortSoundIsNotAPrior: [[-30, 5], [null, 3], [-12, 12], [null, 3], [-18, 15]],
};

const tracker = Object.entries(scenarios).map(([name, segments]) => {
  const t = new LiveTracker(REF);
  const energies: number[] = [];
  for (const [lufs, sec] of segments) for (let i = 0; i < Math.round(sec * 10); i++) energies.push(lufs === null ? 0 : lufsToEnergy(lufs));
  const checks: { at: number; lufs: number; correctionDb: number; held: boolean }[] = [];
  energies.forEach((e, i) => {
    t.push(e);
    if ((i + 1) % EVERY === 0 || i === energies.length - 1) checks.push({ at: i + 1, lufs: r(t.lufs), correctionDb: r(t.correctionDb), held: t.held });
  });
  return { name, reference: REF, segments: segments.map(([lufs, sec]) => ({ lufs, blocks: Math.round(sec * 10) })), checks };
});

// the meter: a stereo signal of two sines, fed in uneven chunks
const meter = [48000, 44100].map((sr) => {
  const spec = { sr, freqL: 1000, ampL: 0.1, freqR: 3000, ampR: 0.05, seconds: 2.5 };
  const energies: number[] = [];
  const m = new LiveMeter(sr, (e) => energies.push(e));
  const n = Math.round(sr * spec.seconds);
  for (let from = 0, chunk = 128; from < n; from += chunk, chunk = chunk === 128 ? 480 : 128) {
    const len = Math.min(chunk, n - from), l = new Float32Array(len), rr = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      l[i] = spec.ampL * Math.sin((2 * Math.PI * spec.freqL * (from + i)) / sr);
      rr[i] = spec.ampR * Math.sin((2 * Math.PI * spec.freqR * (from + i)) / sr);
    }
    m.process([l, rr]);
  }
  return { ...spec, energies: energies.map((e) => +e.toPrecision(9)) };
});

const table: GlobalTable = {
  v: 1, referenceLufs: -18, minDb: -60, stepDb: 10,
  filters: [{ type: "lsq", freq: 100, q: 0.7 }, { type: "pk", freq: 1000, q: 1.2 }, { type: "hsq", freq: 8000, q: 0.7 }],
  rows: [[-3, 6, 6, 2, 1], [-2, 5, 4, 1, 0.5], [-1, 3.5, 2, 0.5, 0], [0, 1, 0.5, 0, -1], [0, 0, 0, 0, 0], [-1.5, 0, 0, 0, 0]],
};
const lookups = [-100, -60, -55, -43.3, -30, -12.5, -10, -1, 0, 4.2, 100].map((x) => {
  const row = lookupRow(table, x);
  return { x, row: [row.gainDb, row.responsePeakDb, ...row.filterGains].map(r) };
});
const applied = [
  { correction: -4, row: [-1, 3], peakDb: -2 }, { correction: 5, row: [0, 6], peakDb: -1 }, { correction: 2, row: [0, 0], peakDb: null },
  { correction: -15, row: [-3, 0], peakDb: 0.5 }, { correction: 6, row: [-2, 4.5], peakDb: -10 },
].map((c) => ({ ...c, expected: r(appliedGain(c.correction, { gainDb: c.row[0]!, responsePeakDb: c.row[1]!, filterGains: [] }, c.peakDb)) }));

writeFileSync(join(import.meta.dir, "..", "helper", "global-vectors.json"), JSON.stringify({ tracker, meter, table, lookups, applied }) + "\n");
console.log("helper/global-vectors.json written");
