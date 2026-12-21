// The Dreepy helper for Linux and macOS: serves the system volume (and, on Linux, All system sound through EasyEffects) on
// 127.0.0.1:4478 for the web version (PWA) and the extension. No window, library or main server. See ARCHITECTURE.md, Volume helper.
//   dreepy-helper [--allow-origin=<origin>]       run (the default)
//   dreepy-helper --volume-helper ...              the same: older docs, LaunchAgents and .desktop files call it this way
//   dreepy-helper --install-startup | --uninstall-startup   start at login (Windows only; see extension/README.md for macOS and Linux)
//   dreepy-helper --version                        {"version","commit","time"} as JSON
import { build } from "./build-info";

const argv = process.argv;
if (argv.includes("--version")) {
  process.stdout.write(JSON.stringify(build) + "\n");
  process.exit(0);
}

const startup = argv.includes("--install-startup") ? true : argv.includes("--uninstall-startup") ? false : null;
if (startup !== null) process.exit((await import("./helper-startup")).runHelperStartup(startup)); // opt-in start at login, then exit

await (await import("./volume-helper")).runVolumeHelper(argv, process.env);
await new Promise(() => {}); // runs until it is closed
