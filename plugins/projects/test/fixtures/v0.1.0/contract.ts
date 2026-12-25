// The coordinator kind (`ronsanzone.projects.coordinator`): one per project. It names the project's coordinator session and
// the workers that session started. Data only.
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
	type SessionId as Session,
	SessionId,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";

export const WorkersView = projectsPlugin.view("workers");

/** What a worker last came to. */
export const News = obj({
	kind: oneOf("finished", "failed", "stopped"),
	at: int({ min: 0 }),
	/** The start of its last answer, or why its run failed. */
	said: str(),
});
export type News = Static<typeof News>;

/** A message on its way to a session; its id makes a second send of it do nothing. */
export const Outgoing = obj({ id: str(), text: str() });
export type Outgoing = Static<typeof Outgoing>;

export const Worker = obj({
	session: SessionId,
	name: str(),
	/** The tool call that started it: the same call again starts nothing. */
	call: str(),
	/** Given work it has not come back from. */
	awaiting: bool(),
	last: nullable(News),
	/** `last` is not in a batch yet. */
	unheard: bool(),
	/** The newest answer and the newest failure or stop already taken in. */
	seen: obj({ answered: int(), ended: int() }),
	/** The coordinator stopped it: its stop is no news. */
	stopping: bool(),
	outgoing: arr(Outgoing),
});
export type Worker = Static<typeof Worker>;

export const Board = obj({
	coordinator: nullable(SessionId),
	limit: int({ min: 1, max: 20 }),
	workers: arr(Worker),
	/** The batch being sent to the coordinator; kept until its send is known to have landed. */
	batch: nullable(Outgoing),
	/** When the oldest news not in a batch yet was taken in, and when the last batch was put together. */
	newsAt: nullable(int()),
	batchedAt: int(),
});
export type Board = Static<typeof Board>;

export const DEFAULT_LIMIT = 4;
const Text = str({ min: 1, max: 40_000 });
const Limit = int({ min: 1, max: 20 });

const START = {
	name: str({ min: 1, max: 120 }),
	brief: Text,
	folder: opt(str({ min: 1, max: 1_000 })),
	model: opt(ModelChoice),
};
export const StartArgs = obj(START);

export const CoordinatorKind = projectsPlugin.thing("coordinator", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	override: true,
	state: { board: Board },
	methods: {
		start: method(obj({ ...START, call: str() }), obj({ session: SessionId })),
		tell: method(obj({ session: SessionId, message: Text, call: str() })),
		report: method(obj({ session: SessionId }), obj({ state: oneOf("idle", "working"), text: str() })),
		stop: method(obj({ session: SessionId }), obj({ stopped: bool() })),
		setLimit: method(obj({ limit: Limit })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["board"], atLeast: viewer },
		run: {
			label: messages.message("tickRun"),
			for: "agents",
			gives: ["read", "start", "tell", "report", "stop"],
			atLeast: participant,
		},
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setLimit"], atLeast: editor },
	},
	input: obj({ limit: opt(Limit), model: opt(ModelChoice) }),
});

export type CoordinatorId = IdOf<typeof CoordinatorKind>;
export const CoordinatorId = str<CoordinatorId>();
export type { Session };
