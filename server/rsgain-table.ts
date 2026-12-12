/** The first song row of rsgain's `-O` table: Filename, Loudness, Gain, Peak, Peak (dB), Peak Type, Clipping Adjustment? */
export function parseRsgainTable(text: string): { loudness: number; gain: number; clipped: boolean } | null {
  const lines = text.split(/\r?\n/);
  const head = lines.findIndex((l) => l.startsWith("Filename\tLoudness"));
  const cells = head < 0 ? [] : (lines[head + 1] ?? "").split("\t");
  const loudness = Number(cells[1]), gain = Number(cells[2]);
  if (cells.length < 7 || !Number.isFinite(loudness) || !Number.isFinite(gain)) return null;
  return { loudness, gain, clipped: cells[6]!.trim() === "Y" };
}
