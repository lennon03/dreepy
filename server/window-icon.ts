// Windows only. Edge gives its app window a 16 px favicon and Windows stretches it, so the taskbar icon is soft.
// Set the window's icons ourselves, from the sizes in our exe. Looked at again every second or two: Edge puts its own back.
import { dlopen, FFIType } from "bun:ffi";

const WM_GETICON = 0x7f, WM_SETICON = 0x80, ICON_SMALL = 0, ICON_BIG = 1;
const wide = (s: string) => Buffer.from(s + "\0", "utf16le");

export function keepWindowIcon(title: string): void {
  const { ptr, u32, u64, i64 } = FFIType;
  const user = dlopen("user32.dll", {
    FindWindowExW: { args: [u64, u64, ptr, ptr], returns: u64 },
    GetDpiForWindow: { args: [u64], returns: u32 },
    LoadImageW: { args: [u64, ptr, u32, u32, u32, u32], returns: u64 },
    SendMessageTimeoutW: { args: [u64, u32, u64, i64, u32, u32, ptr], returns: i64 },
  }).symbols;
  const exe = dlopen("kernel32.dll", { GetModuleHandleW: { args: [ptr], returns: u64 } }).symbols.GetModuleHandleW(null);

  const icons = new Map<number, bigint>(); // by size in pixels
  const icon = (px: number) => {
    let h = icons.get(px);
    if (h === undefined) icons.set(px, (h = BigInt(user.LoadImageW(exe, wide("IDI_MYICON"), 1 /* IMAGE_ICON */, px, px, 0))));
    return h;
  };
  const result = new BigUint64Array(1);
  // a window that does not answer is skipped after 200 ms
  const send = (hwnd: bigint, message: number, kind: number, value: bigint) =>
    user.SendMessageTimeoutW(hwnd, message, BigInt(kind), value, 2 /* abort if hung */, 200, result) ? result[0] : null;

  const windowClass = wide("Chrome_WidgetWin_1"), name = wide(title);
  setInterval(() => {
    let hwnd = 0n;
    while ((hwnd = BigInt(user.FindWindowExW(0n, hwnd, windowClass, name)))) {
      const dpi = user.GetDpiForWindow(hwnd) || 96;
      // drawn at 16 (title bar) and 24 (taskbar) pixels at 100% scaling
      for (const [kind, size] of [[ICON_SMALL, 16], [ICON_BIG, 24]]) {
        const want = icon(Math.round((size * dpi) / 96));
        if (want && send(hwnd, WM_GETICON, kind, 0n) !== want) send(hwnd, WM_SETICON, kind, want);
      }
    }
  }, 1500);
}
