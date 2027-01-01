// What versions 0.4 and 0.5 stored. Kept so it comes along.
import {
	arr,
	bool,
	int,
	type JsonValue,
	nullable,
	obj,
	oneOf,
	opt,
	type Schema,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";

const Json = unknown() as Schema<JsonValue>;
const Zone = str({ min: 1, max: 100 });
const At = str({ pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$" });
const CronText = str({ min: 9, max: 200 });
const Seconds = int({ min: 15, max: 31 * 24 * 60 * 60 });
const TriggerV3 = union([
	obj({ kind: oneOf("once"), at: At, zone: Zone }),
	/** Every `seconds`, from when it was set. */
	obj({ kind: oneOf("every"), seconds: Seconds }),
	obj({ kind: oneOf("cron"), cron: CronText, zone: Zone }),
]);
const Target = union([obj({ kind: oneOf("session") }), obj({ kind: oneOf("fresh"), model: opt(ModelChoice) })]);
const Text = str({ min: 1, max: 20_000 });
const Prompt = obj({ prompt: Text, to: Target });
const Action = union([
	obj({ kind: oneOf("prompt"), prompt: Text, to: Target }),
	obj({ kind: oneOf("shell"), command: Text }),
	obj({ kind: oneOf("code"), code: str({ min: 1, max: 60_000 }) }),
]);
const RunV3 = obj({
	id: str(),
	due: int(),
	at: int(),
	leg: int(),
	manual: bool(),
	state: oneOf("running", "done", "failed", "stopped", "unfinished"),
	said: str(),
	ended: nullable(int()),
	/** The conversation it ran in, where that isn't the session's own. */
	conversation: nullable(str()),
	entry: nullable(int()),
	send: nullable(Prompt),
	skipped: int(),
	missed: int(),
});
const Defined = {
	action: Action,
	trigger: TriggerV3,
	/** When it stops for good. */
	expires: nullable(int()),
	/** The seconds a run may take. */
	timeout: nullable(int()),
};

export const AutomationV3 = obj({
	...Defined,
	paused: bool(),
	/** Why it paused itself; empty: it didn't. */
	why: str(),
	/** What its code keeps from run to run. */
	state: Json,
	runs: int(),
	/** Runs failed in a row. */
	failures: int(),
	missed: int(),
	/** When it is due next; `null`: never again, or paused. */
	next: nullable(int()),
	running: nullable(RunV3),
	/** Newest first. */
	history: arr(RunV3),
});
export type AutomationV3 = Static<typeof AutomationV3>;
export type StoredRunV3 = Static<typeof RunV3>;
