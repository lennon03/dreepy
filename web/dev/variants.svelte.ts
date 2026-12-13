// Dev A/B switch: each finding with options registers them here (see registry.ts and docs/ui-v2/AB.md).
// variant(id) returns the chosen option id of a finding; the choice is kept in localStorage. Delete once every choice is made.
export interface VariantOption { id: string; label: string; note?: string }
export interface VariantDef { id: string; title: string; options: VariantOption[]; def: string }

const KEY = "sev-variants";
function load(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>; } catch { return {}; }
}

class Variants {
  /** Every registered finding, in registry order. */
  list = $state<VariantDef[]>([]);
  /** Picks by finding id; ids that are not registered (yet) are kept, not dropped. */
  picks = $state<Record<string, string>>(load());
  open = $state(false);

  constructor() {
    $effect.root(() => {
      $effect(() => { const j = JSON.stringify(this.picks); try { localStorage.setItem(KEY, j); } catch {} });
    });
  }
  get(id: string): string {
    const d = this.list.find((v) => v.id === id);
    if (!d) return this.picks[id] ?? "A";
    const p = this.picks[id];
    return p && d.options.some((o) => o.id === p) ? p : d.def;
  }
  set(id: string, option: string) { this.picks[id] = option; }
  reset() { this.picks = {}; }
  /** "E10=B, G2=A", for pasting the decisions back. */
  summary(): string { return this.list.map((v) => `${v.id}=${this.get(v.id)}`).join(", "); }
}
export const variants = new Variants();

/** Registers a finding's options. The first option is the recommended one unless def is given. */
export function defineVariant(id: string, title: string, options: VariantOption[], def?: string) {
  const v: VariantDef = { id, title, options, def: def ?? options[0]?.id ?? "A" };
  const i = variants.list.findIndex((x) => x.id === id);
  if (i >= 0) variants.list[i] = v; else variants.list.push(v);
}

/** The chosen option id for a finding; reactive, so read it in markup, $derived or $effect. */
export function variant(id: string): string { return variants.get(id); }
