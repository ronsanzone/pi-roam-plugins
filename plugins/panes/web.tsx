// Pi's own panes, made easy to reach: icons at the end of each pane's tabs (controls.tsx) that run Pi's commands
// (pane-commands.ts), a zoom that covers the sidebar too and moves instead of jumping (travel.ts, panes.css), and
// on a phone, where a pane has the screen already, fewer bars and a button for each open pane (phone.tsx), and bars that
// leave while one reads (bars.ts).
import "./panes.css";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { PaneTabMenu } from "@earendil-works/pi-roam/v1/web/layout";
import { useEffect } from "react";
import { watchBars } from "./bars.ts";
import { Controls } from "./controls.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(Components, [componentOf(PaneTabMenu, Controls, { replaces: true })]);
	pageHold(self, Bars);
});

function Bars() {
	useEffect(watchBars, []);
	return null;
}
