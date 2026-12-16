// Windows master volume via Core Audio (bun:ffi): read live, and set only when the user moves the Equalizer preview level
// with "Use currently set playing volume" on (the user asked for this; nothing else ever sets it). Fails soft: no crash, just false.
// Kept behind this one module so it can be swapped for another binding.
import { CFunction, dlopen, ptr, read, FFIType } from "bun:ffi";
import type { WindowsVolume } from "../shared/types";

const UNAVAILABLE: WindowsVolume = { available: false, db: 0, scalar: 1, muted: false, minDb: -60, maxDb: 0 };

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
const CLSID_MMDeviceEnumerator = guid("BCDE0395-E52F-467C-8E3D-C4579291692E");
const IID_IMMDeviceEnumerator = guid("A95664D2-9614-4F35-A746-DE8DB63617E6");
const IID_IAudioEndpointVolume = guid("5CDF2C82-841E-4546-9722-0CF74078229A");

const CLSCTX_ALL = 23;
// Vtable slots (roadmap.txt).
const SLOT_RELEASE = 2;
const SLOT_GET_DEFAULT_ENDPOINT = 4; // IMMDeviceEnumerator
const SLOT_ACTIVATE = 3; // IMMDevice
const SLOT_SET_LEVEL_DB = 6; // SetMasterVolumeLevel(float dB, GUID* eventContext)
const SLOT_SET_LEVEL_SCALAR = 7; // SetMasterVolumeLevelScalar(float 0..1, GUID* eventContext)
const SLOT_GET_LEVEL_DB = 8;
const SLOT_GET_LEVEL_SCALAR = 9;
const SLOT_GET_MUTE = 15;
const SLOT_GET_RANGE = 20;

type Ptr = number;
type CFn = ReturnType<typeof CFunction>;
const fnCache = new Map<string, CFn>();

function slotFn(obj: Ptr, slot: number, args: FFIType[], key: string): CFn {
  const vtbl = read.ptr(obj, 0) as number;
  const fn = read.ptr(vtbl, slot * 8) as number;
  const k = `${fn}:${key}`;
  let f = fnCache.get(k);
  if (!f) {
    f = CFunction({ ptr: fn as never, args: args as never, returns: FFIType.i32 });
    fnCache.set(k, f);
  }
  return f;
}
const P = FFIType.ptr;
function release(obj: Ptr) {
  try { (slotFn(obj, SLOT_RELEASE, [P], "rel")(obj as never) as unknown); } catch {}
}

let ole32: ReturnType<typeof dlopen<{
  CoInitializeEx: { args: [FFIType.ptr, FFIType.u32]; returns: FFIType.i32 };
  CoCreateInstance: { args: [FFIType.ptr, FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr]; returns: FFIType.i32 };
}>> | null = null;

let enumerator: Ptr = 0;
let endpoint: Ptr = 0;
let minDb = -60;
let maxDb = 0;

function outPtr(): { buf: BigUint64Array; get(): Ptr } {
  const buf = new BigUint64Array(1);
  return { buf, get: () => Number(buf[0]) };
}

function releaseAll() {
  if (endpoint) release(endpoint);
  if (enumerator) release(enumerator);
  endpoint = 0;
  enumerator = 0;
}

