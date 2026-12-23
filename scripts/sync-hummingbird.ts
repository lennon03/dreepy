// Keeps helper/bitperfect/hummingbird/ equal to Hummingbird's output code (the part that feeds the DAC).
//   bun scripts/sync-hummingbird.ts           take over upstream's newest commit: copy the files, record the commit, show what else changed
//   bun scripts/sync-hummingbird.ts --check   fail if a copied file differs from the recorded commit
// The copies are never edited by hand: what they need from Hummingbird's app is supplied by src/standins.rs and i18n/.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = join(import.meta.dir, "..", "helper", "bitperfect", "hummingbird");
const record = join(dir, "UPSTREAM.json");
const info = JSON.parse(readFileSync(record, "utf8")) as { repo: string; commit: string; copied: string[]; watched: string[] };
const check = process.argv.includes("--check");

const work = mkdtempSync(join(tmpdir(), "hummingbird-"));
const git = (...args: string[]) => {
  const r = Bun.spawnSync(["git", "-C", work, ...args]);
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString()}`);
  return r.stdout.toString();
};

/** Every file under `path` (a file or a folder) of `root`, as paths relative to `root`. */
function files(root: string, path: string): string[] {
  const full = join(root, path);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return [path];
  return readdirSync(full).flatMap((f) => files(root, `${path}/${f}`)).sort();
}

try {
  git("init", "-q");
  git("config", "core.autocrlf", "false");
  git("remote", "add", "origin", info.repo);
  git("fetch", "-q", "--depth", "1", "origin", info.commit);
  if (check) {
    git("checkout", "-q", info.commit);
    const wrong = info.copied.flatMap((path) => {
      const all = new Set([...files(work, path), ...files(dir, path)]);
      return [...all].filter((f) => {
        const a = join(work, f), b = join(dir, f);
        return !existsSync(a) || !existsSync(b) || !readFileSync(a).equals(readFileSync(b));
      });
    });
    if (wrong.length) { console.error(`differs from ${info.commit}:\n  ${wrong.join("\n  ")}`); process.exit(1); }
    console.log(`the copied files match ${info.commit}`);
  } else {
    git("fetch", "-q", "--depth", "1", "origin", "HEAD");
    const next = git("rev-parse", "FETCH_HEAD").trim();
    if (next === info.commit) { console.log(`already at ${next}`); process.exit(0); }
    git("checkout", "-q", next);
    for (const path of info.copied) {
      rmSync(join(dir, path), { recursive: true, force: true });
      cpSync(join(work, path), join(dir, path), { recursive: true });
    }
    cpSync(join(work, "LICENSE"), join(dir, "LICENSE"));
    console.log(`copied ${info.commit} -> ${next}`);
    const changed = git("diff", "--stat", info.commit, next, "--", ...info.copied, ...info.watched, "Cargo.toml");
    console.log(changed || "nothing changed in the files that matter here");
    console.log(`Port by hand what changed in: ${info.watched.join(", ")} (helper/bitperfect/src), and in Cargo.toml's versions.`);
    console.log("Then: cargo test in helper/bitperfect.");
    writeFileSync(record, JSON.stringify({ ...info, commit: next }, null, 2) + "\n");
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
