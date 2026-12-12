import { existsSync } from "node:fs";
import { join } from "node:path";

function findEdge(): string {
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean) as string[];
  for (const r of roots) {
    const p = join(r, "Microsoft", "Edge", "Application", "msedge.exe");
    if (existsSync(p)) return p;
  }
  return "msedge";
}

/** Open the UI in an Edge app window with its own profile folder. */
export function openWindow(url: string, dataDir: string): void {
  try {
    const p = Bun.spawn([findEdge(), `--app=${url}`, `--user-data-dir=${join(dataDir, "edge-profile")}`, "--no-first-run", "--no-default-browser-check"], {
      stdin: "ignore", stdout: "ignore", stderr: "ignore",
    });
    p.unref();
  } catch (e) {
    console.error("could not open Edge:", e);
  }
}

let picking = false;
/** Native folder dialog through PowerShell (STA, topmost). Resolves to the chosen path or null if cancelled. */
export async function pickFolder(): Promise<string | null> {
  if (picking) throw new Error("a folder dialog is already open");
  picking = true;
  try {
    const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$o = New-Object System.Windows.Forms.Form
$o.TopMost = $true; $o.ShowInTaskbar = $false; $o.StartPosition = 'Manual'
$o.Location = New-Object System.Drawing.Point(-2000,-2000); $o.Size = New-Object System.Drawing.Size(1,1)
$o.Show(); $o.Activate()
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = 'Choose a music folder'; $d.ShowNewFolderButton = $false
$r = $d.ShowDialog($o)
$o.Close()
if ($r -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }
`;
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    const proc = Bun.spawn(["powershell.exe", "-NoProfile", "-NonInteractive", "-STA", "-WindowStyle", "Hidden", "-EncodedCommand", encoded], {
      stdin: "ignore", stdout: "pipe", stderr: "ignore",
    });
    const out = (await new Response(proc.stdout).text()).trim();
    await proc.exited;
    return out || null;
  } finally {
    picking = false;
  }
}
