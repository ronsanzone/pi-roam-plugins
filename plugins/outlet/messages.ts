// The texts people read.
import { outletPlugin } from "./plugin.ts";

export const messages = outletPlugin.messages({
	en: {
		tickRead: "See the app connected to this session",
		tickUse: "Use the app's tools",
		wants: (app: string) => `${app} wants to use this Pi`,
		overTailscale: (login: string) => `From another device, over Tailscale as ${login}`,
		code: "Code",
		allow: "Allow",
		refuse: "Refuse",
	},
});
