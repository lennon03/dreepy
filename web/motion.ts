// Motion (motion.dev) for the UI: the few places that move, in one file. Every helper does nothing when the
// system asks for reduced motion, so the final state is simply shown.
import { animate, inView } from "motion";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const reduced = still;

// How many times faster everything moves (the app's "Fast animations"); the website leaves it at 1. Reduced motion still wins.
let pace = 1;
const quicken = (e: Event) => {
  // CSS transitions and keyframes, from the one place; what loops (a spinner) keeps its pace
  for (const a of (e.target as Element).getAnimations?.() ?? []) if (a.effect?.getTiming().iterations !== Infinity) a.playbackRate = pace;
};
export function setPace(times: number) {
  pace = times;
  for (const type of ["transitionrun", "animationstart"]) {
    if (times === 1) removeEventListener(type, quicken, true);
    else addEventListener(type, quicken, true);
  }
}
/** motion's animate at the pace in force. */
const tween = ((...args: Parameters<typeof animate>) => {
  const a = animate(...args);
  if (pace !== 1) a.speed = pace;
  return a;
}) as typeof animate;

/** Fade and rise (or slide from `x`) when the element mounts. Used for pages, toasts and sections. */
export function enter(node: HTMLElement, o: { y?: number; x?: number; duration?: number; delay?: number } = {}) {
  if (!still()) tween(node, { opacity: [0, 1], y: [o.y ?? 8, 0], x: [o.x ?? 0, 0] }, { duration: o.duration ?? 0.24, delay: o.delay ?? 0, ease: [0.22, 1, 0.36, 1] });
  return {};
}

/** A context menu or popover opens: a small scale and fade from the corner it was opened at. */
export function pop(node: HTMLElement) {
  if (!still()) tween(node, { opacity: [0, 1], scale: [0.96, 1] }, { duration: 0.16, ease: [0.22, 1, 0.36, 1] });
  return {};
}

/** A settings section fades up the first time it scrolls into view. Runs once per section. */
export function reveal(node: HTMLElement) {
  if (still()) return {};
  node.style.opacity = "0";
  const stop = inView(node, () => {
    tween(node, { opacity: [0, 1], y: [12, 0] }, { duration: 0.32, ease: [0.22, 1, 0.36, 1] }).then(() => { node.style.opacity = ""; node.style.transform = ""; });
  }, { amount: 0.12 });
  return { destroy: () => stop?.() };
}

/** Press feedback for buttons: a quick squeeze while the pointer is down, a spring back on release. */
export function pressFeedback() {
  if (still()) return () => {};
  let el: HTMLElement | null = null;
  // .press: the phone's rows and buttons. A row is wide, so it gives way less, and only after a moment: a scroll starts on one too.
  const target = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.<HTMLElement>(".btn, .nav-btn, .tile, .sw, .press") ?? null;
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    el = target(e.target);
    if (!el) return;
    const phone = el.classList.contains("press");
    tween(el, { scale: !phone ? 0.97 : el.offsetWidth > 200 ? 0.985 : 0.94 }, { duration: 0.08, delay: phone && e.pointerType === "touch" ? 0.05 : 0 });
  };
  const up = () => {
    if (!el) return;
    tween(el, { scale: 1 }, { type: "spring", stiffness: 520, damping: 26 });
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
  tween(node, { x: on ? 12 : 0 }, { type: "spring", stiffness: 560, damping: 34 });
}

// ---------- the phone (web/android/shell): sheets that follow the finger, pages, bottom sheets ----------
// Transform and opacity only. Nothing in a move handler reads the layout: what is needed is measured when the finger goes down.

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** A sheet's openness, 0 to 1: set by the finger, or sprung to an end. `apply` draws it. */
export function sheet(apply: (p: number) => void) {
  let p = 0, run: { stop: () => void } | null = null;
  const set = (v: number) => { p = clamp(v); apply(p); };
  const stop = () => { run?.stop(); run = null; };
  return {
    get p() { return p; },
    /** Draw again (the sizes changed). */
    refresh: () => apply(p),
    drag(v: number) { stop(); set(v); },
    /** `velocity`: in openness per second, the finger's when it let go. No overshoot, which would show what is behind. */
    to(open: boolean, velocity = 0) {
      stop();
      const end = open ? 1 : 0;
      if (still() || p === end) { set(end); return; }
      run = tween(p, end, { type: "spring", stiffness: 700, damping: 54, velocity: velocity / pace, restDelta: 0.001, restSpeed: 0.01, onUpdate: set, onComplete: () => set(end) });
    },
  };
}

export interface Swipe {
  /** The finger moved up or down far enough; false: not for us. */
  start: (down: boolean) => boolean;
  /** Pixels from where it took over, down is positive. */
  move: (dy: number) => void;
  /** `vy`: pixels per second. */
  end: (dy: number, vy: number) => void;
}

