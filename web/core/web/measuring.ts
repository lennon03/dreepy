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
