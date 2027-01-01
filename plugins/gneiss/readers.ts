// Readers that did not write the code. One press of the button is a task of the session's worker, with a task for each
// reader in it: a model, a few functions that read git's objects, and nothing else of the session's. Each step is kept,
// so that a restart, a page that closes or a lost link costs no more than the step under way.
import { gunzipSync } from "node:zlib";
import { type Ctx, invalid, type JsonValue, type PiRoamPrincipal, type Static } from "@earendil-works/pi-roam/v1";
import type { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import {
	type AssistantMessage,
	chord,
	defineDoc,
	defineTask,
	recordUsage,
	type TaskId,
} from "@earendil-works/pi-roam/v1/worker";
import { Reviews } from "./contract.ts";
import { gneissPlugin } from "./plugin.ts";
import type { Claim, Told, Task as Work } from "./src/engine/reading.ts";
import {
	type Again,
	byWeight,
	type Check,
	type Claimed,
	type Finding,
	type Findings,
	LIVE,
	type Model,
	type Offer,
	type Pass,
	type Plan,
	type Reached,
	type Reader,
	said,
	shownTo,
	standingOf,
	type Wants,
} from "./src/model/findings.ts";
import { SYSTEM, TOOLS } from "./src/model/reading.ts";

type Scope = Ctx<PiRoamPrincipal>;
type At = Static<typeof LocationInput>;

/** How often one reader may ask, and for how long: then it ends with what it has. */
const STEPS = 40;
const LONGEST = 15 * 60_000;
/** The waits after a provider said no. */
const AGAIN_MS = [5_000, 20_000, 60_000];
/** How many claims one that checks can hold in mind. */
const CLAIMS = 45;

interface Where {
	session: string;
	at: At;
	/** The review as it was opened, and its place. */
	id: string;
	place: string;
	pass: string;
}
/** The server or the link to it is gone for now: what was to be done is done again later. */
class Away extends Error {}
const MEANT = new Set(["invalid", "forbidden", "too_large"]);
/** From a task, whose context has to be given Chord's; or from a method, which has it. */
async function reviews<T>(
	session: string,
	context: Parameters<typeof chord>[1] | Scope,
	work: (held: Held, ctx: Scope) => Promise<T>,
): Promise<T> {
	try {
		if ("get" in context) return await work(await reviewsOf(session, context), context);
		return await chord(async (ctx) => work(await reviewsOf(session, ctx), ctx), context);
	} catch (error) {
		const code = (error as { code?: unknown }).code;
		if (typeof code === "string" && !MEANT.has(code)) throw new Away((error as Error).message);
		throw error;
	}
}
const reviewsOf = (session: string, ctx: Scope) => ctx.get(Reviews, { session: session as never });
type Held = Awaited<ReturnType<typeof reviewsOf>>;

async function engine<T>(
	{ session, at }: Pick<Where, "session" | "at">,
	context: Parameters<typeof chord>[1] | Scope,
	name: "planOf" | "holdPass" | "briefOf" | "toolsOf",
	...args: unknown[]
): Promise<T> {
	const packed = await reviews(session, context, (held, ctx) =>
		held.engine({ at, name, args: JSON.stringify(args) }, ctx),
	);
	const answer = JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString());
	if (answer.error !== undefined) throw new Error(answer.error);
	return answer.ok as T;
}

// ---- one reader

interface ReadInput extends Where {
	reader: Reader;
	work: Work;
	/** What the claims it was given are called in the store: it gets names that say nothing of who made them. */
	names: Record<string, string>;
	/** Dollars at which it ends. */
	most: number;
}
interface ReadAt {
	phase: "step";
	step: number;
	/** How often in a row it was not answered, or the server was away. */
	failed: number;
	away: number;
	/** It was told that something is missing. */
	nudged?: boolean;
	/** The provider refused the request as it was marked. */
	bare?: boolean;
}
/** What one said and was told, a step at a time. Gone with its task. */
const Turns = defineDoc<{ turns: JsonValue[] }>({
	kind: gneissPlugin.id("turns"),
	version: 1,
	scope: "task",
	initial: () => ({ turns: [] }),
	checkpointWhen: () => false,
});
/** What a reader is sent, while this worker has it: it is the same at each step. */
const briefs = new Map<string, Promise<{ change: string; task: string }>>();

/**
 * What several of one model are sent first is the same, and a provider keeps it once one of them has begun to answer: the
 * others wait for that, and pay a fraction for it.
 */
const warm = new Map<string, Promise<void>>();
const WARM_MS = 60_000;

const usd = (answer: AssistantMessage) => answer.usage?.cost?.total ?? 0;

