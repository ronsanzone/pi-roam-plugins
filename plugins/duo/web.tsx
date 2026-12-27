// Pi on an iPhone Duo: the rules for each pose (duo.css), the columns of the open phone (columns.ts), the reader's
// place while it opens and closes (place.ts), the strip beside the clock (strip.ts), the gap iOS leaves after the app was away (gap.ts), and "+" in the title bar while the tabs' strip is away (add-button.tsx).
import "./duo.css";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { ComposerFooterView, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { AddButton } from "./add-button.tsx";
import { watchColumns } from "./columns.ts";
import { closeGap } from "./gap.ts";
import { messages } from "./messages.ts";
import { keepPlace } from "./place.ts";
import { duoPlugin } from "./plugin.ts";
import { watchStrip } from "./strip.ts";
import { ChatButtons, Footer, StripBar } from "./strip-bar.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, DuoHold);
	pageHold(self, StripBar);
	composerPart(self, { slot: "footer", part: duoPlugin.id("add"), component: AddButton });
	composerPart(self, { slot: "below", part: duoPlugin.id("chat"), component: ChatButtons });
	self.contribute(Components, [componentOf(ComposerFooterView, Footer, { replaces: true })]);
});

function DuoHold() {
	useEffect(() => {
		const stops = [watchStrip(), closeGap(), watchColumns(), keepPlace()];
		return () => {
			for (const stop of stops) stop();
		};
	}, []);
	return null;
}
