// GET / HEAD /api/tracks/:id/audio: the file with Range support, or for a spatial (E-AC-3) song the OpenJOC render as a WAV.
import { fail, parseRange } from "./http-util";
import { MIME, resolveTrackFile, spatialOf } from "./library";

export async function serveAudio(req: Request, id: number): Promise<Response> {
  const t = resolveTrackFile(id);
  if (!t) return fail(404, "not found");
  const sp = spatialOf(id);
  if (sp.spatial) return (await import("./spatial-audio")).serveSpatial(req, id, t.path, sp.render);
  const file = Bun.file(t.path);
  const size = file.size;
  const type = MIME[t.format] ?? "application/octet-stream";
  const base = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-store" };
  const range = parseRange(req.headers.get("range"), size);
  if (range === "invalid") return new Response(null, { status: 416, headers: { ...base, "content-range": `bytes */${size}` } });
  const head = req.method === "HEAD";
  if (!range) return new Response(head ? null : file, { status: 200, headers: { ...base, "content-length": String(size) } });
  const len = range.end - range.start + 1;
  return new Response(head ? null : file.slice(range.start, range.end + 1), {
    status: 206,
    headers: { ...base, "content-length": String(len), "content-range": `bytes ${range.start}-${range.end}/${size}` },
  });
}
