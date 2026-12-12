import { existsSync } from "node:fs";
import { join } from "node:path";
import { embedded } from "./embedded.gen";

function findEdge(): string {
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean) as string[];
  for (const r of roots) {
    const p = join(r, "Microsoft", "Edge", "Application", "msedge.exe");
    if (existsSync(p)) return p;
  }
  return "msedge";
}

/** A Chromium browser that can show an app window, or null. */
function findChromium(): string | null {
  if (process.platform === "win32") return findEdge();
  if (process.platform === "darwin") {
    const apps = ["Microsoft Edge", "Google Chrome", "Chromium", "Brave Browser"];
    return apps.map((a) => `/Applications/${a}.app/Contents/MacOS/${a}`).find((p) => existsSync(p)) ?? null;
  }
  const names = ["microsoft-edge", "google-chrome", "chromium", "chromium-browser", "brave-browser"];
  return names.map((n) => Bun.which(n)).find(Boolean) ?? null;
}

/** Open the UI in an app window with its own profile folder, else in the default browser. */
export function openWindow(url: string, dataDir: string): void {
  const chromium = findChromium();
  const command = chromium
    ? [chromium, `--app=${url}`, `--user-data-dir=${join(dataDir, "edge-profile")}`, "--no-first-run", "--no-default-browser-check", "--force-dark-mode"]
    : [process.platform === "darwin" ? "open" : "xdg-open", url];
  try {
    Bun.spawn(command, { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();
  } catch (e) {
    console.error(`could not open a window; open ${url} yourself:`, e);
  }
}

let picking = false;
/** Native folder dialog, run by a second copy of this app. Resolves to the chosen path or null if cancelled. */
export async function pickFolder(): Promise<string | null> {
  if (process.platform !== "win32") throw new Error("the folder dialog is Windows only; type the path instead");
  if (picking) throw new Error("a folder dialog is already open");
  picking = true;
  try {
    const self = embedded ? [process.execPath] : [process.execPath, Bun.main];
    const proc = Bun.spawn([...self, "--pick-folder"], { stdin: "ignore", stdout: "pipe", stderr: "inherit", windowsHide: false });
    const out = await new Response(proc.stdout).text();
    if ((await proc.exited) !== 0) throw new Error("could not open the folder dialog; type the path instead");
    return out || null;
  } finally {
    picking = false;
  }
}
