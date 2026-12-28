// The texts people read.
import { panesPlugin } from "./plugin.ts";

export const messages = panesPlugin.messages({
	en: {
		splitRight: "Split right",
		splitDown: "Split down",
		zoom: "Zoom",
		restore: "Leave zoom",
		behind: (count: number) => (count === 1 ? "1 pane behind" : `${count} panes behind`),
		tabs: "Open tabs",
		openTabs: (count: number) => `${count} open`,
		write: "Write",
	},
});
