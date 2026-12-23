// All math, pure, no DOM. The only copy: the audio chain and the EQ page both use this.
import type { CurveKind, CurveParams, Filter, Gear, GearKind, GroupResult, LevelInput, LevelRow, Marker, MathResult, VolumeGroup } from "./types";
import { extend, fitShape, shape } from "./boostcurves";
import { ESTIMATED_WARN_DB, FALLBACK_GAIN_DB, FALLBACK_LOUDNESS, PLAYER_MIN_DB, REFERENCE_LUFS } from "./defaults";

const num = (x: unknown, fallback = 0): number => (typeof x === "number" && Number.isFinite(x) ? x : fallback);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

// ---------- Curves ----------
/** Shape of the boost against u (0..1): a factor of the max gain. `power` is the exponent; see shared/boostcurves.ts. */
export function curveShape(kind: CurveKind, power: number, u: number, params: CurveParams = {}): number {
  return shape(kind, { ...params, exponent: num(power, 1) > 0 ? num(power, 1) : 1 }, num(u));
}

export interface EarFit {
  kind: CurveKind;
  gainDb: number;
  power: number | null; // the fitted exponent of "power" and "classic"; null = keep the group's own
  params: CurveParams | null; // the fitted curve values; null = keep the group's own
  spanDb: number; // dB below flat where the boost is full: at the quietest point, or further down when the curve goes on below it
  exact: boolean;
  missDb: number;
}
/** How much more boost than at the quietest point the curve may reach below it: nobody listened there. */
export const EAR_BEYOND_DB = 3;
/**
 * Fits a group's curve of type `kind` to a Set by ear result: the boost chosen at each level, gain * shape(u) with
 * u = clamp((flat - level) / (flat - quietest), 0, 1). Least squares in dB (fitShape in shared/boostcurves.ts, `gentle`: a few
 * points never give an extreme curve): the gain in closed form (clamped to +-20), the curve's values by a bounded search.
 * Points at the same level are averaged. power / params null = keep the group's own: only one point is below flat,
 * or every boost is about 0 (gain 0). exact: every point is within 0.3 dB of the fit (missDb is the largest miss).
 * `floorDb`: a level below the quietest point down to where the curve goes on, by at most EAR_BEYOND_DB more boost; gainDb and spanDb
 * are then those of that end. Without it, and for shapes that level off, the boost is held below the quietest point.
 * null without points or when the quietest is not below flat.
 */
export function earFit(points: { levelDb: number; boost: number }[], flatDb: number, kind: CurveKind = "power", floorDb = Infinity): EarFit | null {
  const byLevel = new Map<number, number[]>();
  for (const p of points) if (Number.isFinite(p.levelDb) && Number.isFinite(p.boost)) byLevel.set(p.levelDb, [...(byLevel.get(p.levelDb) ?? []), p.boost]);
  const pts = [...byLevel].map(([levelDb, b]) => ({ levelDb, boost: b.reduce((x, y) => x + y, 0) / b.length })).sort((a, b) => a.levelDb - b.levelDb);
  if (!pts.length || !Number.isFinite(flatDb) || pts[0]!.levelDb >= flatDb) return null;
  const round = (x: number, d: number) => Math.round(x * d) / d;
  let spanDb = flatDb - pts[0]!.levelDb;
  const fp = pts.map((p) => ({ u: clamp((flatDb - p.levelDb) / spanDb, 0, 1), b: p.boost }));
  let gain = clamp(fp[0]!.b, -20, 20), power: number | null = null, params: CurveParams | null = null;
  if (fp.every((p) => Math.abs(p.b) < 0.05)) gain = 0;
  else if (fp.filter((p) => p.u > 0).length >= 2) {
    const fit = fitShape(kind, fp, 20, true)!;
    gain = fit.gain;
    params = fit.params;
    // below the quietest point: to the floor, or to where it has grown by EAR_BEYOND_DB
    const most = clamp(Math.abs(gain) + EAR_BEYOND_DB, 0, 20), grown = (k: number) => Math.abs(gain) * (extend(kind, fit.params, k)?.factor ?? 1);
    let far = Math.max(1, (flatDb - floorDb) / spanDb);
    if (!Number.isFinite(far) || gain === 0) far = 1;
    if (grown(far) > most) { let lo = 1; for (let i = 0; i < 40; i++) { const mid = (lo + far) / 2; if (grown(mid) > most) far = mid; else lo = mid; } }
    const on = far > 1.02 ? extend(kind, params, far) : null;
    if (on) {
      spanDb = round(spanDb * far, 10); gain *= on.factor;
      for (const p of fp) p.u = clamp((flatDb - pts[fp.indexOf(p)]!.levelDb) / spanDb, 0, 1);
      params = Object.fromEntries(Object.entries(on.params).map(([k, v]) => [k, typeof v === "number" ? round(v, 10000) : v]));
    }
    if (kind === "power" || kind === "classic") power = params.exponent ?? 1;
  }
  const gainDb = round(gain, 10);
  const missDb = Math.max(...fp.map((p) => Math.abs(gainDb * shape(kind, params ?? {}, p.u) - p.b)));
  return { kind, gainDb: gainDb + 0, power, params, spanDb, exact: missDb <= 0.3, missDb };
}

