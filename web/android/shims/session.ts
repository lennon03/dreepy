// navigator.mediaSession and MediaMetadata, which the WebView does not have, over MediaControlsPlugin.java. The page uses them
// as in a browser. As a browser does, the position comes from the media element that plays, and a pause or resume the system
// makes on the element (audio focus: a call, another player) reaches the page's own "pause" and "play" handlers.

export interface Now {
  state: MediaSessionPlaybackState;
  title: string; artist: string; album: string;
  /** The cover's address; its bytes come with artwork(). */
  art: string;
  /** Seconds; -1: not known. */
  duration: number;
  position: number;
  /** 0 while the position stands still. */
  rate: number;
  actions: MediaSessionAction[];
}
export interface MediaNative {
  update(o: Now): Promise<void>;
  artwork(o: { key: string; data: string }): Promise<void>;
  addListener(event: "action", fn: (e: MediaSessionActionDetails) => void): unknown;
}
type Element = Pick<HTMLMediaElement, "play" | "pause" | "load">;

export class Metadata {
  title!: string; artist!: string; album!: string; artwork!: readonly MediaImage[];
  constructor({ title = "", artist = "", album = "", artwork = [] }: MediaMetadataInit = {}) {
    Object.assign(this, { title, artist, album, artwork });
  }
}

/** `picture`: the cover at an address as base64, scaled down. `proto`: where the page's media elements get play, pause and load. */
export function mediaShim(native: MediaNative, picture: (src: string) => Promise<string>, proto: Element) {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler>();
  let metadata: MediaMetadata | null = null;
  let state: MediaSessionPlaybackState = "none";
  let given: MediaPositionState | null = null;
  let element: HTMLMediaElement | null = null;
  let suspended = false; // the system paused the element, and may resume it
  let art = "", sent = "", queued = false;

  function send() {
    queued = false;
    const el = element, m = metadata;
    const src = m?.artwork[0]?.src ?? "";
    if (src !== art && src) {
      art = src; // once per cover
      picture(src).then((data) => { if (art === src) return native.artwork({ key: src, data }); }).catch(() => { if (art === src) art = ""; });
    }
    const length = given?.duration ?? el?.duration ?? NaN;
    const now: Now = {
      state: m ? state : "none",
      title: m?.title ?? "", artist: m?.artist ?? "", album: m?.album ?? "", art: src,
      duration: Number.isFinite(length) && length > 0 ? length : -1,
      position: given?.position ?? (el?.currentTime || 0),
      rate: state !== "playing" || el?.paused ? 0 : given?.playbackRate ?? el?.playbackRate ?? 1,
      actions: [...handlers.keys()],
    };
    const json = JSON.stringify(now);
    if (json === sent && !now.rate) return; // while it plays, the same numbers again are news: the position moved on
    sent = json;
    native.update(now).catch(() => { sent = ""; });
  }
  /** The page sets state and metadata one after the other: they leave as one. */
  function changed() {
    if (queued) return;
    queued = true;
    queueMicrotask(send);
  }

  const act = (details: MediaSessionActionDetails) => handlers.get(details.action)?.(details);
  native.addListener("action", (details) => {
    if (details.action === "pause" || details.action === "stop") suspended = false; // the user's pause stays
    act(details);
  });

  // which play and pause events the page asked for; the rest are the system's
  const asked = { play: new WeakSet<HTMLMediaElement>(), pause: new WeakSet<HTMLMediaElement>() };
  const watched = new WeakSet<HTMLMediaElement>();
  function watch(el: HTMLMediaElement) {
    if (watched.has(el)) return;
    watched.add(el);
    for (const type of ["playing", "seeked", "durationchange", "ratechange"]) el.addEventListener(type, () => { if (el === element) changed(); });
    el.addEventListener("pause", () => {
      if (!asked.pause.delete(el) && !el.ended && !el.error && el === element && state === "playing") {
        suspended = true;
        act({ action: "pause" });
      }
      if (el === element) changed();
    });
    el.addEventListener("play", () => {
      if (asked.play.delete(el) || el !== element) return;
      if (suspended) { suspended = false; act({ action: "play" }); }
      else { asked.pause.add(el); pause.call(el); } // the user paused meanwhile: it stays paused
    });
  }
  const { play, pause, load } = proto;
  // load() drops the events that are still to come (not to be done on "emptied": that arrives after the next play())
  proto.load = function (this: HTMLMediaElement) {
    asked.play.delete(this);
    asked.pause.delete(this);
    load.call(this);
  };
  proto.play = function (this: HTMLMediaElement) {
    watch(this);
    element = this;
    suspended = false;
    if (this.paused) asked.play.add(this);
    return play.call(this);
  };
  proto.pause = function (this: HTMLMediaElement) {
    if (!this.paused) asked.pause.add(this);
    pause.call(this);
  };

  const session: MediaSession = {
    get metadata() { return metadata; },
    set metadata(m) { metadata = m; given = null; changed(); },
    get playbackState() { return state; },
    set playbackState(s) { state = s; changed(); },
    setActionHandler(action, handler) {
      if (handler) handlers.set(action, handler);
      else handlers.delete(action);
      changed();
    },
    setPositionState(position) { given = position ?? null; changed(); },
    // the rest of the interface is for calls (microphone, camera): nothing here
    setCameraActive: async () => {},
    setMicrophoneActive: async () => {},
  };
  return session;
}
