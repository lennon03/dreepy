// Keeps a bit of UI state across reloads of the page, in this browser's localStorage.
// `read` is tracked: whatever it touches is saved again when it changes. `write` restores it once, at start.
export function persist<T>(key: string, read: () => T, write: (v: T) => void): void {
  try { const v = localStorage.getItem(key); if (v) write(JSON.parse(v) as T); } catch {}
  $effect.root(() => {
    $effect(() => { const j = JSON.stringify(read()); try { localStorage.setItem(key, j); } catch {} });
  });
}