// ---------- Filters ----------
/** RBJ magnitude in dB: peaking (same formula as BiquadFilterNode "peaking") or a shelf with Q. */
export function filterResponseDb(filter: Filter, freq: number, sampleRate: number): number {
  const g = num(filter.gainDb);
  if (g === 0 || filter.enabled === false) return 0;
  const nyq = sampleRate / 2;
  const f0 = clamp(num(filter.freq, 1000), 0, nyq);
  const q = Math.max(num(filter.q, 1), 1e-3);
  const A = Math.pow(10, g / 40);
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const cw0 = Math.cos(w0);
  let b0 = 1 + alpha * A, b1 = -2 * cw0, b2 = 1 - alpha * A;
  let a0 = 1 + alpha / A, a1 = -2 * cw0, a2 = 1 - alpha / A;
  if (filter.type) {
    const k = filter.type === "lsq" ? 1 : -1; // a high shelf is the low shelf mirrored
    const two = 2 * Math.sqrt(A) * alpha, p = A + 1, m = A - 1;
    b0 = A * (p - k * m * cw0 + two); b1 = k * 2 * A * (m - k * p * cw0); b2 = A * (p - k * m * cw0 - two);
    a0 = p + k * m * cw0 + two; a1 = -k * 2 * (m + k * p * cw0); a2 = p + k * m * cw0 - two;
  }
  const w = (2 * Math.PI * clamp(num(freq, 1000), 0, nyq)) / sampleRate;
  const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2);
  const dr = a0 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
  const num2 = nr * nr + ni * ni, den2 = dr * dr + di * di;
  if (!(den2 > 0) || !(num2 > 0)) return 0;
  return 10 * Math.log10(num2 / den2);
}

/**
 * A shelf with Q as three standard filters side by side (BiquadFilterNode ignores Q on its own shelves):
 * a high pass, a band pass and a low pass with the same frequency and Q, added with these gains. Equal to the RBJ shelf.
 */
export function shelfParts(filter: Filter, sampleRate: number): { freq: number; q: number; gains: [number, number, number] } {
  const A = Math.pow(10, num(filter.gainDb) / 40);
  const f0 = clamp(num(filter.freq, 1000), 0, sampleRate / 2 * 0.999);
  const low = filter.type === "lsq";
  const t = Math.tan((Math.PI * f0) / sampleRate) * (low ? 1 / Math.sqrt(A) : Math.sqrt(A));
  return { freq: (sampleRate / Math.PI) * Math.atan(t), q: Math.max(num(filter.q, 1), 1e-3), gains: low ? [1, A, A * A] : [A * A, A, 1] };
}

export function combinedResponseDb(filters: Filter[], freqs: number[], sampleRate: number): number[] {
  return freqs.map((f) => {
    let s = 0;
    for (const fl of filters) s += filterResponseDb(fl, f, sampleRate);
    return s;
  });
}

export function logFreqs(n: number, from = 20, to = 20000): number[] {
  const count = Math.max(2, Math.floor(num(n, 2)));
  const a = Math.log(from), b = Math.log(to);
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(Math.exp(a + ((b - a) * i) / (count - 1)));
  return out;
}

