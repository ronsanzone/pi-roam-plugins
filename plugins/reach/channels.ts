// The ways to the owner on the server: made and set up by a person, kept with their secret in the vault.
import { type FacetHost, forbidden, invalid, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Channel, ChannelKind } from "./contract.ts";
import { Lines, serveLines } from "./lines-store.ts";
import { messages } from "./messages.ts";
import { isHook } from "./provider-hark.ts";
import { handleOf } from "./provider-texts.ts";

const NONE: Channel = { provider: null, from: [], problem: "", heard: 0, sent: 0 };
/** A number with its country, or an email address. */
const HANDLE = /^\+\d{7,15}$|^[^\s@]+@[^\s@]+$/;

export function serveChannels(host: FacetHost<PiRoamPrincipal>): void {
	serveLines(host);
	thingServer(host, ChannelKind, {
		implement: ({ thing, self }) => {
			const store = self.get(Lines, {});
			const secrets = self.get(Secrets, {});
			const row = self.liveQuery(store.rows.one, { thing }, { first: 1 });
			return {
				channel: () => self.derive([row], ([{ rows }]) => rows[0]?.channel ?? NONE),
				setUp: async ({ provider, from = [], address = "" }, ctx) => {
					const { principal } = ctx;
					if (principal?.kind !== "person") throw forbidden("Only a person sets this up.");
					const line = (await store.all({}, ctx)).find((each) => each.thing === thing);
					if (line === undefined) throw invalid("args", "reach: this is gone");
					const theirs = provider === "texts" ? from.map(handleOf) : [];
					let token = "";
					if (provider === "texts") {
						if (theirs.length === 0 || !theirs.every((each) => HANDLE.test(each)))
							throw invalid("args", "reach: a number starts with + and its country, as in +14155550123", {
								message: messages.message("badFrom"),
							});
						const place = await ctx.get(WorkspaceKindOf, { workspace: line.workspace });
						if ((await until(place.kind, (kind) => kind !== undefined, ctx)) !== SessionWorkspace.name)
							throw invalid("args", "reach: texts are for one session", {
								message: messages.message("onlySessions"),
							});
					} else {
						if (!isHook(address.trim()))
							throw invalid("args", "reach: not a Hark address", { message: messages.message("badAddress") });
						token = await secrets.put({ thing, value: new TextEncoder().encode(address.trim()) }, ctx);
					}
					await store.put(
						{
							...line,
							channel: { ...NONE, provider, from: theirs },
							person: { person: principal.person, name: principal.name },
							token,
							since: Date.now(),
							cursor: null,
							deaf: false,
							pending: [],
							owed: [],
						},
						ctx,
					);
					if (line.token !== "") await secrets.remove({ thing, token: line.token }, ctx);
					return null;
				},
			};
		},
		making: async ({ thing, workspace }, ctx) => {
			await (await ctx.get(Lines, {})).put(
				{
					thing,
					workspace,
					channel: NONE,
					person: null,
					token: "",
					since: 0,
					cursor: null,
					deaf: false,
					pending: [],
					owed: [],
				},
				ctx,
			);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(Lines, {})).clear({ thing }, ctx);
		},
	});
}
