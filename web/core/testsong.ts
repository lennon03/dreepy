// The built-in test song for "My range": a short loop made in code, so no audio file is shipped.
// Bass, kick, chords, melody and hi-hat cover low to high. Scaled to about -18 dBFS RMS.
export function testSong(sampleRate: number): Float32Array<ArrayBuffer> {
  const beat = 0.5; // seconds, 120 BPM
  const out = new Float32Array(Math.round(sampleRate * beat * 16));
  const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

  const add = (at: number, len: number, amp: number, decay: number, wave: (t: number) => number) => {
    const from = Math.round(at * sampleRate), n = Math.round(len * sampleRate);
    for (let i = 0; i < n && from + i < out.length; i++) {
      const t = i / sampleRate;
      const edge = Math.min(1, t / 0.005, (len - t) / 0.02); // no clicks
      out[from + i] += amp * edge * Math.exp(-decay * t) * wave(t);
    }
  };
  const tone = (f: number) => (t: number) =>
    Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(4 * Math.PI * f * t) + 0.15 * Math.sin(6 * Math.PI * f * t);

  let seed = 1;
  const noise = () => { seed = (seed * 48271) % 2147483647; return (seed / 2147483647) * 2 - 1; };

  const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
  const melody = [76, 72, 69, 72, 77, 72, 69, 72, 76, 72, 67, 72, 74, 71, 67, 71];
  chords.forEach((c, bar) => {
    const start = bar * 4 * beat;
    for (const m of c) add(start, 4 * beat, 0.12, 0.4, tone(hz(m)));
    for (let b = 0; b < 4; b++) {
      const at = start + b * beat;
      add(at, beat * 0.9, 0.3, 3, tone(hz(c[0]! - 24))); // bass
      add(at, 0.2, 0.6, 18, (t) => Math.sin(2 * Math.PI * (45 * t + (80 / 30) * (1 - Math.exp(-30 * t))))); // kick
      let last = 0;
      add(at + beat / 2, 0.08, 0.12, 50, () => { const x = noise(); const y = x - last; last = x; return y; }); // hat
      add(at, beat, 0.14, 4, tone(hz(melody[bar * 4 + b]!)));
    }
  });

  let sum = 0, peak = 0;
  for (const v of out) { sum += v * v; peak = Math.max(peak, Math.abs(v)); }
  const gain = Math.min(Math.pow(10, -18 / 20) / Math.sqrt(sum / out.length), 0.89 / peak);
  for (let i = 0; i < out.length; i++) out[i]! *= gain;
  return out;
}
