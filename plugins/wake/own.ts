// Between the server and a session's worker: a job, done there. It is asked for under its id, as often as it takes to
// hear what it came to: the worker does it once.
import {
	bool,
	int,
	method,
	nullable,
	obj,
	oneOf,
	opt,
	Session,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { Action, AutomationId, Json } from "./contract.ts";
import { wakePlugin } from "./plugin.ts";

export const Job = obj({
	id: str(),
	automation: AutomationId,
	name: str(),
	action: Action,
	/** A prompt as the agent reads it. */
	text: str(),
	/** The transcript entry of a prompt to the session's own agent (`Woken`). */
	entry: opt(Json),
	/** The text of the call that started a command, for its variable. */
	event: opt(str()),
	/** What code reads as `input`. */
	input: Json,
	/** When the run is cut off. */
	until: nullable(int()),
});
export type Job = Static<typeof Job>;

/** Where a run runs, where that isn't the session's own conversation, and the entry it begins at. */
export const Begun = obj({ conversation: nullable(str()), entry: nullable(int()) });
export type Begun = Static<typeof Begun>;
export const Ended = obj({
	state: oneOf("done", "failed", "stopped"),
	said: str(),
	/** What code answered (`CodeResult`). */
	result: opt(Json),
});
export type Ended = Static<typeof Ended>;

const One = obj({ id: str() });
export const Runner = wakePlugin.remote("runner", {
	version: 3,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Starts a job, if it isn't yet. */
		start: method(Job, Begun),
		/** What a job came to, started if it isn't yet. */
		finish: method(Job, Ended),
		/** Stops a job under way; `false`: there is nothing of it to stop. */
		stop: method(One, bool()),
		/** The server has heard what a job came to: it won't ask again. */
		forget: method(One),
		/** Tells the session's people that an automation needs one of them: in its transcript, and by Reach if it is there. */
		tell: method(obj({ id: str(), automation: AutomationId, name: str(), why: str(), said: str() })),
		/** An automation was deleted. */
		gone: method(obj({ automation: AutomationId })),
	},
});
