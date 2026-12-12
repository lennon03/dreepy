// UI-only state: current page, history, menus and dialogs.
import type { Track } from "../../shared/types";

export type View =
  | { kind: "albums" } | { kind: "artists" } | { kind: "tracks" } | { kind: "playlists" }
  | { kind: "eq" } | { kind: "settings" } | { kind: "search" }
  | { kind: "album"; key: string } | { kind: "artist"; name: string } | { kind: "playlist"; id: number };

export interface MenuState { x: number; y: number; tracks: Track[]; playlistId?: number; index?: number }
export interface DialogState {
  kind: "confirm" | "prompt";
  title: string; message?: string; value?: string; confirmLabel: string; danger?: boolean;
  onok: (value: string) => void;
}

class Nav {
  view = $state<View>({ kind: "albums" });
  stack = $state<View[]>([]);
  queueOpen = $state(true);
  searchQuery = $state("");
  searchFocus = $state(0);
  menu = $state<MenuState | null>(null);
  dialog = $state<DialogState | null>(null);

  go(v: View) {
    this.menu = null;
    if (JSON.stringify(v) === JSON.stringify(this.view)) return;
    this.stack.push(this.view);
    if (this.stack.length > 50) this.stack.shift();
    this.view = v;
  }
  back() {
    const v = this.stack.pop();
    if (v) this.view = v;
  }
  search() {
    this.go({ kind: "search" });
    this.searchFocus++;
  }
}
export const nav = new Nav();

export function openMenu(e: MouseEvent, tracks: Track[], extra: { playlistId?: number; index?: number } = {}) {
  e.preventDefault();
  e.stopPropagation();
  nav.menu = { x: e.clientX, y: e.clientY, tracks, ...extra };
}

export function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}
