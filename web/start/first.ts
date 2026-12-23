// Whether "An equalizer that follows your volume" comes first (Root.svelte): only while nothing of Dreepy is kept in this browser. Anything kept, also the
// values older versions wrote for their setup and tour, means somebody who has been here.
export const isNew = (): boolean => { try { return !Object.keys(localStorage).some((k) => k.startsWith("dreepy")); } catch { return false; } };
export const markHeard = (): void => { try { localStorage.setItem("dreepy.heard", "1"); } catch {} };
