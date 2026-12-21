// `--install-startup` / `--uninstall-startup` of the helper (server/main.ts): start the volume helper when the user logs in (Windows only).
// One value under HKCU\Software\Microsoft\Windows\CurrentVersion\Run, so no admin rights; written with the built-in reg.exe.
const KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const NAME = "DreepyVolumeHelper";

/** Returns the process exit code. */
export function runHelperStartup(install: boolean): number {
  if (process.platform !== "win32") { console.error("Start with the system is built in on Windows only; see ARCHITECTURE.md, Volume helper."); return 1; }
  const args = install
    ? ["add", KEY, "/v", NAME, "/t", "REG_SZ", "/d", `"${process.execPath}" --volume-helper`, "/f"]
    : ["delete", KEY, "/v", NAME, "/f"];
  const r = Bun.spawnSync(["reg.exe", ...args], { stdout: "pipe", stderr: "pipe" });
  const out = (r.stdout.toString() + r.stderr.toString()).trim();
  if (out) console.log(out);
  return r.exitCode ?? 1;
}
