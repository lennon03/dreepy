// Every setting in one JSON file: EQ, profiles, gear, range, folders, imported curves and the window layout. An import takes back all but
// the folders and the layout.
import { DEFAULT_GEAR, PLAYER_MIN_DB } from "../../shared/defaults";
import { synced } from "../../shared/profiles";
import type { Exported } from "../../shared/settings";
import type { CurveData } from "../../shared/types";
import { api, app } from "../core";
import { exactIds, replaceSettings } from "../core/store.svelte";
import { nav } from "../player/nav.svelte";
import { loadCurve } from "./util";

export async function exportSettings(): Promise<void> {
  const curves = await Promise.all(app.curves.filter((c) => !c.builtIn).map((c) => loadCurve(c.id)));
  const data = {
    app: "Dreepy", exportVersion: 1, exportedAt: new Date().toISOString(),
    settings: synced(app.settings), exactGear: exactIds(), folders: app.folders.map((f) => f.path), curves, ui: nav.ui,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = `Dreepy settings ${data.exportedAt.slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Replaces the settings with a file's. Its curves are only added (one that is here already is used), so the ones here stay as they are. */
export async function importSettings({ settings: s, curves, exactGear }: Exported): Promise<void> {
  const here = await Promise.all(app.curves.filter((c) => !c.builtIn).map((c) => loadCurve(c.id)));
  const content = (c: CurveData) => JSON.stringify([c.name, c.kind, c.points]);
  const ids = new Map<string, string>();
  for (const c of curves) ids.set(c.id, here.find((h) => content(h) === content(c))?.id ?? (await api.importCurve(c.name, c.kind, c.points.join("\n"))).id);
  for (const g of [s.gear, ...s.gearProfiles.map((p) => p.gear)]) for (const k of ["iemCurveId", "targetCurveId"] as const)
    g[k] = ids.get(g[k]) ?? (app.curves.some((c) => c.id === g[k]) ? g[k] : DEFAULT_GEAR[k]);
  s.abIds = [...app.settings.abIds]; // songs of the library here
  s.playerVolumeDb = app.settings.playerVolumeDb;
  const gain = () => app.live.replayGainDb + app.live.playerVolumeDb + app.live.capCutDb, was = gain();
  await replaceSettings(s, exactGear);
  const louder = gain() - was; // another preamp or volume cap: the player volume takes it back
  if (louder > 0) app.settings.playerVolumeDb = Math.max(PLAYER_MIN_DB, app.settings.playerVolumeDb - louder);
}
