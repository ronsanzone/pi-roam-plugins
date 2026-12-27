// When a version 1 routine ran.
import { arr, int, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const Time = str({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" });
const Zone = str({ min: 1, max: 100 });

/** The shortest time between two runs of an interval, and the longest, in minutes. */
export const EVERY_MIN = 5;
export const EVERY_MAX = 7 * 24 * 60;

export const Schedule = union([
	/** At `time` on each of `days`. */
	obj({ kind: oneOf("days"), days: arr(oneOf(...DAYS), { min: 1, max: 7 }), time: Time, zone: Zone }),
	/** Every `minutes`, from when it was set. */
	obj({ kind: oneOf("every"), minutes: int({ min: EVERY_MIN, max: EVERY_MAX }) }),
	/** Once, at the wall-clock time `at`. */
	obj({
		kind: oneOf("once"),
		at: str({ pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$" }),
		zone: Zone,
	}),
]);
export type Schedule = Static<typeof Schedule>;
