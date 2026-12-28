// Automations on the page: their own app and the ways there, a single one's Settings part, and in the transcript the runs
// and the agent's calls.
import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, command, pageHold, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { entryRenderer, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	AutomationsAppView,
	AutomationsTile,
	BoardSettings,
	CommandHold,
	OpenAutomations,
	RailButton,
} from "./app.tsx";
import { boardRoute } from "./automations.tsx";
import { AutomationsApp, BoardKind } from "./board.ts";
import { RoutineKind, WokenEntry } from "./contract.ts";
import { WakeIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { wakePlugin } from "./plugin.ts";
import { RoutineSettings, SETTINGS_READ } from "./routine-settings.tsx";
import { WokenBody } from "./woken-body.tsx";

const CARDS = { make: "cardMade", list: "cardListed", change: "cardChanged", run: "cardRan" } as const;

export default defineFacet((_host, self) => {
	thingPage(self, RoutineKind, {
		title: messages.message("kindTitle"),
		icon: WakeIcon,
		configuration: true,
		views: [],
		settings: { component: RoutineSettings, read: SETTINGS_READ },
	});
	thingPage(self, BoardKind, {
		title: messages.message("page"),
		icon: WakeIcon,
		configuration: true,
		views: [],
		settings: { component: BoardSettings, read: [] },
	});
	appView(self, {
		id: AutomationsApp,
		title: messages.message("page"),
		icon: WakeIcon,
		component: AutomationsAppView,
		route: boardRoute,
	});
	homePart(self, { slot: "tile", part: wakePlugin.id("tile"), component: AutomationsTile });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: wakePlugin.id("open"), order: 3, component: RailButton },
	]);
	command(self, OpenAutomations);
	pageHold(self, CommandHold);
	entryRenderer(self, WokenEntry, WokenBody);
	for (const [verb, text] of Object.entries(CARDS)) {
		toolCard(self, agentTool(RoutineKind.name, verb), {
			describe: () => ({
				kind: verb === "list" ? "read" : "edit",
				verb: messages.message(text),
				object: undefined,
			}),
		});
	}
	self.contribute(Translations, messages.translations);
});
