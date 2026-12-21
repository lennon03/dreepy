// First-launch tour: a few steps, each pointing at one part of the app (an element with data-tour="<target>").
// Shown once (a flag in localStorage); Settings > About starts it again. To change it, edit `all`.
import { usesSystemVolume } from "../core/mode.svelte";
import { nav } from "../player/nav.svelte";

export interface Step {
  /** data-tour value of the element to point at; none: the card sits in the middle. */
  target?: string;
  title: string;
  text: string;
  /** A warning: red, and wider. */
  warn?: boolean;
  /** Only while the system volume is not followed. */
  ownVolume?: boolean;
}

const KEY = "dreepy:tour-done";

const all: Step[] = [
  {
    title: "Welcome to the player",
    text: "Quiet music sounds thin, because ears hear less bass and treble at low volume. Dreepy adds both back as you turn down. Here is where things are.",
  },
  {
    warn: true,
    ownVolume: true,
    title: "Set your system volume once",
    text: "Set it to the loudest you would ever want, then leave it there and turn music up and down in Dreepy. Dreepy cannot see your system volume, so changing it later makes the boost fit less well. "
      + "The helper removes this step: see Where it works in the settings.",
  },
  {
    target: "library",
    title: "Add your music",
    text: "Pick a folder or single songs here. They stay on this device and are never uploaded.",
  },
  { target: "sidebar", title: "Your library", text: "Browse by album, artist or track, with your playlists and liked songs. Ctrl+K searches." },
  { target: "volume", title: "Volume", text: "The boost follows this slider: the lower it is, the more bass and treble are added." },
  { target: "gain", title: "Loudness", text: "High, Mid or Low: how loud Dreepy plays at full volume." },
  { target: "equalizer", title: "Volume boost and equalizer", text: "See the curve at any volume, change the amount, or add your own bands." },
  { target: "settings", title: "Sound settings", text: "Every effect with its switch, and where Dreepy works: this player, your browser or the whole computer." },
];

class Tour {
  steps = $state<Step[]>(all);
  open = $state(false);
  at = $state(0);
  get step(): Step { return this.steps[this.at]!; }

  start() { this.steps = all.filter((s) => !s.ownVolume || !usesSystemVolume()); this.at = 0; nav.settings = null; nav.menu = null; this.open = true; }
  /** On the first launch only. */
  startOnce() { let done = true; try { done = !!localStorage.getItem(KEY); } catch {} if (!done) this.start(); }
  next() { if (this.at < this.steps.length - 1) this.at++; else this.close(); }
  back() { if (this.at > 0) this.at--; }
  close() { this.open = false; try { localStorage.setItem(KEY, "1"); } catch {} }
}
export const tour = new Tour();
