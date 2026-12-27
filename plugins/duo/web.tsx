// Pi on an iPhone Duo: the rules for each pose (duo.css), the columns of the open phone (columns.ts), the reader's
// place while it opens and closes (place.ts), the strip beside the clock (strip.ts) and the buttons in it
// (strip-bar.tsx), and the gap iOS leaves after the app was away (gap.ts). On any other screen it adds nothing.
import "./duo.css";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { ComposerFooterView, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { watchColumns } from "./columns.ts";
import { closeGap } from "./gap.ts";
import { isDuo } from "./is-duo.ts";
import { messages } from "./messages.ts";
import { keepPlace } from "./place.ts";
import { duoPlugin } from "./plugin.ts";
import { watchStrip } from "./strip.ts";
import { ChatButtons, Footer, StripBar } from "./strip-bar.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	if (!isDuo()) return;
	pageHold(self, DuoHold);
	pageHold(self, StripBar);
	composerPart(self, { slot: "below", part: duoPlugin.id("chat"), component: ChatButtons });
	self.contribute(Components, [componentOf(ComposerFooterView, Footer, { replaces: true })]);
});

function DuoHold() {
	useEffect(() => {
		const root = document.documentElement;
		root.setAttribute("data-duo", "");
		const stops = [watchStrip(), closeGap(), watchColumns(), keepPlace()];
		return () => {
			for (const stop of stops) stop();
			root.removeAttribute("data-duo");
		};
	}, []);
	return null;
}
