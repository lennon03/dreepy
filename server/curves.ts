import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CurveData, CurveInfo } from "../shared/types";
import { embedded } from "./embedded.gen";
import { db } from "./db";
import { BUILTIN_CURVES, curveId, parseCurve } from "../shared/curves";

const BUILTIN = BUILTIN_CURVES;

function builtinText(b: (typeof BUILTIN)[number]): string {
  if (embedded) {
    const p = embedded.data[b.id];
    if (!p) throw new Error("missing embedded curve " + b.id);
    return readFileSync(p, "utf8");
  }
  return readFileSync(join(import.meta.dir, "..", "data", b.rel), "utf8");
}

const cache = new Map<string, [number, number][]>();

export function listCurves(): CurveInfo[] {
  const custom = db.query("SELECT id, name, kind FROM curves ORDER BY id").all() as { id: string; name: string; kind: "iem" | "target" }[];
  return [
    ...BUILTIN.map((b) => ({ id: b.id, name: b.name, kind: b.kind, builtIn: true })),
    ...custom.map((c) => ({ id: c.id, name: c.name, kind: c.kind, builtIn: false })),
  ];
}

export function getCurve(id: string): CurveData | null {
  const b = BUILTIN.find((x) => x.id === id);
  if (b) {
    let pts = cache.get(id);
    if (!pts) { pts = parseCurve(builtinText(b)); cache.set(id, pts); }
    return { id, name: b.name, kind: b.kind, builtIn: true, points: pts };
  }
  const row = db.query("SELECT id, name, kind, text FROM curves WHERE id = ?").get(id) as { id: string; name: string; kind: "iem" | "target"; text: string } | null;
  if (!row) return null;
  return { id: row.id, name: row.name, kind: row.kind, builtIn: false, points: parseCurve(row.text) };
}

export function addCurve(name: string, kind: "iem" | "target", text: string): CurveInfo {
  const pts = parseCurve(text);
  if (pts.length < 2) throw new Error("no curve data found: need lines that start with a frequency and a level");
  const id = curveId(name, (x) => !!db.query("SELECT 1 FROM curves WHERE id = ?").get(x));
  db.query("INSERT INTO curves (id, name, kind, text) VALUES (?, ?, ?, ?)").run(id, name, kind, text);
  return { id, name, kind, builtIn: false };
}