/** A vertical swipe on the element (which needs touch-action: none or pan-x). Sliders and `.noswipe` keep their own touches. */
export function swipeY(node: HTMLElement, h: Swipe) {
  let o = h, id: number | null = null, on = false, x0 = 0, y0 = 0, dy = 0;
  let seen: { y: number; t: number }[] = [];
  const swallow = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    // what keeps its own touches, inside this element (an outer mark is for the swipes further out)
    const own = (e.target as HTMLElement).closest("[role=slider], input, .noswipe");
    if (own && own !== node && node.contains(own)) return;
    id = e.pointerId; on = false; x0 = e.clientX; y0 = e.clientY; dy = 0; seen = [];
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== id) return;
    if (!on) {
      const x = e.clientX - x0, y = e.clientY - y0;
      if (Math.abs(x) > 10 && Math.abs(x) > Math.abs(y)) { id = null; return; }
      if (Math.abs(y) < 8) return;
      if (!o.start(y > 0)) { id = null; return; }
      on = true;
      y0 = e.clientY;
      node.setPointerCapture(e.pointerId);
    }
    dy = e.clientY - y0;
    seen.push({ y: e.clientY, t: e.timeStamp });
    if (seen.length > 5) seen.shift();
    o.move(dy);
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== id) return;
    id = null;
    if (!on) return;
    const a = seen[0], b = seen.at(-1);
    const vy = a && b && b.t > a.t && e.timeStamp - b.t < 80 ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0;
    o.end(dy, e.type === "pointercancel" ? 0 : vy);
    // the finger's release is not a tap on what it started on
    node.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => node.removeEventListener("click", swallow, true), 50);
  }
  // Once the swipe is ours the browser gets no gesture from it: a flick left it "flinging", and the next tap only stopped that.
  const ours = (e: Event) => { if (on && e.cancelable) e.preventDefault(); };
  node.addEventListener("touchmove", ours, { passive: false });
  node.addEventListener("pointerdown", down);
  node.addEventListener("pointermove", move);
  node.addEventListener("pointerup", up);
  node.addEventListener("pointercancel", up);
  return {
    update(v: Swipe) { o = v; },
    destroy() {
      node.removeEventListener("touchmove", ours);
      node.removeEventListener("pointerdown", down);
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", up);
    },
  };
}

/** A critically damped spring as an easing, for Svelte's transitions. */
const spring = (t: number) => (1 - Math.exp(-8 * t) * (1 + 8 * t)) / (1 - Math.exp(-8) * 9);

type Transition = { duration: number; easing?: (t: number) => number; css?: (t: number, u: number) => string };
const transition = (duration: number, css: (t: number, u: number) => string): Transition => (still() ? { duration: 0 } : { duration: duration / pace, easing: spring, css });

/** A page comes: over the old one from the right (`dir` 1), or back from under it (-1). */
// `through`: the pages have no background of their own, so the one underneath fades out altogether.
const under = (t: number, through?: boolean) => (through ? t * t * t : 0.4 + 0.6 * t);
export const pageIn = (_: Element, o: { dir: number; through?: boolean }) =>
  transition(240, (t, u) => (o.dir > 0 ? `transform: translateX(${u * 100}%); z-index: 2` : `transform: translateX(${-u * 25}%); opacity: ${under(t, o.through)}; z-index: 1`));
/** And the one it replaces goes the opposite way. */
export const pageOut = (_: Element, o: { dir: number; through?: boolean }) =>
  transition(240, (t, u) => (o.dir > 0 ? `transform: translateX(${-u * 25}%); opacity: ${under(t, o.through)}; z-index: 1` : `transform: translateX(${u * 100}%); z-index: 2`));
/** A bottom sheet rises and falls; --drag is where the finger left it. */
export const rise = (_: Element) => transition(230, (_t, u) => `transform: translateY(calc(${u * 100}% + var(--drag, 0px)))`);
export const fade = (_: Element) => transition(150, (t) => `opacity: ${t}`);
/** A full screen over the page (search): it fades in and settles from a little below. */
export const enterOver = (_: Element) => transition(170, (t, u) => `opacity: ${t}; transform: translateY(${u * 24}px)`);

/** What a page covers steps a quarter aside, and comes back when the page leaves. */
export function recede(node: HTMLElement, away: boolean) {
  let at = false;
  const go = (to: boolean) => {
    node.inert = to;
    if (to === at) return;
    at = to;
    if (still()) { node.style.transform = ""; return; }
    tween(node, { x: to ? "-25%" : "0%" }, { type: "spring", stiffness: 700, damping: 52 });
  };
  go(away);
  return { update: go };
}

/** A list row makes room for the one being dragged; back at once when the drag ends, as the list has its new order then. */
export function shift(node: HTMLElement, p: { y: number; dragging: boolean }) {
  let at = 0, run: { stop: () => void } | null = null;
  const go = ({ y, dragging }: { y: number; dragging: boolean }) => {
    if (y === at && dragging) return;
    run?.stop(); run = null;
    at = y;
    if (!dragging || still()) node.style.transform = y ? `translateY(${y}px)` : "";
    else run = tween(node, { y }, { type: "spring", stiffness: 600, damping: 45 });
  };
  go(p);
  return { update: go };
}

/** `node` comes from where `from` was (the player's cover shrinking into its header, and growing back). Origin: top left. */
export function flip(node: HTMLElement, from: DOMRect) {
  const to = node.getBoundingClientRect();
  if (still() || !to.width) return;
  tween(node, { x: [from.left - to.left, 0], y: [from.top - to.top, 0], scale: [from.width / to.width, 1] }, { type: "spring", stiffness: 500, damping: 45 });
}
