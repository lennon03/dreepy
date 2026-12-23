// The app's native tag reader (media/Tags.java), run here and held against the web reader on the same files. Needs a JDK and ffmpeg.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tagsOf } from "../../shared/tags";
import { readTags } from "../core/web/readtags";
import { waveWriter } from "../core/web/wave";
import { toMetadata } from "./shims/nativetags";

const ROOT = join(import.meta.dir, "..", "..");
const able = !!Bun.which("javac") && !!Bun.which("ffmpeg");
let dir = "", classes = "";
const run = (cmd: string[]) => { const r = Bun.spawnSync(cmd); expect(r.stderr.toString()).not.toContain("Error:"); expect(r.exitCode).toBe(0); return r.stdout.toString(); };
const native = (...args: string[]) => run(["java", "-cp", classes, "Harness", ...args]).trim().split("\n");

const META = {
  title: "Żółć – 漢字 title", artist: "AC Someone", album_artist: "Various", album: "An Album", track: "3/12", disc: "2", date: "2019-05-04", genre: "Rock", composer: "Some Writer",
  REPLAYGAIN_TRACK_GAIN: "-9.12 dB", REPLAYGAIN_ALBUM_GAIN: "-8.50 dB", REPLAYGAIN_TRACK_PEAK: "0.987",
};
const meta = (extra: Record<string, string> = {}) => Object.entries({ ...META, ...extra }).flatMap(([k, v]) => ["-metadata", `${k}=${v}`]);
const FILES: [string, string[]][] = [
  ["a.flac", meta()],
  ["picture.flac", ["-i", "cover.jpg", "-map", "0", "-map", "1", "-c:v", "copy", "-disposition:v", "attached_pic", ...meta()]],
  ["ref.flac", meta({ REPLAYGAIN_REFERENCE_LOUDNESS: "-23 LUFS" })],
  ["v23.mp3", ["-id3v2_version", "3", ...meta()]],
  ["v24.mp3", ["-id3v2_version", "4", ...meta()]],
  ["vbr.mp3", ["-q:a", "6", ...meta()]],
  ["vbr-headerless.mp3", ["-q:a", "6", "-write_xing", "0", ...meta()]],
  ["cbr-headerless.mp3", ["-b:a", "128k", "-write_xing", "0", ...meta()]],
  ["picture.mp3", ["-i", "cover.jpg", "-map", "0", "-map", "1", "-c:v", "copy", ...meta()]],
  ["v1.mp3", ["-id3v2_version", "0", "-write_id3v1", "1", "-metadata", "title=Old", "-metadata", "artist=Someone", "-metadata", "genre=Jazz"]],
  ["fast.m4a", ["-movflags", "+faststart", ...meta()]],
  ["plain.m4a", [...meta()]],
  ["picture.m4a", ["-i", "cover.jpg", "-map", "0", "-map", "1", "-c:v", "copy", "-disposition:v", "attached_pic", ...meta()]],
  ["a.ogg", meta()],
  ["a.opus", meta({ R128_TRACK_GAIN: "-2304" })],
  ["a.wav", meta()],
  ["bare.flac", []],
];

beforeAll(() => {
  if (!able) return;
  dir = mkdtempSync(join(tmpdir(), "dreepy-tags-"));
  classes = join(dir, "classes");
  const src = join(ROOT, "android", "app", "src", "main", "java", "app", "dreepy", "player", "media");
  run(["javac", "-encoding", "utf8", "-d", classes, join(src, "Source.java"), join(src, "Tags.java"), join(src, "Levels.java"), join(ROOT, "android", "tags-harness", "Harness.java")]);
  run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=1", "-frames:v", "1", join(dir, "cover.jpg")]);
  for (const [name, args] of FILES) {
    const more = args.map((a) => (a === "cover.jpg" ? join(dir, a) : a));
    // noise, so that a variable bitrate does vary
    const source = ["-f", "lavfi", "-i", name.startsWith("vbr") ? "aevalsrc=if(lt(t\\,4)\\,0\\,random(0)*0.1):s=44100:d=12" : "anullsrc=r=44100:cl=stereo"];
    const first = more[0] === "-i" ? more.slice(0, 2) : [];
    run(["ffmpeg", "-loglevel", "error", ...source, ...first, "-t", "12", ...more.slice(first.length), join(dir, name)]);
  }
  freeform(join(dir, "plain.m4a"), "replaygain_track_gain", "-9.12 dB");
}, 120_000);
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

