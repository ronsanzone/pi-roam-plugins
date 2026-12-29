// What the Automations app reads and does beyond one automation. `BoardKind` is a fixed thing of Pi: every automation
// in short, for its admins. `Desk` is the owner's: a look ahead, and making one without an agent. Data only.
import {
	admin,
	arr,
	bool,
	type IdOf,
	int,
	method,
	nullable,
	obj,
	oneOf,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AutomationId, MakeGiven, TriggerGiven } from "./contract.ts";
import { messages } from "./messages.ts";
import { wakePlugin } from "./plugin.ts";
import { Trigger } from "./trigger.ts";

const Does = oneOf("prompt", "shell", "code");
/** An automation in short, for the list and whoever shows how all of them stand. */
export const BoardRow = obj({
	thing: AutomationId,
	workspace: WorkspaceId,
	name: str(),
	does: Does,
	/** The start of its prompt, command or code, to search in. */
	text: str(),
	trigger: Trigger,
	paused: bool(),
	next: nullable(int()),
	/** When the run under way began. */
	running: nullable(int()),
	/** When its newest run ended, and whether that failed. */
	last: nullable(obj({ at: int(), failed: bool() })),
	/** Its session is archived: nothing runs until it is back. */
	archived: bool(),
});
export type BoardRow = Static<typeof BoardRow>;

export const BoardKind = wakePlugin.thing("board", {
	version: 2,
	state: { rows: arr(BoardRow) },
	ticks: { read: { label: messages.message("tickRead"), gives: ["rows"], atLeast: admin } },
	seed: { name: "Automations", input: {} },
	input: obj({}),
});
export type BoardId = IdOf<typeof BoardKind>;

/** What the session that holds the automations made on the page is called when it is made. */
export const SHARED_SESSION = "Automations";
/** The session an automation is made in; `null`: the shared one. */
const In = nullable(WorkspaceId);
export const Desk = wakePlugin.remote("desk", {
	version: 1,
	params: {},
	hostAddress: () => Server({}),
	admission: obj({}),
	methods: {
		/** The next times `trigger` is due, and the zone they are in; or what is wrong with it. */
		preview: method(
			obj({ trigger: TriggerGiven, does: Does }),
			obj({ next: arr(int()), zone: str(), problem: str() }),
		),
		make: method(obj({ name: str({ min: 1, max: 120 }), given: MakeGiven, in: In }), obj({ thing: AutomationId })),
		/** Has the shared session's agent set up what `text` asks; answers the session. */
		ask: method(obj({ text: str({ min: 1, max: 20_000 }) }), obj({ workspace: WorkspaceId })),
	},
});
/** The page, an app of its own. */
export const AutomationsApp = wakePlugin.app("app");
