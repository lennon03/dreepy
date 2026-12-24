// One sync, the website's side of it, against the phone under test (SyncServerTest): its client, fingerprint and plan.
// usage: bun website-sync.ts <web/core/sync> <address> <code>
const [dir, address, code] = process.argv.slice(2) as [string, string, string];
const { phoneClient } = await import(`${dir}/client.ts`);
const { fingerprint } = await import(`${dir}/files.ts`);
const { cleanManifest, needPrints, noMemory, plan, resolve } = await import(`${dir}/plan.ts`);

const check = (ok: unknown, what: string) => { if (!ok) throw new Error(what); };
const big = Uint8Array.from({ length: 200_000 }, (_, i) => (i * 31) % 251);
const mine = new Map<string, Blob>([
  ["same.mp3", new Blob([big])],
  ["New/web.mp3", new Blob(["from the web side"])],
  ["Album/Song.flac", new Blob(["web's version!!!"])], // the phone's has the same size
]);
const web = {
  device: "w", folder: "Music", writable: true,
  files: [...mine].map(([path, b]) => ({ path, size: b.size, mtime: 1000 })),
  playlists: [{ name: "Web list", songs: ["New/web.mp3"] }], likes: ["New/web.mp3"],
};

const client = phoneClient(address, code);
check((await client.hello()).v === 1, "hello");
const got = cleanManifest(await client.app("manifest"));
check(!got.rejected.length, "rejected: " + got.rejected.join());
const phone = got.manifest, memory = noMemory();
const need = needPrints(web, phone, memory);
check(need.phone.includes("same.mp3") && need.phone.includes("Album/Song.flac"), "prints wanted: " + need.phone.join());
const { prints } = await client.app("prints", { paths: need.phone });
for (const f of phone.files) if (prints[f.path]) f.print = prints[f.path];
for (const f of web.files as { path: string; print?: string }[]) if (need.web.includes(f.path)) f.print = await fingerprint({ getFile: async () => mine.get(f.path)! });
const p = plan(web, phone, memory);
check(p.conflicts.length === 1 && p.conflicts[0].id === "album/song.flac", "conflicts: " + JSON.stringify(p.conflicts));
const actions = resolve(p);
for (const t of actions.transfers) {
  if (t.from === "web") await client.put(t.to, mine.get(t.path)!, t.replace);
  else check((await (await client.get(t.path)).arrayBuffer()).byteLength === t.size, "size of " + t.path);
}
await client.app("apply", { ops: actions.lists.phone, rescan: true });
const after = cleanManifest(await client.app("manifest")).manifest;
check(after.files.some((f: { path: string }) => f.path === "New/web.mp3"), "not listed after");
check(after.playlists.some((l: { name: string }) => l.name === "Web list"), "no list after");
console.log("ok");