/**
 * The change is what several are sent, before what each is to do with it. Anthropic keeps what comes before a mark, and
 * Pi marks only the newest message: so the change gets one, in place of those on what stands before it.
 */
export function marked(payload: unknown): unknown {
	const given = payload as {
		system?: { cache_control?: unknown }[];
		tools?: { cache_control?: unknown }[];
		messages?: { content?: unknown }[];
	};
	const first = given.messages?.[0]?.content;
	if (!Array.isArray(given.system) || !Array.isArray(first) || first.length < 2) return undefined;
	const mark = [...given.system, ...(given.tools ?? [])].find((b) => b.cache_control)?.cache_control;
	if (!mark) return undefined;
	const bare = <T extends { cache_control?: unknown }>({ cache_control: _, ...block }: T) => block;
	const [change, ...rest] = first as { type: string }[];
	return {
		...given,
		system: given.system.map(bare),
		...(given.tools ? { tools: given.tools.map(bare) } : {}),
		messages: [
			{ ...given.messages![0], content: [{ ...change, cache_control: mark }, ...rest] },
			...given.messages!.slice(1),
		],
	};
}

export const Read = defineTask<ReadInput, ReadAt, null>({
	name: gneissPlugin.id("read"),
	version: 1,
	initial: () => ({ phase: "step", step: 0, failed: 0, away: 0 }),
	phases: {
		step: async (task, runtime, context) => {
			const { session, at, id, place, pass, reader, work, names, most } = task.input;
			const { step, failed, away, nudged, bare } = task.state.checkpoint;
			const key = `${pass} ${reader.id}`;
			const wide = reader.role === "reach" || reader.role === "weigh";
			const checks = reader.role === "check" || reader.role === "weigh";
			const keep = (more: {
				reader?: Partial<Reader>;
				found?: (Finding | Reached)[];
				verdicts?: { finding: string; check?: Check; again?: Again }[];
				unseen?: string[];
				quiet?: boolean;
			}) =>
				reviews(session, context, (held, ctx) =>
					held.passStep(
						{
							...{ at, place, pass, found: (more.found ?? []) as never },
							...(wide ? { unseen: [], unsearched: more.unseen ?? [] } : { unseen: more.unseen ?? [] }),
							...{ verdicts: (more.verdicts ?? []) as never, quiet: more.quiet === true },
							...(more.reader ? { reader: { id: reader.id, ...more.reader } as never } : {}),
						},
						ctx,
					),
				);
			const over = async (state: Reader["state"], why?: string) => {
				briefs.delete(key);
				const limit = state === "done" && why ? [`${reader.model.name} ${why}`] : [];
				await keep({ reader: { ...(why ? { why } : {}), state, ended: Date.now() }, unseen: limit });
				await runtime.commit(
					() => ({ status: "terminal", outcome: { status: "completed", result: null } }),
					context,
				);
			};
			const later = (ms: number, more: Partial<ReadAt>) =>
				runtime.commit(
					() => ({
						status: "sleeping",
						until: Date.now() + ms,
						checkpoint: { ...task.state.checkpoint, ...more },
					}),
					context,
				);
			try {
				const model = runtime.models.getModel(reader.model.provider, reader.model.model);
				// A worker that just woke gets its models a moment later.
				if (model === undefined)
					return away < 30
						? await later(1000, { away: away + 1 })
						: await over("failed", `${reader.model.name} is not offered here any more.`);
				const turns = (await runtime.snapshot(Turns, runtime.taskId, context))?.turns ?? [];
				const spent = turns.reduce<number>((n, t) => n + usd(t as never as AssistantMessage), 0);
				const began = reader.began ?? (await runtime.memo("began", Date.now(), context));
				if (step >= STEPS || Date.now() - began > LONGEST || spent > most)
					return await over("done", "reached its limit before it had read all it wanted to.");
				if ((await keep({ reader: { state: "reading", began, cost: spent } })).stop) return await over("stopped");
				const made =
					briefs.get(key) ?? engine<{ change: string; task: string }>(task.input, context, "briefOf", id, work);
				briefs.set(key, made);
				made.catch(() => briefs.delete(key));
				const brief = await made;

				const same = `${pass} ${reader.model.provider} ${reader.model.model} ${work.since} ${work.paths.join("\n")}`;
				let begun = () => {};
				const ahead = warm.get(same);
				if (ahead) await Promise.race([ahead, new Promise((done) => setTimeout(done, WARM_MS))]);
				else
					warm.set(
						same,
						new Promise((done) => {
							begun = done;
						}),
					);

				const ending = new AbortController();
				let heard = Date.now();
				const stream = runtime.models.streamSimple(
					model,
					{
						systemPrompt: SYSTEM,
						messages: [
							{
								role: "user",
								content: [
									{ type: "text", text: brief.change },
									{ type: "text", text: brief.task },
								],
								timestamp: 0,
							},
							...(turns as never[]),
						],
						tools: TOOLS as never,
					},
					{
						signal: AbortSignal.any([runtime.signal, ending.signal]),
						sessionId: `${pass}-${reader.id}`,
						...(bare ? {} : { onPayload: marked }),
						...(model.reasoning ? { reasoning: "medium" as const } : {}),
					},
				);
				let stopped = false;
				for await (const { type } of stream) {
					// `start` is told before the provider has answered.
					if (type !== "start") begun();
					if (Date.now() - heard < 10_000) continue;
					heard = Date.now();
					// A sign of life, and the way to hear of a stop from another session's page.
					const { stop } = await keep({ quiet: true }).catch((error) => {
						if (error instanceof Away) return { stop: false };
						throw error;
					});
					if (!stop) continue;
					stopped = true;
					ending.abort();
				}
				const answer = await stream.result();
				begun();
				if (runtime.signal.aborted) throw new Error("aborted");
				if (stopped) return await over("stopped");
				if (answer.stopReason === "error" || answer.stopReason === "aborted") {
					const why = plainly(answer.errorMessage);
					// The mark only saves money: without it, should that be what was refused.
					if (/^400\b/.test(answer.errorMessage ?? "") && !bare) return await later(0, { bare: true });
					// Asked again, it would say no again: no key, no right, nothing of that name.
					const never = /^(400|401|403|404)\b|is not supported|does not exist/;
					const wait = never.test(answer.errorMessage ?? "") ? undefined : AGAIN_MS[failed];
					if (wait === undefined) return await over("failed", why);
					await keep({ reader: { state: "reading", doing: "the provider said no: it asks again" } });
					return await later(wait, { failed: failed + 1 });
				}

				const calls = answer.content.filter((c) => c.type === "toolCall");
				const asked = calls.filter((c) => c.name !== "verdict" && c.name !== "finish");
				const told = asked.length
					? await engine<Told[]>(
							...[task.input, context, "toolsOf" as const, id],
							asked.map((c) => ({ name: c.name, args: c.arguments })),
							...(work.since === undefined ? [] : [work.since]),
						)
					: [];
				const answers = new Map(asked.map((c, i) => [c.id, told[i]!]));
				const found = asked.flatMap((c, i): (Finding | Reached)[] => {
					const { finding, effect, stays } = answers.get(c.id) ?? {};
					if (!finding && !effect && !stays) return [];
					if (checks || (finding !== undefined) === wide) {
						answers.set(c.id, { text: "Not kept: that is another's task.", failed: true });
						return [];
					}
					const own = {
						id: `${pass.slice(0, 8)}.${reader.id}.${step}.${i}`,
						pass,
						by: reader.model.name,
						at: Date.now(),
					};
					if (finding) return [{ ...finding, ...own }];
					return [effect ? { ...effect, ...own } : { kind: "same", ...stays!, ...own }];
				});
				const verdicts = calls.flatMap((c) => {
					if (c.name !== "verdict") return [];
					const { text, ...rest } = judged(c.arguments, reader.role, names, pass);
					answers.set(c.id, { text, ...(rest.verdict ? {} : { failed: true as const }) });
					return rest.verdict ? [rest.verdict] : [];
				});
				const given = new Set(
					[...(turns as never as AssistantMessage[]), answer].flatMap((t) =>
						t.role === "assistant"
							? t.content.flatMap((c) =>
									c.type === "toolCall" && c.name === "verdict" ? [String(c.arguments.id)] : [],
								)
							: [],
					),
				);
				const missing = Object.keys(names).filter((n) => !given.has(n));
				const end = calls.find((c) => c.name === "finish");
				const wants = (calls.length === 0 || end !== undefined) && missing.length > 0 && !nudged;
				const silent = calls.length === 0 && step === 0 && !nudged;
				if (end) answers.set(end.id, { text: wants ? `Not yet: no verdict for ${missing.join(", ")}.` : "Done." });
				const done = (calls.length === 0 || end !== undefined) && !wants && !silent;
				const unseen = (end?.arguments.not_searched ?? []) as unknown;
				const last = asked.at(-1)?.arguments as { path?: string; pattern?: string; under?: string } | undefined;
				const doing = [last?.path, last?.pattern, last?.under].find((d) => typeof d === "string");
				const cost = spent + usd(answer);
				const { stop } = await keep({
					...{ found, verdicts },
					unseen:
						Array.isArray(unseen) && !checks
							? unseen.map(String).map((u) => (u.length > 600 ? `${u.slice(0, 600)}…` : u))
							: [],
					reader: {
						state: "reading",
						began,
						cost,
						step: step + 1,
						...(doing ? { doing: doing.slice(0, 120) } : {}),
					},
				});
				const results = calls.map((c) => ({
					role: "toolResult",
					toolCallId: c.id,
					toolName: c.name,
					content: [{ type: "text", text: answers.get(c.id)!.text }],
					isError: answers.get(c.id)!.failed === true,
					timestamp: 0,
				}));
				const word =
					calls.length === 0 && (wants || silent)
						? [
								{
									role: "user",
									content: wants
										? `There is no verdict yet for ${missing.join(", ")}. Give each one with \`verdict\`.`
										: "Say what you found with the tools, and call `finish` when you have been through all of it.",
									timestamp: 0,
								},
							]
						: step === STEPS - 4
							? [
									{
										role: "user",
										content: "Three steps are left: report what you have checked, and call `finish`.",
										timestamp: 0,
									},
								]
							: [];
				await runtime.commit(async (tx) => {
					const { provider, model: name } = reader.model;
					await recordUsage(tx, runtime.conversationId, "models", `${provider}/${name}`, answer.usage);
					const doc = await tx.doc(Turns, runtime.taskId);
					doc.turns.push(...(JSON.parse(JSON.stringify([answer, ...results, ...word])) as JsonValue[]));
					return {
						status: "running",
						checkpoint: {
							phase: "step",
							step: step + 1,
							failed: 0,
							away: 0,
							...(nudged || wants || silent ? { nudged: true } : {}),
							...(bare ? { bare } : {}),
						},
					};
				}, context);
				if (done || stop) return await over(stop ? "stopped" : "done");
			} catch (error) {
				if (runtime.signal.aborted) throw error;
				// The server went away, or this worker is closing: the same step again.
				if (error instanceof Away && away < 200)
					return await later(Math.min(30_000, 1000 * 2 ** Math.min(away, 5)), { away: away + 1 });
				await over("failed", (error as Error).message.replace(/^gneiss: /, "").slice(0, 400)).catch(() =>
					runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context),
				);
			}
		},
	},
	abort: async (task, runtime, context) => {
		const { session, at, place, pass, reader } = task.input;
		briefs.delete(`${pass} ${reader.id}`);
		const ended = { id: reader.id, state: "stopped", ended: Date.now() };
		await reviews(session, context, (held, ctx) =>
			held.passStep(
				{ at, place, pass, reader: ended as never, found: [], verdicts: [], unseen: [], quiet: true },
				ctx,
			),
		).catch(() => {});
		await runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context);
	},
});

