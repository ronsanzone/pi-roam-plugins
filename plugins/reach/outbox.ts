// The outbox: a notification is stored before it is sent, tried at once when it is due and again after a failure, also
// after a restart. No model takes part.
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import type { Notice } from "./contract.ts";
import { Notices } from "./notices-store.ts";
import { reachPlugin } from "./plugin.ts";
import { type PushMessage, sendPush, type Urgency } from "./push.ts";
import { triedAt } from "./rules.ts";
import { Devices } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;
const TICK = () => Number(process.env.RONSANZONE_REACH_TICK_MS) || 10_000;

/** Sends `message` to each of a person's devices; each one's answer from its push service. */
export type Deliver = (message: PushMessage, urgency: Urgency, root: Root) => Promise<readonly number[]>;

/** To the devices of the Pi's owner. */
const toOwner: Deliver = async (message, urgency, root) => {
	const person = await (await root.get(Things, {})).owner({}, root);
	const devices = await root.get(Devices, {});
	const [keys, rows] = [await devices.keys({}, root), await devices.all({ person }, root)];
	return Promise.all(
		rows.map(async ({ id, subscription }) => {
			const status = await sendPush(subscription, message, keys, { urgency }).catch(() => 0);
			await devices.tried({ id, at: Date.now(), status }, root);
			return status;
		}),
	);
};

/** Tries `notice` once; as it is after it. */
export async function attempt(notice: Notice, root: Root, deliver: Deliver = toOwner): Promise<Notice> {
	const message = {
		title: notice.title,
		body: notice.text,
		url: `/at/w/${notice.session}`,
		// The same one sent again replaces itself on the device.
		tag: notice.id,
	};
	const statuses = await deliver(message, notice.urgency === "now" ? "high" : "normal", root);
	const after = triedAt(notice, statuses, Date.now());
	await (await root.get(Notices, {})).put(after, root);
	return after;
}

export function serveOutbox(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, reachPlugin.id("outbox"), (self) => {
		const runtime = self.registry(ServerRuntime);
		let looking = false;
		let over = false;
		const look = async () => {
			if (looking) return;
			looking = true;
			try {
				await runtime.value.host.root(async (root) => {
					const waiting = await (await root.get(Notices, {})).waiting({}, root);
					for (const notice of waiting) if (notice.due <= Date.now()) await attempt(notice, root as Root);
				}, BACKGROUND_CONTEXT);
			} catch (error) {
				if (!over && (error as { code?: unknown }).code !== "released")
					console.error("ronsanzone.reach: a look at the outbox failed; the next one tries again", error);
			} finally {
				looking = false;
			}
		};
		self.open(
			async () => setInterval(() => void look(), TICK()),
			(timer) => {
				over = true;
				clearInterval(timer);
			},
		);
	});
}
