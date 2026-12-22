// Tooltip on hover: <button use:tip={"Queue"}>. Drawn once by Overlays.svelte.
export const tipState = $state<{ text: string; x: number; y: number } | { text: null }>({ text: null });
let timer: ReturnType<typeof setTimeout> | undefined;
const hide = () => { clearTimeout(timer); Object.assign(tipState, { text: null }); };

export function tip(node: HTMLElement, text: string) {
  let t = text;
  if (!node.getAttribute("aria-label") && !node.textContent?.trim()) node.setAttribute("aria-label", t);
  const enter = () => {
    clearTimeout(timer);
    if (!t) return;
    timer = setTimeout(() => {
      const r = node.getBoundingClientRect();
      Object.assign(tipState, { text: t, x: r.left + r.width / 2, y: r.bottom > innerHeight - 60 ? r.top - 36 : r.bottom + 4 });
    }, 500);
  };
  node.addEventListener("pointerenter", enter);
  node.addEventListener("pointerleave", hide);
  node.addEventListener("pointerdown", hide);
  return {
    update(v: string) { if (node.getAttribute("aria-label") === t) node.setAttribute("aria-label", v); t = v; },
    destroy() { hide(); },
  };
}
