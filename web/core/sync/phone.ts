// What the phone's page answers for its server: the manifest, fingerprints and playlist changes.
import { applyLists, localManifest, prints } from "./library";
import { safePath } from "./paths";
import { LIKES, type ListOp } from "./plan";

export function phoneApp(folderId: number, device: string, writable: () => boolean) {
  let handles: Awaited<ReturnType<typeof localManifest>>["handles"] = new Map();
  return async (name: string, body: string): Promise<string> => {
    const q = JSON.parse(body || "{}");
    if (name === "manifest") {
      const m = await localManifest(folderId, device, writable());
      handles = m.handles;
      return JSON.stringify(m.manifest);
    }
    if (name === "prints") return JSON.stringify({ prints: await prints(handles, Array.isArray(q.paths) ? q.paths : []) });
    if (name === "apply") {
      await applyLists(folderId, cleanOps(q.ops), q.rescan === true);
      return "{}";
    }
    throw new Error("unknown request");
  };
}

/** Changes asked by the other side: only the three kinds there are, over paths that stay inside the folder. */
export function cleanOps(raw: unknown): ListOp[] {
  const strings = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
  return (Array.isArray(raw) ? raw : []).flatMap((o): ListOp[] => {
    if (!o || typeof o.name !== "string" || !o.name.trim()) return [];
    const name = o.name.slice(0, 200), songs = strings(o.songs).filter(safePath);
    if (o.op === "create" || o.op === "add") return [{ op: o.op, name, songs }];
    return o.op === "set" && name !== LIKES ? [{ op: "set", name, songs, over: strings(o.over) }] : [];
  });
}
