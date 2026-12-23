// Reordering a list of equal rows by a handle (the queue, a playlist being edited): the row follows the finger, the others
// make room, and the list scrolls when the finger is near its top or bottom.
export interface Drag { from: number; to: number; /** The dragged row's top, from the list's top edge. */ y: number }

/** `view`: the list's scrolling element, with no header above the rows. Call from the handle's pointerdown. */
export function dragRow(e: PointerEvent, i: number, o: { view: HTMLElement; row: number; count: number; /** The first row that may be dragged onto; rows above it are not part of the list. */ first?: number; set: (d: Drag | null) => void; move: (from: number, to: number) => void }) {
  const { view } = o;
  const box = view.getBoundingClientRect();
  const hold = e.clientY - (box.top - view.scrollTop + i * o.row), max = view.scrollHeight - view.clientHeight;
  let scroll = view.scrollTop, y = e.clientY, speed = 0, frame = 0, d: Drag = { from: i, to: i, y: 0 };
  const place = () => {
    const to = Math.min(o.count - 1, Math.max(o.first ?? 0, Math.floor((y - box.top + scroll) / o.row)));
    o.set((d = { from: i, to, y: y - hold - box.top }));
  };
  const run = () => {
    frame = 0;
    if (!speed) return;
    scroll = Math.min(max, Math.max(0, scroll + speed));
    view.scrollTop = scroll;
    place();
    frame = requestAnimationFrame(run);
  };
  const move = (m: PointerEvent) => {
    y = m.clientY;
    speed = y < box.top + 56 ? -8 : y > box.bottom - 56 ? 8 : 0;
    place();
    if (speed && !frame) frame = requestAnimationFrame(run);
  };
  const up = (u: PointerEvent) => {
    removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
    cancelAnimationFrame(frame);
    o.set(null);
    if (u.type === "pointerup") o.move(d.from, d.to);
  };
  addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  place();
}

/** How far row `i` steps aside for the dragged one. */
export const shifted = (d: Drag | null, i: number, row: number) => (!d || i === d.from ? 0 : d.from < i && i <= d.to ? -row : d.to <= i && i < d.from ? row : 0);
