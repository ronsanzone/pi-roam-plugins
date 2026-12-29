// What version 0.1 stored: an instruction, and when the session's agent was woken with it. Kept so it comes along.
import { arr, bool, int, nullable, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const Time = str({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" });
const Zone = str({ min: 1, max: 100 });

const Schedule = union([
	/** At `time` on each of `days`. */
	obj({ kind: oneOf("days"), days: arr(oneOf(...DAYS), { min: 1, max: 7 }), time: Time, zone: Zone }),
	/** Every `minutes`, from when it was set. */
	obj({ kind: oneOf("every"), minutes: int({ min: 5, max: 7 * 24 * 60 }) }),
	/** Once, at the wall-clock time `at`. */
	obj({
		kind: oneOf("once"),
		at: str({ pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$" }),
		zone: Zone,
	}),
]);

export const RunV1 = obj({
	id: str(),
	due: int(),
	at: int(),
	/** When the session had it. */
	sent: nullable(int()),
	manual: bool(),
	state: oneOf("sending", "waiting", "done", "failed", "stopped", "unfinished", "missed", "skipped"),
	said: str(),
	ended: nullable(int()),
});
export type RunV1 = Static<typeof RunV1>;

export const RoutineV1 = obj({
	instruction: str(),
	schedule: Schedule,
	paused: bool(),
	/** When it is due next; `null`: never again, or paused. */
	next: nullable(int()),
	running: nullable(RunV1),
	/** Newest first. */
	history: arr(RunV1),
});
export type RoutineV1 = Static<typeof RoutineV1>;
