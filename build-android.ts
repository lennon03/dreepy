// The web bundle of the Android app: dist/android, which Capacitor copies into the APK (capacitor.config.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSite } from "./build-web";

const root = import.meta.dir;
const out = join(root, "dist", "android");

console.log("bundling web (Android)...");
const { urls, write, version } = await buildSite({
  entry: "web/android/main.ts",
  out,
  // no Last.fm in the app, so none in its guide
  guide: (md) => md
    .replace(/\n## Last\.fm[\s\S]*$/, "")
    .replace("# Lyrics and Last.fm", "# Lyrics")
    .replace("[Lyrics and Last.fm](lyrics-lastfm.md): lyrics beside the player, and scrobbling.", "[Lyrics](lyrics-lastfm.md): lyrics beside the player."),
});
write("/sw.js", readFileSync(join(root, "web", "android", "sw.js"), "utf8").replace("__VERSION__", version()), false);
console.log(`done: ${out} (${urls.length} files and more)`);
