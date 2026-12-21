// A small zip writer (deflate, no zip64), for the build: the extension is offered as a download without needing a `zip` program.
import { crc32, deflateRawSync } from "node:zlib";

const DATE = (2020 - 1980) << 9 | 1 << 5 | 1; // fixed, so the same files give the same zip

export function zip(files: { name: string; bytes: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let at = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), data = deflateRawSync(f.bytes);
    const h = Buffer.alloc(26); // what the local and the central header share
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(DATE, 8);
    h.writeUInt32LE(crc32(f.bytes), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(f.bytes.length, 18); h.writeUInt16LE(name.length, 22);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6); c.writeUInt32LE(at, 42);
    central.push(c, name);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); h.copy(l, 4);
    parts.push(l, name, data);
    at += l.length + name.length + data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...central, end]);
}