/** A provider's error in its own words, without what they came wrapped in. */
function plainly(text: string | undefined): string {
	const said = text?.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1]?.replace(/\\(.)/g, "$1") ?? text;
	return (said ?? "The model did not answer.").slice(0, 300);
}

type Verdict = { finding: string; check?: Check; again?: Again };
/** A verdict as it is kept, or why it is none. */
function judged(
	args: Record<string, unknown>,
	role: Reader["role"],
	names: Record<string, string>,
	pass: string,
): { text: string; verdict?: Verdict } {
	const text = (v: unknown, most: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, most) : undefined);
	const finding = names[String(args.id)];
	if (finding === undefined) return { text: `There is no claim ${String(args.id).slice(0, 40)}.` };
	const why = text(args.why, 1000) ?? "";
	const place = text(args.place, 300) ?? "";
	const verdict = args.verdict as string;
	if (role === "again" || role === "reach") {
		const ended = role === "again" ? "fixed" : "gone";
		if (verdict !== ended && verdict !== "still" && verdict !== "partly")
			return { text: `Not kept: say ${ended}, still or partly.` };
		const left = verdict === "partly" ? text(args.title, 300) : undefined;
		const state = verdict === "gone" ? "fixed" : (verdict as Again["state"]);
		return {
			text: "Kept.",
			verdict: { finding, again: { pass, state, why: left ? `${left}. ${why}` : why, place } },
		};
	}
	if ((role !== "check" && role !== "weigh") || !["holds", "overstated", "wrong", "not_this_change"].includes(verdict))
		return { text: "Not kept: say holds, overstated, wrong or not_this_change." };
	const same = names[String(args.same_as)];
	const weight = ["serious", "ordinary", "small"].includes(args.weight as string) ? { weight: args.weight } : {};
	const sure = ["proven", "likely", "unknown"].includes(args.sure as string) ? { sure: args.sure } : {};
	const right = Object.fromEntries(
		(role === "check" ? ["title", "how", "fix"] : ["title", "when", "before", "after", "rests"]).flatMap((k) => {
			const one = text(args[k], 2000);
			return one ? [[k, one]] : [];
		}),
	);
	const mends = verdict === "overstated" ? { ...right, ...(role === "check" ? weight : sure) } : {};
	return {
		text: "Kept.",
		verdict: {
			finding,
			check: {
				...{ verdict: verdict as Check["verdict"], why, place },
				...(same && same !== finding ? { same } : {}),
				...(Object.keys(mends).length ? { right: mends as Check["right"] } : {}),
			},
		},
	};
}

