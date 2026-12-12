// Every setting in one JSON file: EQ, profiles, gear, range, folders, imported curves and the window layout.
import { synced } from "../../shared/profiles";
import { app } from "../core";
import { nav } from "../player/nav.svelte";
import { loadCurve } from "./util";

export async function exportSettings(): Promise<void> {
  const curves = await Promise.all(app.curves.filter((c) => !c.builtIn).map((c) => loadCurve(c.id)));
  const data = {
    app: "Dreepy", exportVersion: 1, exportedAt: new Date().toISOString(),
    settings: synced(app.settings), folders: app.folders.map((f) => f.path), curves, ui: nav.ui,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = `Dreepy settings ${data.exportedAt.slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
