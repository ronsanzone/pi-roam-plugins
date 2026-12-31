// The reminders kind (`ronsanzone.apple.reminders`): the Reminders of the Mac running Pi, in the place it lives in. It
// keeps nothing itself, so removing it touches no reminder. Data only.
import {
	arr,
	bool,
	editor,
	type IdOf,
	method,
	nullable,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { applePlugin } from "./plugin.ts";

export const RemindersView = applePlugin.view("reminders");

export const List = obj({ id: str(), name: str(), color: str(), writable: bool() });
export type List = Static<typeof List>;

export const Reminder = obj({
	id: str(),
	list: str(),
	title: str(),
	notes: str(),
	/** `2027-01-08` for a day, `2027-01-08T15:00` for a time on it, as the Mac's clock has it. */
	due: nullable(str()),
	repeats: bool(),
	done: bool(),
});
export type Reminder = Static<typeof Reminder>;

export const Board = obj({
	/** `asking`: macOS has the question on the Mac's screen. `broken`: `trouble` says why. */
	access: oneOf("starting", "unasked", "asking", "refused", "allowed", "broken"),
	trouble: str(),
	lists: arr(List),
	/** The list a new one goes to when none is named. */
	usual: nullable(str()),
	/** What is open, and what was ticked off today. */
	reminders: arr(Reminder),
});
export type Board = Static<typeof Board>;

export const Due = str({ pattern: "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2})?$" });
const Title = str({ min: 1, max: 1_000 });
const Notes = str({ max: 20_000 });
export const NewReminder = obj({ title: Title, notes: opt(Notes), due: opt(Due), list: opt(str()) });
/** What is named changes, the rest stays; `due: null` takes the date away. */
export const Change = obj({
	id: str(),
	title: opt(Title),
	notes: opt(Notes),
	due: opt(nullable(Due)),
	list: opt(str()),
	done: opt(bool()),
});

export const RemindersKind = applePlugin.thing("reminders", {
	version: 1,
	make: { atLeast: editor },
	state: { board: Board },
	methods: {
		/** As they are now, asked of the Mac. */
		look: method(obj({}), Board),
		add: method(NewReminder, Reminder),
		change: method(Change, Reminder),
		/** Has macOS put its question on the Mac's screen; the board says what came of it. */
		ask: method(obj({})),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["board", "look"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "add", "change"], atLeast: participant },
		allow: { label: messages.message("tickAllow"), for: "people", gives: ["read", "ask"], atLeast: editor },
	},
	input: obj({}),
});
export type RemindersId = IdOf<typeof RemindersKind>;
