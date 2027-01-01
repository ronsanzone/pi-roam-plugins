// Automations on the page: their own app and the ways there, a single one's Settings part, and in the transcript the runs
// and the agent's calls.
import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, command, pageHold, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import {
	composerPart,
	entryRenderer,
	SessionParts,
	sidePart,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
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
import { AutomationKind, TroubleEntry, WokenEntry } from "./contract.ts";
import { WakeIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { wakePlugin } from "./plugin.ts";
import { AutomationsButton, AutomationsPane, AutomationsPaneView } from "./session-pane.tsx";
import { AutomationSettings, SETTINGS_READ } from "./settings.tsx";
import { TroubleBody } from "./trouble-body.tsx";
import { WokenBody } from "./woken-body.tsx";

const CARDS = {
	make: "cardMade",
	list: "cardListed",
	get: "cardGot",
	change: "cardChanged",
	run: "cardRan",
	stop: "cardStopped",
	remove: "cardRemoved",
} as const;

export default defineFacet((_host, self) => {
	thingPage(self, AutomationKind, {
		title: messages.message("kindTitle"),
		icon: WakeIcon,
		configuration: true,
		views: [],
		settings: { component: AutomationSettings, read: SETTINGS_READ },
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
	self.contribute(SessionParts, [
		sidePart({
			token: AutomationsPane,
			title: messages.message("page"),
			icon: WakeIcon,
			component: AutomationsPaneView,
			route: boardRoute,
		}),
	]);
	composerPart(self, { slot: "footer", part: wakePlugin.id("here"), component: AutomationsButton });
	command(self, OpenAutomations);
	pageHold(self, CommandHold);
	entryRenderer(self, WokenEntry, WokenBody);
	entryRenderer(self, TroubleEntry, TroubleBody);
	for (const [verb, text] of Object.entries(CARDS)) {
		toolCard(self, agentTool(AutomationKind.name, verb), {
			describe: () => ({
				kind: verb === "list" || verb === "get" ? "read" : "edit",
				verb: messages.message(text),
				object: undefined,
			}),
		});
	}
	self.contribute(Translations, messages.translations);
});
