// Bun's --windows-icon leaves its own "IDI_MYICON" group in the exe, pointing at the first (16 px) image only. Windows
// reads named groups first, so it showed that image stretched. Point the group at the full list, in place.
import { readFileSync, writeFileSync } from "node:fs";

export function fixExeIcon(path: string) {
  const exe = readFileSync(path);
  const pe = exe.readUInt32LE(0x3c);
  const sections = pe + 24 + exe.readUInt16LE(pe + 20);
  const rsrc = Array.from({ length: exe.readUInt16LE(pe + 6) }, (_, i) => sections + 40 * i)
    .find((s) => exe.toString("latin1", s, s + 5) === ".rsrc");
  if (rsrc === undefined) throw new Error(`${path}: no resources, icon not fixed`);
  const base = exe.readUInt32LE(rsrc + 20);

  const entries = (dir: number) => {
    const at = base + dir;
    const count = exe.readUInt16LE(at + 12) + exe.readUInt16LE(at + 14);
    return Array.from({ length: count }, (_, i) => ({ id: exe.readUInt32LE(at + 16 + 8 * i), offset: exe.readUInt32LE(at + 20 + 8 * i) & 0x7fffffff }));
  };
  const groupType = entries(0).find((e) => e.id === 14); // RT_GROUP_ICON
  if (!groupType) throw new Error(`${path}: no icon group, icon not fixed`);
  // id -> the data entry (address and size) of its first language
  const groups = entries(groupType.offset).map((g) => ({ named: g.id >= 0x80000000, data: base + entries(g.offset)[0].offset }));
  const full = groups.find((g) => !g.named);
  if (!full) throw new Error(`${path}: our icon group is missing, icon not fixed`);
  for (const g of groups) if (g.named) exe.copy(exe, g.data, full.data, full.data + 8);
  // a virus scanner holds a freshly built exe open for a moment
  for (let tries = 1; ; tries++) {
    try { return writeFileSync(path, exe); } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EBUSY" || tries >= 40) throw e;
      Bun.sleepSync(250);
    }
  }
}
