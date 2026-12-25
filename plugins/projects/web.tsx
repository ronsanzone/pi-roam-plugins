// The coordinator on the page: the status line under its message box, the Overview and a worker's chat
// beside it, and its calls and wake-ups in the chat. The thing itself is configuration without a view, so a project lists
// only the coordinator's session.
import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ForumIcon, Recommended, thingPage, ViewAgendaIcon } from "@earendil-works/pi-roam/v1/web";
import {
	composerPart,
	entryRenderer,
	SessionParts,
	sidePart,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { BriefBody, CARDS, PressedBody, WakeBody } from "./cards.tsx";
import { BriefEntry, CoordinatorKind, PressedEntry, WakeEntry } from "./contract.ts";
import { ProjectsIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { OverviewPaneView } from "./overview.tsx";
import { OverviewPane, WorkerPane, workerRoute } from "./parts.ts";
import { projectsPlugin } from "./plugin.ts";
import { Starters, StatusButton } from "./status.tsx";
import { WorkerPaneView, WorkerTabName } from "./worker-pane.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, CoordinatorKind, {
		title: messages.message("kindTitle"),
		icon: ProjectsIcon,
		configuration: true,
		views: [],
	});
	self.contribute(Recommended, [{ place: Project, kinds: [CoordinatorKind] }]);
	self.contribute(SessionParts, [
		sidePart({
			token: OverviewPane,
			title: messages.message("overview"),
			icon: ViewAgendaIcon,
			component: OverviewPaneView,
			// Neither is in every session's "+" menu: the coordinator's own controls open them.
			opens: "open",
		}),
		sidePart({
			token: WorkerPane,
			title: messages.message("worker"),
			icon: ForumIcon,
			component: WorkerPaneView,
			route: workerRoute,
			tabs: "each",
			tabName: WorkerTabName,
			opens: "open",
		}),
	]);
	composerPart(self, { slot: "footer", part: projectsPlugin.id("status"), component: StatusButton });
	composerPart(self, { slot: "below", part: projectsPlugin.id("starters"), component: Starters });
	entryRenderer(self, BriefEntry, BriefBody);
	entryRenderer(self, WakeEntry, WakeBody);
	entryRenderer(self, PressedEntry, PressedBody);
	for (const [verb, card] of Object.entries(CARDS)) toolCard(self, agentTool(CoordinatorKind.name, verb), card);
	self.contribute(Translations, messages.translations);
});
