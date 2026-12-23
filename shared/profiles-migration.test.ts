// Settings of the versions with EQ profiles and gear profiles carried over to one kind of profile. shared/fixtures/profiles-before.json
// holds saved shapes, with a hash of what the version before made of each: what was active, and what switching to each other EQ profile
// or gear profile gave (computeLevel, the audio chain's targets and the helper's table).
import { expect, test } from "bun:test";
import { cleanSettings as extensionSettings } from "../extension/settings";
import { Engine } from "../web/core/engine";
import before from "./fixtures/profiles-before.json";
import { buildGlobalTable } from "./global";
import { computeLevel, unreadSystemDb } from "./math";
import { forkBuiltin, stored, switchProfile, synced } from "./profiles";
import { cleanSettings, readExport } from "./settings";
import type { Settings } from "./types";

const targetsOf = (Engine.prototype as unknown as { targets: (this: { sampleRate: number }, r: ReturnType<typeof computeLevel>) => unknown }).targets;
const round = (x: unknown) => JSON.stringify(x, (_, v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 + 0 : v));
function sound(s: Settings): string {
  const all: unknown[] = [];
  for (const windows of [unreadSystemDb(s), -24])
    for (const playerVolumeDb of [0, -35])
      for (const track of [{ trackGainDb: 0 }, { trackGainDb: -8.8, loudnessLufs: -9.2 }, null]) {
        const r = computeLevel({ settings: { ...s, playerVolumeDb }, windowsVolumeDb: windows, track, sampleRate: 48000 });
        all.push([r.levelDb, r.finalLevelDb, targetsOf.call({ sampleRate: 48000 }, r)]);
      }
  all.push(buildGlobalTable(s));
  return new Bun.CryptoHasher("sha256").update(round(all)).digest("hex").slice(0, 16);
}
/** As the store loads them: the player at full volume, an edited built-in profile forked. */
function open(raw: unknown): Settings {
  const s = cleanSettings(raw);
  s.playerVolumeDb = 0;
  forkBuiltin(s, "forked");
  return s;
}
type Shape = { raw: Record<string, unknown>; active: string; eq: Record<string, string>; gear: Record<string, string> };
const shapes = Object.entries(before as unknown as Record<string, Shape>);
/** The profile an old EQ or gear profile name is in now. */
const find = (s: Settings, name: string) => s.profiles.find((p) => p.name === name) ?? s.profiles.find((p) => p.name === `${name} (2)`);

test("old settings sound the same on first start, and every old profile is there with its old sound", () => {
  for (const [shape, { raw, active, eq, gear }] of shapes) {
    const s = open(raw);
    expect([shape, sound(s)]).toEqual([shape, active]);
    for (const [name, want] of Object.entries({ ...eq, ...gear })) {
      const t = open(raw), p = find(t, name);
      expect([shape, name, !!p]).toEqual([shape, name, true]);
      // a name both lists had: "Desk" is the EQ one, "Desk (2)" the gear one
      const q = name in gear && name in eq ? t.profiles.filter((x) => x.name.startsWith(name)) : [p!];
      const got = q.map((x) => { const u = open(raw); switchProfile(u, x.id); forkBuiltin(u, "f2"); return sound(u); });
      expect([shape, name, got.includes(want)]).toEqual([shape, name, true]);
    }
  }
}, 60_000);

test("no name is lost", () => {
  for (const [shape, { raw }] of shapes) {
    const names = open(raw).profiles.map((p) => p.name).join("\n");
    for (const p of [...((raw.profiles as { name: string }[]) ?? []), ...((raw.gearProfiles as { name: string }[]) ?? [])])
      if (p.name !== "My gear") expect([shape, names.includes(p.name)]).toEqual([shape, true]);
  }
});

test("saving and loading again changes nothing, and switching there and back changes nothing", () => {
  for (const [shape, { raw }] of shapes) {
    const s = open(raw);
    const again = cleanSettings(JSON.parse(JSON.stringify(stored(s))));
    expect([shape, again]).toEqual([shape, synced(s)]);
    const start = synced(s), was = sound(s);
    for (const p of start.profiles) {
      const t = structuredClone(start);
      switchProfile(t, p.id);
      switchProfile(t, start.profileId);
      expect([shape, p.name, t]).toEqual([shape, p.name, start]);
      expect(sound(t)).toBe(was);
    }
  }
}, 60_000);

test("an export of the version before imports with the same sound", () => {
  for (const [shape, { raw, active }] of shapes) {
    if (!raw.gear || !raw.gearProfiles || !raw.profiles) continue; // older than export
    const x = readExport(JSON.stringify({ app: "Dreepy", exportVersion: 1, settings: raw, curves: [], exactGear: [] }))!;
    x.settings.playerVolumeDb = 0;
    forkBuiltin(x.settings, "forked");
    expect([shape, sound(x.settings)]).toEqual([shape, active]);
  }
}, 60_000);

test("what is saved is valid for the extension, installed older versions included, with the same sound", () => {
  for (const [shape, { raw }] of shapes) {
    const s = open(raw), got = extensionSettings(JSON.parse(JSON.stringify(stored(s))))!;
    const level = (x: Settings) => computeLevel({ settings: { ...x, playerVolumeDb: 0 }, windowsVolumeDb: -10, track: { trackGainDb: -6, loudnessLufs: -12 }, sampleRate: 48000 }).finalLevelDb;
    expect([shape, level(got)]).toEqual([shape, level(s)]);
    expect(got.profiles.find((p) => p.id === got.profileId)?.name).toBe(s.profiles.find((p) => p.id === s.profileId)!.name);
  }
});
