// Bots on the page: the sidebar's groups, the menu item that makes a project a bot, and the face in the title bar.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import { CodingRailActions, CodingRailSections, CodingScreenTitle } from "@earendil-works/pi-roam/v1/web/coding";
import { messages } from "./messages.ts";
import { SECTIONS, SHOW_AS_BOT } from "./rail.tsx";
import { BarView, PlacedBot, ScreenTitle } from "./title-bar.tsx";

export default defineFacet((_host, self) => {
	pageHold(self, PlacedBot);
	self.contribute(CodingRailSections, SECTIONS);
	self.contribute(CodingRailActions, [SHOW_AS_BOT]);
	self.contribute(Components, [
		componentOf(CodingScreenTitle, ScreenTitle, { replaces: true }),
		componentOf(TitleBarView, BarView, { replaces: true }),
	]);
	self.contribute(Translations, messages.translations);
});