// ---- all of them

/** What one kind of reader gets: the change in pieces, or what is new since a pass. */
interface Line {
	slices: string[][];
	/** The pass whose code is what was read before. */
	since?: string;
}
/** With `Line` for those who look for faults, as 0.4 had it. */
export interface PassInput extends Where, Line {
	kind: Pass["kind"];
	first: Model;
	second?: Model;
	most: number;
	/** Nothing: faults alone, of 0.4. */
	wants?: Wants;
	/** What who follows effects gets. */
	wide?: Line;
	/** One of the two that were asked for together: each goes its own way, and shares no reader with the other. */
	part?: true;
}
type PassAt = { phase: "read" } | { phase: "check"; readers: TaskId[] } | { phase: "end"; checkers: TaskId[] };

/** As it is put to another, under a name that says nothing of who said it. */
const claimOf = (f: Finding | Reached, id: string): Claim => {
	const at = (places: Claimed["places"]) =>
		places.map((p) => `${p.path}:${p.line}${p.side === "old" ? " (before)" : ""}`);
	if (!("kind" in f)) {
		const { title, how, fix, weight, places } = said(f);
		return { id, title, how, fix, weight, at: at(places) };
	}
	if (f.kind === "same") return { id, stays: said(f).title, at: at(f.places) };
	const { title, who, when, before, after, sure, rests, places, causes } = said(f);
	return {
		...{ id, title, who, when, before, after, sure, ...(rests ? { rests } : {}) },
		...{ cause: at(places.slice(0, causes)), path: at(places.slice(causes)) },
	};
};
const named = (list: (Finding | Reached)[], letter: string) => list.map((f, n) => claimOf(f, `${letter}${n + 1}`));
const namesOf = (list: (Finding | Reached)[], letter: string) => list.map((f, n) => [`${letter}${n + 1}`, f.id]);
const has = () => true;

