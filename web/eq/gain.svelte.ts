// Shared bits of the gain modes UI (GainCard, the player bar's gain button).
import { LOUD_DB } from "../../shared/gain";
import { app } from "../core";

export const gainState = $state({ measuring: false });

/** The system volume the math uses: the live one where it can be read, else 0 dB. */
export const systemDb = () => (app.windowsVolume.available ? app.windowsVolume.db : 0);

/** "Make it loud" was done: the gear is set up by ear with LOUD_DB as the loudest. */
export const loudIsSet = () => app.settings.gear.unknown && app.settings.gear.referenceDb !== null && app.settings.gear.comfortDb === LOUD_DB;
