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
	type Finding,
	type Findings,
	type Model,
	type Offer,
	type Pass,
	type Plan,
	type Reader,
	said,
	standingOf,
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
			const keep = (more: {
				reader?: Partial<Reader>;
				found?: Finding[];
				verdicts?: { finding: string; check?: Check; again?: Again }[];
				unseen?: string[];
				quiet?: boolean;
			}) =>
				reviews(session, context, (held, ctx) =>
					held.passStep(
						{
							...{ at, place, pass, found: (more.found ?? []) as never, unseen: more.unseen ?? [] },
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
				for await (const _ of stream) {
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
				if (runtime.signal.aborted) throw new Error("aborted");
				if (stopped) return await over("stopped");
				if (answer.stopReason === "error" || answer.stopReason === "aborted") {
					const why = plainly(answer.errorMessage);
					// The mark only saves money: without it, should that be what was refused.
					if (/^400\b/.test(answer.errorMessage ?? "") && !bare) return await later(0, { bare: true });
					// Asked again, it would say no again: no key, no right, nothing of that name.
					const wait = /^(400|401|403|404)\b/.test(answer.errorMessage ?? "") ? undefined : AGAIN_MS[failed];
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
				const found = asked.flatMap((c, i): Finding[] => {
					const report = answers.get(c.id)?.finding;
					if (!report || reader.role === "check") return [];
					const name = `${pass.slice(0, 8)}.${reader.id}.${step}.${i}`;
					return [{ ...report, id: name, pass, by: reader.model.name, at: Date.now() }];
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
				const doing = last?.path ?? last?.pattern ?? last?.under;
				const cost = spent + usd(answer);
				const { stop } = await keep({
					...{ found, verdicts },
					unseen:
						Array.isArray(unseen) && reader.role !== "check"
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
	if (role === "again") {
		if (verdict !== "fixed" && verdict !== "still" && verdict !== "partly")
			return { text: "Not kept: say fixed, still or partly." };
		const left = verdict === "partly" ? text(args.title, 300) : undefined;
		return {
			text: "Kept.",
			verdict: { finding, again: { pass, state: verdict, why: left ? `${left}. ${why}` : why, place } },
		};
	}
	if (role !== "check" || !["holds", "overstated", "wrong", "not_this_change"].includes(verdict))
		return { text: "Not kept: say holds, overstated, wrong or not_this_change." };
	const same = names[String(args.same_as)];
	const weight = ["serious", "ordinary", "small"].includes(args.weight as string) ? { weight: args.weight } : {};
	const right = Object.fromEntries(
		(["title", "how", "fix"] as const).flatMap((k) => {
			const one = text(args[k], 2000);
			return one ? [[k, one]] : [];
		}),
	);
	const mends = verdict === "overstated" ? { ...right, ...weight } : {};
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

export interface PassInput extends Where {
	kind: Pass["kind"];
	first: Model;
	second?: Model;
	slices: string[][];
	/** The pass whose code is what was read before. */
	since?: string;
	most: number;
}
type PassAt = { phase: "read" } | { phase: "check"; readers: TaskId[] } | { phase: "end"; checkers: TaskId[] };

const claimOf = (f: Finding, id: string): Claim => {
	const { title, how, fix, weight, places } = said(f);
	return {
		id,
		title,
		how,
		fix,
		weight,
		at: places.map((p) => `${p.path}:${p.line}${p.side === "old" ? " (before)" : ""}`),
	};
};
const has = () => true;

export const PassTask = defineTask<PassInput, PassAt, null>({
	name: gneissPlugin.id("pass"),
	version: 1,
	initial: () => ({ phase: "read" }),
	phases: {
		read: async (task, runtime, context) =>
			patiently(runtime, async () => {
				const { kind, first, second, slices, since, most, ...where } = task.input;
				const { findings } = await found(where, context);
				const standing = findings.map((f) => [f, standingOf(f, has)] as const);
				const open = standing.flatMap(([f, s]) => (s === "open" || s === "kept" || s === "unchecked" ? [f] : []));
				const known = (kind === "new" ? standing.filter(([, s]) => s === "dropped").map(([f]) => f) : open).concat(
					kind === "new" ? [] : standing.flatMap(([f, s]) => (s === "dropped" || s === "refused" ? [f] : [])),
				);
				const inputs: ReadInput[] = [];
				if (kind !== "check")
					for (const [i, paths] of (slices.length ? slices : [[]]).entries())
						for (const [which, model] of [first, ...(second ? [second] : [])].entries()) {
							const again = kind === "new" && i === 0 && which === 0 && open.length > 0;
							// Nothing new to read, and nothing open: no reader.
							if (!paths.length && !again) continue;
							const reader: Reader = {
								...{ id: `find-${i + 1}${"ab"[which]}`, role: again ? "again" : "find", model },
								...{ state: "waiting", step: 0, files: paths.length, cost: 0 },
								...(again ? { claims: open.length } : {}),
							};
							inputs.push({
								...{ ...where, reader, most },
								names: again ? Object.fromEntries(open.map((f, n) => [`c${n + 1}`, f.id])) : {},
								work: {
									...{ role: reader.role, paths, shared: slices.length > 1 },
									...(since ? { since } : {}),
									...(again ? { claims: open.map((f, n) => claimOf(f, `c${n + 1}`)) } : {}),
									...(known.length
										? { known: known.slice(0, 80).map((f, n) => claimOf(f, `k${n + 1}`)) }
										: {}),
								},
							});
						}
				await step(where, context, {
					to: { readers: inputs.map((i) => i.reader), state: "reading" },
				});
				await begin(runtime, context, inputs, (readers) => ({ phase: "check", readers }));
			}),
		check: async (task, runtime, context) =>
			patiently(runtime, async () => {
				const { first, slices, since, most, kind: _, second: __, ...where } = task.input;
				const { passes, findings } = await found(where, context);
				const pass = passes.find((p) => p.id === where.pass);
				if (!pass || pass.state !== "reading") return await runtime.commit(ended, context);
				const all = findings.filter((f) => standingOf(f, has) === "unchecked").sort(byWeight);
				const others = findings.filter((f) => f.check && !f.check.same);
				// Who checks gets the piece of the change its claims are about, as its reader had it.
				const sliceOf = (f: Finding) =>
					Math.max(
						0,
						slices.findIndex((s) => f.places.some((p) => p.changed && s.includes(p.path))),
					);
				const groups = [...Map.groupBy(all, sliceOf)].flatMap(([slice, mine]) =>
					Array.from({ length: Math.ceil(mine.length / CLAIMS) }, (_, n) => ({
						...{ slice, n, mine: mine.slice(n * CLAIMS, (n + 1) * CLAIMS) },
					})),
				);
				const inputs = groups.map(({ slice, n, mine }): ReadInput => {
					const paths = slices[slice] ?? [];
					const reader: Reader = {
						...{ id: `check-${slice + 1}${n ? `.${n + 1}` : ""}`, role: "check", model: first },
						...{ state: "waiting", step: 0, files: paths.length, claims: mine.length, cost: 0 },
					};
					const rest = [...others, ...all.filter((f) => !mine.includes(f))].slice(0, 80);
					const names = Object.fromEntries([
						...mine.map((f, n) => [`c${n + 1}`, f.id]),
						...rest.map((f, n) => [`k${n + 1}`, f.id]),
					]);
					return {
						...{ ...where, reader, most, names },
						work: {
							...{ role: "check", paths, ...(since ? { since } : {}) },
							claims: mine.map((f, n) => claimOf(f, `c${n + 1}`)),
							...(rest.length ? { known: rest.map((f, n) => claimOf(f, `k${n + 1}`)) } : {}),
						},
					};
				});
				if (inputs.length)
					await step(where, context, {
						to: { readers: [...pass.readers, ...inputs.map((i) => i.reader)], state: "checking" },
					});
				await begin(runtime, context, inputs, (checkers) => ({ phase: "end", checkers }));
			}),
		end: async (task, runtime, context) =>
			patiently(runtime, async () => {
				const { passes } = await found(task.input, context);
				const pass = passes.find((p) => p.id === task.input.pass);
				const readers = pass?.readers ?? [];
				const lost = readers.filter((r) => r.state === "failed");
				const read = readers.filter((r) => r.role !== "check");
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
const step = (where: Where, context: Context, { to }: { to: Partial<Pass> }) =>
	reviews(where.session, context, (held, ctx) =>
		held.passStep(
			{
				...{ at: where.at, place: where.place, pass: where.pass, to: to as never },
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

/** About what readers took when it was tried: characters in, what they open themselves, and what they write. */
function dollars(models: Offered[], rooms: number[], checks: Offered): number {
	const one = ({ cost }: Offered, chars: number, writes: number) => {
		const change = chars / 2.7;
		const opened = Math.min(70_000, 15_000 + change / 2);
		return (
			((change + opened) * (cost.cacheWrite || cost.input) +
				4 * (change + 50_000) * cost.cacheRead +
				writes * cost.output) /
			1e6
		);
	};
	const long = (chars: number) => 5_000 + Math.min(15_000, chars / 20);
	return rooms.reduce(
		(sum, chars) =>
			sum + models.reduce((n, m) => n + one(m, chars, long(chars)), 0) + one(checks, chars * 0.4, 9_000),
		0,
	);
}

export interface Ask {
	at: At;
	id: string;
	kind: Pass["kind"];
	first?: { provider: string; model: string };
	second?: { provider: string; model: string };
	one: boolean;
}
export interface Prepared {
	offer: Offer;
	place: string;
	scope: string;
	since?: string;
	/** Dollars at which one reader ends. */
	most: number;
}
/** What having a change read would take, and with whom. */
export async function prepare(
	session: string,
	{ at, id, kind, first: one, second: two, one: alone }: Ask,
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
		: byChoice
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
	const before = passes.filter((p) => p.state !== "failed" && p.read.length && p.scope === bare.scope);
	const since = kind === "new" ? before.at(-1)?.id : undefined;
	if (kind === "new" && !since) throw invalid("args", "gneiss: nothing was read before");
	const skip = kind === "rest" ? before.flatMap((p) => p.read) : [];
	const plan =
		since || skip.length
			? await engine<Plan & { place: string; scope: string }>(where, context, "planOf", id, {
					room,
					skip,
					...(since ? { since } : {}),
				})
			: bare;
	const rooms = plan.room.length ? plan.room : [0];
	const readers = [first, ...(second ? [second] : [])];
	const sum = kind === "check" ? dollars([], rooms, first) : dollars(readers, rooms, first);
	const most = Math.max(2, 4 * dollars([first], [Math.max(...rooms)], first));
	const large = Math.max(...rooms);
	const named = ({ provider, model, name }: Offered): Model => ({ provider, model, name });
	return {
		...{ place: plan.place, scope: plan.scope, most, ...(since ? { since } : {}) },
		offer: {
			plan: { slices: plan.slices, room: plan.room, lines: plan.lines, left: plan.left },
			models: models.map(named),
			first: named(first),
			...(second ? { second: named(second) } : {}),
			...(why ? { alone: why } : {}),
			dollars: sum,
			minutes: large < 40_000 ? [1, 3] : large < 150_000 ? [2, 5] : [3, 6],
		},
	};
}
export const hold = (session: string, at: At, id: string, pass: string, context: Scope) =>
	engine<{ place: string; code: string }>({ session, at }, context, "holdPass", id, pass);
