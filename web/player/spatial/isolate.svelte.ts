// Hearing only some speakers or objects of an Atmos song: what the Isolation tab, the room and the player bar share. It lasts until the
// whole song is asked for again or another song plays.
import { player } from "../../core";
import type { Solo } from "../../../shared/openjoc";
import { MIX } from "../../../shared/spatial/kinds";
import { LFE } from "../../../shared/spatial/levels";
import { KIND_SIGNS } from "./colors";
import { kindMask } from "./kindMask";
import { NAMES } from "./layout";
import { monitor } from "./monitor.svelte";

export type Kind = "objects" | "speakers";
export const LONG = ["Front left", "Front right", "Center", "Subwoofer", "Back left", "Back right", "Side left", "Side right", "Top front left", "Top front right", "Top back left", "Top back right"] as const;
export const nameOf = (kind: Kind, i: number): string => (kind === "speakers" ? LONG[i]! : `Object ${i}`);
/** With the kind of sound it carries (KINDS in kinds.ts). */
export const objectName = (i: number, kind: number): string => nameOf("objects", i) + (KIND_SIGNS[kind] ? `, ${KIND_SIGNS[kind].name.toLowerCase()}` : "");

/** `several`: a click adds to what is heard instead of taking its place. */
/** `only`: the sounds that stand on a speaker, or the others. `group`: the one kind of sound (KINDS in kinds.ts) whose objects are heard. */
export const isolation = $state({ several: false, only: null as Kind | null, group: null as number | null });
/** The song is loaded, so its parts can be asked for. */
export const canIsolate = (): boolean => !!player.current?.spatial && player.spatialPlay?.id === player.current.id;
/** The headphone renders leave the LFE channel out, so it cannot be heard alone on them. */
export const silent = (kind: Kind, i: number): boolean => kind === "speakers" && i === LFE && player.spatialPlay?.render !== "stereo";
export function hears(kind: Kind, i: number): boolean {
  const s = player.solo;
  if (s && isolation.only === "speakers") return kind === "speakers" && !silent(kind, i);
  return !!s && (s[kind] & (1 << i)) !== 0;
}
/** The objects to choose from: those that made a sound so far, and any that was picked. */
export const listed = (): number => (monitor.known & monitor.heard) | (isolation.only ? 0 : player.solo?.objects ?? 0);
/** All of these that can be heard. */
function audible(kind: Kind, mask: number): number {
  for (let i = 0; i < 16; i++) if (silent(kind, i)) mask &= ~(1 << i);
  return mask;
}
const ONE = { objects: 0, speakers: 0 };
/** What the next choice is added to. "Only speakers" is a set of objects underneath; to take one speaker out of it, it becomes the speakers. */
const base = (kind: Kind): Solo => (isolation.only === "speakers" && kind === "speakers" && player.solo ? { objects: 0, speakers: audible("speakers", 0xfff) } : player.solo ?? ONE);

/** Only this one, or everything again when it was the only one. With `add` it joins or leaves the others, of both kinds. */
export function hearPart(kind: Kind, i: number, add = false): void {
  if (!silent(kind, i)) choose(kind, 1 << i, add);
}
/** A whole group, or everything again when it is what plays. */
export const hearGroup = (kind: Kind, mask: number, add = false): void => choose(kind, audible(kind, mask), add);
function choose(kind: Kind, mask: number, add: boolean): void {
  const now = base(kind), alone = { ...ONE, [kind]: mask };
  isolation.only = isolation.group = null;
  if (add || isolation.several) player.isolate({ ...now, [kind]: (now[kind] & mask) === mask ? now[kind] & ~mask : now[kind] | mask });
  else player.isolate(player.solo && player.solo.objects === alone.objects && player.solo.speakers === alone.speakers ? null : alone);
}
export const hearAll = (): void => { isolation.only = isolation.group = null; player.isolate(null); };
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
  isolation.group = null;
  player.isolate({ objects: onlyMask(kind), speakers: 0 });
}
/** `only` is what plays: not after the next song started. */
export const hearsOnly = (kind: Kind): boolean => isolation.only === kind && !!player.solo;

/** The objects of a kind are all heard; `mask`: those that carry it now. */
export const hearsKind = (k: number, mask: number): boolean => {
  const s = player.solo;
  return !!s && (isolation.group === k || (!isolation.only && !!mask && (s.objects & mask) === mask));
};
/** The objects of one kind, as a group. When what is heard afterwards is one kind, it is followed (followKind). */
export function hearKind(k: number, kinds: ArrayLike<number>, heardObjects: number, add = false): void {
  if (player.solo && isolation.group === k) return hearAll();
  hearGroup("objects", kindMask(kinds, k) & heardObjects, add);
  const s = player.solo;
  if (!s || s.speakers) return;
  for (let j = 0; j < MIX; j++) if (s.objects === (kindMask(kinds, j) & heardObjects)) isolation.group = j;
}
/** An object that changed kind joins or leaves. When none is left, the last ones play on rather than nothing or everything. */
export function followKind(kinds: ArrayLike<number>): void {
  const k = isolation.group, s = player.solo;
  if (k === null || !s) return;
  const objects = kindMask(kinds, k, s.objects);
  if (objects && objects !== s.objects) player.isolate({ objects, speakers: 0 });
}

/** What is heard, in a few words; null for the whole song. */
export function heard(): string | null {
  const s = player.solo;
  if (!s) return null;
  if (isolation.group !== null) return `Only ${KIND_SIGNS[isolation.group]!.name.toLowerCase()}`;
  if (isolation.only) return isolation.only === "speakers" ? "Only speakers" : "Only objects";
  const list = (mask: number) => Array.from({ length: 16 }, (_, i) => i).filter((i) => mask & (1 << i));
  const on = list(s.speakers), obj = list(s.objects);
  if (on.length + obj.length === 1) return on.length ? nameOf("speakers", on[0]!) : nameOf("objects", obj[0]!);
  const names = on.length > 4 ? `${on.length} speakers` : on.map((i) => NAMES[i]).join(", ");
  const things = obj.length > 4 ? `${obj.length} objects` : obj.length ? `${obj.length > 1 ? "Objects" : "Object"} ${obj.join(", ")}` : "";
  return [names, things].filter(Boolean).join(" + ");
}
