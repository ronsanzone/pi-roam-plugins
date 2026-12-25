// The devices of each person, sends to them, and the script that shows what arrives.
import {
	allow,
	BACKGROUND_CONTEXT,
	constant,
	contribute,
	defineFacet,
	deny,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { Http, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { MyDevices, WORKER_PATH } from "./contract.ts";
import { reachPlugin } from "./plugin.ts";
import { sendPush, validateSubscription } from "./push.ts";
import { Devices, SIGNING, serveStore } from "./store.ts";
import { WORKER_SCRIPT } from "./worker-script.ts";

const NOT_PERSON = deny("reach: only a person has devices");

export default defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	serveStore(host);
	contribute(host, reachPlugin.id("worker"), (self) => {
		const store = self.get(Devices, {});
		// Made before anyone asks: a phone allows notifications only right at a press.
		self.open(
			async (ctx) => {
				await store.keys({}, ctx);
			},
			() => {},
		);
		const bytes = new TextEncoder().encode(WORKER_SCRIPT);
		self.contribute(Http, {
			routes: {
				// The browser asks for it by itself, without the page's sign-in; it holds nothing of anyone's.
				[`GET ${WORKER_PATH}`]: {
					public: true,
					handler: async () => ({
						kind: "bytes",
						mime: "text/javascript",
						size: bytes.length,
						read: async (offset, length) => bytes.subarray(offset, offset + length),
						headers: { "Cache-Control": "no-cache" },
					}),
				},
			},
		});
	});
	host.serve(
		MyDevices,
		(_params, _principal, { person }, self) => {
			const store = self.get(Devices, {});
			const runtime = self.registry(ServerRuntime);
			const rows = self.liveQuery(store.of.person, { person }, { first: 20 });
			const signing = self.liveQuery(store.signing.one, { id: SIGNING }, { first: 1 });
			return {
				publicKey: self.derive([signing], ([{ rows }]) => rows[0]?.publicKey ?? ""),
				devices: self.derive([rows], ([{ rows }]) => rows.map(({ device }) => device)),
				add: async ({ subscription, label }, ctx) => {
					try {
						validateSubscription(subscription);
					} catch (error) {
						throw invalid("args", `reach: ${(error as Error).message}`);
					}
					const id = uuidv7();
					const device = { id, label, addedAt: Date.now(), last: null };
					return store.add({ id, person, subscription, device }, ctx);
				},
				remove: ({ id }, ctx) => store.remove({ id, person }, ctx),
				test: async ({ id, seconds }, ctx) => {
					if ((await store.one({ id, person }, ctx)) === null)
						throw invalid("args", "reach: this device is not on");
					const send = () =>
						runtime.value.host.root(async (root) => {
							const devices = await root.get(Devices, {});
							const row = await devices.one({ id, person }, root);
							if (row === null) return;
							const message = {
								title: "Pi Roam can reach you",
								body: "This is the test you asked for. Tap it to open Roam.",
								url: "/",
								tag: "reach-test",
							};
							const status = await sendPush(row.subscription, message, await devices.keys({}, root), {
								urgency: "high",
							}).catch((error: unknown) => {
								console.error("ronsanzone.reach: a push service wasn't reached", error);
								return 0;
							});
							await devices.tried({ id, at: Date.now(), status }, root);
						}, BACKGROUND_CONTEXT);
					setTimeout(
						() => void send().catch((error) => console.error("ronsanzone.reach: a test failed", error)),
						seconds * 1_000,
					);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
		},
	);
});
