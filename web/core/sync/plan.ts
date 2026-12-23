// What a sync does, worked out from what each side holds. Pure: no files, no network.
// Nothing is replaced or removed unless a conflict was answered so; a second run with no changes finds nothing to do,
// also after "keep both", because a version counts as there when any file of its family holds it.
import { copyListName, copyName, family, key, kindOf, nameFamily, safePath } from "./paths";

export type Side = "web" | "phone";
export const other = (s: Side): Side => (s === "web" ? "phone" : "web");

export interface SyncFile { path: string; size: number; mtime: number; print?: string; sec?: number }
export interface SyncList { name: string; songs: string[] } // song paths inside the folder
/** What one side holds in the folder that is synced. */
export interface Manifest { device: string; folder: string; writable: boolean; files: SyncFile[]; playlists: SyncList[]; likes: string[] }

/** What was settled in earlier syncs of this pair, so it is not asked or read again. */
export interface Memory { same: Record<string, string>; left: Record<string, string> }
export const noMemory = (): Memory => ({ same: {}, left: {} });

export type FileChoice = "both" | "phone" | "web" | "skip";
export type ListChoice = "combine" | "phone" | "web" | "both";
export interface FileConflict { kind: "file"; id: string; web: SyncFile; phone: SyncFile; webThere: boolean; phoneThere: boolean }
export interface ListConflict { kind: "list"; id: string; name: string; web: string[]; phone: string[] }
export type Conflict = FileConflict | ListConflict;

export interface Transfer { from: Side; path: string; to: string; size: number; replace: boolean }
/** A change to one side's playlists. `add` only appends; `set` replaces the songs of the families in `over`, keeping the rest. */
export type ListOp =
  | { op: "create"; name: string; songs: string[] }
  | { op: "add"; name: string; songs: string[] }
  | { op: "set"; name: string; songs: string[]; over: string[] };
export interface Plan {
  web: Manifest; phone: Manifest;
  /** New files, by the side that gets them. */
  copy: Transfer[];
  conflicts: Conflict[];
  /** Differences left as they are because the user chose so before. */
  left: number;
  /** Paths the phone sent that are not safe to use. */
  rejected: string[];
}

export const LIKES = "Liked Songs";

/** A manifest as received: only what is safe to use. */
export function cleanManifest(raw: unknown): { manifest: Manifest; rejected: string[] } {
  const m = (raw ?? {}) as Partial<Manifest>;
  const rejected: string[] = [];
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);
  const good = (p: unknown): p is string => {
    if (safePath(p) && kindOf(p)) return true;
    if (typeof p === "string") rejected.push(p);
    return false;
  };
  const seen = new Set<string>();
  const files = (Array.isArray(m.files) ? m.files : []).filter((f) => f && good(f.path) && num(f.size) > 0 && !seen.has(key(f.path)) && !!seen.add(key(f.path)))
    .map((f) => ({ path: f.path, size: num(f.size), mtime: num(f.mtime), ...(typeof f.print === "string" ? { print: f.print } : {}), ...(typeof f.sec === "number" ? { sec: f.sec } : {}) }));
  const songs = (x: unknown) => (Array.isArray(x) ? x.filter((p): p is string => safePath(p)) : []);
  return {
    manifest: {
      device: String(m.device ?? ""), folder: String(m.folder ?? ""), writable: m.writable === true, files,
      playlists: (Array.isArray(m.playlists) ? m.playlists : []).filter((p) => p && typeof p.name === "string" && p.name.trim()).map((p) => ({ name: p.name.slice(0, 200), songs: songs(p.songs) })),
      likes: songs(m.likes),
    },
    rejected,
  };
}

