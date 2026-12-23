import { expect, test } from "bun:test";
import { Metadata, mediaShim, type MediaNative, type Now } from "./session";

// a fake of MediaControlsPlugin.java, and a media element whose events come as a browser's do
const updates: Now[] = [], pictures: { key: string; data: string }[] = [], loads: string[] = [];
let press: (e: MediaSessionActionDetails) => void = () => {};
const native: MediaNative = {
  update: async (o) => { updates.push(o); },
  artwork: async (o) => { pictures.push(o); },
  addListener: (_, fn) => (press = fn),
};
class Element extends EventTarget {
  paused = true; ended = false; error = null; currentTime = 0; duration = NaN; playbackRate = 1;
  play() { this.system("play"); return Promise.resolve(); }
  pause() { this.system("pause"); }
  private queued = 0;
  /** As a browser's: the events still to come are dropped, "emptied" follows. */
  load() { this.queued++; this.paused = true; queueMicrotask(() => this.dispatchEvent(new Event("emptied"))); }
  /** What the system does to an element: no call of the page's. */
  system(type: "play" | "pause") {
    const paused = type === "pause";
    if (this.paused === paused) return;
    this.paused = paused;
    const at = this.queued;
    queueMicrotask(() => { if (at === this.queued) this.dispatchEvent(new Event(type)); });
  }
}
const tick = () => new Promise((r) => setTimeout(r));
const session = mediaShim(native, async (src) => (loads.push(src), `bytes of ${src}`), Element.prototype as never);
const el = new Element(), audio = el as never as HTMLAudioElement;
const got: string[] = [];
// as the store does: its own flag, then the element
let playing = false;
const sync = () => (session.playbackState = playing ? "playing" : "paused");
session.setActionHandler("play", () => { got.push("play"); if (playing) return; playing = true; void audio.play(); sync(); });
session.setActionHandler("pause", () => { got.push("pause"); if (!playing) return; playing = false; audio.pause(); sync(); });
session.setActionHandler("seekto", (d) => { got.push(`seekto ${d.seekTime}`); });

const song = (title: string, src: string) => new Metadata({ title, artist: "A", album: "B", artwork: [{ src }] }) as MediaMetadata;
const last = () => updates.at(-1)!;

test("state, metadata and position leave as one update", async () => {
  session.playbackState = "playing";
  session.metadata = song("one", "blob:1");
  playing = true;
  el.duration = 200;
  await audio.play();
  await tick();
  expect(last()).toEqual({ state: "playing", title: "one", artist: "A", album: "B", art: "blob:1", duration: 200, position: 0, rate: 1, actions: ["play", "pause", "seekto"] });
  el.currentTime = 50;
  el.dispatchEvent(new Event("seeked"));
  await tick();
  expect(last().position).toBe(50);
});

test("nothing is sent twice while it stands still, a seek back while it plays is", async () => {
  el.currentTime = 0;
  el.dispatchEvent(new Event("seeked"));
  await tick();
  let n = updates.length;
  el.dispatchEvent(new Event("seeked")); // back to the start again, a while later
  await tick();
  expect(updates.length).toBe(n + 1);
  session.playbackState = "paused";
  await tick();
  n = updates.length;
  session.metadata = song("one", "blob:1"); // the store sets it again on every change
  await tick();
  expect(updates.length).toBe(n);
  session.playbackState = "playing";
  await tick();
});

test("a cover's bytes are passed once", async () => {
  session.metadata = song("two", "blob:1");
  await tick();
  session.metadata = song("three", "blob:2");
  await tick();
  expect(loads).toEqual(["blob:1", "blob:2"]);
  expect(pictures.map((p) => p.key)).toEqual(["blob:1", "blob:2"]);
});

test("buttons reach the page's handlers", () => {
  got.length = 0;
  press({ action: "seekto", seekTime: 12 });
  press({ action: "nexttrack" }); // no handler: nothing
  expect(got).toEqual(["seekto 12"]);
});

test("the page's own pause and play are not the system's", async () => {
  got.length = 0;
  audio.pause();
  await tick();
  await audio.play();
  await tick();
  expect(got).toEqual([]);
});

test("loading the next song and playing it at once is the page's play", async () => {
  got.length = 0;
  audio.load();
  await audio.play();
  await tick();
  expect([got, el.paused]).toEqual([[], false]);
});

test("a call pauses the page, and it goes on after it", async () => {
  got.length = 0;
  el.system("pause");
  await tick();
  expect([got, playing, last().state, last().rate]).toEqual([["pause"], false, "paused", 0]);
  el.system("play");
  await tick();
  expect([got, playing, last().state]).toEqual([["pause", "play"], true, "playing"]);
});

test("a pause the user pressed during the call stays", async () => {
  got.length = 0;
  el.system("pause");
  await tick();
  press({ action: "pause" });
  el.system("play");
  await tick();
  expect([got, playing, el.paused]).toEqual([["pause", "pause"], false, true]);
});

test("an empty queue says none", async () => {
  session.playbackState = "none";
  session.metadata = null;
  await tick();
  expect([last().state, last().title]).toEqual(["none", ""]);
});
