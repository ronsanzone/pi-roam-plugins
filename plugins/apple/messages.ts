// The texts people read.
import { applePlugin } from "./plugin.ts";

export const messages = applePlugin.messages({
	en: {
		kindTitle: "Reminders",
		view: "Reminders",
		tickRead: "Read",
		tickWrite: "Add, change and tick off",
		tickAllow: "Ask for access",
		starting: "Opening Reminders…",
		unasked: "Reminders needs your permission",
		unaskedText:
			"macOS asks once, on the screen of the Mac running Pi. With that screen in front of you, press the button, then choose Allow for “Apple for Pi”.",
		ask: "Ask on the Mac",
		asking: "The Mac is asking",
		askingText: "On the screen of the Mac running Pi, choose Allow for “Apple for Pi”.",
		refused: "Reminders isn't allowed",
		refusedText:
			"On the Mac running Pi, open System Settings › Privacy & Security › Reminders and turn on “Apple for Pi”.",
		again: "Check again",
		broken: "Reminders can't be reached",
		empty: "Nothing here",
		doneToday: "Done today",
		tickOff: (title: string) => `Tick off “${title}”`,
		repeats: "Repeats",
		today: "Today",
		tomorrow: "Tomorrow",
		yesterday: "Yesterday",
		newOne: "Add a reminder",
		add: "Add",
		list: "List",
		day: "Day",
		time: "Time",
		failed: (why: string) => `Reminders: ${why}`,
		cardMade: "Added the Reminders app",
		cardListed: "Read reminders",
		cardAdded: "Added a reminder",
		cardChanged: "Changed a reminder",
	},
});
