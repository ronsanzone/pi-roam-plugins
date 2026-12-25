// The board kind on the server: each board's file, what the desktop app does with it, and the page's leave to frame the
// app's share (the Tailscale HTTPS addresses pointing to its ports).
import { contribute, defineFacet, str } from "@earendil-works/pi-roam/v1";
import { Http, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Boards, fileFor } from "./boards.ts";
import { BoardKind } from "./contract.ts";
import { SHARE_PORTS, tldrawOffice } from "./desktop.ts";
import { tldrawPlugin } from "./plugin.ts";

/** A board's file, set by its make. */
const File = tldrawPlugin.thingValue(BoardKind, "file", { version: 1, schema: str(), empty: "" });

/** How often the framed addresses are read again: a `tailscale serve` set up later is allowed from the next page load. */
const ORIGINS_MS = 60_000;

export default defineFacet((host) => {
	const boards = new Boards(tldrawOffice);
	contribute(host, tldrawPlugin.id("frames"), (self) => {
		const origins = self.writable<string[]>([]);
		/** The facet went (a reload): an answer still on its way is dropped. */
		let ended = false;
		const read = async () => {
			const found = [...(await tldrawOffice.origins())]
				.filter(([port]) => port >= SHARE_PORTS.first && port <= SHARE_PORTS.last)
				.map(([, origin]) => origin);
			if (ended) return;
			if (found.join() !== origins.value.join()) origins.set(found);
		};
		self.open(
			async () => {
				void read();
				return setInterval(() => void read(), ORIGINS_MS);
			},
			(timer) => {
				ended = true;
				clearInterval(timer);
			},
		);
		self.contribute(
			Http,
			self.derive([origins], ([now]) => ({ csp: { "frame-src": now } })),
		);
	});
	thingServer(host, BoardKind, {
		values: [File],
		implement: ({ thing, self }) => {
			const file = File.at(self, thing);
			return {
				path: () => file.value,
				status: () => boards.status(file.value.value),
				screenshot: () => boards.screenshot(file.value.value),
				read: () => boards.read(file.value.value),
				recipes: ({ recipe }) => boards.recipes(file.value.value, recipe),
				readScript: () => boards.readScript(file.value.value),
				writeScript: ({ files }) => boards.writeScript(file.value.value, files),
				goLive: ({ link }) => boards.goLive(file.value.value, link),
				save: async () => {
					await boards.save(file.value.value);
					return null;
				},
				run: ({ code }) => boards.run(file.value.value, code),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await File.start(thing, await fileFor(input, thing), ctx);
		},
	});
});
