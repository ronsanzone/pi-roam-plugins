// Pi's own panes, made easy to reach: icons at the end of each pane's tabs (controls.tsx) that run Pi's commands
// (pane-commands.ts), a zoom that covers the sidebar too and moves instead of jumping (travel.ts, panes.css), and
// on a phone a zoom of our own (full.ts, pill.tsx).
import "./panes.css";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { PaneTabMenu } from "@earendil-works/pi-roam/v1/web/layout";
import { Controls } from "./controls.tsx";
import { messages } from "./messages.ts";
import { Pill } from "./pill.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(Components, [componentOf(PaneTabMenu, Controls, { replaces: true })]);
	pageHold(self, Pill);
});
