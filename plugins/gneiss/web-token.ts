import { plugin } from "@earendil-works/pi-roam/v1/web";
/** The pane; its piece of the address is where in the map it stands (`part/engine`), none: the whole map. */
export const MapPane = plugin("ronsanzone.gneiss").sidePart<string | undefined>("map");
