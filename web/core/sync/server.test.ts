// The phone's real server (SyncServer.java) over a temporary folder, through the website's client. Skipped without a JDK.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { phoneClient, parseAddress, SyncError } from "./client";
import { compileHarness, startHarness } from "./harness";

const javac = !!Bun.which("javac");

test("only addresses of the own network", () => {
  expect(parseAddress(" 192.168.1.20 ")).toBe("192.168.1.20:47800");
  expect(parseAddress("http://10.0.0.5:47801/")).toBe("10.0.0.5:47801");
  for (const a of ["8.8.8.8", "example.com", "192.168.1.300", "192.168.1.2:99999", "172.32.0.1", "192.168.1.2/x", ""]) expect(parseAddress(a)).toBeNull();
});

describe.skipIf(!javac)("the phone's server", () => {
  let classes: string, root: string, folder: string;
  let server: Awaited<ReturnType<typeof startHarness>>, readonly: Awaited<ReturnType<typeof startHarness>>;
  const app = async (name: string, body: string) => JSON.stringify({ name, got: JSON.parse(body) });
  const address = (s = server) => `127.0.0.1:${s.state.port}`;
  const client = () => phoneClient(address(), server.state.code);
  const trouble = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e as SyncError).trouble);
  const put = (path: string, data: string, replace = false) => client().put(path, new Blob([data]), replace);
  const read = (p: string) => readFileSync(join(folder, p), "utf8");
  const leftovers = () => (readdirSync(folder, { recursive: true }) as string[]).filter((f) => /\.dreepy|before sync/.test(f));

  /** Raw bytes to the server, for what a browser would not send. */
  const raw = (text: string, then?: (sock: import("node:net").Socket) => void) => new Promise<string>((resolve) => {
    let got = "";
    const sock = connect(server.state.port, "127.0.0.1", () => { sock.write(text); then?.(sock); });
    sock.on("data", (d) => (got += d));
    sock.on("close", () => resolve(got));
    sock.on("error", () => resolve(got));
  });

  beforeAll(async () => {
    classes = compileHarness();
    root = mkdtempSync(join(tmpdir(), "dreepy-sync-"));
    folder = join(root, "Music");
    mkdirSync(join(folder, "Album"), { recursive: true });
    writeFileSync(join(folder, "Album", "Song.flac"), "the phone's song");
    writeFileSync(join(root, "secret.mp3"), "outside");
    server = await startHarness(classes, folder, app);
    readonly = await startHarness(classes, folder, app, true);
  }, 60_000);
  afterAll(async () => {
    await server?.stop(); await readonly?.stop();
    rmSync(root, { recursive: true, force: true }); rmSync(classes, { recursive: true, force: true });
  });

  test("says hello, serves files, passes the page's requests on", async () => {
    expect(await client().hello()).toEqual({ app: "dreepy", v: 1, writable: true } as never);
    const res = await client().get("Album/Song.flac");
    expect(res.headers.get("content-length")).toBe("16");
    expect(await res.text()).toBe("the phone's song");
    expect(await client().app<unknown>("prints", { paths: ["é.mp3"] })).toEqual({ name: "prints", got: { paths: ["é.mp3"] } });
  });
  test("answers the browser's preflight without a code", async () => {
    const res = await fetch(`http://${address()}/v1/file?path=a.mp3`, { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-private-network")).toBe("true");
    expect(res.headers.get("access-control-allow-headers")).toContain("x-dreepy-code");
  });
  test("nothing without the code", async () => {
    for (const path of ["/v1/hello", "/v1/file?path=Album/Song.flac", "/v1/app/manifest"]) expect((await fetch(`http://${address()}${path}`)).status).toBe(401);
  });
  test("writes new files, also in new folders, and replaces only when asked", async () => {
    await put("New/Deep/Ä (web).flac", "from the web");
    expect(read("New/Deep/Ä (web).flac")).toBe("from the web");
    expect(await trouble(put("Album/Song.flac", "other"))).toBe("server");
    expect(await trouble(put("album/SONG.flac", "other"))).toBe("server"); // one file on a phone
    expect(read("Album/Song.flac")).toBe("the phone's song");
    await put("album/SONG.flac", "replaced", true);
    expect(read("Album/Song.flac")).toBe("replaced");
    expect(readdirSync(join(folder, "Album"))).toEqual(["Song.flac"]);
    expect(leftovers()).toEqual([]);
  });
  test("a transfer that breaks off leaves nothing and damages nothing", async () => {
    for (const [path, replace] of [["Cut.flac", ""], ["Album/Song.flac", "&replace=1"]]) {
      await raw(`PUT /v1/file?path=${path}${replace} HTTP/1.1\r\nx-dreepy-code: ${server.state.code}\r\nContent-Length: 100000\r\n\r\nonly a part`, (s) => setTimeout(() => s.end(), 200));
    }
    await Bun.sleep(500);
    expect(existsSync(join(folder, "Cut.flac"))).toBe(false);
    expect(read("Album/Song.flac")).toBe("replaced");
    expect(leftovers()).toEqual([]);
  });
  test("paths that leave the folder or that it cannot hold are refused", async () => {
    for (const path of ["../secret.mp3", "a/../../secret.mp3", "/etc/a.mp3", "a\\..\\b.mp3", "a//b.mp3", ".hidden.mp3", "a?.mp3", "con.mp3", "a.apk", "noext", "x /a.mp3", "a\u0000.mp3"]) {
      expect([path, await trouble(put(path, "x", true))]).toEqual([path, "server"]);
      expect([path, await trouble(client().get(path))]).toEqual([path, "server"]);
    }
    expect(readFileSync(join(root, "secret.mp3"), "utf8")).toBe("outside");
  });
  test("bounded requests", async () => {
    const head = (extra: string) => `PUT /v1/file?path=big.flac HTTP/1.1\r\nx-dreepy-code: ${server.state.code}\r\n${extra}\r\n`;
    expect(await raw(head("Content-Length: 99999999999\r\n"))).toStartWith("HTTP/1.1 413");
    expect(await raw(head(""))).toStartWith("HTTP/1.1 411");
    expect(await raw(head(`X-Long: ${"a".repeat(20_000)}\r\n`))).toStartWith("HTTP/1.1 431");
    expect(await raw(`POST /v1/app/apply HTTP/1.1\r\nx-dreepy-code: ${server.state.code}\r\nContent-Length: 9000000\r\n\r\n`)).toStartWith("HTTP/1.1 413");
  });
  test("a folder that may only be read takes nothing", async () => {
    const c = phoneClient(address(readonly), readonly.state.code);
    expect((await c.hello()).writable).toBe(false);
    expect(await trouble(c.put("x.mp3", new Blob(["x"]), false))).toBe("server");
    expect(existsSync(join(folder, "x.mp3"))).toBe(false);
  });
  test("five wrong codes lock it and make a new one", async () => {
    const before = server.state.code, wrong = before === "000000" ? "000001" : "000000";
    const tries: string[] = [];
    for (let i = 0; i < 5; i++) tries.push(await trouble(phoneClient(address(), wrong).hello()));
    expect(tries).toEqual(["code", "code", "code", "code", "locked"]);
    await Bun.sleep(100);
    expect(server.state.code).not.toBe(before);
    expect(await trouble(client().hello())).toBe("locked"); // the right one too, for a while
  });
  test("a phone that is not there", async () => {
    expect(await trouble(phoneClient("127.0.0.1:1", "000000").hello())).toBe("unreachable");
  });
});
