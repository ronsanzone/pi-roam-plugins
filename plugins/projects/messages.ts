// The texts people read.
import { projectsPlugin } from "./plugin.ts";

const s = (count: number) => (count === 1 ? "" : "s");
/** `text` as the first or a later part of a run's summary line. */
const at = (place: "first" | "later", text: string) =>
	place === "first" ? `${text[0]?.toUpperCase()}${text.slice(1)}` : text;

export const messages = projectsPlugin.messages({
	en: {
		kindTitle: "Coordinator",
		tickRead: "See goals and workers",
		tickRun: "Run workers",
		tickSteer: "Start suggested work",
		tickEdit: "Change the goal line and the limit",
		onlyProjects: "A coordinator belongs in a project.",
		limitReached: (limit: string) => `${limit} workers are at work already, which is the limit.`,

		overview: "Overview",
		openOverview: "Open the Overview",
		worker: "Worker",
		notHere: "Only a project's coordinator session has an Overview.",
		needsYou: "Needs you",
		inProgress: "In progress",
		suggested: "Suggested",
		done: "Done",
		workingCount: (count: string) => `${count} working`,
		workingLimit: (count: string) => `${count} working, the limit`,
		noneWorking: "none working",
		showAll: (count: string) => `Show ${count} more`,
		earlier: (count: string) => `${count} earlier`,
		next: (step: string) => `Next: ${step}`,
		notStarted: "Not started",
		doneWhen: (done: string) => `Done when: ${done}`,
		dropped: "Dropped",
		nothingYet: "Nothing started yet",
		howItWorks:
			"Tell the coordinator what you want done. It starts a worker for each piece and is woken when one finishes, fails or stops. Goals, workers and questions for you show here.",

		aim: "Goal",
		addAim: "Add a goal for the project",
		changeAim: (aim: string) => `${aim}. Change the project's goal`,
		aimHint: "What is this project for? One line the coordinator keeps working toward. You can leave it empty.",
		save: "Save",
		cancel: "Cancel",

		statusNeedsYou: (count: string) => `${count} need${count === "1" ? "s" : ""} you`,
		statusFailed: (count: string) => `${count} failed`,
		allDone: "All done",

		showMore: "Show more",
		showLess: "Show less",
		forGoal: (title: string) => `Goal: ${title}`,
		openFull: "Open in full",
		starting: "Getting started",
		workingWord: "Working",
		finishedWord: "Finished",
		failedWord: "Failed",
		stoppedWord: "Stopped",
		finishedLower: "finished",
		failedLower: "failed",
		stoppedLower: "stopped",
		andMore: (count: string) => `and ${count} more`,
		stalled: (title: string) => `Nothing is moving on “${title}”.`,

		start: "Start",
		startBoth: "Start both",
		startAll: (count: string) => `Start all ${count}`,
		started: "Started",
		dismiss: "Dismiss",
		dismissed: "Dismissed",
		pressedStart: (titles: readonly string[]) => `Start: ${titles.join(", ")}`,

		starterSuggest: "Suggest where to start",
		starterSideBySide: "Run tasks side by side",
		starterGoal: "Set a goal and work toward it",
		starterTextSuggest: "Look at this project and suggest three things worth doing first. Don't start anything yet.",
		starterTextSideBySide: "Do these side by side, one worker each:\n- ",
		starterTextGoal: "The goal: ",

		cardStarted: "Started a worker",
		cardStarting: "Starting a worker",
		cardStartedNamed: (name: string) => `Started ${name}`,
		cardStartingNamed: (name: string) => `Starting ${name}`,
		cardTold: "Told a worker",
		cardGoal: "Updated a goal",
		cardOffered: "Suggested work",
		cardListed: "Looked at the workers",
		cardRead: "Read a worker's report",
		cardStopped: "Stopped a worker",
		cardNoted: "Said what it does",
		sumStarted: (count: number, place: "first" | "later") => at(place, `started ${count} worker${s(count)}`),
		sumTold: (count: number, place: "first" | "later") => at(place, `told ${count} worker${s(count)}`),
		sumGoals: (count: number, place: "first" | "later") => at(place, `updated ${count} goal${s(count)}`),
		sumOffered: (_count: number, place: "first" | "later") => at(place, "suggested work"),
		sumOther: (_count: number, place: "first" | "later") => at(place, "checked on the workers"),
	},
});
