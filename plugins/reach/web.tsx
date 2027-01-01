// Notifications in the person's own settings, the Pi's, with their quiet hours, among Global's things, and the other
// ways to reach them, each where it is for.
import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold, thingPage } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { AppMove } from "./app-move.tsx";
import { CHANNEL_READ, ChannelSettings } from "./channel-settings.tsx";
import { ChannelKind, NoticesKind } from "./contract.ts";
import { ReachIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { NOTICES_READ, NoticesSettings } from "./notices-settings.tsx";
import { NotificationsSection } from "./section.tsx";

export default defineFacet((_host, self) => {
	preferenceSection(self, {
		name: "notifications",
		title: messages.message("section"),
		icon: ReachIcon,
		component: NotificationsSection,
	});
	pageHold(self, AppMove);
	thingPage(self, NoticesKind, {
		title: messages.message("kindTitle"),
		icon: ReachIcon,
		configuration: true,
		views: [],
		settings: { component: NoticesSettings, read: NOTICES_READ },
	});
	thingPage(self, ChannelKind, {
		title: messages.message("channelTitle"),
		icon: ReachIcon,
		configuration: true,
		views: [],
		settings: { component: ChannelSettings, read: CHANNEL_READ },
	});
	toolCard(self, agentTool(NoticesKind.name, "say"), {
		describe: () => ({ kind: "edit", verb: messages.message("cardSaid"), object: undefined }),
	});
	self.contribute(Translations, messages.translations);
});