/** Interpolate in log frequency; held flat outside the data. */
export function interpolateCurve(points: [number, number][], freqs: number[]): number[] {
  const pts = points
    .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[0] > 0)
    .sort((x, y) => x[0] - y[0]);
  if (pts.length === 0) return freqs.map(() => 0);
  return freqs.map((f) => {
    if (!(f > 0) || f <= pts[0][0]) return pts[0][1];
    const last = pts[pts.length - 1];
    if (f >= last[0]) return last[1];
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid][0] <= f) lo = mid; else hi = mid;
    }
    const [f0, y0] = pts[lo], [f1, y1] = pts[hi];
    return y0 + ((y1 - y0) * Math.log(f / f0)) / Math.log(f1 / f0);
  });
}

/** dB to add to the target so it sits on the measurement: mean(iem - target) over 300 Hz-3 kHz, log spaced. */
export function targetShift(iemPoints: [number, number][], targetPoints: [number, number][]): number {
  const fr = logFreqs(200, 300, 3000);
  const a = interpolateCurve(iemPoints, fr), b = interpolateCurve(targetPoints, fr);
  let s = 0;
  for (let i = 0; i < fr.length; i++) s += a[i] - b[i];
  return s / fr.length;
}

/** True when a tagger's clipping protection (as rsgain's -c p -m 0) held the gain back: it sits exactly on the peak limit. */
export function isGainCapped(gainDb: number | null, peak: number | null): boolean {
  if (gainDb === null || peak === null || !(peak > 0) || gainDb < 0) return false;
  const peakDb = 20 * Math.log10(peak);
  return Math.abs(gainDb + peakDb) <= 0.02 || (gainDb === 0 && peakDb > 0);
}

// ---------- Level ----------
/** The most the boost amount can be: one and a half times the groups' own gains. */
export const MAX_BOOST_AMOUNT = 1.5;
/** The boost amount as a safe factor; anything unreadable counts as 1. */
export const boostAmountOf = (s: { boostAmount?: number }): number => clamp(num(s.boostAmount, 1), 0, MAX_BOOST_AMOUNT);

/** What the app calls the thing the user listens on. */
export const GEAR_NAMES: Record<GearKind, string> = { iem: "IEM", headphones: "Headphones", speakers: "Speakers" };
export const gearName = (kind: GearKind | undefined): string => GEAR_NAMES[kind ?? "iem"] ?? "IEM";

/** Gear without exact specs: what it adds so a song at the reference loudness (player 100%, no preamp) is ESTIMATED_WARN_DB at the system volume warning. The system volume is taken as 20 log10(share), an approximation. */
export const estimatedBaseDb = (warnPercent: number): number =>
  ESTIMATED_WARN_DB - 20 * Math.log10(Math.max(1, warnPercent) / 100) - REFERENCE_LUFS;

/** What the gear adds to the level: the reference when it is set up by ear, else the starting gain. */
export const gearBaseDb = (gear: Gear, warnPercent = 60): number =>
  gear.estimated ? estimatedBaseDb(warnPercent) : gear.unknown && gear.referenceDb != null ? num(gear.referenceDb) : num(gear.startingGainDb);

/** The system volume to count with while it cannot be read, dB. Estimated gear is anchored at the system volume warning, so it counts as
 *  that: full player volume is then exactly the loudest level, and the whole slider does something. Exact gear: 0 dB, the loudest case. */
export const unreadSystemDb = (s: { gear: Gear; volumeWarnPercent: number }): number =>
  s.gear.estimated ? 20 * Math.log10(Math.max(1, num(s.volumeWarnPercent, 60)) / 100) : 0;

/** The markers, quietest first. */
export const sortedMarkers = (markers: Marker[]): Marker[] => [...markers].sort((a, b) => a.db - b.db);

/** The loudest marker, or null without markers. It is not the volume cap. */
export const loudestDb = (markers: Marker[]): number | null => (markers.length ? Math.max(...markers.map((m) => m.db)) : null);

/** The volume cap: the level a song of the reference loudness reaches at the system volume warning, player at 100%, no preamp. The system volume is taken as 20 log10(share). */
export const volumeCapDb = (s: { gear: Gear; volumeWarnPercent: number }): number => {
  const warn = num(s.volumeWarnPercent, 60);
  return gearBaseDb(s.gear, warn) + 20 * Math.log10(Math.max(1, warn) / 100) + REFERENCE_LUFS;
};

/** Quietest to loudest marker, for percentages. null unless two markers differ in level. */
export function percentRange(markers: Marker[]): { minDb: number; maxDb: number } | null {
  const lo = Math.min(...markers.map((m) => m.db)), hi = Math.max(...markers.map((m) => m.db));
  return markers.length >= 2 && hi > lo ? { minDb: lo, maxDb: hi } : null;
}

