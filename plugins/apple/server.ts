import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { Reminders, serveReminders } from "./board.ts";
import { RemindersKind } from "./contract.ts";
import { applePlugin } from "./plugin.ts";

export default defineFacet((host) => {
	serveReminders(host);
	// Kept while the plugin is on: macOS takes its question away when the helper that asked ends.
	contribute(host, applePlugin.id("kept"), (self) => {
		self.get(Reminders, {});
	});
	thingServer(host, RemindersKind, {
		implement: ({ self }) => {
			const reminders = self.get(Reminders, {});
			return {
				board: () => reminders.board,
				look: (args, ctx) => reminders.read(args, ctx),
				add: (args, ctx) => reminders.add(args, ctx),
				change: (args, ctx) => reminders.change(args, ctx),
				ask: (args, ctx) => reminders.ask(args, ctx),
			};
		},
	});
});
