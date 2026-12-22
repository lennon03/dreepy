import { describe, expect, test } from "bun:test";
import { parseBuffer } from "music-metadata";
import { tagsOf } from "./tags";

const enc = (s: string) => new TextEncoder().encode(s);
const box = (type: string, ...parts: Uint8Array[]) => {
  const out = new Uint8Array(8 + parts.reduce((n, p) => n + p.length, 0));
  new DataView(out.buffer).setUint32(0, out.length);
  out.set(enc(type), 4);
  let at = 8;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
/** An m4a with nothing but these iTunes freeform tags. */
async function tagged(items: Record<string, string>) {
  const free = Object.entries(items).map(([name, value]) => box("----",
    box("mean", new Uint8Array(4), enc("com.apple.iTunes")), box("name", new Uint8Array(4), enc(name)), box("data", new Uint8Array([0, 0, 0, 1, 0, 0, 0, 0]), enc(value))));
  const file = [box("ftyp", enc("M4A "), new Uint8Array(4), enc("M4A mp42isom")),
    box("moov", box("udta", box("meta", new Uint8Array(4), box("hdlr", new Uint8Array(8), enc("mdir"), enc("appl"), new Uint8Array(9)), box("ilst", ...free))))];
  return tagsOf(await parseBuffer(new Uint8Array(file.flatMap((b) => [...b])), { mimeType: "audio/mp4" }), "x", "m4a");
}

describe("the gain of an m4a's tags", () => {
  const gain = { replaygain_track_gain: "-12.20 dB", replaygain_album_gain: "-11.00 dB" };

  test("is against -18 LUFS where no other reference is declared", async () => {
    for (const extra of [{}, { replaygain_reference_loudness: "-18.00 LUFS" }, { replaygain_reference_loudness: "89.0 dB" }] as Record<string, string>[]) {
      expect((await tagged({ ...gain, ...extra })).trackGainDb).toBe(-12.2);
    }
  });

  test("is brought there from the reference the file declares, in either case of the name", async () => {
    for (const name of ["replaygain_reference_loudness", "REPLAYGAIN_REFERENCE_LOUDNESS"]) {
      const t = await tagged({ ...gain, [name]: "-23.00 LUFS" });
      expect([t.trackGainDb, t.albumGainDb]).toEqual([-7.2, -6]);
    }
  });

  test("iTunes' own Sound Check is not a gain", async () => {
    expect((await tagged({ iTunNORM: " 00000A2C 00000A2C 00002E4F 00002E4F" })).trackGainDb).toBeNull();
  });
});