/** The level at and above which nothing is boosted: a marker, or the user's own number. */
export function flatAt(s: { gear: Gear; markers: Marker[] }): number {
  const m = s.gear.flatAtMarker ? s.markers.find((x) => x.id === s.gear.flatAtMarker) : undefined;
  return num(m?.db, num(s.gear.flatAtDb, 80));
}

/** dB below flat where the group's boost is full: at its marker or its own level when that is below flat, else fullAtDb. */
export function fullAtDbOf(g: Pick<VolumeGroup, "fullAtDb" | "fullAtLevelDb" | "fullAtMarker">, s: { gear: Gear; markers: Marker[] }): number {
  const at = g.fullAtMarker ? s.markers.find((x) => x.id === g.fullAtMarker)?.db : g.fullAtLevelDb;
  const d = at === undefined ? 0 : flatAt(s) - at;
  return d > 0 ? d : num(g.fullAtDb, 18);
}

/** Where `levelDb` lies in the user's range: 0 = quietest, 100 = loudest. Outside the range it goes below 0 or above 100. */
export function levelPercent(levelDb: number, range: { minDb: number; maxDb: number }): number {
  const span = range.maxDb - range.minDb;
  return span > 0 ? ((levelDb - range.minDb) / span) * 100 : 0;
}

const PEAK_GRID = logFreqs(1200, 10, 24000);

function peakBoostOf(filters: Filter[], sampleRate: number): number {
  const active = filters.filter((f) => num(f.gainDb) !== 0 && f.enabled !== false);
  if (active.length === 0) return 0;
  const limit = (sampleRate / 2) * 0.9999;
  const freqs = PEAK_GRID.filter((f) => f < limit);
  for (const f of active) if (f.freq > 0 && f.freq < limit) freqs.push(f.freq);
  let peak = 0;
  for (const r of combinedResponseDb(active, freqs, sampleRate)) if (r > peak) peak = r;
  return peak;
}

/** The most a 5.1 song at full scale reaches once mixed to stereo (Web Audio: L + 0.707 C + 0.707 Ls), dBFS: 7.66. */
export const MIX_PEAK_DB = 20 * Math.log10(1 + Math.SQRT2);

/**
 * The peak the clip cut keeps headroom for, as computeLevel takes it: the song's true peak, or 0 dBFS where it is not known or does
 * not say what comes out: the loudness lab adds gain of its own (within the headroom under full scale), a convolution reshapes the
 * peaks, and objects or speakers heard alone are not the render that was measured. `multichannel`: more than two channels, which
 * are mixed down to two speakers on the way out, so MIX_PEAK_DB is taken while the song's peak is not known, and nothing lower
 * where the chain changes the peaks.
 */
export function headroomPeakDb(peakDb: number | null | undefined, chain: { labGain?: boolean; convolution?: boolean; solo?: boolean; multichannel?: boolean } = {}): number {
  const known = num(peakDb, chain.multichannel ? MIX_PEAK_DB : 0);
  if (!(chain.labGain || chain.convolution || chain.solo)) return known;
  return chain.multichannel ? Math.max(0, known) : 0;
}

