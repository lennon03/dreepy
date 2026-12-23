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
  // no Last.fm in the app, so none in its guide; and no browser that forgets folders
  guide: (md) => md
    .replace("A browser can forget picked files when the page reloads. If Dreepy says so, pick the folder again.", "Single songs added with **Add Songs** are forgotten when the app closes. Folders are kept.")
    .replace("## The page forgot my music\n\nThe browser forgets picked files when the page reloads. Pick the folder again under Settings, Library.", "## The app forgot my songs\n\nSingle songs are forgotten when the app closes. Add their folder under Settings, Library.")
    .replace(/\n## Last\.fm[\s\S]*$/, "")
    .replace("# Lyrics and Last.fm", "# Lyrics")
    .replace("[Lyrics and Last.fm](lyrics-lastfm.md): lyrics beside the player, and scrobbling.", "[Lyrics](lyrics-lastfm.md): lyrics beside the player."),
});
write("/sw.js", readFileSync(join(root, "web", "android", "sw.js"), "utf8").replace("__VERSION__", version()), false);
console.log(`done: ${out} (${urls.length} files and more)`);
