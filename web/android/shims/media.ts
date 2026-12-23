// Gives the WebView navigator.mediaSession and MediaMetadata (session.ts). Import before the store runs.
import { registerPlugin } from "@capacitor/core";
import { Metadata, mediaShim, type MediaNative } from "./session";

/** Enough for the lock screen; larger only costs memory on the way. */
const SIZE = 512;

async function picture(src: string): Promise<string> {
  const bitmap = await createImageBitmap(await (await fetch(src)).blob());
  const scale = Math.min(1, SIZE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 })).arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

const native = registerPlugin<MediaNative & { theatre(o: { full: boolean; awake: boolean }): Promise<void> }>("MediaControls");
const session = mediaShim(native, picture, HTMLMediaElement.prototype);
Object.defineProperty(navigator, "mediaSession", { configurable: true, value: session });
Object.assign(window, { MediaMetadata: Metadata });

/** Theatre mode: the system bars go, and the screen stays on while `awake`. */
export const theatreScreen = (full: boolean, awake: boolean) => void native.theatre({ full, awake }).catch(() => {});
