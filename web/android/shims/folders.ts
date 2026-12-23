// Gives the WebView a showDirectoryPicker (saf.ts). Import first: files.ts looks for it when it loads.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { host } from "../../core/host";
import { safFolders, type FoldersNative } from "./saf";
import { songIndex, type SongIndexNative } from "./songindex";
import { mediaScan, type MediaScanNative } from "./scan";

export const scanNative = registerPlugin<MediaScanNative>("MediaScan");
const scan = mediaScan(scanNative);
const saf = safFolders(registerPlugin<FoldersNative>("Folders"), (uri) => Capacitor.convertFileSrc(uri));
Object.assign(window, { showDirectoryPicker: saf.pick });
Object.assign(host, { reviveHandle: saf.revive, releaseFolder: saf.release, quickTags: songIndex(registerPlugin<SongIndexNative>("SongIndex")), ...scan });
