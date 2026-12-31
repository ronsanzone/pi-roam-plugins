// The themes on the page: what draws the person's theme and look, their settings' section, and the three commands.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { command, pageHold, Recommended, thingPage } from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { DraftKind, StudioView } from "./contract.ts";
import { ThemesIcon } from "./icon.tsx";
import { ThemeHold } from "./look.tsx";
import { messages } from "./messages.ts";
import { DraftMake, STUDIO_READ, Studio } from "./studio.tsx";
import {
	ChangePaper,
	ChangeTheme,
	SwitchAppearance,
	SwitcherHold,
	SwitchLook,
	SwitchTextWidth,
} from "./theme-switcher.tsx";
import { ThemesSection } from "./themes-section.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, ThemeHold);
	pageHold(self, SwitcherHold);
	command(self, ChangeTheme);
	command(self, ChangePaper);
	command(self, SwitchAppearance);
	command(self, SwitchLook);
	command(self, SwitchTextWidth);
	preferenceSection(self, {
		name: "themes",
		title: messages.message("themes"),
		icon: ThemesIcon,
		component: ThemesSection,
	});
	thingPage(self, DraftKind, {
		title: messages.message("draftKind"),
		icon: ThemesIcon,
		make: { component: DraftMake },
		views: [
			{ id: StudioView, title: messages.message("studio"), area: "main", component: Studio, read: STUDIO_READ },
		],
	});
	thingMention(self, DraftKind, { title: messages.message("draftKind"), icon: ThemesIcon });
	self.contribute(Recommended, [{ place: SessionWorkspace, kinds: [DraftKind] }]);
});
