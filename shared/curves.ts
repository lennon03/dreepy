// Frequency response files: the built-in ones (in data/) and the text format of imported ones.

/** `rel` is the file under data/. */
export const BUILTIN_CURVES: { id: string; name: string; kind: "iem" | "target"; rel: string }[] = [
  { id: "kasier", name: "Tanchjim Kasier (B&K 5128)", kind: "iem", rel: "kasier.csv" },
  { id: "iem-df-tilt-0.4-bass-8", name: "IEM diffuse field, tilt -0.4 dB/oct, +8 dB bass", kind: "target", rel: "targets/iem-df-tilt-0.4-bass-8.txt" },
  { id: "iem-df", name: "IEM diffuse field", kind: "target", rel: "targets/iem-df.txt" },
];

/** Two numbers with a decimal comma in either of them ("20,5 65,3", "20;65,3"). */
const DECIMAL_COMMA = /^[+-]?\d+(,\d+)?[;\s]\s*[+-]?\d+(,\d+)?(?=[;\s]|$)/;
/** Lines starting with a number; separators are commas, semicolons, tabs or spaces. Other lines are ignored. */
export function parseCurve(text: string): [number, number][] {
  const pts: [number, number][] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!/^[+-]?(\d|\.\d)/.test(t)) continue;
    const parts = (DECIMAL_COMMA.test(t) ? t.replaceAll(",", ".") : t).split(/[,;\t ]+/).filter(Boolean);
    if (parts.length < 2) continue;
    const f = Number(parts[0]);
    const d = Number(parts[1]);
    if (Number.isFinite(f) && Number.isFinite(d) && f > 0) pts.push([f, d]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  return pts;
}

/** An id for an imported curve that is not taken yet. */
export function curveId(name: string, taken: (id: string) => boolean): string {
  const base = "custom-" + (name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "curve");
  let id = base;
  for (let i = 2; taken(id) || BUILTIN_CURVES.some((b) => b.id === id); i++) id = `${base}-${i}`;
  return id;
}
