import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.SEV_DATA_DIR = mkdtempSync(join(tmpdir(), "sev-library-"));
const { addFolder, listTracks, startScan } = await import("./library");
const { db } = await import("./db");
const { eac3Metadata, tagsOf } = await import("../shared/tags");
const fixture = (name: string) => fileURLToPath(new URL(`../shared/fixtures/openjoc/${name}`, import.meta.url));

test("a raw E-AC-3 file is found by a scan: titled from its name, spatial, with its duration", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sev-music-"));
  mkdirSync(join(dir, "Atmos"));
  copyFileSync(fixture("joc.lifecycle.ec3"), join(dir, "Atmos", "Some Song.ec3"));
  copyFileSync(fixture("joc.ec3"), join(dir, "other.EAC3"));
  addFolder(dir);
  await startScan();
  const tracks = listTracks();
  expect(tracks.map((t) => t.title).sort()).toEqual(["Some Song", "other"]);
  const t = tracks.find((x) => x.title === "Some Song")!;
  expect(t).toMatchObject({ format: "ec3", artist: "Unknown Artist", album: "Unknown Album", trackGainDb: null, spatial: true });
  expect(t.durationSec).toBeCloseTo(128 * 1536 / 48000, 3);
  expect(t.spatialRender).toBeUndefined();
});

test("the gain a measure stores remembers how the song was rendered", async () => {
  const { storeMeasured, gainOf } = await import("./library");
  const t = listTracks()[0]!;
  storeMeasured(t.id, -3.5, -14.5, "binaural-ku100");
  expect(gainOf(t.id)).toEqual({ trackGainDb: -3.5, loudnessLufs: -14.5 });
  expect(listTracks().find((x) => x.id === t.id)).toMatchObject({ spatial: true, spatialRender: "binaural-ku100" });
  db.query("UPDATE tracks SET track_gain = NULL, spatial_render = NULL WHERE id = ?").run(t.id);
});

test("eac3Metadata reads the duration from the frame headers and refuses other bytes", async () => {
  const md = eac3Metadata(new Uint8Array(await Bun.file(fixture("joc.ec3")).arrayBuffer()));
  expect(md.format).toMatchObject({ codec: "E-AC-3", sampleRate: 48000 });
  expect(md.format.duration).toBeCloseTo(8 * 1536 / 48000, 4);
  expect(tagsOf(md, "x").spatial).toBe(true);
  expect(() => eac3Metadata(new Uint8Array(100))).toThrow("not an E-AC-3");
});
