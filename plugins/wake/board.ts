// What the Automations app reads and does beyond one automation. `BoardKind` is a fixed thing of Pi: every automation
// in short, for its admins, and a way for the agents of every session to manage those of another. `Desk` is the owner's: a look ahead, and making one without an agent. Data only.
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
	opt,
	Server,
	type Static,
	str,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Address, Automation, AutomationId, ChangeGiven, MakeGiven, TriggerGiven } from "./contract.ts";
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
	/** The calls of its address that wait. */
	waiting: int(),
	/** When it ends for good. */
	expires: nullable(int()),
	/** The tool it waits for. */
	waits: nullable(str()),
	/** When the run under way began. */
	running: nullable(int()),
	/** When its newest run ended, and whether that failed. */
	last: nullable(obj({ at: int(), failed: bool() })),
	/** Its session is archived: nothing runs until it is back. */
	archived: bool(),
});
export type BoardRow = Static<typeof BoardRow>;

/** An automation as an agent of another session may see it. */
export const Elsewhere = obj({
	thing: AutomationId,
	name: str(),
	session: WorkspaceId,
	/** What its session is called. */
	sessionName: str(),
	archived: bool(),
	automation: Automation,
});
export type Elsewhere = Static<typeof Elsewhere>;
/** What may be done with an automation of another session; what is given is done in this order. */
export const Act = obj({
	change: opt(ChangeGiven),
	name: opt(str({ min: 1, max: 120 })),
	paused: opt(bool()),
	run: opt(bool()),
	stop: opt(bool()),
	remove: opt(bool()),
});
export type Act = Static<typeof Act>;

export const BoardKind = wakePlugin.thing("board", {
	version: 4,
	state: { rows: arr(BoardRow) },
	methods: {
		/** All of them, without what their code keeps and with the newest run alone. */
		every: method(obj({}), arr(Elsewhere)),
		/** One whole; `null`: there is none, or its session has nothing to do with the others'. */
		one: method(obj({ thing: AutomationId }), nullable(Elsewhere)),
		act: method(obj({ thing: AutomationId, act: Act })),
		/** Its address (`AutomationKind.address`). */
		address: method(obj({ thing: AutomationId, renew: opt(bool()) }), Address),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["rows"], atLeast: admin },
		// It comes down from Pi to every session, as agent to agent's does: by that any agent may ask another to do the
		// same. Hidden in a session, its agents neither reach the others' automations nor are theirs reached.
		manage: {
			label: messages.message("tickManage"),
			for: "agents",
			gives: ["every", "one", "act", "address"],
			atLeast: viewer,
		},
	},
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
