// Stands in for the helper, with made-up reminders: the same lines in and out, nothing of this Mac's. `MADE_UP_ACCESS`
// starts it before the question.
import { createInterface } from "node:readline";

const day = (away, time = "") => {
	const at = new Date();
	at.setDate(at.getDate() + away);
	const two = (n) => String(n).padStart(2, "0");
	return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}${time}`;
};
let access = process.env.MADE_UP_ACCESS ?? "allowed";
const lists = [
	{ id: "home", name: "Home", color: "#1badf8", writable: true },
	{ id: "work", name: "Work", color: "#ff9500", writable: true },
	{ id: "trip", name: "Trip to Lisbon", color: "#63da38", writable: true },
	{ id: "books", name: "Books", color: "#cc73e1", writable: true },
];
let next = 0;
const made = (list, title, due = null, more = {}) => ({
	id: `r${++next}`,
	list,
	title,
	notes: "",
	due,
	repeats: false,
	done: false,
	...more,
});
const reminders = [
	made("home", "Water the plants", day(0, "T18:30"), { repeats: true }),
	made("home", "Call the plumber", day(-1, "T09:00"), { notes: "The tap in the kitchen still drips" }),
	made("home", "Buy light bulbs"),
	made("work", "Send the slides to Maya", day(1)),
	made("work", "Book a room for the review", day(4, "T10:00")),
	made("trip", "Renew the passport", day(24)),
	made("trip", "Find a place near the river"),
	made("home", "Take out the recycling", day(0), { done: true }),
];

const say = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);
const answers = {
	read: () =>
		access === "allowed" ? { access, lists, usual: "home", reminders } : { access, lists: [], usual: null, reminders: [] },
	ask: () => {
		access = "allowed";
		return access;
	},
	add: (given) => {
		const reminder = made(given.list ?? "home", given.title, given.due ?? null, { notes: given.notes ?? "" });
		reminders.push(reminder);
		return reminder;
	},
	change: ({ id, ...given }) => {
		const reminder = reminders.find((each) => each.id === id);
		if (reminder === undefined) throw new Error("that reminder is gone");
		return Object.assign(reminder, given);
	},
};
createInterface({ input: process.stdin }).on("line", (line) => {
	const { id, method, params } = JSON.parse(line);
	try {
		say({ id, result: answers[method](params) });
		if (method !== "read") say({ event: "changed" });
	} catch (error) {
		say({ id, error: error.message });
	}
});
