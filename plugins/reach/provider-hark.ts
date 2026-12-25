// Hark, now called Sidetone (sidetone.page): questions answered on the lock screen with a press. Its server keeps what
// passes through it and could answer in the owner's name, so it gets questions alone, never what a session answers, and
// only a press comes back, never words.
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import type { Ask } from "./contract.ts";
import type { Line } from "./lines-store.ts";
import { type Incoming, type Provider, type Root, wordsOf } from "./provider.ts";

const TYPES: Readonly<Partial<Record<Ask, string>>> = { approve: "approval", yes_no: "yes_no" };
/** How long a question can be answered: the longest it takes. */
const OPEN_FOR = 24 * 60 * 60;
const QUESTION_MAX = 2_000;
const ANSWERS: Readonly<Record<string, string>> = { approved: "Approved", denied: "Denied", yes: "Yes", no: "No" };

const HOOK = /^https:\/\/(www\.)?sidetone\.page\/hooks\/whk_[\w-]+$/;
/** Whether `address` is a service's own: the server posts to nothing else. */
export const isHook = (address: string): boolean =>
	HOOK.test(address) ||
	(process.env.RONSANZONE_REACH_HARK !== undefined && address === process.env.RONSANZONE_REACH_HARK);

type Answered = {
	readonly delivered?: number;
	readonly eventId?: string;
	readonly event?: { readonly response?: { readonly status: string } };
};

async function call(
	line: Line,
	path: string,
	init: RequestInit,
	root: Root,
): Promise<{ status: number; body: Answered }> {
	const secrets = await root.get(Secrets, {});
	const address = await withSecret(
		secrets,
		{ thing: line.thing, token: line.token },
		(bytes) => new TextDecoder().decode(bytes),
		root,
	);
	const response = await fetch(`${address}${path}`, {
		...init,
		redirect: "error",
		signal: AbortSignal.timeout(15_000),
	}).catch((error: unknown) => {
		// Its words may hold the address, which is the key.
		throw new Error(`Hark wasn't reached${error instanceof DOMException ? " in time" : ""}`);
	});
	return { status: response.status, body: ((await response.json().catch(() => ({}))) ?? {}) as Answered };
}

/** What the owner pressed, or nothing while they haven't; `over`: it can't be answered any more. */
export function answerOf(response: { status: string } | undefined): {
	readonly over: boolean;
	readonly words?: string;
} {
	const status = response?.status ?? "expired";
	if (status === "pending") return { over: false };
	const words = Object.hasOwn(ANSWERS, status) ? ANSWERS[status] : undefined;
	return words === undefined ? { over: true } : { over: true, words };
}

export const hark: Provider = {
	every: 5_000,
	send: async ({ id, session, title, text, ask }, line, root) => {
		const type = TYPES[ask];
		if (line === undefined || line.token === "" || type === undefined) return { outcome: "nowhere" };
		const body = {
			body: text.slice(0, QUESTION_MAX),
			...(title === "" ? {} : { title }),
			response: { type, expiresInSeconds: OPEN_FOR },
		};
		try {
			const { status, body: answer } = await call(
				line,
				"",
				{
					method: "POST",
					headers: { "Content-Type": "application/json", "Idempotency-Key": id },
					body: JSON.stringify(body),
				},
				root,
			);
			if (status === 404) return { outcome: "refused", problem: "Hark doesn't know this address any more" };
			if (status === 429 || status >= 500) return { outcome: "again", problem: `Hark answered ${status}` };
			if (status >= 400) return { outcome: "refused", problem: `Hark refused it (${status})` };
			if (answer.delivered === 0) return { outcome: "nowhere", problem: "Hark has no iPhone to send to" };
			return answer.eventId === undefined
				? { outcome: "sent" }
				: { outcome: "sent", pending: { id: answer.eventId, session, question: text } };
		} catch (error) {
			return { outcome: "again", problem: wordsOf(error) };
		}
	},
	receive: async (line, root) => {
		const messages: Incoming[] = [];
		const settled: string[] = [];
		for (const { id, session, question } of line.pending) {
			const { status, body } = await call(line, `/events/${id}`, {}, root);
			if (status !== 200 && status !== 404) continue;
			const { over, words } = answerOf(body.event?.response);
			if (over) settled.push(id);
			// With its question: an answer is to that, and to nothing else.
			if (words !== undefined) messages.push({ id, session, text: `To your question "${question}": ${words}` });
		}
		return { messages, settled };
	},
};