// ---------- which files have to be read to be compared ----------
const stamp = (w: SyncFile, p: SyncFile) => `${w.size}:${w.mtime}|${p.size}:${p.mtime}`;
type Families = Map<string, { web: SyncFile[]; phone: SyncFile[] }>;
function families(web: Manifest, phone: Manifest): Families {
  const out: Families = new Map();
  for (const side of ["web", "phone"] as const) {
    for (const f of (side === "web" ? web : phone).files) {
      if (!f.size) continue; // an empty file is what an interrupted copy leaves in a browser: not a song
      const k = family(f.path);
      let g = out.get(k);
      if (!g) out.set(k, (g = { web: [], phone: [] }));
      g[side].push(f);
    }
  }
  return out;
}
/** One file on each side, at the same place, found equal before and untouched since. */
const knownSame = (g: { web: SyncFile[]; phone: SyncFile[] }, memory: Memory) =>
  g.web.length === 1 && g.phone.length === 1 && key(g.web[0]!.path) === key(g.phone[0]!.path) && memory.same[key(g.web[0]!.path)] === stamp(g.web[0]!, g.phone[0]!);

/** Files of equal size on both sides: only their content can tell whether they are the same. */
export function needPrints(web: Manifest, phone: Manifest, memory: Memory): { web: string[]; phone: string[] } {
  const out = { web: new Set<string>(), phone: new Set<string>() };
  for (const g of families(web, phone).values()) {
    if (knownSame(g, memory)) continue;
    for (const w of g.web) for (const p of g.phone) if (w.size === p.size) { out.web.add(w.path); out.phone.add(p.path); }
  }
  return { web: [...out.web], phone: [...out.phone] };
}

const same = (a: SyncFile, b: SyncFile) => a.size === b.size && a.print !== undefined && a.print === b.print;

/** Records what was found equal, so the next sync need not read it. */
export function rememberSame(web: Manifest, phone: Manifest, memory: Memory): void {
  for (const g of families(web, phone).values()) {
    const w = g.web[0], p = g.phone[0];
    if (g.web.length === 1 && g.phone.length === 1 && w && p && key(w.path) === key(p.path) && same(w, p)) memory.same[key(w.path)] = stamp(w, p);
  }
}

// ---------- the plan ----------
export function plan(web: Manifest, phone: Manifest, memory: Memory, rejected: string[] = []): Plan {
  const copy: Transfer[] = [], conflicts: Conflict[] = [];
  let left = 0;
  const give = (from: Side, f: SyncFile) => { if (from === "web" && !phone.writable) return; copy.push({ from, path: f.path, to: f.path, size: f.size, replace: false }); };

  for (const [fam, g] of families(web, phone)) {
    if (knownSame(g, memory)) continue;
    const w = new Map(g.web.map((f) => [key(f.path), f])), p = new Map(g.phone.map((f) => [key(f.path), f]));
    for (const k of new Set([...w.keys(), ...p.keys()])) {
      const a = w.get(k), b = p.get(k);
      if (a && b) {
        if (same(a, b)) continue;
        const webThere = g.phone.some((x) => same(a, x)), phoneThere = g.web.some((x) => same(b, x));
        if (webThere && phoneThere) continue; // both kept before
        if (memory.left[k] === stamp(a, b)) left++;
        else conflicts.push({ kind: "file", id: k, web: a, phone: b, webThere, phoneThere });
      } else if (a) { if (!g.phone.some((x) => same(a, x))) give("web", a); }
      else if (b && !g.web.some((x) => same(b, x))) give("phone", b);
    }
  }

  const lists = listPairs(web, phone);
  for (const l of lists.pairs) {
    if (!l.web || !l.phone || equal(l.web, l.phone) || (lists.has("phone", l.name, l.web) && lists.has("web", l.name, l.phone))) continue;
    if (memory.left["list:" + nameFamily(l.name) + ":" + key(l.name)] === JSON.stringify([l.web, l.phone])) left++;
    else conflicts.push({ kind: "list", id: "list:" + nameFamily(l.name) + ":" + key(l.name), name: l.name, web: l.web, phone: l.phone });
  }
  return { web, phone, copy, conflicts, left, rejected };
}

