// One `imsg rpc` program (github.com/openclaw/imsg, MIT) for this server: it reads this Mac's Messages and sends through
// it. Started when first needed, and again after it ends.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";

const PATIENCE = () => Number(process.env.RONSANZONE_REACH_PATIENCE_MS) || 40_000;
const PLACES = ["/opt/homebrew/bin/imsg", "/usr/local/bin/imsg"];
const program = () => process.env.RONSANZONE_REACH_IMSG || (PLACES.find((path) => existsSync(path)) ?? "imsg");

export class ImsgError extends Error {
	readonly code: number;
	constructor(message: string, code: number) {
		super(message);
		this.code = code;
	}
}

type Waiting = { readonly done: (value: unknown) => void; readonly failed: (error: Error) => void };

let child: ChildProcessWithoutNullStreams | undefined;
let next = 0;
const waiting = new Map<number, Waiting>();

function started(): ChildProcessWithoutNullStreams {
	if (child !== undefined) return child;
	const made = spawn(program(), ["rpc"]);
	child = made;
	const over = (error: Error) => {
		if (child !== made) return;
		child = undefined;
		for (const { failed } of waiting.values()) failed(error);
		waiting.clear();
	};
	made.on("error", (error) => over(new Error(`imsg didn't start: ${error.message}`)));
	made.on("exit", (code) => over(new Error(`imsg ended (${code})`)));
	made.stdin.on("error", () => {});
	made.stderr.resume();
	createInterface({ input: made.stdout }).on("line", (line) => {
		let answer: { id?: number; result?: unknown; error?: { code: number; message: string; data?: unknown } };
		try {
			answer = JSON.parse(line);
		} catch {
			return;
		}
		const asked = answer.id === undefined ? undefined : waiting.get(answer.id);
		if (answer.id === undefined || asked === undefined) return;
		waiting.delete(answer.id);
		if (answer.error === undefined) return asked.done(answer.result);
		const { code, message, data } = answer.error;
		asked.failed(new ImsgError(typeof data === "string" ? `${message}: ${data}` : message, code));
	});
	return made;
}

/** Asks `imsg` for `method`; an answer that never comes ends the program, for the next call to start it anew. */
export function imsg<T>(method: string, params: object): Promise<T> {
	const id = ++next;
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => {
			waiting.delete(id);
			reject(
				new Error("Messages didn't answer. This Mac may be asking, on its screen, to allow control of Messages"),
			);
			endImsg();
		}, PATIENCE());
		const over =
			<A>(then: (value: A) => void) =>
			(value: A) => {
				clearTimeout(timer);
				then(value);
			};
		waiting.set(id, { done: over(resolve as (value: unknown) => void), failed: over(reject) });
		started().stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
	});
}

export function endImsg(): void {
	child?.kill();
}