export function computeLevel(input: LevelInput, boostOverride?: Record<string, number> | null): MathResult {
  const s = input.settings;
  const sampleRate = num(input.sampleRate, 48000) > 0 ? input.sampleRate : 48000;
  const gear = s.gear;

  // Song and ReplayGain
  const t = input.track;
  const trackGain = t && Number.isFinite(t.trackGainDb as number) ? (t.trackGainDb as number) : null;
  // A measured loudness wins: a capped gain does not say how loud the song is.
  const songLoudness = trackGain !== null ? num(t?.loudnessLufs, REFERENCE_LUFS - trackGain) : FALLBACK_LOUDNESS;
  // ReplayGain is always on: the preamp plus the song's track gain (a fixed guess only when none could be measured)
  const replayGain = num(s.preampDb) + (trackGain !== null ? trackGain : FALLBACK_GAIN_DB);

  const playerVolumeDb = clamp(num(s.playerVolumeDb, PLAYER_MIN_DB), PLAYER_MIN_DB, 0);
  const gearRows: LevelRow[] = gear.estimated
    ? [{ id: "estimated", label: "Estimated gear", db: estimatedBaseDb(num(s.volumeWarnPercent, 60)) }]
    : gear.unknown && gear.referenceDb != null
    ? [{ id: "reference", label: "Set up by ear", db: num(gear.referenceDb) }]
    : [
      { id: "startingGain", label: "Starting gain", db: num(gear.startingGainDb) },
    ];
  const rows: LevelRow[] = [
    ...gearRows,
    { id: "windows", label: "System volume", db: num(input.windowsVolumeDb) },
    { id: "player", label: "Player volume", db: playerVolumeDb },
    { id: "song", label: "Song loudness", db: songLoudness },
    { id: "replayGain", label: "ReplayGain + preamp", db: replayGain },
  ];
  let levelDb = rows.reduce((a, r) => a + r.db, 0);

  // Volume cap: the level never goes past what the system volume warning gives
  const maxDb = input.noCap ? Infinity : volumeCapDb(s);
  const capCutDb = levelDb > maxDb ? maxDb - levelDb : 0;
  if (capCutDb < 0) {
    rows.push({ id: "cap", label: "Volume cap", db: capCutDb });
    levelDb = maxDb;
  }

  // After the cap: the DAC turns down what was cut, and no limit comes from its dB
  if (input.dacDb !== undefined && Number.isFinite(input.dacDb)) {
    const system = rows.find((r) => r.id === "windows")!;
    levelDb += input.dacDb - system.db;
    system.db = input.dacDb;
  }

  // Distance below flat
  const belowFlatDb = Math.max(0, flatAt(s) - levelDb);

  // Groups
  const volumeOn = s.eqEnabled && s.volumeEqEnabled;
  const amount = boostAmountOf(s) * clamp(num(s.boostEase, 1), 0, 1); // an override (Set by ear) is what the user hears, so it is not scaled
  const groups: GroupResult[] = s.groups.map((g) => {
    const fullAt = fullAtDbOf(g, s);
    const u = belowFlatDb <= 0 ? 0 : fullAt > 0 ? clamp(belowFlatDb / fullAt, 0, 1) : 1;
    const power = num(g.power, 1);
    let shaped = curveShape(g.curve, power, u, g.params);
    let boostFactor = shaped * amount; // scale of the stored gains
    const largest = g.filters.reduce((m, f) => (f.enabled !== false && Math.abs(num(f.gainDb)) > Math.abs(m) ? num(f.gainDb) : m), 0);
    let boostDb = largest * shaped * amount;

    let explicit: number | null = null;
    if (boostOverride && Number.isFinite(boostOverride[g.id])) explicit = boostOverride[g.id];
    if (explicit !== null) {
      boostDb = explicit;
      boostFactor = largest !== 0 ? explicit / largest : 0;
      shaped = boostFactor;
    }

    const on = volumeOn && g.enabled !== false;
    return {
      id: g.id,
      name: g.name,
      curve: g.curve,
      power,
      u,
      shaped,
      boostDb: on ? boostDb : 0,
      filters: g.filters.map((f) => ({
        freq: f.freq,
        q: f.q,
        type: f.type,
        gainDb: on && f.enabled !== false ? num(f.gainDb) * boostFactor : 0,
      })),
    };
  });

  const fixed: Filter[] = s.eqEnabled && s.fixedEnabled ? s.fixedFilters.map((f) => ({ freq: f.freq, q: f.q, type: f.type, gainDb: f.enabled === false ? 0 : f.gainDb })) : [];

  // Clip cut, one pass: only what the volume cap has not already cut, so only the larger of the two needs is met
  const all = [...fixed, ...groups.flatMap((g) => g.filters)];
  // The peak is costly and the graphs never read it: worked out when asked for.
  let peak: number | undefined;
  const peakOf = () => (peak ??= peakBoostOf(all, sampleRate));
  const songPeakDb = num(input.peakDb);
  const clipCut = () => Math.min(0, -(songPeakDb + peakOf() + replayGain + playerVolumeDb + capCutDb)) + 0;

  return {
    rows,
    levelDb,
    belowFlatDb,
    groups,
    fixed,
    replayGainDb: replayGain,
    playerVolumeDb,
    get peakBoostDb() { return peakOf(); },
    get clipCutDb() { return clipCut(); },
    get finalLevelDb() { return levelDb + clipCut(); },
    capCutDb,
    silent: !!input.silent,
  };
}
