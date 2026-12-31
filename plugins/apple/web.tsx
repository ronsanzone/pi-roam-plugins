import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { Recommended, thingPage } from "@earendil-works/pi-roam/v1/web";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { RemindersKind, RemindersView } from "./contract.ts";
import { AppleIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { REMINDERS_READ, RemindersScreen } from "./reminders-view.tsx";

const CARDS = { make: "cardMade", list: "cardListed", add: "cardAdded", change: "cardChanged" } as const;

export default defineFacet((_host, self) => {
	thingPage(self, RemindersKind, {
		title: messages.message("kindTitle"),
		icon: AppleIcon,
		views: [
			{
				id: RemindersView,
				title: messages.message("view"),
				area: "main",
				component: RemindersScreen,
				read: REMINDERS_READ,
			},
		],
	});
	self.contribute(Recommended, [{ place: Project, kinds: [RemindersKind] }]);
	for (const [verb, text] of Object.entries(CARDS)) {
		toolCard(self, agentTool(RemindersKind.name, verb), {
			describe: () => ({
				kind: verb === "list" ? "read" : "edit",
				verb: messages.message(text),
				object: undefined,
			}),
		});
	}
	self.contribute(Translations, messages.translations);
});
