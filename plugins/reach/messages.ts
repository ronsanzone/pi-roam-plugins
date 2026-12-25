// The texts people read.
import { reachPlugin } from "./plugin.ts";

export const messages = reachPlugin.messages({
	en: {
		section: "Notifications",
		thisDevice: "This device",
		turnOn: "Allow notifications here",
		turnOnHint: "Your phone or browser asks you to confirm.",
		isOn: "On",
		test: "Send a test in 10 seconds",
		testHint: "Lock your phone or leave Roam to see it arrive.",
		testSent: "On its way: lock your phone now.",
		turnOff: "Turn off here",
		others: "Your devices",
		remove: "Turn off",
		added: (when: string) => `Added ${when}`,
		neverSent: "Nothing sent yet",
		arrived: (when: string) => `Last sent ${when}`,
		refused: (when: string, status: string) => `The push service refused the last one (${status}), ${when}`,
		unreached: (when: string) => `The push service wasn't reached, ${when}`,
		insecure: "Notifications need Roam's https address. Open Roam through its Tailscale address on this device.",
		homeScreen:
			"On an iPhone or iPad, add Roam to the home screen first (Share, then Add to Home Screen), and open it from there.",
		unsupported: "This browser can't receive notifications.",
		blocked: "Notifications are blocked for Roam on this device. Allow them in its settings, then come back.",
		dismissed: "Notifications weren't allowed. Press again to be asked again.",
	},
});
