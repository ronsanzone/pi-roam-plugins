// Between the server and a session's worker: one run, done there. A run is asked for under its id, as often as it takes
// to hear what it came to: the worker does it once.
import {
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
import { Action, Json, RoutineId } from "./contract.ts";
import { wakePlugin } from "./plugin.ts";

export const Job = obj({
	id: str(),
	automation: RoutineId,
	name: str(),
	action: Action,
	/** A prompt as the agent reads it. */
	text: str(),
	/** The transcript entry of a prompt to the session's own agent (`Woken`). */
	entry: opt(Json),
	/** What code reads as `input`. */
	input: Json,
	/** When the run is cut off. */
	until: nullable(int()),
});
export type Job = Static<typeof Job>;

export const Ended = obj({
	state: oneOf("done", "failed", "stopped"),
	said: str(),
	conversation: nullable(str()),
	/** What code answered (`CodeResult`). */
	result: opt(Json),
});
export type Ended = Static<typeof Ended>;

export const Runner = wakePlugin.remote("runner", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { run: method(Job, Ended), stop: method(obj({ id: str() })) },
});