export const PassTask = defineTask<PassInput, PassAt, null>({
	name: gneissPlugin.id("pass"),
	version: 1,
	initial: () => ({ phase: "read" }),
	phases: {
		read: async (task, runtime, context) =>
			patiently(runtime, async () => {
				const { input } = task;
				if (input.wants === "both") {
					// Who follows effects has something to say first, and warms the change for the others.
					await runtime.commit(async (tx) => {
						const checkers: TaskId[] = [];
						for (const wants of ["effects", "faults"] as const) {
							const own = { ownership: { kind: "task", taskId: runtime.taskId } } as const;
							checkers.push(await tx.createTask(PassTask, { ...input, wants, part: true }, own));
						}
						return {
							status: "waiting",
							on: checkers,
							policy: "allSettled",
							checkpoint: { phase: "end", checkers },
						};
					}, context);
					return;
				}
				const { kind, first, second, slices: _, since: __, most, wants, wide, part: ___, ...where } = input;
				const effects = wants === "effects";
				const { slices, since } = effects ? wide! : input;
				const all = await found(where, context);
				const standing = (effects ? all.reached : all.findings).map((f) => [f, standingOf(f, has)] as const);
				const open = standing.flatMap(([f, s]) => (s === "open" || s === "kept" || s === "unchecked" ? [f] : []));
				const known = (kind === "new" ? standing.filter(([, s]) => s === "dropped").map(([f]) => f) : open).concat(
					kind === "new" ? [] : standing.flatMap(([f, s]) => (s === "dropped" || s === "refused" ? [f] : [])),
				);
				const inputs: ReadInput[] = [];
				const models = effects || !second ? [first] : [first, second];
				if (kind !== "check")
					for (const [i, paths] of (slices.length ? slices : [[]]).entries())
						for (const [which, model] of models.entries()) {
							const again = kind === "new" && i === 0 && which === 0 && open.length > 0;
							// Nothing new to read, and nothing open: no reader.
							if (!paths.length && !again) continue;
							const reader: Reader = {
								id: effects ? `reach-${i + 1}` : `find-${i + 1}${"ab"[which]}`,
								...{ role: effects ? "reach" : again ? "again" : "find", model },
								...{ state: "waiting", step: 0, files: paths.length, cost: 0 },
								...(again ? { claims: open.length } : {}),
							};
							inputs.push({
								...{ ...where, reader, most },
								names: again ? Object.fromEntries(namesOf(open, "c")) : {},
								work: {
									...{ role: reader.role, paths, shared: slices.length > 1 },
									...(since ? { since } : {}),
									...(again ? { claims: named(open, "c") } : {}),
									...(known.length ? { known: named(known.slice(0, 80), "k") } : {}),
								},
							});
						}
				for (const { reader } of inputs) await step(where, context, { reader });
				await begin(runtime, context, inputs, (readers) => ({ phase: "check", readers }));
			}),
		check: async (task, runtime, context) =>
			patiently(runtime, async () => {
				const { input } = task;
				const {
					first,
					slices: _,
					since: __,
					most,
					kind: ___,
					second: ____,
					wants,
					wide,
					part: _____,
					...where
				} = input;
				const effects = wants === "effects";
				const { slices, since } = effects ? wide! : input;
				const now = await found(where, context);
				const pass = now.passes.find((p) => p.id === where.pass);
				if (!LIVE(pass)) return await runtime.commit(ended, context);
				const of: (Finding | Reached)[] = effects ? now.reached : now.findings;
				const all = of
					.filter((f) => standingOf(f, has) === "unchecked")
					.sort((a, b) => ("kind" in a || "kind" in b ? 0 : byWeight(a, b)));
				const others = of.filter((f) => f.check && !f.check.same);
				// Who checks gets the piece of the change its claims are about, as its reader had it.
				const sliceOf = (f: Claimed) =>
					Math.max(
						0,
						slices.findIndex((s) => f.places.some((p) => p.changed && s.includes(p.path))),
					);
				const groups = [...Map.groupBy(all, sliceOf)].flatMap(([slice, mine]) =>
					Array.from({ length: Math.ceil(mine.length / CLAIMS) }, (_, n) => ({
						...{ slice, n, mine: mine.slice(n * CLAIMS, (n + 1) * CLAIMS) },
					})),
				);
				const role = effects ? "weigh" : "check";
				const inputs = groups.map(({ slice, n, mine }): ReadInput => {
					const paths = slices[slice] ?? [];
					const reader: Reader = {
						...{ id: `${role}-${slice + 1}${n ? `.${n + 1}` : ""}`, role, model: first },
						...{ state: "waiting", step: 0, files: paths.length, claims: mine.length, cost: 0 },
					};
					const rest = [...others, ...all.filter((f) => !mine.includes(f))].slice(0, 80);
					return {
						...{ ...where, reader, most },
						names: Object.fromEntries([...namesOf(mine, "c"), ...namesOf(rest, "k")]),
						work: {
							...{ role, paths, ...(since ? { since } : {}) },
							claims: named(mine, "c"),
							...(rest.length ? { known: named(rest, "k") } : {}),
						},
					};
				});
				for (const { reader } of inputs) await step(where, context, { reader, to: { state: "checking" } });
				await begin(runtime, context, inputs, (checkers) => ({ phase: "end", checkers }));
			}),
		end: async (task, runtime, context) =>
			patiently(runtime, async () => {
				if (task.input.part) return await runtime.commit(ended, context);
				for (const key of warm.keys()) if (key.startsWith(task.input.pass)) warm.delete(key);
				const { passes } = await found(task.input, context);
				const pass = passes.find((p) => p.id === task.input.pass);
				const readers = pass?.readers ?? [];
				const lost = readers.filter((r) => r.state === "failed");
				const read = readers.filter((r) => r.role !== "check" && r.role !== "weigh");
				const all = read.length > 0 && read.every((r) => r.state === "failed");
				await step(task.input, context, {
					to: {
						...{ state: all ? "failed" : "done", ended: Date.now() },
						...(lost.length ? { why: lost.map((r) => `${r.model.name}: ${r.why}`).join(" ") } : {}),
					},
				});
				await runtime.commit(ended, context);
			}),
	},
	abort: async (task, runtime, context) => {
		const { session, at, place, pass } = task.input;
		// Twice: it is over, and not only asked to be.
		for (let n = 0; n < 2; n++)
			await reviews(session, context, (held, ctx) => held.passStops({ at, place, pass }, ctx)).catch(() => {});
		await runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context);
	},
});

