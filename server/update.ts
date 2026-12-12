// Updates from GitHub releases: find a newer build, download it beside the app, check it runs, swap it in.
// The repository is public: GitHub is called without signing in.
import { spawn } from "node:child_process";
import { chmodSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { BuildInfo, UpdateStatus } from "../shared/types";
import { DATA_DIR, NO_WINDOW } from "./config";
import { build } from "./embedded.gen";
import { pickUpdate, type GhAsset, type GhRelease, type Pick } from "./update-pick";

const API = "https://api.github.com";
const REPO = "lennon03/dreepy";
const DOWNLOADS = `https://github.com/${REPO}/releases/download/`;

class UpdateError extends Error {}

// ---------- which file is replaced, and which release file fits ----------
function assetName(): string | null {
  const x64 = process.arch === "x64", arm = process.arch === "arm64";
  if (process.platform === "win32") return x64 ? "Dreepy.exe" : null;
  if (process.platform === "darwin") return x64 ? "Dreepy-macos-x64" : arm ? "Dreepy-macos-arm64" : null;
  if (process.platform === "linux") return x64 ? "Dreepy-x86_64.AppImage" : arm ? "Dreepy-aarch64.AppImage" : null;
  return null;
}

/** The file an update replaces, or why there is none. */
export function installTarget(): { target: string } | { reason: string } {
  if (!build) return { reason: "Updates work only in the built app" };
  if (!assetName()) return { reason: "There is no build for this computer" };
  if (process.platform !== "linux") return { target: process.execPath };
  // APPIMAGE can leak in from another AppImage: this process must really run from inside APPDIR.
  const dir = process.env.APPDIR, img = process.env.APPIMAGE;
  if (dir && img) {
    const rel = relative(resolve(dir), resolve(process.execPath));
    if (rel && !rel.startsWith("..") && !isAbsolute(rel)) return { target: img };
  }
  return { reason: "Only the AppImage can update itself" };
}

// ---------- file names beside the target ----------
// Windows must be able to start the new file, so it ends in .exe there.
const newPath = (t: string) => (process.platform === "win32" ? t.replace(/\.exe$/i, "") + ".new.exe" : t + ".new");
const oldPath = (t: string) => t + ".old";

/** Leftovers of earlier updates: only names made from the target's own name. */
function cleanLeftovers(target: string): boolean {
  const dir = dirname(target), name = basename(target);
  const mine = (f: string) => f === basename(newPath(target)) || f === name + ".new" || f === name + ".old" || (f.startsWith(name + ".old-") && /^\d+$/.test(f.slice(name.length + 5)));
  let left = false;
  try {
    for (const f of readdirSync(dir)) {
      if (!mine(f)) continue;
      try { rmSync(join(dir, f), { force: true }); } catch { left = true; }
    }
  } catch {}
  return left;
}

// ---------- config ----------
interface Config { auto: boolean; channel: "release" | "commit" }
const configFile = join(DATA_DIR, "update.json");
const config: Config = { auto: true, channel: "release" };
function loadConfig() {
  try {
    const j = JSON.parse(readFileSync(configFile, "utf8"));
    if (typeof j.auto === "boolean") config.auto = j.auto;
    if (j.channel === "release" || j.channel === "commit") config.channel = j.channel;
  } catch {}
}
const saveConfig = () => { try { writeFileSync(configFile, JSON.stringify(config)); } catch {} };

// ---------- talking to GitHub ----------
function httpError(status: number): UpdateError {
  if (status === 403 || status === 429) return new UpdateError("GitHub allows only 60 update checks an hour from one address. Try again later.");
  return new UpdateError(`GitHub answered ${status}`);
}
const offline = () => new UpdateError("Could not reach GitHub. Are you online?");

async function fetchReleases(f: typeof fetch): Promise<GhRelease[]> {
  let res: Response;
  try { res = await f(`${API}/repos/${REPO}/releases?per_page=30`, { headers: { Accept: "application/vnd.github+json", "User-Agent": "Dreepy" }, signal: AbortSignal.timeout(20_000) }); } catch { throw offline(); }
  if (!res.ok) throw httpError(res.status);
  const list = await res.json();
  if (!Array.isArray(list)) throw new UpdateError("GitHub sent something unexpected");
  if (!list.length) throw new UpdateError("No release yet");
  return list as GhRelease[];
}

/** Streams the asset to `dest`; returns its SHA-256. */
async function download(f: typeof fetch, asset: GhAsset, dest: string, onProgress: (fraction: number) => void): Promise<string> {
  if (!asset.browser_download_url?.startsWith(DOWNLOADS)) throw new UpdateError("GitHub sent a download address that is not ours");
  let res: Response;
  try { res = await f(asset.browser_download_url, { headers: { "User-Agent": "Dreepy" } }); } catch { throw offline(); }
  if (!res.ok) throw httpError(res.status);
  if (!res.body) throw new UpdateError("The download was empty");
  const hash = new Bun.CryptoHasher("sha256");
  const out = Bun.file(dest).writer();
  let n = 0;
  try {
    for await (const chunk of res.body) {
      out.write(chunk);
      hash.update(chunk);
      n += chunk.length;
      onProgress(Math.min(1, n / (asset.size || n)));
    }
  } finally { await out.end(); }
  if (n !== asset.size) throw new UpdateError("The download is not the size GitHub lists");
  return hash.digest("hex");
}

/** A virus scanner holds a freshly written file for a moment: try again while it is locked, for 30 s at most. */
async function whileLocked<T>(what: () => T): Promise<T> {
  for (const end = Date.now() + 30_000; ; await Bun.sleep(250)) {
    try { return what(); } catch (e) {
      if (!["EBUSY", "EPERM", "EACCES", "ETXTBSY"].includes((e as { code?: string }).code ?? "") || Date.now() > end) throw e;
    }
  }
}

/** Runs `<file> --version` and reads the build it prints. */
async function versionOf(file: string): Promise<BuildInfo> {
  const p = await whileLocked(() => Bun.spawn([file, "--version"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true, timeout: 30_000 }));
  const out = await new Response(p.stdout).text();
  if ((await p.exited) !== 0) throw new UpdateError("The downloaded file does not start");
  try {
    const b = JSON.parse(out);
    if (typeof b.version === "string" && typeof b.commit === "string" && Number.isInteger(b.time)) return { version: b.version, commit: b.commit, time: b.time };
  } catch {}
  throw new UpdateError("The downloaded file does not say which version it is");
}

// ---------- install: download, verify, swap ----------
export interface InstallOptions {
  target: string;
  pick: Pick;
  fetch: typeof fetch;
  run: (file: string) => Promise<BuildInfo>;
  onProgress?: (fraction: number) => void;
}

/** Replaces `target` with the picked release. Any failure leaves the target as it was. Returns the installed build. */
export async function installUpdate(o: InstallOptions): Promise<BuildInfo> {
  const { target, pick } = o;
  const want = /^sha256:([0-9a-f]{64})$/.exec(pick.asset.digest ?? "")?.[1];
  if (!want) throw new UpdateError("GitHub gave no checksum for this file");
  const fresh = newPath(target);
  let installed: BuildInfo;
  try {
    try {
      const got = await download(o.fetch, pick.asset, fresh, o.onProgress ?? (() => {}));
      if (got !== want) throw new UpdateError("The download does not match its checksum");
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "EACCES" || code === "EPERM" || code === "EROFS") throw new UpdateError(`Cannot write in ${dirname(target)}. Move the app to a folder you can write to.`);
      throw e;
    }
    if (process.platform !== "win32") chmodSync(fresh, 0o755);
    installed = await o.run(fresh);
    const ok = pick.version !== null ? installed.version === pick.version : installed.commit.startsWith(pick.sha7 ?? "?");
    if (!ok) throw new UpdateError("The downloaded file is not the release it should be");
  } catch (e) {
    try { rmSync(fresh, { force: true }); } catch {}
    throw e;
  }
  // swap: the running file may be renamed, even on Windows
  let old = oldPath(target);
  try { rmSync(old, { force: true }); } catch { old = `${target}.old-${Date.now()}`; } // still locked by an earlier run
  try {
    renameSync(target, old);
    try { await whileLocked(() => renameSync(fresh, target)); } catch (e) { renameSync(old, target); throw e; }
  } catch {
    try { rmSync(fresh, { force: true }); } catch {}
    throw new UpdateError(`Cannot replace the app in ${dirname(target)}. Move it to a folder you can write to.`);
  }
  try { rmSync(old, { force: true }); } catch {} // fails while the old file is running on Windows: cleaned at the next start
  return installed;
}

