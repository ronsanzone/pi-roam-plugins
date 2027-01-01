// A repository of a test's own, and someone who reads it, as the page does.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { judge, type Since, type Step } from "../src/model/seen.ts";

export const TMP = realpathSync(mkdtempSync(join(tmpdir(), "gneiss-seen-")));
process.env.GNEISS_CACHE = join(TMP, "cache");
export const desk = await import("../src/engine/desk.ts");

export const body = (name: string, lines = 40) =>
	`${Array.from({ length: lines }, (_, i) => `const ${name}${i} = ${i};`).join("\n")}\n`;

export let count = 0;
/** A branch `work` with one commit on `main`'s first, and someone who reads it. */
export function desktop() {
	const dir = join(TMP, `r${count++}`);
	mkdirSync(dir);
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
			cwd: dir,
			encoding: "utf8",
			stdio: ["pipe", "pipe", "pipe"],
		});
	const path = (file: string) => join(dir, file);
	const write = (file: string, text: string | Buffer) => writeFileSync(path(file), text);
	const edit = (file: string, from: string, to: string) => {
		const text = readFileSync(path(file), "utf8");
		assert.ok(text.includes(from), `${file} has ${from}`);
		write(file, text.replace(from, to));
	};
	const commit = (message: string) => {
		git("add", "-A");
		git("commit", "-qm", message);
	};
	git("init", "-q");
	git("symbolic-ref", "HEAD", "refs/heads/main");
	for (const name of ["a", "b", "c"]) write(`${name}.ts`, body(name));
	commit("start");
	git("checkout", "-qb", "work");
	edit("a.ts", "a10 = 10", "a10 = 'mine'");
	edit("b.ts", "b10 = 10", "b10 = 'mine'");
	commit("one");

	const steps: Step[] = [];
	let clock = 1;
	const read = async (spec = "", only?: string[]) => {
		const { review } = await desk.open(dir, spec);
		const files = review.facts.files.filter((f) => !only || only.includes(f.path));
		for (const f of files) steps.push({ path: f.path, from: f.old!, to: f.now!, place: review.place, at: clock++ });
		await desk.holdFiles(
			review.id,
			files.map((f) => f.path),
		);
		return review;
	};
	const look = async (spec = ""): Promise<Record<string, Since | "unread">> => {
		const { review } = await desk.open(dir, spec);
		const found = judge(review.facts.files, steps, review.place);
		const told = found.ask.length || found.loose.length ? await desk.since(review.id, found) : {};
		return Object.fromEntries(
			review.facts.files.map(({ path }) => {
				const state = found.states.get(path)!;
				return [path, told[path] ?? (state === "unread" ? state : { state, add: 0, del: 0 })];
			}),
		);
	};
	/** What someone else put on main. */
	const upstream = (change: () => void) => {
		git("checkout", "-q", "main");
		change();
		commit("upstream");
		git("checkout", "-q", "work");
	};
	const rebase = () => git("rebase", "-q", "main");
	return { dir, git, path, write, edit, commit, read, look, upstream, rebase, steps };
}