const equal = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The playlists of both sides by name, their songs as families, only those both sides hold or will hold. */
function listPairs(web: Manifest, phone: Manifest) {
  const songs = (m: Manifest) => new Set(m.files.filter((f) => f.size && kindOf(f.path) === "song").map((f) => family(f.path)));
  const a = songs(web), b = songs(phone);
  // a song only the computer has cannot go to a phone that may not be written
  const shared = new Set([...b, ...(phone.writable ? a : [...a].filter((x) => b.has(x)))]);
  const pairs = new Map<string, { name: string; web?: string[]; phone?: string[]; raw: Partial<Record<Side, number>> }>();
  for (const side of ["web", "phone"] as const) {
    for (const l of (side === "web" ? web : phone).playlists) {
      if (l.name === LIKES) continue;
      const k = key(l.name.trim());
      let p = pairs.get(k);
      if (!p) pairs.set(k, (p = { name: l.name.trim(), raw: {} }));
      if (p[side]) continue; // two of one name on a side: the first one is synced
      p[side] = l.songs.map(family).filter((f) => shared.has(f));
      p.raw[side] = l.songs.length;
    }
  }
  const all = [...pairs.values()];
  const has = (side: Side, name: string, list: string[]) => all.some((p) => nameFamily(p.name) === nameFamily(name) && !!p[side] && equal(p[side]!, list));
  return { pairs: all, shared, has };
}

// ---------- the plan with the answers ----------
export const defaultChoice = (c: Conflict) => (c.kind === "file" ? "both" : "combine");

export interface Actions {
  transfers: Transfer[];
  lists: Record<Side, ListOp[]>;
  /** To add to memory.left when the sync has gone through. */
  left: Record<string, string>;
}

/** What each of `a` has that `b` does not, counting a song listed twice twice. */
function missing(a: string[], b: string[]): string[] {
  const have = new Map<string, number>();
  for (const x of b) have.set(x, (have.get(x) ?? 0) + 1);
  return a.filter((x) => { const n = have.get(x) ?? 0; have.set(x, n - 1); return n <= 0; });
}

