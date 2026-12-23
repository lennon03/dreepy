// Vercel function: signs Last.fm calls, so the API secret never reaches the browser. It stores nothing.
// Environment variables: LASTFM_API_KEY and LASTFM_API_SECRET (https://www.last.fm/api/account/create). Without them the player does not show Last.fm.
// GET: { key } for the sign-in page. POST { method: "session", token }, { method: "now", sk, tracks: [t] } or { method: "scrobble", sk, tracks: [up to 50] }.
import { createHash } from "node:crypto";

const URL_API = "https://ws.audioscrobbler.com/2.0/";
export const MAX_BATCH = 50;

/** Every parameter in alphabetical order, name then value, then the secret: MD5. */
export function sign(params: Record<string, string>, secret: string): string {
  const s = Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHash("md5").update(s + secret, "utf8").digest("hex");
}

const text = (x: unknown): string => (typeof x === "string" ? x.trim().slice(0, 1000) : "");
const whole = (x: unknown): string => (typeof x === "number" && Number.isFinite(x) && x > 0 ? String(Math.floor(x)) : "");

/** The Last.fm parameters of a request body, or null when it makes no sense. */
export function paramsOf(body: any): Record<string, string> | null {
  if (body?.method === "session") { const token = text(body.token); return token ? { method: "auth.getSession", token } : null; }
  const batch = body?.method === "scrobble";
  if (!batch && body?.method !== "now") return null;
  const sk = text(body.sk), tracks: any[] = Array.isArray(body.tracks) ? body.tracks : [];
  if (!sk || !tracks.length || tracks.length > (batch ? MAX_BATCH : 1)) return null;
  const out: Record<string, string> = { method: batch ? "track.scrobble" : "track.updateNowPlaying", sk };
  for (const [i, t] of tracks.entries()) {
    const f: Record<string, string> = { artist: text(t?.artist), track: text(t?.track), album: text(t?.album), albumArtist: text(t?.albumArtist), duration: whole(t?.duration), trackNumber: whole(t?.trackNumber) };
    if (batch) f.timestamp = whole(t?.timestamp);
    if (!f.artist || !f.track || (batch && !f.timestamp)) return null;
    for (const [k, v] of Object.entries(f)) if (v) out[batch ? `${k}[${i}]` : k] = v;
  }
  return out;
}

/** An environment variable; empty or blank is missing. */
const env = (name: string): string => process.env[name]?.trim() || "";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export function GET(): Response {
  return json({ key: env("LASTFM_API_SECRET") ? env("LASTFM_API_KEY") || null : null });
}

export async function POST(req: Request): Promise<Response> {
  const key = env("LASTFM_API_KEY"), secret = env("LASTFM_API_SECRET");
  if (!key || !secret) return json({ error: 0, message: "Last.fm is not set up on this site" }, 501);
  // only this site's own pages
  const origin = req.headers.get("origin"), host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return json({ error: 0, message: "Not allowed" }, 403);
  const params = paramsOf(await req.json().catch(() => null));
  if (!params) return json({ error: 6, message: "Bad request" }, 400);
  params.api_key = key;
  const body = new URLSearchParams({ ...params, api_sig: sign(params, secret), format: "json" }); // format is not part of the signature
  try {
    const res = await fetch(URL_API, { method: "POST", body, signal: AbortSignal.timeout(10_000) });
    const data = (await res.json()) as { error?: number; message?: string; session?: { name: string; key: string } };
    if (data.error) return json({ error: data.error, message: data.message ?? "" }, 502);
    return json(data.session ? { name: data.session.name, sk: data.session.key } : { ok: true });
  } catch { return json({ error: 11, message: "Last.fm did not answer" }, 502); }
}