// ---------- state ----------
const target = installTarget();
const asset = assetName() ?? "";
let phase: UpdateStatus["phase"] = "idle";
let progress = 0;
let found: Pick | null = null; // an update that can be installed
let readyPick: Pick | null = null; // installed, waiting for a restart
let installed: BuildInfo | null = null; // what is on disk now, once it differs from the running build
let checkedAt: number | null = null;
let error: string | null = null;
let busy = false;
let listener: ((s: UpdateStatus) => void) | null = null;
let lastPush = 0;

export function getUpdateStatus(): UpdateStatus {
  const shown = phase === "ready" ? readyPick : found;
  return {
    supported: "target" in target,
    reason: "reason" in target ? target.reason : null,
    build,
    auto: config.auto,
    channel: config.channel,
    phase,
    progress,
    available: shown ? { label: shown.label, time: shown.time } : null,
    checkedAt,
    error,
  };
}
function push(force = true) {
  const now = Date.now();
  if (!force && now - lastPush < 250) return;
  lastPush = now;
  listener?.(getUpdateStatus());
}
export const onUpdateStatus = (cb: (s: UpdateStatus) => void) => { listener = cb; };

const message = (e: unknown) => (e instanceof UpdateError ? e.message : `Update failed: ${(e as Error)?.message ?? e}`);