const ended = () => ({ status: "terminal", outcome: { status: "completed", result: null } }) as const;
type Running = Parameters<NonNullable<Parameters<typeof defineTask<PassInput, PassAt, null>>[0]["phases"]["read"]>>[1];
type Context = Parameters<typeof chord>[1];

/** Does a phase, again a little later when the server is away. */
async function patiently(runtime: Running, work: () => Promise<void>): Promise<void> {
	for (let tries = 0; ; tries++)
		try {
			return await work();
		} catch (error) {
			if (!(error instanceof Away) || runtime.signal.aborted || tries > 200) throw error;
			await new Promise<void>((done) => {
				const timer = setTimeout(done, Math.min(30_000, 1000 * 2 ** Math.min(tries, 5)));
				const end = () => {
					clearTimeout(timer);
					done();
				};
				runtime.signal.addEventListener("abort", end, { once: true });
			});
		}
}
const found = async (where: Where, context: Context) =>
	(await reviews(where.session, context, (held, ctx) =>
		held.findings({ at: where.at, place: where.place }, ctx),
	)) as unknown as Findings;
const step = (where: Where, context: Context, { to, reader }: { to?: Partial<Pass>; reader?: Reader }) =>
	reviews(where.session, context, (held, ctx) =>
		held.passStep(
			{
				...{ at: where.at, place: where.place, pass: where.pass },
				...(to ? { to: to as never } : {}),
				...(reader ? { reader: reader as never } : {}),
				...{ found: [], verdicts: [], unseen: [], quiet: false },
			},
			ctx,
		),
	);
