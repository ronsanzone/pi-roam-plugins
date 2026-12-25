// Notifications in the person's own settings.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { ReachIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { NotificationsSection } from "./section.tsx";

export default defineFacet((_host, self) => {
	preferenceSection(self, {
		name: "notifications",
		title: messages.message("section"),
		icon: ReachIcon,
		component: NotificationsSection,
	});
	self.contribute(Translations, messages.translations);
});