function ensureEnumerator(): boolean {
  if (enumerator) return true;
  if (!ole32) {
    ole32 = dlopen("ole32.dll", {
      CoInitializeEx: { args: [FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
      CoCreateInstance: { args: [FFIType.ptr, FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
    });
    ole32.symbols.CoInitializeEx(null as never, 0); // S_OK, S_FALSE or RPC_E_CHANGED_MODE are all fine here
  }
  const out = outPtr();
  const hr = ole32.symbols.CoCreateInstance(ptr(CLSID_MMDeviceEnumerator) as never, null as never, CLSCTX_ALL, ptr(IID_IMMDeviceEnumerator) as never, ptr(out.buf) as never);
  if (hr !== 0 || !out.get()) return false;
  enumerator = out.get();
  return true;
}

/** (Re)acquire the default render endpoint's IAudioEndpointVolume. */
function acquireEndpoint(): boolean {
  if (endpoint) { release(endpoint); endpoint = 0; }
  if (!ensureEnumerator()) return false;
  const dev = outPtr();
  let hr = slotFn(enumerator, SLOT_GET_DEFAULT_ENDPOINT, [P, FFIType.i32, FFIType.i32, P], "gde")(enumerator as never, 0 as never, 1 as never, ptr(dev.buf) as never) as number;
  if (hr !== 0 || !dev.get()) return false;
  const device = dev.get();
  const ep = outPtr();
  hr = slotFn(device, SLOT_ACTIVATE, [P, P, FFIType.u32, P, P], "act")(device as never, ptr(IID_IAudioEndpointVolume) as never, CLSCTX_ALL as never, null as never, ptr(ep.buf) as never) as number;
  release(device);
  if (hr !== 0 || !ep.get()) return false;
  endpoint = ep.get();
  const mn = new Float32Array(1), mx = new Float32Array(1), inc = new Float32Array(1);
  hr = slotFn(endpoint, SLOT_GET_RANGE, [P, P, P, P], "rng")(endpoint as never, ptr(mn) as never, ptr(mx) as never, ptr(inc) as never) as number;
  if (hr === 0) { minDb = mn[0]!; maxDb = mx[0]!; }
  return true;
}

function readOnce(): WindowsVolume | null {
  if (!endpoint) return null;
  const f = new Float32Array(1), sc = new Float32Array(1);
  let hr = slotFn(endpoint, SLOT_GET_LEVEL_DB, [P, P], "db")(endpoint as never, ptr(f) as never) as number;
  if (hr !== 0) return null;
  hr = slotFn(endpoint, SLOT_GET_LEVEL_SCALAR, [P, P], "sc")(endpoint as never, ptr(sc) as never) as number;
  if (hr !== 0) return null;
  const m = new Int32Array(1);
  hr = slotFn(endpoint, SLOT_GET_MUTE, [P, P], "mute")(endpoint as never, ptr(m) as never) as number;
  if (hr !== 0) return null;
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return { available: true, db: r2(f[0]!), scalar: Math.round(sc[0]! * 1000) / 1000, muted: m[0] !== 0, minDb: r2(minDb), maxDb: r2(maxDb) };
}

let current: WindowsVolume = UNAVAILABLE;
let timer: ReturnType<typeof setInterval> | null = null;
let tick = 0;

export function getWindowsVolume(): WindowsVolume { return current; }

function same(a: WindowsVolume, b: WindowsVolume): boolean {
  return a.available === b.available && a.db === b.db && a.scalar === b.scalar && a.muted === b.muted && a.minDb === b.minDb && a.maxDb === b.maxDb;
}

function poll(onChange: (v: WindowsVolume) => void) {
  let next: WindowsVolume = UNAVAILABLE;
  try {
    // Every ~1.5 s (and whenever we have no endpoint) look up the default endpoint again: it follows device switches.
    if (!endpoint || tick % 15 === 0) {
      if (!acquireEndpoint()) { releaseAll(); }
    }
    const v = readOnce();
    if (v) next = v;
    else if (endpoint) { releaseAll(); } // stale endpoint (device removed); retry next tick
  } catch {
    try { releaseAll(); } catch {}
    next = UNAVAILABLE;
  }
  tick++;
  if (!same(next, current)) { current = next; onChange(current); }
}

export function startWindowsVolume(onChange: (v: WindowsVolume) => void): void {
  if (timer) return;
  if (process.platform !== "win32") return;
  poll(onChange);
  timer = setInterval(() => poll(onChange), 100);
}

/** Sets the master volume in dB (clamped to the endpoint's range). False when unavailable or the call failed. */
export function setWindowsVolume(db: number): boolean {
  if (process.platform !== "win32" || !Number.isFinite(db)) return false;
  try {
    if (!endpoint && !acquireEndpoint()) return false;
    const v = new Float32Array([Math.min(maxDb, Math.max(minDb, db))]);
    const hr = slotFn(endpoint, SLOT_SET_LEVEL_DB, [P, FFIType.f32, P], "setdb")(endpoint as never, v[0] as never, null as never) as number;
    return hr === 0;
  } catch {
    try { releaseAll(); } catch {}
    return false;
  }
}

/** Sets the master volume as the 0..1 scalar the Windows slider shows. False when unavailable or the call failed. */
export function setWindowsVolumeScalar(scalar: number): boolean {
  if (process.platform !== "win32" || !Number.isFinite(scalar)) return false;
  try {
    if (!endpoint && !acquireEndpoint()) return false;
    const v = new Float32Array([Math.min(1, Math.max(0, scalar))]);
    const hr = slotFn(endpoint, SLOT_SET_LEVEL_SCALAR, [P, FFIType.f32, P], "setsc")(endpoint as never, v[0] as never, null as never) as number;
    return hr === 0;
  } catch {
    try { releaseAll(); } catch {}
    return false;
  }
}

export function stopWindowsVolume(): void {
  if (timer) clearInterval(timer);
  timer = null;
  try { releaseAll(); } catch {}
}
