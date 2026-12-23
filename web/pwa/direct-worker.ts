// Direct to DAC, the sending side (built to /direct-worker.js): holds the socket to the helper, so that a busy page never holds the
// sound up. Chunks come straight from the worklet through `port`; commands and the helper's messages go through the page.
import type { LiveCommand } from "../../shared/output";

export type DirectWorkerIn = { type: "open"; url: string; port: MessagePort } | { type: "send"; command: LiveCommand } | { type: "close" };
export type DirectWorkerOut = { type: "open" } | { type: "status"; status: unknown } | { type: "closed" };

const scope = self as unknown as { postMessage(m: DirectWorkerOut): void; onmessage: ((e: MessageEvent<DirectWorkerIn>) => void) | null; close(): void };
let socket: WebSocket | null = null;
let sending = false; // only while the helper is to play

scope.onmessage = (e) => {
  const m = e.data;
  if (m.type === "send") {
    if (m.command.cmd === "play") sending = true;
    else if (m.command.cmd === "idle" || m.command.cmd === "close") sending = false;
    if (socket?.readyState === 1) socket.send(JSON.stringify(m.command));
  } else if (m.type === "close") {
    socket?.close(); // what was sent before this goes out first
    scope.close();
  } else {
    socket = new WebSocket(m.url);
    socket.onopen = () => scope.postMessage({ type: "open" });
    socket.onclose = () => scope.postMessage({ type: "closed" });
    socket.onmessage = (ev) => {
      try {
        const got = JSON.parse(ev.data as string) as { type?: string; status?: unknown };
        if (got.type === "output") scope.postMessage({ type: "status", status: got.status });
      } catch {}
    };
    // a chunk that cannot go at once is dropped, never heaped up: the helper fades over a gap
    m.port.onmessage = (c: MessageEvent<Float32Array<ArrayBuffer>>) => {
      if (sending && socket?.readyState === 1 && socket.bufferedAmount < 1 << 18) socket.send(c.data);
    };
  }
};
