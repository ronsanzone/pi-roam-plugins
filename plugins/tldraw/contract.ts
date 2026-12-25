// The board kind (`ronsanzone.tldraw.board`): one `.tldraw` file on this Mac, shown and edited through the tldraw office
// desktop app. Read looks at it, Draw edits it by hand, Script runs code on its canvas. Data only.
import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nullable,
	obj,
	oneOf,
	opt,
	participant,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { tldrawPlugin } from "./plugin.ts";

/** A board's one view. */
export const BoardView = tldrawPlugin.view("board");

/** How a board stands in the desktop app now. */
export const Status = obj({
	/** `missing`: not installed; `stopped`: installed, not running. */
	app: oneOf("missing", "stopped", "running"),
	open: bool(),
	/** Shared by the app, which is what a pane frames; the app shares one board at a time. */
	live: bool(),
	unsaved: bool(),
	/** Which share is live (no secret), so a pane knows its link went; null when this plugin holds no link to it. */
	share: nullable(str()),
	/** Another board that is live now, by name. */
	other: nullable(str()),
});

export const Live = obj({ url: str(), share: str() });
export const Screenshot = obj({ data: str(), mimeType: str(), width: int(), height: int() });
export const RunAnswer = obj({ json: str() });

/** A file of a board's script, by its path in the script's folder; writing `null` deletes it. */
const ScriptPath = str({ min: 1, max: 300 });
export const ScriptChange = obj({ path: ScriptPath, content: nullable(str({ max: 500_000 })) });
export const Script = obj({
	/** `none`: the board has no script; `pending`: written, not taken up by the app yet. */
	state: oneOf("none", "applied", "pending", "error"),
	error: nullable(str()),
	files: arr(obj({ path: str(), content: str() })),
});

/** What a make takes: a file to open, or a name for a new one. */
export const BoardInput = obj({
	path: opt(str({ min: 1, max: 1_000 })),
	name: opt(str({ min: 1, max: 200 })),
});

export const BoardKind = tldrawPlugin.thing("board", {
	version: 1,
	make: { atLeast: editor },
	state: { path: str() },
	methods: {
		status: method(obj({}), Status),
		/** The canvas as a picture; opens the file in the app when needed. */
		screenshot: method(obj({}), Screenshot),
		/** The current page's shapes, bindings and comments, as JSON. */
		read: method(obj({}), RunAnswer),
		/** The app's own worked examples: their list, or one's text by its id. */
		recipes: method(obj({ recipe: opt(str({ min: 1, max: 200 })) }), RunAnswer),
		readScript: method(obj({}), Script),
		/** Starts the app, opens the file, shares it; the answer's link lets its holder edit the board. */
		goLive: method(obj({ link: opt(str({ max: 2_000 })) }), Live),
		save: method(obj({})),
		/** Runs JavaScript against the live editor, then saves. */
		writeScript: method(obj({ files: arr(ScriptChange, { min: 1, max: 50 }) }), Script),
		run: method(obj({ code: str({ min: 1, max: 200_000 }) }), RunAnswer),
	},
	ticks: {
		look: {
			label: messages.message("tickLook"),
			gives: ["path", "status", "screenshot", "read", "recipes", "readScript"],
			atLeast: viewer,
		},
		draw: { label: messages.message("tickDraw"), gives: ["look", "goLive", "save"], atLeast: participant },
		script: { label: messages.message("tickScript"), gives: ["draw", "run", "writeScript"], atLeast: editor },
	},
	input: BoardInput,
});

export type BoardId = IdOf<typeof BoardKind>;
export const BoardId = str<BoardId>();
