// Records plays of what the player plays (shared/plays.ts decides when one counts). A front end that wants them starts this.
import { untrack } from "svelte";
import { listen, type Listen } from "../../shared/plays";
import { backend } from "./backend";
import { app, player } from "./index";

export function recordPlays() {
  let state: Listen | null = null;
  $effect(() => {
    const t = player.current, pos = player.timeSec, playing = player.playing;
    const durationSec = player.durationSec;
    if (!t || player.testing) return;
    untrack(() => {
      const r = listen(state, { id: t.id, pos, at: Date.now(), playing, durationSec });
      state = r.state;
      if (r.played) void backend.played(t.id).then((p) => {
        const listed = p && app.tracks.find((x) => x.id === t.id);
        if (listed) Object.assign(listed, p);
      });
    });
  });
}
