// The address of an automation that is started by a call: `POST /x/ronsanzone.wake/run/<key>`, from a git hook, a build or
// a Shortcut. Whoever has the key may call, from anywhere this Pi is reached: it is the whole permission, so it is in no
// state and no list, and an unknown one is told nothing.
import { type Ctx, contribute, type FacetHost, type PiRoamPrincipal, uuidv7 } from "@earendil-works/pi-roam/v1";
import {
	Http,
	type HttpResponse,
	type HttpRoute,
	PublicAddresses,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import type { Address } from "./contract.ts";
import { wakePlugin } from "./plugin.ts";
import { Automations } from "./store.ts";

const PATH = wakePlugin.route("run");
/** The most a call may bring, in bytes. */
const BODY_MAX = 16 * 1024;
const ANSWERS = {
	unknown: [404, "There is nothing at this address."],
	paused: [409, "It is paused."],
	over: [410, "It has ended."],
	full: [429, "Too many calls wait already."],
} as const;

const refused = (why: keyof typeof ANSWERS): HttpResponse => {
	const [status, message] = ANSWERS[why];
	return { kind: "error", status, message };
};
/** A key as the store makes one. */
const KEY = /^[\w-]{43}$/;

/** The name this Pi answers to from elsewhere, of all it answers to: one with its port, as Tailscale serves it, first. */
export const outsideOf = (hosts: Iterable<string>): string | undefined =>
	[...hosts]
		.filter((host) => !/^(localhost|127\.|\[::1\])/.test(host))
		.sort((a, b) => b.split(":").length - a.split(":").length)[0];

/** Serves the addresses; answers how to write one. */
export function serveAddress(host: FacetHost<PiRoamPrincipal>): (key: string) => Address {
	let origins = (): { here: string; outside: string | null } => ({ here: "", outside: null });
	contribute(host, wakePlugin.id("address"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const addresses = self.registry(PublicAddresses);
		const http = self.registry(Http);
		origins = () => {
			const named = addresses.value?.find((each) => each.kind === "host");
			const host = outsideOf(http.value?.hosts ?? []);
			return {
				here: `http://localhost:${runtime.value.listening()?.port ?? ""}`,
				outside: named?.kind === "host" ? named.origin : host === undefined ? null : `https://${host}`,
			};
		};
		const handler: HttpRoute = async (request, ctx) => {
			const key = request.params.key ?? "";
			if (!KEY.test(key)) return refused("unknown");
			const chunks = [];
			for await (const chunk of request.body(BODY_MAX)) chunks.push(chunk);
			const call = { key, id: uuidv7(), now: Date.now() };
			const body = Buffer.concat(chunks).toString("utf8").replaceAll("\0", "");
			const { came, waiting } = await runtime.value.host.root(
				async (root) => (await root.get(Automations, {})).call({ ...call, body }, root),
				ctx as Ctx<PiRoamPrincipal>,
			);
			if (came === "queued") return { kind: "json", status: 202, value: { queued: waiting } };
			return refused(came);
		};
		self.contribute(Http, { routes: { [`POST ${PATH}/:key`]: { handler, crossSite: true } } });
	});
	return (key) => {
		const { here, outside } = origins();
		return { here: `${here}${PATH}/${key}`, outside: outside === null ? null : `${outside}${PATH}/${key}` };
	};
}
