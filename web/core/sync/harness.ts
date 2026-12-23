// Runs the phone's real server (SyncServer.java) on this computer over a folder, for tests. Needs a JDK.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..", "..");

export function compileHarness(): string {
  const out = mkdtempSync(join(tmpdir(), "dreepy-harness-"));
  const r = Bun.spawnSync(["javac", "-encoding", "utf8", "-d", out, join(ROOT, "android/app/src/main/java/app/dreepy/player/sync/SyncServer.java"), join(ROOT, "android/sync-harness/Harness.java")]);
  if (r.exitCode !== 0) throw new Error("javac: " + r.stderr.toString());
  return out;
}

export async function startHarness(classes: string, folder: string, app: (name: string, body: string) => Promise<string>, readonly = false, on: (what: "code" | "file", value: string) => void = () => {}) {
  const proc = Bun.spawn(["java", "-cp", classes, "Harness", folder, ...(readonly ? ["--readonly"] : [])], { stdin: "pipe", stdout: "pipe", stderr: "inherit", env: { ...process.env, LC_ALL: "C.UTF-8" } });
  const state = { port: 0, code: "", received: [] as string[] };
  let ready!: () => void;
  const up = new Promise<void>((r) => (ready = r));
  const reply = async (id: string, name: string, body: string) => {
    const out = await app(name, Buffer.from(body, "base64").toString());
    proc.stdin.write(`RES ${id} ${Buffer.from(out).toString("base64")}\n`);
    proc.stdin.flush();
  };
  void (async () => {
    let rest = "";
    for await (const chunk of proc.stdout.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        const [what, a = "", b = "", c = ""] = line.split(" ");
        if (what === "CODE") { state.code = a; on("code", a); }
        else if (what === "PORT") { state.port = Number(a); ready(); }
        else if (what === "FILE") { state.received.push(line.slice(5)); on("file", line.slice(5)); }
        else if (what === "REQ") void reply(a, b, c);
      }
    }
  })();
  await up;
  return { state, stop: async () => { proc.kill(); await proc.exited; } };
}
