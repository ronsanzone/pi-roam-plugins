// Automations on the page: their own page, a single one's Settings part, and in the transcript the runs
// and the agent's calls.
import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows } from "@earendil-works/pi-roam/v1/web/coding";
import { entryRenderer, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { AutomationsPage, BOARD_READ, boardRoute, RowMark } from "./automations.tsx";
import { BoardKind, BoardView } from "./board.ts";
import { RoutineKind, WokenEntry } from "./contract.ts";
import { WakeIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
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
		views: [
			{
				id: BoardView,
				title: messages.message("view"),
				area: "main",
				component: AutomationsPage,
				read: BOARD_READ,
				route: boardRoute,
			},
		],
	});
	self.contribute(CodingRailRows, [{ kind: BoardKind.name, mark: RowMark }]);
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
