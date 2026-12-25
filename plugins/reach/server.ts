// The devices of each person, what agents send to the owner's, and the script that shows what arrives.
import { createHash } from "node:crypto";
import {
	allow,
	BACKGROUND_CONTEXT,
	constant,
	contribute,
	defineFacet,
	deny,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { Http, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MyDevices, type Notice, NoticesKind, WORKER_PATH } from "./contract.ts";
import { DEFAULT_QUIET, Notices, SETTINGS, serveNotices } from "./notices-store.ts";
import { attempt, serveOutbox } from "./outbox.ts";
import { reachPlugin } from "./plugin.ts";
import { sendPush, validateSubscription } from "./push.ts";
import { dueAt, HOURLY } from "./rules.ts";
import { Devices, SIGNING, serveStore } from "./store.ts";
import { WORKER_SCRIPT } from "./worker-script.ts";

const NOT_PERSON = deny("reach: only a person has devices");

export default defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	serveStore(host);
	serveNotices(host);
	serveOutbox(host);
	thingServer(host, NoticesKind, {
		implement: ({ self, caller }) => {
			const store = self.get(Notices, {});
			const runtime = self.registry(ServerRuntime);
			return {
				quiet: () =>
					self.derive(
						[self.liveQuery(store.settings.one, { id: SETTINGS }, { first: 1 })],
						([{ rows }]) => rows[0]?.quiet ?? DEFAULT_QUIET(),
					),
				log: () =>
					self.derive([self.liveQuery(store.log.newest, { kind: "notice" }, { first: 30 })], ([{ rows }]) => [
						...rows,
					]),
				setQuiet: (quiet, ctx) => store.setQuiet(quiet, ctx),
				say: async ({ title, text, urgency, call }, ctx) => {
					if (caller.kind !== "agent") throw forbidden("Only a session's agent sends these.");
					const now = Date.now();
					const notice: Notice = {
						id: createHash("sha256").update(`${caller.session}:${call}`).digest("base64url").slice(0, 32),
						session: caller.session,
						title,
						text,
						urgency,
						state: "waiting",
						at: now,
						due: dueAt(urgency, now, await store.quiet({}, ctx)),
						tries: 0,
						sent: null,
					};
					const kept = await store.add(notice, ctx);
					if (kept === null)
						throw invalid("args", `reach: this session sent ${HOURLY} notifications this hour, the most it may`);
					// Known already, or for later: nothing to send now. A failure here is the outbox's to try again.
					if (kept.state !== "waiting" || kept.due > now || kept.at !== now)
						return { state: kept.state, due: kept.due };
					const after = await runtime.value.host.root((root) => attempt(kept, root), ctx).catch(() => kept);
					return { state: after.state, due: after.due };
				},
			};
		},
	});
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
