// The texts people read.
import { projectsPlugin } from "./plugin.ts";

export const messages = projectsPlugin.messages({
	en: {
		kindTitle: "Coordinator",
		view: "Workers",
		tickRead: "See the workers",
		tickRun: "Run workers",
		tickEdit: "Change the limit",
		openCoordinator: "Open the coordinator",
		preparing: "Making the coordinator session…",
		notHere: "Only a project's coordinator session has workers.",
		buttonNeedsLook: (count: string) => `Workers · ${count} to look at`,
		buttonWorking: (count: string) => `Workers · ${count} working`,
		none: "No workers yet. Tell the coordinator what you want done.",
		needsLook: "Needs a look",
		working: "Working",
		reported: "Reported",
		onlyProjects: "A coordinator belongs in a project.",
		limitReached: (limit: string) => `${limit} workers are at work already, which is the limit.`,
	},
});
