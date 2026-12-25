// The texts people read.
import { wakePlugin } from "./plugin.ts";

export const messages = wakePlugin.messages({
	en: {
		kindTitle: "Routine",
		tickRead: "See when it runs and how its runs went",
		tickEdit: "Change, pause and run it",
		onlySessions: "A routine belongs in a session.",
		tooMany: (max: string) => `This session has ${max} routines already, which is the limit.`,
		busy: "Its last run is still under way.",

		when: "Runs",
		onDays: (days: string, time: string) => `${days} at ${time}`,
		everyDay: "Every day",
		weekdays: "Weekdays",
		weekends: "Weekends",
		everyMinutes: (minutes: string) => `Every ${minutes} minutes`,
		everyHours: (hours: string) => (hours === "1" ? "Every hour" : `Every ${hours} hours`),
		onceAt: (at: string) => `Once, ${at}`,
		zone: "Time zone",
		next: "Next run",
		never: "None",
		pausedWord: "Paused",
		on: "On",
		onHint: "Off, it keeps its schedule and history and runs nothing.",
		runNow: "Run now",
		instruction: "What it does",
		changeHint: "To change it, tell the agent in this session.",
		history: "Past runs",
		noRuns: "It hasn't run yet.",
		byHand: "By hand",

		sending: "Starting",
		waiting: "Running",
		done: "Done",
		failed: "Failed",
		stopped: "Stopped",
		unfinished: "No answer",
		missed: "Missed",
		skipped: "Skipped",
		missedWhy: "It came due while Roam wasn't running, too long ago to run late.",
		skippedWhy: "The run before it was still under way.",
		unfinishedWhy: "The agent didn't finish within six hours.",

		ranLate: (minutes: string) => `${minutes} minutes late`,
		showInstruction: "Show what it was asked",

		cardMade: "Set up a routine",
		cardListed: "Looked at the routines",
		cardChanged: "Changed a routine",
		cardRan: "Ran a routine",
	},
});
