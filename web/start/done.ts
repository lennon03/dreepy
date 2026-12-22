// Whether the setup (/start) was finished in this browser. The home page leads with it until then.
const KEY = "dreepy.setUp";
export const isSetUp = (): boolean => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
export const markSetUp = (): void => { try { localStorage.setItem(KEY, "1"); } catch {} };
// Nothing of Dreepy is kept in this browser yet: "Hear the difference" comes first (Root.svelte). Anything kept, also the values of the
// setup and the tour of older versions, means somebody who has been here.
export const isNew = (): boolean => { try { return !Object.keys(localStorage).some((k) => k.startsWith("dreepy")); } catch { return false; } };
export const markHeard = (): void => { try { localStorage.setItem("dreepy.heard", "1"); } catch {} };
