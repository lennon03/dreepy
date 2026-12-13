// First-launch tour: a few steps, each pointing at one part of the app (an element with data-tour="<target>").
// Shown once (a flag in localStorage); Settings > About starts it again. To change it, edit `steps`.
import { features, isWeb } from "../core/platform";
import { nav } from "../player/nav.svelte";

export interface Step {
  /** data-tour value of the element to point at; none: the card sits in the middle. */
  target?: string;
  title: string;
  text: string;
  /** A warning: red, and wider. */
  warn?: boolean;
}

const KEY = "dreepy:tour-done";

export const steps: Step[] = [
  ...(isWeb ? [{
    warn: true,
    title: "First, set your volume once",
    text: "Turn your DAC or amp to 100%, and your system volume as high as it goes before it gets too loud. Then leave both where they are. "
      + "Dreepy cannot see them: if you change them later, your settings no longer fit and the sound is off. Turn music up and down in Dreepy instead.",
  }] : []),
  {
    title: "Welcome to Dreepy",
    text: "Quiet music sounds thin, because ears hear less bass and treble at low volume. Dreepy follows your volume and gently raises both as you turn down. A short tour of where things are.",
  },
  {
    target: "library",
    title: "Add your music",
    text: isWeb
      ? "Pick a folder or single songs here. They stay on this device and are never uploaded."
      : "Add the folders with your music here. Dreepy never changes your files.",
  },
  { target: "sidebar", title: "Your library", text: "Browse by album, artist or track, with your playlists and liked songs. Ctrl+K searches." },
  { target: "volume", title: "Player volume", text: features.volumeSlider ? "Turn it down and the equalizer adds bass and treble back, so quiet music still sounds full." : "Hover for the level, click for the gain settings. At lower gain the equalizer adds bass and treble back, so quiet music still sounds full." },
  ...(features.gainModes ? [{
    target: "gain",
    title: "Gain",
    text: features.volumeSlider ? "High, Mid or Low: how loud Dreepy plays at full volume. First do \"Make it loud\" under Gear & volume, so High fits your gear." : "High, Mid or Low: how loud Dreepy plays. High is 0 dB; Mid and Low are 10 and 20 dB quieter.",
  }] : []),
  { target: "equalizer", title: "Equalizer", text: "See the curve at any volume, edit the EQ bands, or set the boost by ear." },
  {
    target: "settings",
    title: "Settings",
    text: features.volumeSlider
      ? "Your gear, the gain and \"Make it loud\", and the volume markers. Open it next."
      : "Your gear (in-ears, headphones or speakers) and the volume markers. Unknown gear? \"Find my volume\" is there.",
  },
  { title: "That's it", text: "Enjoy your music. You can take this tour again from Settings, About." },
];

class Tour {
  open = $state(false);
  at = $state(0);
  get step(): Step { return steps[this.at]!; }

  start() { this.at = 0; nav.settings = null; nav.menu = null; this.open = true; }
  /** On the first launch only. */
  startOnce() { let done = true; try { done = !!localStorage.getItem(KEY); } catch {} if (!done) this.start(); }
  next() { if (this.at < steps.length - 1) this.at++; else this.close(); }
  back() { if (this.at > 0) this.at--; }
  close() { this.open = false; try { localStorage.setItem(KEY, "1"); } catch {} }
}
export const tour = new Tour();
