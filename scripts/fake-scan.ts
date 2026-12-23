// MediaScanPlugin.java and Covers.java for the page checks: tags come from the app's own Java reader (android/tags-harness), run
// here; covers from music-metadata; there is no native decoder, so the seek bars take the web's way. Needs a JDK.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const SRC = join(ROOT, "android", "app", "src", "main", "java", "app", "dreepy", "player", "media");

export function fakeScan(library: string) {
  const classes = mkdtempSync(join(tmpdir(), "dreepy-scan-java-"));
  execFileSync("javac", ["-encoding", "utf8", "-d", classes, join(SRC, "Source.java"), join(SRC, "Tags.java"), join(SRC, "Levels.java"), join(ROOT, "android", "tags-harness", "Harness.java")], { stdio: "pipe" });
  return {
    /** The plugin's `tags`, for files by their uri (a path in the library). */
    tags(files: { uri: string }[]): { results: unknown[] } {
      const out = execFileSync("java", ["-cp", classes, "Harness", ...files.map((f) => join(library, f.uri))], { stdio: ["ignore", "pipe", "ignore"] }).toString();
      return { results: out.trim().split("\n").map((l) => JSON.parse(l)) };
    },
    /** What `/_dreepy_cover` answers: the embedded picture, else the folder's cover file, else nothing. */
    async cover(url: URL): Promise<Response> {
      const { parseBuffer } = await import("music-metadata");
      const pic = await parseBuffer(readFileSync(join(library, url.searchParams.get("u")!))).then((m) => m.common.picture?.[0]?.data, () => undefined);
      const beside = url.searchParams.get("f");
      return new Response(pic ? pic.slice() : beside ? readFileSync(join(library, beside)) : new Uint8Array(0), { headers: { "content-type": "image/jpeg" } });
    },
    done: () => rmSync(classes, { recursive: true, force: true }),
  };
}
