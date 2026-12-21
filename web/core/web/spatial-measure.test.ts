import { expect, test } from "bun:test";
import type { LoudnessProfile } from "../../../shared/types";
import { measureMessage, type MeasureDeps, type MeasureRequest } from "./spatial-measure";

const file = new File([new Uint8Array(4)], "a.m4a");
const req = (over: Partial<MeasureRequest> = {}): MeasureRequest => ({ type: "measure", file, render: "binaural-ku100", profile: false, title: "Song", ...over });
const profile = { v: 1 } as unknown as LoudnessProfile;
const deps = (over: Partial<MeasureDeps> = {}): MeasureDeps => ({
  async decode(_f, render, onPcm) { onPcm([new Float32Array([1, 2]), new Float32Array([3, 4])], 48000); onPcm([new Float32Array([5]), new Float32Array([6])], 48000); return render; },
  async replaygain(ch, fs) { return ch.length === 2 && ch[0]!.length === 3 && fs === 48000 ? { gain: -4.5, lufs: -13.5 } : null; },
  analyzer: () => ({ pushPlanar() {}, finish: () => profile }),
  ...over,
});

test("a measure joins the pieces and answers with gain, lufs and the render it got", async () => {
  expect(await measureMessage(req(), deps())).toEqual({ ok: true, gain: -4.5, lufs: -13.5, render: "binaural-ku100" });
});

test("the render that was really used is reported (stereo without the head model)", async () => {
  const r = await measureMessage(req(), deps({ async decode(_f, _r, onPcm) { onPcm([new Float32Array(3), new Float32Array(3)], 48000); return "stereo"; } }));
  expect(r).toMatchObject({ ok: true, render: "stereo" });
});

test("the loudness profile comes back only when asked", async () => {
  expect(await measureMessage(req({ profile: true }), deps())).toMatchObject({ ok: true, profile });
  expect("profile" in (await measureMessage(req(), deps()) as object)).toBe(false);
});

test("failures are plain messages, not exceptions", async () => {
  const bad = await measureMessage(req(), deps({ decode: () => Promise.reject(new Error("no E-AC-3 track in the file")) }));
  expect(bad).toEqual({ ok: false, error: 'Cannot play "Song". Its Atmos stream is not supported yet, or the file is copy-protected.' });
  expect(await measureMessage(req(), deps({ async decode(_f, r) { return r; } }))).toMatchObject({ ok: false });
  expect(await measureMessage(req(), deps({ replaygain: async () => null }))).toEqual({ ok: false, error: "The song is silent, so it has no gain" });
});
