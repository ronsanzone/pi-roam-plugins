// The themes on the server: the person's preferences, and the head script that draws their theme from the first frame.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { HEAD_SCRIPT } from "./first-paint.ts";
import { DarkTheme, LightTheme, Look, TintInterface } from "./preferences.ts";

export default defineFacet((_host, self) => {
	self.contribute(Preferences, [LightTheme, DarkTheme, TintInterface, Look]);
	self.contribute(PageHeadScripts, { source: HEAD_SCRIPT, when: "always" });
});
