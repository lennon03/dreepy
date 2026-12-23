// Gives the WebView a showDirectoryPicker (saf.ts). Import first: files.ts looks for it when it loads.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { host } from "../../core/host";
import { safFolders, type FoldersNative } from "./saf";

const saf = safFolders(registerPlugin<FoldersNative>("Folders"), (uri) => Capacitor.convertFileSrc(uri));
Object.assign(window, { showDirectoryPicker: saf.pick });
Object.assign(host, { reviveHandle: saf.revive, releaseFolder: saf.release });