/** Starts readers side by side, and goes on once all have ended. */
async function begin(
	runtime: Running,
	context: Context,
	inputs: ReadInput[],
	then: (tasks: TaskId[]) => PassAt,
): Promise<void> {
	await runtime.commit(async (tx) => {
		const tasks: TaskId[] = [];
		for (const input of inputs)
			tasks.push(await tx.createTask(Read, input, { ownership: { kind: "task", taskId: runtime.taskId } }));
		const checkpoint = then(tasks);
		return tasks.length
			? { status: "waiting", on: tasks, policy: "allSettled", checkpoint }
			: { status: "running", checkpoint };
	}, context);
}

// ---- what it would take

interface Offered {
	provider: string;
	model: string;
	name: string;
	contextWindow: number;
	cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
}
const numbers = (id: string) => id.replace(/\d{8}/, "").split(/\D+/).filter(Boolean).map(Number);
const newer = (a: Offered, b: Offered) => {
	const [x, y] = [numbers(a.model), numbers(b.model)];
	for (let i = 0; i < Math.max(x.length, y.length); i++)
		if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
	return 0;
};
/** Another model finds other faults: Sonnet beside any, and Opus beside Sonnet, of the same provider where it has one. */
export function secondFor(first: Offered, models: Offered[]): Offered | undefined {
	const want = /sonnet/i.test(first.model) ? /opus/i : /sonnet/i;
	const some = models.filter((m) => want.test(m.model)).sort(newer);
	return some.find((m) => m.provider === first.provider) ?? some[0];
}

/** Words opened by one who follows effects, however small the change: it goes on to who calls it, and to who calls that. */
const FOLLOWED = 70_000;
/**
 * About what it came to when it was tried; the real cost of twelve runs was 0.36 to 1.3 times this, and of a refactor
 * that reached nobody a fifth. What each opens itself and writes, and the change, which a provider takes at
 * its full price once for each model and piece, and for a fraction from then on.
 */
function dollars(
	rooms: number[],
	readers: { model: Offered; writes: number; opens: number; least?: number }[],
): number {
	return rooms.reduce((sum, chars) => {
		const change = chars / 2.7;
		const seen = new Set<Offered>();
		return readers.reduce((n, { model, writes, opens, least = 0 }) => {
			const { cost } = model;
			const first = !seen.has(model);
			seen.add(model);
			const write = cost.cacheWrite || cost.input;
			const opened = Math.max(least, opens * Math.min(70_000, 15_000 + change / 2));
			const words = writes * (5_000 + Math.min(15_000, chars / 20));
			const asks = 4 * (change + opened / 2) * cost.cacheRead;
			return n + (change * (first ? write : cost.cacheRead) + opened * write + asks + words * cost.output) / 1e6;
		}, sum);
	}, 0);
}

