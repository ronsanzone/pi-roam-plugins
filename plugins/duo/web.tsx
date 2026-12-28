// Pi on an iPhone Duo: the rules for each pose (duo.css), the columns of the open phone (columns.ts), the reader's
// place while it opens and closes (place.ts), the strip beside the clock (strip.ts) and the buttons in it
// (strip-bar.tsx), and the page at the keyboard (keyboard.ts). On any other screen it adds nothing.
//
// iOS 27.3 may keep a status bar's 82 points free once the app was away, and the page is that much shorter until the
// phone is opened or closed. Leave it: a page made taller than its room and held scrolled fills the glass, but iOS then
// drops all it painted below 512 points in every third picture of a scroll (his phone, 27 December 2026).
import "./duo.css";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { ComposerFooterView, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { watchColumns } from "./columns.ts";
import { isDuo } from "./is-duo.ts";
import { undoPush } from "./keyboard.ts";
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
		const stops = [watchStrip(), watchColumns(), keepPlace(), undoPush()];
		return () => {
			for (const stop of stops) stop();
			root.removeAttribute("data-duo");
		};
	}, []);
	return null;
}
