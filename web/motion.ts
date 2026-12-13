// Motion (motion.dev) for the UI: the few places that move, in one file. Every helper does nothing when the
// system asks for reduced motion, so the final state is simply shown.
import { animate, inView } from "motion";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const reduced = still;

/** Fade and rise (or slide from `x`) when the element mounts. Used for pages, toasts and sections. */
export function enter(node: HTMLElement, o: { y?: number; x?: number; duration?: number; delay?: number } = {}) {
  if (!still()) animate(node, { opacity: [0, 1], y: [o.y ?? 8, 0], x: [o.x ?? 0, 0] }, { duration: o.duration ?? 0.24, delay: o.delay ?? 0, ease: [0.22, 1, 0.36, 1] });
  return {};
}

/** A context menu or popover opens: a small scale and fade from the corner it was opened at. */
export function pop(node: HTMLElement) {
  if (!still()) animate(node, { opacity: [0, 1], scale: [0.96, 1] }, { duration: 0.16, ease: [0.22, 1, 0.36, 1] });
  return {};
}

/** A settings section fades up the first time it scrolls into view. Runs once per section. */
export function reveal(node: HTMLElement) {
  if (still()) return {};
  node.style.opacity = "0";
  const stop = inView(node, () => {
    animate(node, { opacity: [0, 1], y: [12, 0] }, { duration: 0.32, ease: [0.22, 1, 0.36, 1] }).then(() => { node.style.opacity = ""; node.style.transform = ""; });
  }, { amount: 0.12 });
  return { destroy: () => stop?.() };
}

/** Press feedback for buttons: a quick squeeze while the pointer is down, a spring back on release. */
export function pressFeedback() {
  if (still()) return () => {};
  let el: HTMLElement | null = null;
  const target = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.<HTMLElement>(".btn, .nav-btn, .tile, .sw") ?? null;
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    el = target(e.target);
    if (el) animate(el, { scale: 0.97 }, { duration: 0.08 });
  };
  const up = () => {
    if (!el) return;
    animate(el, { scale: 1 }, { type: "spring", stiffness: 520, damping: 26 });
    el = null;
  };
  addEventListener("pointerdown", down, true);
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", up, true);
  return () => {
    removeEventListener("pointerdown", down, true);
    removeEventListener("pointerup", up, true);
    removeEventListener("pointercancel", up, true);
  };
}

/** Moves a switch thumb with a spring instead of a CSS transition. */
export function thumbTo(node: HTMLElement, on: boolean) {
  if (still()) { node.style.transform = `translateX(${on ? 12 : 0}px)`; return; }
  animate(node, { x: on ? 12 : 0 }, { type: "spring", stiffness: 560, damping: 34 });
}

export type Fill = { bottom: number; height: number; from?: { bottom: number; height: number } };

/** A gauge or bar fill (bottom and height, in %) springs to its new place. `from` is where it grows from on mount; without it, it starts in place. */
export function fillTo(node: HTMLElement, p: Fill) {
  let at = p.from ?? p, run: { stop: () => void } | null = null;
  const set = () => { node.style.bottom = `${at.bottom}%`; node.style.height = `${at.height}%`; };
  const go = (to: Fill) => {
    // live updates come often with the same gain: only a new target starts a spring (Motion carries the speed over)
    if (Math.abs(at.bottom - to.bottom) < 0.01 && Math.abs(at.height - to.height) < 0.01) return;
    at = to;
    if (still()) { run?.stop(); run = null; set(); }
    else run = animate(node, { bottom: `${to.bottom}%`, height: `${to.height}%` }, { type: "spring", stiffness: 260, damping: 34 }); // damped enough not to overshoot
  };
  set();
  go(p);
  return { update: go, destroy: () => run?.stop() };
}
