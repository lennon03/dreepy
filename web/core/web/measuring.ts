// The small rules of measuring a song in the page (web/core/backend-web.ts). Pure, so they are unit-tested.

/** A mono song is heard in both ears, so it is measured as both channels: BS.1770 adds the channels up, one alone reads 3 dB low. */
export const asHeard = (channels: Float32Array[]): Float32Array[] => (channels.length === 1 ? [channels[0]!, channels[0]!] : channels);

/**
 * Remembers for this visit what could not be measured, so it is not decoded again on every play. `job` is the measuring only, not
 * the reading of the file: no access is no failure of the song. A job that was dropped (another head model) is not one either.
 */
export function failureMemory() {
  const failed = new Map<string, unknown>();
  return {
    async run<T>(key: string, job: () => Promise<T>): Promise<T> {
      if (failed.has(key)) throw failed.get(key);
      try { return await job(); }
      catch (e) { if ((e as Error)?.name !== "Dropped") failed.set(key, e); throw e; }
    },
    clear: () => failed.clear(),
    delete: (key: string) => failed.delete(key),
  };
}

/**
 * Runs jobs a few at a time: `limit` says how many (asked each time one could start). The song told to go first does, and
 * may run beside a full house, so it never waits for another to end. `rest` is called when nothing is left.
 */
export function makeLanes(limit: () => number, rest: () => void = () => {}) {
  const waiting: { id: number; start(): void }[] = [];
  let running = 0, urgent: number | null = null;
  const next = () => {
    while (waiting.length) {
      let at = waiting.findIndex((j) => j.id === urgent);
      if (running >= limit() + (at < 0 ? 0 : 1)) return;
      at = Math.max(0, at);
      running++;
      waiting.splice(at, 1)[0]!.start();
    }
    if (!running) rest();
  };
  return {
    first(id: number) { urgent = id; next(); },
    run<T>(id: number, job: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        waiting.push({ id, start: () => void job().then(resolve, reject).finally(() => { running--; next(); }) });
        next();
      });
    },
  };
}

const hundredth = (x: number) => Math.round(x * 100) / 100;

/** A linear peak in dBFS; null for none (silence). */
export const peakDbOf = (peak: number): number | null => (peak > 0 ? hundredth(20 * Math.log10(peak)) : null);

/**
 * A tag's peak is the highest sample as a rule, and what the speakers get can be higher between two samples: 3.01 dB for a
 * tone at a quarter of the sample rate caught at 45 degrees, under 1 dB on most records. The engine cuts by the peak, so it
 * is taken this much higher until the song is measured.
 */
export const TAG_PEAK_MARGIN_DB = 3;

interface PeakRecord { peakDb?: number | null; profile?: { maxTruePeakDb: number }; spatial?: boolean; channels?: number; measured: boolean; trackGainDb: number | null; trackPeak: number | null }

/** One or two channels, as far as known: more are mixed down to two speakers, where they add up. */
const twoAtMost = (t: PeakRecord) => t.channels !== undefined && t.channels <= 2;

/**
 * The true peak a measure found: its own, or else the loudness lab's profile has it. The profile looks at each channel alone,
 * so it does not count for 5.1. An Atmos song's is only the measure's own, which goes with the render of its gain.
 */
export function measuredPeakDb(t: PeakRecord): number | null {
  if (typeof t.peakDb === "number") return t.peakDb;
  // (the profile rounds to 0.1 dB, hence the 0.05 on top)
  return !t.spatial && twoAtMost(t) && t.profile && t.profile.maxTruePeakDb > -99 ? hundredth(t.profile.maxTruePeakDb + 0.05) : null;
}

/**
 * The peak to keep headroom for, never knowingly too low: the measured one, or the tags' with a margin where the gain is the
 * tags' too and the song has at most two channels. Null: not known.
 */
export function knownPeakDb(t: PeakRecord): number | null {
  const measured = measuredPeakDb(t);
  if (measured !== null) return measured;
  const tag = !t.spatial && twoAtMost(t) && !t.measured && t.trackGainDb !== null ? peakDbOf(t.trackPeak ?? 0) : null;
  return tag === null ? null : hundredth(tag + TAG_PEAK_MARGIN_DB);
}
