// Notifications on the owner's own devices, encrypted for each. They open Roam; nothing is answered on them.
import { Things } from "@earendil-works/pi-roam/v1/server";
import type { Outcome, Provider } from "./provider.ts";
import { sendPush } from "./push.ts";
import { Devices } from "./store.ts";

/** What came of a send, by each device's answer from its push service (0: not reached). One device is enough. */
export function outcomeOf(statuses: readonly number[]): Outcome {
	if (statuses.length === 0) return "nowhere";
	if (statuses.some((status) => status >= 200 && status < 300)) return "sent";
	return statuses.some((status) => status === 0 || status === 429 || status >= 500) ? "again" : "refused";
}

export const push: Provider = {
	send: async ({ id, session, title, text, urgency }, _line, root) => {
		const person = await (await root.get(Things, {})).owner({}, root);
		const devices = await root.get(Devices, {});
		const [keys, rows] = [await devices.keys({}, root), await devices.all({ person }, root)];
		// The same one sent again replaces itself on the device.
		const message = { title, body: text, url: `/at/w/${session}`, tag: id };
		const statuses = await Promise.all(
			rows.map(async ({ id: device, subscription }) => {
				const status = await sendPush(subscription, message, keys, {
					urgency: urgency === "now" ? "high" : "normal",
				}).catch(() => 0);
				await devices.tried({ id: device, at: Date.now(), status }, root);
				return status;
			}),
		);
		return { outcome: outcomeOf(statuses) };
	},
};
