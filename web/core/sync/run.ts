// The computer drives a sync: compare, show, then move the files and change the playlists on both sides.
import { PHONE_PORT, SyncError, parseAddress, phoneClient, type PhoneClient } from "./client";
import { fileAt, writeFile } from "./files";
import { applyLists, localManifest, prints, syncFolders } from "./library";
import { cleanManifest, needPrints, noMemory, plan, rememberSame, type Actions, type Manifest, type Memory, type Plan } from "./plan";

export interface Session {
  client: PhoneClient;
  folderId: number;
  plan: Plan;
  memory: Memory;
  memoryKey: string;
  /** Files of this computer the phone cannot hold under their names. */
  bad: string[];
}

export async function compare(address: string, code: string, folderId: number, signal: AbortSignal, onStep: (text: string) => void): Promise<Session> {
  const at = parseAddress(address);
  if (!at) throw new SyncError("unreachable", `That is not an address of your network. It looks like 192.168.1.20, or 192.168.1.20:${PHONE_PORT}.`);
  const client = phoneClient(at, code.replace(/\s/g, ""), signal);
  onStep("Connecting to the phone…");
  const hello = await client.hello();
  if (hello.app !== "dreepy" || hello.v !== 1) throw new SyncError("server", "The phone's Dreepy does not fit this page. Update the app.");
  onStep("Reading the phone's library…");
  const { manifest: phone, rejected } = cleanManifest(await client.app("manifest"));
  phone.writable = hello.writable;
  onStep("Reading this computer's library…");
  const web = await localManifest(folderId, "web", true);
  const memoryKey = `dreepy.sync.memory.${phone.device}.${folderId}`;
  const memory = readMemory(memoryKey);
  const need = needPrints(web.manifest, phone, memory);
  if (need.web.length) {
    onStep(`Comparing ${need.web.length} files…`);
    const [mine, theirs] = await Promise.all([
      prints(web.handles, need.web, (n) => { if (n % 20 === 0) onStep(`Comparing ${n} / ${need.web.length} files…`); }),
      client.app<{ prints: Record<string, string> }>("prints", { paths: need.phone }),
    ]);
    const put = (m: Manifest, p: Record<string, string>) => { for (const f of m.files) if (typeof p[f.path] === "string") f.print = p[f.path]!; };
    put(web.manifest, mine);
    put(phone, theirs.prints);
  }
  if (signal.aborted) throw new SyncError("cancelled", "Cancelled.");
  rememberSame(web.manifest, phone, memory);
  saveMemory(memoryKey, memory);
  return { client, folderId, plan: plan(web.manifest, phone, memory, rejected), memory, memoryKey, bad: web.bad };
}

function readMemory(k: string): Memory {
  try { const m = JSON.parse(localStorage.getItem(k) ?? "null"); if (m?.same && m?.left) return m; } catch {}
  return noMemory();
}
const saveMemory = (k: string, m: Memory) => { try { localStorage.setItem(k, JSON.stringify(m)); } catch {} };
/** The differences kept on purpose are asked about again. */
export const forget = (s: Session) => { s.memory.left = {}; saveMemory(s.memoryKey, s.memory); s.plan = plan(s.plan.web, s.plan.phone, s.memory, s.plan.rejected); };

export interface Progress { done: number; total: number; bytes: number; totalBytes: number; file: string }
export interface Summary {
  toPhone: number; toWeb: number; lists: number;
  failed: { path: string; why: string }[];
  /** Why it stopped before the end. */
  stopped: string | null;
}

export async function execute(s: Session, actions: Actions, signal: AbortSignal, onProgress: (p: Progress) => void): Promise<Summary> {
  const out: Summary = { toPhone: 0, toWeb: 0, lists: 0, failed: [], stopped: null };
  const p: Progress = { done: 0, total: actions.transfers.length, bytes: 0, totalBytes: actions.transfers.reduce((a, t) => a + t.size, 0), file: "" };
  try {
    const handle = (await syncFolders()).folders.find((f) => f.id === s.folderId)?.handle;
    if (!handle) throw new Error("the folder is not in the library any more");
    for (const t of actions.transfers) {
      if (signal.aborted) throw new SyncError("cancelled", "Cancelled.");
      p.file = t.to;
      onProgress({ ...p });
      const before = p.bytes;
      try {
        if (t.from === "web") {
          const file = await fileAt(handle, t.path);
          if (file.size !== t.size) throw new Error("the file changed meanwhile");
          await s.client.put(t.to, file, t.replace);
          out.toPhone++;
        } else {
          const res = await s.client.get(t.path);
          if (Number(res.headers.get("content-length")) !== t.size || !res.body) throw new Error("the file changed meanwhile");
          await writeFile(handle, t.to, res.body, t.size, t.replace, (n) => { p.bytes += n; onProgress({ ...p }); });
          out.toWeb++;
        }
      } catch (e) {
        if (signal.aborted) throw new SyncError("cancelled", "Cancelled.");
        // one bad file does not stop the rest; a phone that is gone does
        if (e instanceof SyncError && e.trouble !== "server") throw e;
        if (!(e instanceof SyncError)) await s.client.hello();
        out.failed.push({ path: t.to, why: e instanceof Error ? e.message : String(e) });
      }
      p.bytes = before + t.size;
      p.done++;
      onProgress({ ...p });
    }
    p.file = "";
    // the phone first: if it cannot be reached now, nothing here says the playlists are done
    await s.client.app("apply", { ops: actions.lists.phone, rescan: out.toPhone > 0 });
    await applyLists(s.folderId, actions.lists.web, out.toWeb > 0);
    out.lists = actions.lists.web.length + actions.lists.phone.length;
    if (!out.failed.length) Object.assign(s.memory.left, actions.left);
    saveMemory(s.memoryKey, s.memory);
  } catch (e) {
    out.stopped = e instanceof Error ? e.message : String(e);
    if (out.toWeb) await applyLists(s.folderId, [], true).catch(() => {}); // what arrived is in the library
  }
  return out;
}
