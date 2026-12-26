import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveMarks } from "@earendil-works/pi-roam/v1/server";
import { BotMark } from "./contract.ts";

export default defineFacet((host) => {
	serveMarks(host, [BotMark]);
});
