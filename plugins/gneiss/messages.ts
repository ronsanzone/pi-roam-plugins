// The texts people read outside the map itself.
import { gneissPlugin } from "./plugin.ts";

export const messages = gneissPlugin.messages({
	en: {
		title: "Map",
		tools: "Map tools",
		reply: "Answer a note",
		tour: "Write a tour",
		explain: "Write an explainer",
		show: "Show a place on the map",
		askedFilm: "Make an explainer of this change",
		loading: "Opening the map…",
		nowhere: "This session works in no folder.",
		onlyPeople: "Only a person sends notes.",
		onlyReaders: "Only a reader says what it found.",
		mayNotSend: "You may not send to this session's agent.",
		noMachine: "Needs Use on this machine.",
		noReview: "This review is not there any more.",
		cardReady: "Said a change is ready for review",
		cardReadying: "Checking the change for review",
		cardReadyMany: (count: number) => (count === 1 ? "Said a change is ready" : `Said ${count} changes are ready`),
		cardFirst: "Review",
		cardAgain: (round: number) => `Round ${round}`,
		cardOpen: "Open review",
	},
});
