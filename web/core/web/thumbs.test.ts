import { expect, test } from "bun:test";
import { makeQueue, parseThumbKey, pickSize, thumbKey } from "./thumbs";

test("pickSize: small tiles get 96, album tiles 256 or 512, big views 512", () => {
  expect(pickSize(22, 2)).toBe(96);
  expect(pickSize(36, 2)).toBe(96);
  expect(pickSize(48, 2)).toBe(96);
  expect(pickSize(48, 1)).toBe(96);
  expect(pickSize(140, 1)).toBe(256);
  expect(pickSize(140, 2)).toBe(256);
  expect(pickSize(256, 1)).toBe(256);
  expect(pickSize(256, 2)).toBe(512);
  expect(pickSize(900, 3)).toBe(512);
  expect(pickSize(22, 0.5)).toBe(96);
});

test("thumb keys round trip, also for a cover key with an @", () => {
  expect(thumbKey("album:a\u0000b", 96)).toBe("album:a\u0000b@96");
  expect(parseThumbKey("album:a\u0000b@96")).toEqual({ artKey: "album:a\u0000b", size: 96 });
  expect(parseThumbKey("album:x\u0000me@home@256")).toEqual({ artKey: "album:x\u0000me@home", size: 256 });
  expect(parseThumbKey("album:x\u0000me@home")).toBeNull();
  expect(parseThumbKey("nothing")).toBeNull();
  expect(parseThumbKey("@96")).toBeNull();
});

const gate = () => { let open!: () => void; const p = new Promise<void>((r) => (open = r)); return { p, open }; };

test("queue: limited, the newest request starts first, a shared key runs once", async () => {
  const q = makeQueue<string>(2), g = gate(), started: string[] = [];
  const job = (k: string) => q.add(k, async () => { started.push(k); await g.p; return k; });
  const a = job("a"), b = job("b"), c = job("c"), d = job("d"), a2 = job("a");
  expect(started).toEqual(["a", "b"]); // two at once
  g.open();
  expect(await Promise.all([a.done, b.done, c.done, d.done, a2.done])).toEqual(["a", "b", "c", "d", "a"]);
  expect(started).toEqual(["a", "b", "d", "c"]); // d came after c, so it went first
  expect(q.size).toBe(0);
});

test("queue: a waiting job that everybody cancelled never runs; one somebody still wants does", async () => {
  const q = makeQueue<string>(1), g = gate(), started: string[] = [];
  const job = (k: string) => q.add(k, async () => { started.push(k); await g.p; return k; });
  job("first");
  const x1 = job("x"), x2 = job("x"), y = job("y");
  x1.cancel(); y.cancel(); y.cancel();
  g.open();
  expect(await x2.done).toBe("x");
  await Bun.sleep(5);
  expect(started).toEqual(["first", "x"]);
  expect(q.size).toBe(0);
});

test("queue: a failed job rejects its waiters and the queue goes on", async () => {
  const q = makeQueue<string>(1);
  const bad = q.add("bad", async () => { throw new Error("no"); });
  const good = q.add("good", async () => "ok");
  await expect(bad.done).rejects.toThrow("no");
  expect(await good.done).toBe("ok");
});
