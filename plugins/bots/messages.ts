// The texts people read.
import { botsPlugin } from "./plugin.ts";

export const messages = botsPlugin.messages({
	en: {
		bots: "Bots",
		projects: "Projects",
		chats: "Chats",

		showAsBot: "Show as a bot",
		showAsProject: "Show as a project",
		notReady: "Not ready yet. Try again in a moment.",
		newChat: "New chat",
		settings: "Settings",
		actions: (name: string) => `Actions for ${name}`,
		showChats: (name: string) => `Show ${name}’s chats`,
		hideChats: (name: string) => `Hide ${name}’s chats`,
		more: (count: string) => `${count} more`,
		fewer: "Show fewer",
		open: (name: string) => `Open ${name}’s apps`,
		chatWith: (name: string) => `Chat with ${name}`,
		goTo: (name: string) => `Go to ${name}`,

		working: "Working",
		workingMore: (name: string, more: string) => `${name} + ${more}`,
		answer: "Has an answer for you",
		answerIn: (name: string) => `Answer in ${name}`,
		failed: "Stopped",
		failedIn: (name: string) => `Stopped in ${name}`,
		free: "Free",
		quiet: "Quiet",

		thinking: "Thinking…",
		stopped: "I stopped before I was done.",
	},
});
