// When does listening count as a play: a real share of the song heard (half, or 4 minutes of a long one), once per start.

export interface Listen { id: number; pos: number; at: number; heard: number; counted: boolean }
export interface Sample { id: number; /** Position in the song, s. */ pos: number; /** Wall clock, ms. */ at: number; playing: boolean; durationSec: number }

export const playAfter = (durationSec: number) => Math.min(240, durationSec / 2);

/** Takes the next look at the player. `played`: this is the moment the song counts. */
export function listen(was: Listen | null, s: Sample): { state: Listen; played: boolean } {
  // from the start again after it counted (repeat one, or pressed again): a new play
  const fresh = !was || was.id !== s.id || (was.counted && s.pos < 2 && s.pos < was.pos - 1);
  const state: Listen = fresh ? { id: s.id, pos: s.pos, at: s.at, heard: 0, counted: false } : { ...was, pos: s.pos, at: s.at };
  if (!fresh && s.playing) {
    // only what ran in real time: a seek forward moves the position further than the clock
    const moved = s.pos - was.pos;
    if (moved > 0 && moved <= (s.at - was.at) / 1000 + 1) state.heard += moved;
  }
  const played = !state.counted && s.durationSec > 0 && state.heard >= playAfter(s.durationSec);
  if (played) state.counted = true;
  return { state, played };
}
