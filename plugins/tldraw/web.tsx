// Boards on the page: the kind's title, icon, make form and view, offered in a session's "+ New".
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Recommended, thingPage } from "@earendil-works/pi-roam/v1/web";
import { BOARD_READ, BoardMake, BoardScreen } from "./board-view.tsx";
import { BoardKind, BoardView } from "./contract.ts";
import { TldrawIcon } from "./icon.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, BoardKind, {
		title: messages.message("kindTitle"),
		icon: TldrawIcon,
		make: { component: BoardMake },
		views: [
			{
				id: BoardView,
				title: messages.message("view"),
				area: "main",
				component: BoardScreen,
				read: BOARD_READ,
				// Drawn again, the frame loads the canvas anew.
				keepMounted: true,
			},
		],
	});
	self.contribute(Recommended, [{ place: SessionWorkspace, kinds: [BoardKind] }]);
	self.contribute(Translations, messages.translations);
});
