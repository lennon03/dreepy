// Hearing only some speakers or objects of an Atmos song: what the Isolation tab, the room and the player bar share. It lasts until the
// whole song is asked for again or another song plays.
import { player } from "../../core";
import { LFE } from "../../../shared/spatial/levels";
import { NAMES } from "./layout";
import { monitor } from "./monitor.svelte";

export type Kind = "objects" | "speakers";
export const LONG = ["Front left", "Front right", "Center", "Subwoofer (LFE)", "Back left", "Back right", "Side left", "Side right", "Top front left", "Top front right", "Top back left", "Top back right"] as const;
export const nameOf = (kind: Kind, i: number): string => (kind === "speakers" ? LONG[i]! : `Object ${i}`);

/** `several`: a click adds to what is heard instead of taking its place. */
/** `only`: the sounds that stand on a speaker, or the others. */
export const isolation = $state({ several: false, only: null as Kind | null });
/** The song is loaded, so its parts can be asked for. */
export const canIsolate = (): boolean => !!player.current?.spatial && player.spatialPlay?.id === player.current.id;
/** The headphone renders leave the LFE channel out, so it cannot be heard alone on them. */
export const silent = (kind: Kind, i: number): boolean => kind === "speakers" && i === LFE && player.spatialPlay?.render !== "stereo";
export function hears(kind: Kind, i: number): boolean {
  const s = player.solo;
  if (s && isolation.only === "speakers") return kind === "speakers" && !silent(kind, i);
  return s?.kind === kind && (s.mask & (1 << i)) !== 0;
}

/** Only this one, or everything again when it was the only one. With `add` it joins or leaves the others of its kind. */
export function hearPart(kind: Kind, i: number, add = false): void {
  if (silent(kind, i)) return;
  isolation.only = null;
  const bit = 1 << i, now = player.solo?.kind === kind ? player.solo.mask : 0;
  player.isolate({ kind, mask: add || isolation.several ? now ^ bit : now === bit ? 0 : bit });
}
/** A whole group, or everything again when it is what plays. */
export function hearGroup(kind: Kind, mask: number): void {
  isolation.only = null;
  for (let i = 0; i < 16; i++) if (silent(kind, i)) mask &= ~(1 << i);
  player.isolate(player.solo?.kind === kind && player.solo.mask === mask ? null : { kind, mask });
}
export const hearAll = (): void => { isolation.only = null; player.isolate(null); };
/** The song's channels come as objects that stand on a speaker: both kinds are sets of objects. */
export const onlyMask = (kind: Kind): number => (kind === "objects" ? monitor.loose : monitor.known & ~monitor.loose);
export function hearOnly(kind: Kind): void {
  if (!onlyMask(kind)) return;
  if (hearsOnly(kind)) return hearAll();
  playOnly(kind);
}
/** The same, without the way back: for a set that changed while it plays. */
export function playOnly(kind: Kind): void {
  isolation.only = kind;
  player.isolate({ kind: "objects", mask: onlyMask(kind) });
}
/** `only` is what plays: not after the next song started. */
export const hearsOnly = (kind: Kind): boolean => isolation.only === kind && !!player.solo;

/** What is heard, in a few words; null for the whole song. */
export function heard(): string | null {
  const s = player.solo;
  if (!s) return null;
  if (isolation.only) return isolation.only === "speakers" ? "Only speakers" : "Only objects";
  const on = Array.from({ length: 16 }, (_, i) => i).filter((i) => s.mask & (1 << i));
  if (on.length === 1) return nameOf(s.kind, on[0]!);
  if (on.length > 4) return `${on.length} ${s.kind}`;
  return s.kind === "speakers" ? on.map((i) => NAMES[i]).join(", ") : `Objects ${on.join(", ")}`;
}
