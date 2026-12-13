// The "X removed. Undo" toast (G1 option A): one at a time, for about 6 s; a new one replaces it.
// The timer stops while the pointer is over the toast or focus is in it, so there is time to reach Undo.
export interface Undoable {
  /** "Band 3 removed." */
  text: string;
  /** Puts the item back where it was. */
  undo: () => void;
  /** False once the undo no longer fits (another profile, the list replaced): the toast then goes. */
  valid?: () => boolean;
}

const SHOW_MS = 6000;

class UndoToast {
  cur = $state<Undoable | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private held = false;

  show(u: Undoable) {
    this.cur = u;
    this.arm();
  }
  undo() {
    const u = this.cur;
    this.close();
    if (u && (u.valid?.() ?? true)) u.undo();
  }
  close() {
    clearTimeout(this.timer);
    this.cur = null;
    this.held = false;
  }
  /** Pointer over it or focus in it: the timer waits; it starts again from the full time when both have left. */
  hold(on: boolean) {
    this.held = on;
    if (on) clearTimeout(this.timer); else this.arm();
  }
  private arm() {
    clearTimeout(this.timer);
    if (!this.held) this.timer = setTimeout(() => this.close(), SHOW_MS);
  }
}
export const undoToast = new UndoToast();
