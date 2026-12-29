// What versions 0.2 and 0.3 stored. Kept so it comes along.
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
const TriggerV2 = union([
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
const RunV2 = obj({
	id: str(),
	due: int(),
	at: int(),
	manual: bool(),
	state: oneOf("running", "done", "failed", "stopped", "unfinished", "missed", "skipped"),
	said: str(),
	ended: nullable(int()),
	/** The conversation it ran in, where that isn't the session's own. */
	conversation: nullable(str()),
	send: nullable(Prompt),
});
const Defined = {
	action: Action,
	trigger: TriggerV2,
	/** When it stops for good. */
	expires: nullable(int()),
	/** The seconds a run may take. */
	timeout: nullable(int()),
};

export const AutomationV2 = obj({
	...Defined,
	paused: bool(),
	/** Why it paused itself; empty: it didn't. */
	why: str(),
	/** What its code keeps from run to run. */
	state: Json,
	runs: int(),
	/** Runs failed in a row. */
	failures: int(),
	/** When it is due next; `null`: never again, or paused. */
	next: nullable(int()),
	running: nullable(RunV2),
	/** Newest first. */
	history: arr(RunV2),
});
export type AutomationV2 = Static<typeof AutomationV2>;
export type StoredRunV2 = Static<typeof RunV2>;
