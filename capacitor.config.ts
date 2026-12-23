import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.dreepy.player",
  appName: "Dreepy",
  webDir: "dist/android",
  backgroundColor: "#010102", // --frame (web/theme.css), so nothing flashes before the page is there
  plugins: { SystemBars: { style: "DARK" } }, // light icons: the app is dark whatever the phone's theme is
};
export default config;