/** One check, and the install of what it finds when `andInstall`. Only one runs at a time. */
async function run(andInstall: boolean): Promise<void> {
  if (!("target" in target) || busy || !build) return;
  busy = true;
  error = null;
  phase = "checking";
  push();
  try {
    let pick: Pick | null, channel: Config["channel"];
    do { // the channel may be changed meanwhile: then the answer is for the wrong one
      channel = config.channel;
      pick = pickUpdate(await fetchReleases(fetch), channel, installed ?? build, asset);
    } while (channel !== config.channel);
    checkedAt = Date.now();
    found = pick;
    phase = pick ? "available" : readyPick ? "ready" : "idle";
    push();
    if (pick && andInstall) await doInstall(pick);
  } catch (e) {
    error = message(e);
    phase = found ? "available" : readyPick ? "ready" : "idle";
  } finally {
    busy = false;
    push();
  }
}

async function doInstall(pick: Pick) {
  if (!("target" in target)) return;
  phase = "downloading";
  progress = 0;
  push();
  try {
    installed = await installUpdate({
      target: target.target, pick, fetch, run: versionOf,
      onProgress: (p) => { progress = p; push(false); },
    });
    readyPick = pick;
    found = null;
    phase = "ready";
  } catch (e) {
    error = message(e);
    phase = found ? "available" : readyPick ? "ready" : "idle";
  }
}

/** "Check now": with automatic updates on it installs what it finds too. */
export function checkNow() { void run(config.auto); }

/** The Install button, for an update that was found. */
export function installNow(): boolean {
  if (busy || phase !== "available" || !found) return false;
  const pick = found;
  busy = true;
  error = null;
  void doInstall(pick).finally(() => { busy = false; push(); });
  return true;
}

export function setUpdateConfig(patch: { auto?: unknown; channel?: unknown }) {
  if (patch.auto !== undefined && typeof patch.auto !== "boolean") throw new UpdateError("auto must be true or false");
  if (patch.channel !== undefined && patch.channel !== "release" && patch.channel !== "commit") throw new UpdateError("channel must be release or commit");
  const turnedOn = patch.auto === true && !config.auto, moved = patch.channel !== undefined && patch.channel !== config.channel;
  if (patch.auto !== undefined) config.auto = patch.auto;
  if (patch.channel !== undefined) config.channel = patch.channel;
  saveConfig();
  if (moved && !busy) { found = null; if (phase === "available") phase = readyPick ? "ready" : "idle"; }
  push();
  if (turnedOn || moved) void run(config.auto);
}

/** Starts the installed copy and exits. `stop` closes the server first, so the new copy can take the port. */
export function restartNow(stop: () => Promise<unknown>): boolean {
  if (phase !== "ready" || !("target" in target)) return false;
  const file = target.target;
  setTimeout(async () => { // the answer to the request goes out first
    try { await stop(); } catch {}
    spawn(file, ["--updated", ...(NO_WINDOW ? ["--no-window"] : [])], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    process.exit(0);
  }, 300);
  return true;
}

/** Start-up: clean up after an earlier update, and check now and then. */
export function initUpdates() {
  loadConfig();
  if (!("target" in target)) return;
  let tries = 0;
  const clean = () => { if (cleanLeftovers(target.target) && ++tries < 6) setTimeout(clean, 1000).unref(); }; // the old file may be locked a moment
  clean();
  setTimeout(() => { if (config.auto) void run(true); }, 10_000).unref();
  setInterval(() => { if (config.auto) void run(true); }, 6 * 3600_000).unref();
}
