// macOS default output volume, READ ONLY, via Core Audio (bun:ffi). Never binds or calls a setter.
import { dlopen, FFIType, ptr } from "bun:ffi";
import type { WindowsVolume as SystemVolume } from "../shared/types";

const UNAVAILABLE: SystemVolume = { available: false, db: 0, scalar: 1, muted: false, minDb: -96, maxDb: 0 };

const code = (s: string) => ((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0;
const SYSTEM_OBJECT = 1;
const GLOBAL = code("glob");
const OUTPUT = code("outp");
const DEFAULT_OUTPUT = code("dOut");
const VOLUME_DB = code("vold");
const VOLUME_SCALAR = code("volm");
const RANGE_DB = code("vdb#");
const MUTE = code("mute");

const load = () =>
  dlopen("/System/Library/Frameworks/CoreAudio.framework/CoreAudio", {
    AudioObjectGetPropertyData: {
      args: [FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr],
      returns: FFIType.i32,
    },
  }).symbols;
let lib: ReturnType<typeof load> | null = null;

/** Read one property into `out`; false if the device does not have it. */
function get(object: number, selector: number, scope: number, element: number, out: ArrayBufferView): boolean {
  const address = new Uint32Array([selector, scope, element]);
  const size = new Uint32Array([out.byteLength]);
  return lib!.AudioObjectGetPropertyData(object, ptr(address), 0, null, ptr(size), ptr(out as Uint8Array)) === 0;
}

function readOnce(): SystemVolume | null {
  lib ??= load();
  const id = new Uint32Array(1);
  // Asked every time, so it follows device switches.
  if (!get(SYSTEM_OBJECT, DEFAULT_OUTPUT, GLOBAL, 0, id) || !id[0]) return null;
  const device = id[0];
  const db = new Float32Array(1), scalar = new Float32Array(1);
  // Element 0 is the main control; some devices only have one per channel, starting at 1.
  // Devices with no volume control of their own (many HDMI outputs) have neither.
  const element = [0, 1].find((e) => get(device, VOLUME_DB, OUTPUT, e, db));
  if (element === undefined || !get(device, VOLUME_SCALAR, OUTPUT, element, scalar)) return null;
  const mute = new Uint32Array(1);
  get(device, MUTE, OUTPUT, 0, mute);
  const range = new Float64Array([-96, 0]);
  get(device, RANGE_DB, OUTPUT, element, range);
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    available: true,
    db: r2(db[0]!),
    scalar: Math.round(scalar[0]! * 1000) / 1000,
    muted: mute[0] !== 0,
    minDb: r2(range[0]!),
    maxDb: r2(range[1]!),
  };
}

let current: SystemVolume = UNAVAILABLE;
let started = false;

export function getMacVolume(): SystemVolume { return current; }

export function startMacVolume(onChange: (v: SystemVolume) => void): void {
  if (started) return;
  started = true;
  const poll = () => {
    let next = UNAVAILABLE;
    try { next = readOnce() ?? UNAVAILABLE; } catch (e) { console.error("could not read the volume:", e); }
    if (JSON.stringify(next) !== JSON.stringify(current)) { current = next; onChange(current); }
  };
  poll();
  setInterval(poll, 100);
}
