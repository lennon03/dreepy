// Whether the setup (/start) was finished in this browser. The home page leads with it until then.
const KEY = "dreepy.setUp";
export const isSetUp = (): boolean => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
export const markSetUp = (): void => { try { localStorage.setItem(KEY, "1"); } catch {} };
