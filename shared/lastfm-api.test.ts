import { afterEach, expect, test } from "bun:test";
import { GET, paramsOf, POST, sign } from "../api/lastfm";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; delete process.env.LASTFM_API_KEY; delete process.env.LASTFM_API_SECRET; });
const post = (body: unknown, origin = "https://site.test") => POST(new Request("https://site.test/api/lastfm", { method: "POST", headers: { origin, host: "site.test" }, body: JSON.stringify(body) }));

test("the signature is the sorted parameters and the secret, in UTF-8", () => {
  expect(sign({ b: "2", a: "é" }, "s")).toBe(new Bun.CryptoHasher("md5").update("aéb2s").digest("hex"));
});
test("a batch uses array names; bad bodies are refused", () => {
  const t = { artist: "A", track: "T", timestamp: 5, duration: 200.7 };
  expect(paramsOf({ method: "scrobble", sk: "k", tracks: [t, t] })).toEqual({ method: "track.scrobble", sk: "k", "artist[0]": "A", "track[0]": "T", "timestamp[0]": "5", "duration[0]": "200", "artist[1]": "A", "track[1]": "T", "timestamp[1]": "5", "duration[1]": "200" });
  expect(paramsOf({ method: "scrobble", sk: "k", tracks: [{ artist: "A", track: "T" }] })).toBeNull();
  expect(paramsOf({ method: "scrobble", sk: "k", tracks: Array(51).fill(t) })).toBeNull();
  expect(paramsOf({ method: "user.getInfo", sk: "k" })).toBeNull();
});
test("the key and secret come from the environment, other sites are refused, the secret is never sent", async () => {
  expect(await GET().json()).toEqual({ key: null });
  expect((await post({ method: "session", token: "t" })).status).toBe(501);
  process.env.LASTFM_API_KEY = "KEY"; process.env.LASTFM_API_SECRET = "  ";
  expect(await GET().json()).toEqual({ key: null });
  expect((await post({ method: "session", token: "t" })).status).toBe(501);
  process.env.LASTFM_API_KEY = " "; process.env.LASTFM_API_SECRET = "SECRET";
  expect(await GET().json()).toEqual({ key: null });
  process.env.LASTFM_API_KEY = "KEY";
  expect(await GET().json()).toEqual({ key: "KEY" });
  expect((await post({ method: "session", token: "t" }, "https://other.test")).status).toBe(403);
  let sent = "";
  globalThis.fetch = (async (_: unknown, o: RequestInit) => { sent = String(o.body); return Response.json({ session: { name: "me", key: "sk1" } }); }) as unknown as typeof fetch;
  expect(await (await post({ method: "session", token: "t" })).json()).toEqual({ name: "me", sk: "sk1" });
  expect(new URLSearchParams(sent).get("api_sig")).toBe(sign({ api_key: "KEY", method: "auth.getSession", token: "t" }, "SECRET"));
  expect(sent).not.toContain("SECRET");
});
