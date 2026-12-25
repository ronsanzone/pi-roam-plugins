// The themes on the page: what draws the person's theme and look, their settings' section, and the three commands.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, pageHold } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { ThemesIcon } from "./icon.tsx";
import { ThemeHold } from "./look.tsx";
import { messages } from "./messages.ts";
import { ChangeTheme, SwitchAppearance, SwitcherHold, SwitchLook } from "./theme-switcher.tsx";
import { ThemesSection } from "./themes-section.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, ThemeHold);
	pageHold(self, SwitcherHold);
	command(self, ChangeTheme);
	command(self, SwitchAppearance);
	command(self, SwitchLook);
	preferenceSection(self, {
		name: "themes",
		title: messages.message("themes"),
		icon: ThemesIcon,
		component: ThemesSection,
	});
});