/** A freeform "----" atom, as taggers write ReplayGain into M4A, put at the end of the ilst (the moov is last in the file). */
function freeform(path: string, name: string, value: string) {
  const b = readFileSync(path);
  const box = (type: string, ...parts: Buffer[]) => { const body = Buffer.concat(parts); const h = Buffer.alloc(8); h.writeUInt32BE(body.length + 8); h.write(type, 4, "latin1"); return Buffer.concat([h, body]); };
  const atom = box("----", box("mean", Buffer.alloc(4), Buffer.from("com.apple.iTunes")), box("name", Buffer.alloc(4), Buffer.from(name)), box("data", Buffer.from([0, 0, 0, 1, 0, 0, 0, 0]), Buffer.from(value)));
  const at = b.indexOf("ilst") - 4, end = at + b.readUInt32BE(at);
  for (const type of ["moov", "udta", "meta", "ilst"]) { const i = b.indexOf(type) - 4; b.writeUInt32BE(b.readUInt32BE(i) + atom.length, i); }
  writeFileSync(path, Buffer.concat([b.subarray(0, end), atom, b.subarray(end)]));
}

test.skipIf(!able)("the native reader gives what the web reader gives", async () => {
  const lines = native(...FILES.map(([n]) => join(dir, n)));
  for (const [i, [name]] of FILES.entries()) {
    const ext = name.slice(name.lastIndexOf(".") + 1);
    const web = tagsOf(await readTags(new File([readFileSync(join(dir, name))], name), ext), "title", ext);
    const n = JSON.parse(lines[i]!);
    expect(n, name).not.toBeNull();
    const got = tagsOf(toMetadata(n), "title", ext);
    expect(Math.abs(got.durationSec - web.durationSec), `${name} length ${got.durationSec} / ${web.durationSec}`).toBeLessThan(0.1);
    expect({ ...got, durationSec: 0 }, name).toEqual({ ...web, durationSec: 0 });
  }
}, 60_000);

test.skipIf(!able)("the embedded picture is found when asked for", () => {
  const size = readFileSync(join(dir, "cover.jpg")).length;
  expect(native("--picture", ...["picture.flac", "picture.mp3", "picture.m4a", "a.flac"].map((n) => join(dir, n)))).toEqual([`${size}`, `${size}`, `${size}`, "-1"]);
});

test.skipIf(!able)("what it cannot read is left to the web reader", () => {
  writeFileSync(join(dir, "junk.flac"), "fLaC not really");
  writeFileSync(join(dir, "junk.m4a"), new Uint8Array(200));
  writeFileSync(join(dir, "raw.ec3"), new Uint8Array([0x0b, 0x77, 0, 0]));
  expect(native(join(dir, "junk.flac"), join(dir, "junk.m4a"), join(dir, "raw.ec3"))).toEqual(["null", "null", "null"]);
});

test.skipIf(!able)("the native levels are the page's", () => {
  const w = waveWriter(64);
  w.push([Float32Array.from({ length: 32 }, (_, i) => (i % 2 ? -0.5 : 0.5))]);
  const want = w.finish()[0]!;
  const [a, b, c, spread, places] = native("--levels", "0.5");
  expect([a, b, c].map(Number)).toEqual([want, want, want]);
  expect(spread).toBe("240 240 0 0 216 216"); // three places over six half seconds
  expect(places).toBe("40 140");
});
