// The first start with "loud": settings saved before it sound exactly as they did. shared/fixtures/loud-before.json holds, for every
// saved setup below, a hash of what the version before made of it: computeLevel, the audio chain's targets and the helper's table.
import { expect, test } from "bun:test";
import { Engine } from "../web/core/engine";
import { DEFAULT_SETTINGS } from "./defaults";
import { buildGlobalTable } from "./global";
import { computeLevel, unreadSystemDb } from "./math";
import { cleanSettings, readExport } from "./settings";
import { KNOWN_GEAR } from "./test-settings";
import type { Settings } from "./types";
import before from "./fixtures/loud-before.json";

/** What the old version could have saved: each gear, each gain (High, Mid, Low, a custom one, the ends), limit and markers. */
function saved(): [string, unknown][] {
  const gears: [string, (s: Settings) => void][] = [
    ["estimated", () => {}],
    ["estimated, own flat", (s) => { delete s.gear.flatAtMarker; s.gear.flatAtDb = 84; }],
    ["exact specs", (s) => { Object.assign(s, structuredClone(KNOWN_GEAR)); }],
    ["typed max", (s) => { Object.assign(s, structuredClone(KNOWN_GEAR)); s.gear.maxFrom = "db"; s.gear.startingGainDb = 121; }],
    ["set up by ear", (s) => { s.gear.estimated = false; s.gear.unknown = true; s.gear.referenceDb = 104; }],
    ["marker at flat, own levels", (s) => { s.gear.flatAtMarker = "high"; s.groups = structuredClone(s.groups); s.groups[0]!.fullAtLevelDb = 66; s.groups[1]!.fullAtMarker = "low"; }],
  ];
  const out: [string, unknown][] = [];
  for (const [name, gear] of gears)
    for (const preampDb of [-30, -20, -10, -6.5, 0, 3, 6])
      for (const [volumeWarnPercent, markers, fixed, amount] of [[60, 0, false, 1], [30, 1, true, 1.5], [100, 0, true, 0.4]] as const) {
        const s = structuredClone(DEFAULT_SETTINGS);
        gear(s);
        Object.assign(s, { preampDb, volumeWarnPercent, fixedEnabled: fixed, boostAmount: amount });
        if (markers) s.markers = [{ id: "low", name: "Quiet", db: 61 }, { id: "high", name: "Normal", db: 74 }, { id: "max", name: "Loudest", db: 87 }];
        out.push([`${name}, gain ${preampDb}, limit ${volumeWarnPercent}`, JSON.parse(JSON.stringify(s))]);
      }
  // an older shape: no gear profiles, no switches, no estimated flag
  out.push(["oldest", { version: 1, gear: { kind: "iem", startingGainDb: 118, flatAtDb: 78 }, markers: [{ id: "a", name: "A", db: 60 }, { id: "b", name: "B", db: 82 }], preampDb: -7, volumeWarnPercent: 50, profiles: [], groups: structuredClone(DEFAULT_SETTINGS.groups), fixedFilters: [] }]);
  return out;
}

const targetsOf = (Engine.prototype as unknown as { targets: (this: { sampleRate: number }, r: ReturnType<typeof computeLevel>) => unknown }).targets;
const round = (x: unknown) => JSON.stringify(x, (_, v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 + 0 : v));

/** `table`: the helper's table too (slow, so for some of them). */
function sound(s: Settings, table = [-10, 0, 6].includes(s.preampDb)): string {
  const all: unknown[] = [];
  for (const windows of [unreadSystemDb(s), -24])
    for (const playerVolumeDb of [0, -35])
      for (const track of [{ trackGainDb: 0 }, { trackGainDb: -8.8, loudnessLufs: -9.2 }, { trackGainDb: 3, loudnessLufs: -25.8 }, null]) {
        const r = computeLevel({ settings: { ...s, playerVolumeDb }, windowsVolumeDb: windows, track, sampleRate: 48000 });
        all.push([r.levelDb, r.finalLevelDb, targetsOf.call({ sampleRate: 48000 }, r)]);
      }
  if (table) all.push(buildGlobalTable(s));
  return new Bun.CryptoHasher("sha256").update(round(all)).digest("hex").slice(0, 16);
}

if (process.env.WRITE_LOUD_BEFORE) await Bun.write(new URL("./fixtures/loud-before.json", import.meta.url), JSON.stringify(Object.fromEntries(saved().map(([n, raw]) => [n, sound(cleanSettings(raw))])), null, 1) + "\n");

test("saved settings of the version before load to the same sound, engine targets and helper table included", () => {
  const want = before as Record<string, string>, got = saved();
  expect(got.length).toBe(Object.keys(want).length);
  for (const [name, raw] of got) expect([name, sound(cleanSettings(raw))]).toEqual([name, want[name]!]);
}, 60_000);

test("an export of the version before imports with the same sound", () => {
  for (const [name, raw] of saved().slice(0, -1)) {
    const x = readExport(JSON.stringify({ app: "Dreepy", exportVersion: 1, settings: raw, curves: [], exactGear: [] }));
    expect([name, sound(x!.settings)]).toEqual([name, (before as Record<string, string>)[name]!]);
  }
}, 60_000);