export function resolve(p: Plan, choices: Record<string, FileChoice | ListChoice> = {}): Actions {
  const transfers = [...p.copy];
  const lists: Record<Side, ListOp[]> = { web: [], phone: [] };
  const left: Record<string, string> = {};
  const manifest = { web: p.web, phone: p.phone };
  const taken = { web: new Set(p.web.files.map((f) => key(f.path))), phone: new Set(p.phone.files.map((f) => key(f.path))) };
  const send = (from: Side, f: SyncFile, to: string, replace: boolean) => {
    if (from === "web" && !p.phone.writable) return;
    transfers.push({ from, path: f.path, to, size: f.size, replace });
    taken[other(from)].add(key(to));
  };

  for (const c of p.conflicts) {
    if (c.kind !== "file") continue;
    const choice = (choices[c.id] ?? defaultChoice(c)) as FileChoice;
    if (choice === "skip") left[c.id] = stamp(c.web, c.phone);
    else if (choice === "phone") send("phone", c.phone, c.web.path, true);
    else if (choice === "web") send("web", c.web, c.phone.path, true);
    else {
      if (!c.phoneThere) send("phone", c.phone, copyName(c.phone.path, "phone", (k) => taken.web.has(k)), false);
      if (!c.webThere) send("web", c.web, copyName(c.web.path, "web", (k) => taken.phone.has(k)), false);
    }
  }

  // where each side will have a song: the file of the same name, else any of its family
  const after = (side: Side) => {
    const paths = [...manifest[side].files.filter((f) => f.size).map((f) => f.path), ...transfers.filter((t) => t.from !== side).map((t) => t.to)];
    const exact = new Map(paths.map((x) => [key(x), x])), fam = new Map<string, string>();
    for (const x of paths) if (!fam.has(family(x)) || key(x) === family(x)) fam.set(family(x), x);
    return { exact, fam };
  };
  const at = { web: after("web"), phone: after("phone") };
  /** The other side's songs (given as families) as paths on `side`. `source` is the list they come from. */
  const paths = (side: Side, fams: string[], source: string[]) => {
    const spare = [...source];
    return fams.flatMap((f) => {
      const i = spare.findIndex((x) => family(x) === f);
      const from = i < 0 ? undefined : spare.splice(i, 1)[0]!;
      const to = (from && at[side].exact.get(key(from))) ?? at[side].fam.get(f);
      return to ? [to] : [];
    });
  };
  const source = (side: Side, name: string) => manifest[side].playlists.find((l) => key(l.name.trim()) === key(name))?.songs ?? [];

  const { pairs, shared, has } = listPairs(p.web, p.phone);
  const names = { web: new Set(p.web.playlists.map((l) => key(l.name.trim()))), phone: new Set(p.phone.playlists.map((l) => key(l.name.trim()))) };
  for (const l of pairs) {
    for (const side of ["web", "phone"] as const) {
      const from = other(side);
      // a playlist only one side has, unless the other has its songs under a "keep both" name already
      if (!l[side] && l[from] && !has(side, l.name, l[from]!) && (l[from]!.length || !l.raw[from])) lists[side].push({ op: "create", name: l.name, songs: paths(side, l[from]!, source(from, l.name)) });
    }
  }
  for (const c of p.conflicts) {
    if (c.kind !== "list") continue;
    const choice = (choices[c.id] ?? defaultChoice(c)) as ListChoice;
    const list = { web: c.web, phone: c.phone };
    if (choice === "combine") {
      const end = { web: [...c.web, ...missing(c.phone, c.web)], phone: [...c.phone, ...missing(c.web, c.phone)] };
      for (const side of ["web", "phone"] as const) {
        const extra = missing(list[other(side)], list[side]);
        if (extra.length) lists[side].push({ op: "add", name: c.name, songs: paths(side, extra, source(other(side), c.name)) });
      }
      // each keeps its own order: not asked again while both stay like this
      if (!equal(end.web, end.phone)) left[c.id] = JSON.stringify([end.web, end.phone]);
    } else if (choice === "both") {
      for (const side of ["web", "phone"] as const) {
        const from = other(side);
        if (has(side, c.name, list[from])) continue;
        const name = copyListName(c.name, from, (k) => names[side].has(k));
        names[side].add(key(name));
        lists[side].push({ op: "create", name, songs: paths(side, list[from], source(from, c.name)) });
      }
    } else {
      const to = other(choice);
      lists[to].push({ op: "set", name: c.name, songs: paths(to, list[choice], source(choice, c.name)), over: [...shared] });
    }
  }

  // likes only ever gather
  for (const side of ["web", "phone"] as const) {
    const liked = new Set(manifest[side].likes.map(family));
    const songs = manifest[other(side)].likes.filter((x) => shared.has(family(x)) && !liked.has(family(x)) && !!liked.add(family(x)));
    if (songs.length) lists[side].push({ op: "add", name: LIKES, songs: paths(side, songs.map(family), songs) });
  }
  return { transfers, lists, left };
}

/** A playlist after an op. `ids` are its songs now, `pathOf` the path of one inside the synced folder, `idOf` the song at a path. */
export function applyOp(ids: number[], op: ListOp, pathOf: (id: number) => string | undefined, idOf: (path: string) => number | undefined): number[] {
  const want = op.songs.map(idOf).filter((x): x is number => x !== undefined);
  if (op.op === "create") return want;
  if (op.op === "add") { const have = new Set(ids); return [...ids, ...want.filter((x) => !have.has(x))]; }
  const over = new Set(op.over);
  const keep = ids.filter((id) => { const p = pathOf(id); return p === undefined || !over.has(family(p)); });
  return [...want, ...keep.filter((id) => !want.includes(id))];
}
