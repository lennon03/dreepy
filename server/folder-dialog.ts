// The Explorer-style folder dialog (IFileOpenDialog), via bun:ffi.
// Show() blocks its thread, so this runs in its own short process (`--pick-folder`), never in the server.
import { writeSync } from "node:fs";
import { CFunction, dlopen, FFIType, ptr, read } from "bun:ffi";

function guid(s: string): Uint8Array {
  const h = s.replace(/-/g, "");
  const b = new Uint8Array(16);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, parseInt(h.slice(0, 8), 16), true);
  dv.setUint16(4, parseInt(h.slice(8, 12), 16), true);
  dv.setUint16(6, parseInt(h.slice(12, 16), 16), true);
  for (let i = 0; i < 8; i++) b[8 + i] = parseInt(h.slice(16 + i * 2, 18 + i * 2), 16);
  return b;
}
const wide = (s: string) => Buffer.from(s + "\0", "utf16le");

const P = FFIType.ptr;
const U = FFIType.u32;

/** Call vtable slot `slot` of the COM object `obj`; returns the HRESULT. */
function call(obj: number, slot: number, types: FFIType[], ...args: unknown[]): number {
  const fn = read.ptr(read.ptr(obj as never, 0) as never, slot * 8);
  const f = CFunction({ ptr: fn as never, args: [P, ...types] as never, returns: FFIType.i32 });
  return (f as unknown as (...a: unknown[]) => number)(obj, ...args);
}

/** Show the dialog. Writes the chosen path to stdout, nothing if cancelled. Returns the exit code. */
export function runFolderDialog(): number {
  const ole32 = dlopen("ole32.dll", {
    CoInitializeEx: { args: [P, U], returns: FFIType.i32 },
    CoCreateInstance: { args: [P, P, U, P, P], returns: FFIType.i32 },
    CoTaskMemFree: { args: [P], returns: FFIType.void },
  }).symbols;
  const user32 = dlopen("user32.dll", {
    GetForegroundWindow: { args: [], returns: P },
    SetProcessDpiAwarenessContext: { args: [FFIType.i64], returns: FFIType.i32 },
  }).symbols;

  user32.SetProcessDpiAwarenessContext(-4n); // per monitor, so the dialog is not blurry
  ole32.CoInitializeEx(null, 2); // apartment threaded, as the shell dialogs require
  // The app window, since its button was just clicked. Owning the dialog keeps it on top of that window.
  const owner = user32.GetForegroundWindow();

  const out = new BigUint64Array(1);
  const clsid = guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7"); // FileOpenDialog
  const iid = guid("D57C7288-D4AD-4768-BE02-9D969532D960"); // IFileOpenDialog
  if (ole32.CoCreateInstance(ptr(clsid), null, 1, ptr(iid), ptr(out)) !== 0) return 1;
  const dialog = Number(out[0]);

  const options = new Uint32Array(1);
  if (call(dialog, 10, [P], ptr(options)) !== 0) return 1; // GetOptions
  if (call(dialog, 9, [U], (options[0]! | 0x20 | 0x40) >>> 0) !== 0) return 1; // SetOptions: folders, file system only
  call(dialog, 17, [P], ptr(wide("Choose a music folder"))); // SetTitle

  const hr = call(dialog, 3, [P], owner); // Show
  if (hr !== 0) return hr >>> 0 === 0x800704c7 ? 0 : 1; // cancelled, or failed

  if (call(dialog, 20, [P], ptr(out)) !== 0) return 1; // GetResult
  const item = Number(out[0]);
  if (call(item, 5, [U, P], 0x80058000, ptr(out)) !== 0) return 1; // GetDisplayName(SIGDN_FILESYSPATH)
  const text = Number(out[0]);
  let path = "";
  for (let i = 0; ; i += 2) {
    const c = read.u16(text as never, i);
    if (!c) break;
    path += String.fromCharCode(c);
  }
  ole32.CoTaskMemFree(text as never);
  writeSync(1, path);
  return 0; // the process exits now, so the COM objects are not released one by one
}
