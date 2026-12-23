// "Hold for original": while held, the volume boost, the equalizer and the convolution are out of what the player plays, and the
// graphs are flat. Never saved, and only the player's own chain: the extension and the helper are not asked. web/ui/HoldButton.svelte
// is the button; whatever else holds must call release() when it goes away.
export const original = $state({ held: false });
export const hold = (): void => { original.held = true; };
export const release = (): void => { original.held = false; };

if (typeof addEventListener === "function") {
  // letting go anywhere, or leaving the page, always brings everything back
  for (const t of ["pointerup", "pointercancel", "blur", "pagehide"]) addEventListener(t, release);
  addEventListener("keyup", (e) => { const k = (e as KeyboardEvent).key; if (k === " " || k === "Enter") release(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") release(); });
}