export interface Ask {
	at: At;
	id: string;
	kind: Pass["kind"];
	first?: { provider: string; model: string };
	second?: { provider: string; model: string };
	one: boolean;
	wants: Wants;
}
export interface Prepared {
	offer: Offer;
	place: string;
	scope: string;
	/** What each kind of reader gets. */
	faults: Line;
	effects: Line;
	/** Dollars at which one reader ends. */
	most: number;
}
/** What having a change read would take, and with whom. */
export async function prepare(
	session: string,
	{ at, id, kind, first: one, second: two, one: alone, wants }: Ask,
	own: { provider: string; model: string },
	models: Offered[],
	context: Scope,
): Promise<Prepared> {
	const find = (m: { provider: string; model: string } | undefined) =>
		m && models.find((o) => o.provider === m.provider && o.model === m.model);
	const last = (await reviews(session, context, (held, ctx) => held.chosen({}, ctx))).pass as unknown as
		| Pass
		| undefined;
	const first = find(one) ?? find(own);
	if (first === undefined) throw invalid("args", "gneiss: this session has no model yet. Choose one in the chat.");
	const wanted = alone ? undefined : two ? find(two) : last && !one ? find(last.second) : undefined;
	const byChoice =
		alone || (two === undefined && one === undefined && last !== undefined && !last.second && !last.alone);
	const second = byChoice ? undefined : wanted && wanted !== first ? wanted : secondFor(first, models);
	const why = second
		? undefined
		: byChoice || wants === "effects"
			? undefined
			: `No Sonnet or Opus is offered here beside ${first.name}, so it reads alone. Another model finds faults the first one misses.`;
	const where = { session, at };
	const room = Math.min(
		340_000,
		...[first, ...(second ? [second] : [])].map((m) => Math.max(60_000, (m.contextWindow - 90_000) * 2.6)),
	);
	const bare = await engine<Plan & { place: string; scope: string }>(where, context, "planOf", id, { room });
	const { passes } = (await reviews(session, context, (held, ctx) =>
		held.findings({ at, place: bare.place }, ctx),
	)) as unknown as Findings;
	const ofScope = passes.filter((p) => p.state !== "failed" && p.scope === bare.scope);
	/** What is there to read for one kind, by what it had before. */
	const lineOf = async (had: (p: Pass) => string[]): Promise<{ plan: Plan; line: Line }> => {
		const before = ofScope.filter((p) => had(p).length);
		const since = kind === "new" ? before.at(-1)?.id : undefined;
		const skip = kind === "rest" ? before.flatMap(had) : [];
		const same = since === undefined && !skip.length;
		const plan = same
			? bare
			: await engine<Plan>(where, context, "planOf", id, { room, skip, ...(since ? { since } : {}) });
		return { plan, line: { slices: plan.slices, ...(since ? { since } : {}) } };
	};
	const faults = await lineOf((p) => shownTo(p, "faults").files);
	const effects = await lineOf((p) => shownTo(p, "effects").files);
	const none = (l: typeof faults) => kind === "new" && !l.line.since;
	const looks = wants !== "effects" && !none(faults);
	const follows = wants !== "faults" && !none(effects);
	if (!looks && !follows) throw invalid("args", "gneiss: nothing was read before");
	// Where the two differ, the one with more to read says how much it is.
	const { plan } = looks && (!follows || faults.plan.lines >= effects.plan.lines) ? faults : effects;
	const rooms = plan.room.length ? plan.room : [0];
	const check = { model: first, writes: 0.6, opens: 0.4 };
	const sum = dollars(rooms, [
		...(follows && kind !== "check" ? [{ model: first, writes: 0.9, opens: 0.8, least: FOLLOWED }] : []),
		...(looks && kind !== "check"
			? [first, ...(second ? [second] : [])].map((model) => ({ model, writes: 1, opens: 1 }))
			: []),
		...(follows ? [{ ...check, least: FOLLOWED }] : []),
		...(looks ? [check] : []),
	]);
	const most = Math.max(3, 4 * dollars([Math.max(...rooms)], [{ model: first, writes: 1, opens: 1 }]));
	const large = Math.max(...rooms);
	const named = ({ provider, model, name }: Offered): Model => ({ provider, model, name });
	return {
		...{ place: bare.place, scope: bare.scope, most, faults: faults.line, effects: effects.line },
		offer: {
			plan: { slices: plan.slices, room: plan.room, lines: plan.lines, left: plan.left },
			wants: looks && follows ? "both" : looks ? "faults" : "effects",
			models: models.map(named),
			first: named(first),
			...(second && looks ? { second: named(second) } : {}),
			...(why ? { alone: why } : {}),
			dollars: [sum * 0.35, sum * 1.5],
			minutes: large < 40_000 ? (follows ? [1, 4] : [1, 3]) : large < 150_000 ? [2, 5] : [3, 6],
		},
	};
}
export const hold = (session: string, at: At, id: string, pass: string, context: Scope) =>
	engine<{ place: string; code: string }>({ session, at }, context, "holdPass", id, pass);
