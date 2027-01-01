// What counts as read, on real repositories: a person reads, the code moves, and only what is new may be left. A file
// that says "read" and is not is the worst this can do.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	appendFileSync,
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { toRead } from "../src/model/order.ts";
import { cleared, judge, type Since, type Step } from "../src/model/seen.ts";

const TMP = realpathSync(mkdtempSync(join(tmpdir(), "gneiss-seen-")));
process.env.GNEISS_CACHE = join(TMP, "cache");
const desk = await import("../src/engine/desk.ts");
const { left, takenOf } = await import("../src/model/marks.ts");

const body = (name: string, lines = 40) =>
	`${Array.from({ length: lines }, (_, i) => `const ${name}${i} = ${i};`).join("\n")}\n`;

let count = 0;
/** A branch `work` with one commit on `main`'s first, and someone who reads it. */
function desktop() {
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
type Desktop = ReturnType<typeof desktop>;

/** In short: `read`, `unread`, or the edits that are new, with why it says so. */
const short = (s: Since | "unread" | undefined) =>
	s === undefined
		? "gone"
		: s === "unread" || s.state === "read"
			? s === "unread"
				? s
				: "read"
			: `+${s.add} -${s.del}${s.why ? ` ${s.why}` : ""}`;

const mineElsewhere = (d: Desktop) => d.upstream(() => d.edit("a.ts", "a30 = 30", "a30 = 'up'"));
const more = (d: Desktop) => d.edit("a.ts", "a20 = 20", "a20 = 'new'");
const conflicting = (text: string) => (d: Desktop) => {
	d.upstream(() => d.edit("a.ts", "a10 = 10", "a10 = 'up'"));
	assert.throws(d.rebase);
	d.write("a.ts", body("a").replace("a10 = 10", text));
	d.git("add", "-A");
	d.git("-c", "core.editor=true", "rebase", "--continue");
};
const CASES: [
	name: string,
	then: (d: Desktop) => unknown,
	want: Record<string, string>,
	first?: (d: Desktop) => unknown,
][] = [
	[
		"a rebase, main edited the file elsewhere",
		(d) => {
			mineElsewhere(d);
			return d.rebase();
		},
		{ "a.ts": "read", "b.ts": "read" },
	],
	[
		"the same with one real edit",
		(d) => {
			mineElsewhere(d);
			d.rebase();
			more(d);
			return d.commit("two");
		},
		{ "a.ts": "+1 -1", "b.ts": "read" },
	],
	[
		"main merged into the branch",
		(d) => {
			mineElsewhere(d);
			return d.git("merge", "-q", "--no-edit", "main");
		},
		{ "a.ts": "read" },
	],
	["a conflict solved by hand", conflicting("a10 = 'both'"), { "a.ts": "+1 -1 clash" }],
	["a conflict solved by keeping mine", conflicting("a10 = 'mine'"), { "a.ts": "+0 -0 clash" }],
	[
		"a rebase that loses main's edit",
		(d) => {
			mineElsewhere(d);
			d.rebase();
			d.edit("a.ts", "a30 = 'up'", "a30 = 30");
			return d.git("commit", "-qa", "--amend", "--no-edit");
		},
		{ "a.ts": "+1 -1" },
	],
	[
		"a squash",
		(d) => {
			d.git("reset", "-q", "--soft", "main");
			return d.commit("one commit");
		},
		{ "a.ts": "read", "b.ts": "read" },
		(d) => {
			more(d);
			d.commit("two");
			return d.read();
		},
	],
	["another message", (d) => d.git("commit", "-q", "--amend", "-m", "other"), { "a.ts": "read" }],
	[
		"amended with an edit",
		(d) => {
			more(d);
			return d.git("commit", "-qa", "--amend", "--no-edit");
		},
		{ "a.ts": "+1 -1", "b.ts": "read" },
	],
	[
		"renamed",
		(d) => {
			d.git("mv", "a.ts", "z.ts");
			return d.commit("mv");
		},
		{ "z.ts": "read" },
	],
	[
		"renamed with an edit",
		(d) => {
			d.git("mv", "a.ts", "z.ts");
			d.edit("z.ts", "a20 = 20", "a20 = 2");
			return d.commit("mv");
		},
		{ "z.ts": "+1 -1" },
	],
	[
		"renamed, edited and rebased",
		(d) => {
			mineElsewhere(d);
			d.rebase();
			d.git("mv", "a.ts", "z.ts");
			d.edit("z.ts", "a20 = 20", "a20 = 2");
			return d.commit("mv");
		},
		{ "z.ts": "+1 -1" },
	],
	["an edit not committed", more, { "a.ts": "+1 -1", "b.ts": "read" }],
	[
		"read uncommitted, then committed",
		(d) => d.commit("two"),
		{ "a.ts": "read", "new.ts": "read" },
		(d) => {
			more(d);
			d.write("new.ts", "x\n");
			return d.read();
		},
	],
	[
		"an edit and back",
		(d) => {
			d.edit("a.ts", "a20 = 'new'", "a20 = 20");
			return d.commit("back");
		},
		{ "a.ts": "read" },
		async (d) => {
			await d.read();
			more(d);
			d.commit("two");
			return d.read();
		},
	],
	[
		"the first of two commits read alone",
		() => {},
		{ "a.ts": "+1 -1", "b.ts": "read" },
		(d) => {
			more(d);
			d.commit("two");
			return d.read(d.git("rev-parse", "HEAD^").trim());
		},
	],
	[
		"both commits read one by one",
		() => {},
		{ "a.ts": "read", "b.ts": "read" },
		async (d) => {
			more(d);
			d.commit("two");
			await d.read(d.git("rev-parse", "HEAD").trim());
			return d.read(d.git("rev-parse", "HEAD^").trim());
		},
	],
	[
		"only the last commit read",
		() => {},
		{ "a.ts": "+1 -1", "b.ts": "unread" },
		(d) => {
			more(d);
			d.commit("two");
			return d.read(d.git("rev-parse", "HEAD").trim());
		},
	],
	[
		"the branch read, then the uncommitted work alone",
		() => {},
		{ "a.ts": "read" },
		async (d) => {
			await d.read();
			more(d);
			return d.read("uncommitted");
		},
	],
	[
		"both read one by one, then rebased",
		(d) => {
			mineElsewhere(d);
			return d.rebase();
		},
		{ "a.ts": "read", "b.ts": "read" },
		async (d) => {
			more(d);
			d.commit("two");
			await d.read(d.git("rev-parse", "HEAD^").trim());
			return d.read(d.git("rev-parse", "HEAD").trim());
		},
	],
	[
		"a forced push, the old commits gone from git",
		(d) => {
			more(d);
			d.git("commit", "-qa", "--amend", "--no-edit");
			d.git("reflog", "expire", "--expire=now", "--all");
			d.git("gc", "-q", "--prune=now");
		},
		{ "a.ts": "+1 -1", "b.ts": "read" },
	],
	[
		"half of it landed on main by squash",
		(d) => {
			const text = readFileSync(d.path("a.ts"), "utf8");
			d.upstream(() => d.write("a.ts", text));
			d.rebase();
			d.edit("b.ts", "b20 = 20", "b20 = 2");
			d.commit("two");
		},
		{ "a.ts": "gone", "b.ts": "+1 -1" },
	],
	[
		"a read file deleted",
		(d) => {
			d.git("rm", "-q", "a.ts");
			return d.commit("rm");
		},
		{ "a.ts": "+0 -40" },
	],
	[
		"a file only renamed, then edited",
		(d) => {
			d.edit("z.ts", "c20 = 20", "c20 = 2");
			return d.commit("edit");
		},
		{ "z.ts": "+1 -1", "a.ts": "read" },
		(d) => {
			d.git("mv", "c.ts", "z.ts");
			d.commit("mv");
			return d.read();
		},
	],
	// Beyond the first 23: where a tick would be false.
	[
		"made executable",
		(d) => {
			chmodSync(d.path("a.ts"), 0o755);
			return d.commit("x");
		},
		{ "a.ts": "+0 -0", "b.ts": "read" },
	],
	[
		"bytes that are no text, and another that reads the same",
		(d) => d.write("raw.txt", Buffer.from([0x61, 0xfe, 0x0a])),
		{ "raw.txt": "+1 -1" },
		(d) => {
			d.write("raw.txt", Buffer.from([0x61, 0xff, 0x0a]));
			return d.read();
		},
	],
	[
		"a picture changed",
		(d) => d.write("p.png", Buffer.from([0, 1, 3])),
		{ "p.png": "+0 -0" },
		(d) => {
			d.write("p.png", Buffer.from([0, 1, 2]));
			return d.read();
		},
	],
	[
		"an empty file read, another empty one made",
		(d) => d.write("two.py", ""),
		{ "one.py": "read", "two.py": "unread" },
		(d) => {
			d.write("one.py", "");
			return d.read();
		},
	],
	[
		"main deleted what the branch changed",
		(d) => {
			d.upstream(() => d.git("rm", "-q", "a.ts"));
			assert.throws(d.rebase);
			d.git("add", "a.ts");
			d.git("-c", "core.editor=true", "rebase", "--continue");
		},
		{ "a.ts": "+0 -0 clash" },
	],
	[
		"deleted, while main edited it",
		(d) => {
			mineElsewhere(d);
			assert.throws(d.rebase);
			d.git("rm", "-q", "a.ts");
			d.git("-c", "core.editor=true", "rebase", "--continue");
		},
		{ "a.ts": "+0 -0 clash" },
		(d) => {
			d.git("rm", "-q", "a.ts");
			d.git("commit", "-q", "--amend", "--no-edit");
			return d.read();
		},
	],
];

for (const [name, then, want, first] of CASES)
	test(`read, then ${name}`, { timeout: 60_000 }, async () => {
		const d = desktop();
		await (first ? first(d) : d.read());
		await then(d);
		const now = await d.look();
		assert.deepEqual(Object.fromEntries(Object.keys(want).map((p) => [p, short(now[p])])), want);
	});

test("trouble with one file leaves the others as they are, and shows that one as changed", async () => {
	const d = desktop();
	await d.read();
	more(d);
	d.edit("b.ts", "b20 = 20", "b20 = 2");
	// What no version writes, and git can do nothing with.
	d.steps.find((s) => s.path === "b.ts")!.from = undefined as never;
	const now = await d.look();
	assert.deepEqual([short(now["a.ts"]), short(now["b.ts"])], ["+1 -1", "+0 -0 lost"]);
});

test("only the new edits are shown, and start from what was read with main's own in it", async () => {
	const d = desktop();
	await d.read();
	mineElsewhere(d);
	d.rebase();
	more(d);
	const { review } = await desk.open(d.dir, "");
	const { "a.ts": a } = (await d.look()) as Record<string, Since>;
	assert.match(a!.patch!, /^--- a\/a\.ts$/m);
	assert.deepEqual(
		a!.patch!.split("\n").filter((l) => /^[-+][^-+]/.test(l)),
		["-const a20 = 20;", "+const a20 = 'new';"],
	);
	assert.doesNotMatch(a!.patch!, /^[-+].*(up|mine)/m);
	assert.equal(a!.moved, true);
	const both = await desk.filesOf(review.id, "a.ts", a!.from);
	assert.match(both.old, /a10 = 'mine'[\s\S]*a20 = 20;[\s\S]*a30 = 'up'/);
	await assert.rejects(desk.filesOf(review.id, "a.ts", "--output=x"), /No such content/);
});

test("another branch's reading never makes a file nobody opened here changed", async () => {
	const d = desktop();
	await d.read();
	d.git("checkout", "-qb", "other", "main");
	d.edit("a.ts", "a5 = 5", "a5 = 1");
	d.git("checkout", "-q", "work", "--", "b.ts");
	d.commit("other");
	const now = await d.look();
	// The very same edit, read before, is read.
	assert.deepEqual([short(now["a.ts"]), short(now["b.ts"])], ["unread", "read"]);
});

test("a cleared tick makes a file unread in this review, in all its scopes, and in no other", async () => {
	const d = desktop();
	const { place } = await d.read();
	// The same edit, read on another branch as well.
	d.git("checkout", "-qb", "other");
	const other = await d.read();
	d.git("checkout", "-q", "work");
	const now = Math.max(...d.steps.map((s) => s.at)) + 1;
	d.steps.splice(0, d.steps.length, ...cleared(d.steps, ["a.ts"], place, now));
	const states = async (spec = "") => Object.values(await d.look(spec)).map(short);
	assert.deepEqual(await states(), ["unread", "read"]);
	assert.deepEqual(await states(d.git("rev-parse", "HEAD").trim()), ["unread", "read"]);
	d.git("checkout", "-q", "other");
	assert.deepEqual(await states(), ["read", "read"]);
	more(d);
	assert.equal(short((await d.look())["a.ts"]), "+1 -1");
	d.git("checkout", "-q", "--", "a.ts");
	d.git("checkout", "-q", "work");
	// Read elsewhere later on, it has been read.
	const again = d.steps.find((s) => s.path === "a.ts" && s.place === other.place)!;
	d.steps.push({ ...again, at: now + 1 });
	assert.deepEqual(await states(), ["read", "read"]);
	d.steps.pop();
	// Ticked again here, it is read here.
	await d.read("", ["a.ts"]);
	assert.deepEqual(await states(), ["read", "read"]);
});

test("any look tidies the stores of all repositories, and touches nothing opened within 90 days", async () => {
	const [old, late, here] = [desktop(), desktop(), desktop()];
	const [a, b] = [await old.read(), await late.read()];
	const held = (r: typeof a) =>
		execFileSync("git", ["for-each-ref", `refs/seen/${r.place}`], { cwd: r.source.store, encoding: "utf8" }) !== "";
	const age = (path: string, days: number) => {
		const then = new Date(Date.now() - days * 86_400_000);
		utimesSync(path, then, then);
	};
	age(join(a.source.store, "opened", a.place), 91);
	age(join(b.source.store, "opened", b.place), 89);
	const swept = join(a.source.store, "..", "swept");
	// Done this week already.
	await desk.open(here.dir, "");
	assert.deepEqual([held(a), held(b)], [true, true]);
	age(swept, 8);
	await desk.open(here.dir, "");
	assert.deepEqual([held(a), held(b)], [false, true]);
	more(late);
	assert.equal(short((await late.look())["a.ts"]), "+1 -1");
});

test("what to read next is code, before documents, and lists and settings last", () => {
	const file = (path: string, add: number, more = {}) => ({ path, add, del: 0, test: false, ...more }) as never;
	const parts = {
		root: [file("catalog.json", 900), file(".gitignore", 3), file("bun.lock", 5000, { noise: "lockfile" })],
		docs: [file("README.md", 400)],
		code: [file("src/a.ts", 20), file("src/a.css", 5)],
		shell: [file("Makefile", 6)],
	};
	const order = Object.entries(parts).sort(([, a], [, b]) => toRead(b) - toRead(a));
	assert.deepEqual(
		order.map(([name]) => name),
		["code", "shell", "docs", "root"],
	);
});

test("what was read is gone: changed, with all of it to read, and no word of read", async () => {
	const d = desktop();
	const review = await d.read();
	rmSync(review.source.store, { recursive: true });
	more(d);
	d.git("commit", "-qa", "--amend", "--no-edit");
	d.git("reflog", "expire", "--expire=now", "--all");
	d.git("gc", "-q", "--prune=now");
	const now = await d.look();
	assert.deepEqual([short(now["a.ts"]), short(now["b.ts"])], ["+0 -0 lost", "read"]);
	assert.equal((now["a.ts"] as Since).patch, undefined);
	// A mark nobody knows the content of.
	d.steps.splice(0, d.steps.length, { path: "b.ts", from: "?", to: "?", place: review.place, at: 1 });
	assert.equal(short((await d.look())["b.ts"]), "+0 -0");
});

test("the branch and its uncommitted work are one review, and each commit a look at it", async () => {
	const d = desktop();
	more(d);
	d.commit("two");
	d.write("new.ts", "export const n = 1;\n");
	const all = await desk.open(d.dir, "");
	const names = ({ review }: typeof all) => review.facts.files.map((f) => f.path).join();
	assert.equal(names(all), "a.ts,b.ts,new.ts");
	const { scopes, place } = all.review.source;
	assert.deepEqual([scopes!.uncommitted, scopes!.commits.map((c) => c.title)], [true, ["two", "one"]]);
	const [last, alone] = [await desk.open(d.dir, scopes!.commits[0]!.spec), await desk.open(d.dir, "uncommitted")];
	assert.deepEqual([names(last), names(alone)], ["a.ts", "new.ts"]);
	assert.deepEqual([last.review.place, alone.review.place], [place, place]);
	assert.match((await desk.filesOf(last.review.id, "a.ts")).new, /a20 = 'new'/);
	// Typed as a range it is the same review, and in another worktree too.
	assert.equal((await desk.open(d.dir, "main...work")).review.place, place);
	d.git("checkout", "-q", "--detach");
	d.git("worktree", "add", "-q", join(d.dir, "../beside"), "work");
	assert.equal((await desk.open(join(d.dir, "../beside"), "")).review.place, place);
	assert.notEqual((await desk.open(d.dir, "")).review.place, place);
	rmSync(d.path("new.ts"));
	// Work that began on a local main ahead of the remote's begins there.
	d.git("checkout", "-q", "main");
	d.git("update-ref", "refs/remotes/origin/main", "main");
	d.git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
	d.edit("c.ts", "c1 = 1", "c1 = 2");
	d.commit("not pushed");
	assert.equal(names(await desk.open(d.dir, "")), "c.ts");
	d.git("checkout", "-qb", "later");
	d.edit("c.ts", "c5 = 5", "c5 = 6");
	d.commit("later");
	assert.deepEqual(
		(await desk.open(d.dir, "")).review.source.scopes!.commits.map((c) => c.title),
		["later"],
	);
	// Put on main by a fast-forward, it is still there to look at.
	d.git("branch", "-f", "main", "later");
	assert.equal(names(await desk.open(d.dir, "")), "c.ts");
});

test("a look writes nothing into the repository, misses no edit, and names what it could not take in", async () => {
	const d = desktop();
	const index = () => [
		readFileSync(d.path(".git/index")).toString("hex"),
		d.git("count-objects"),
		d.git("--no-optional-locks", "status", "--porcelain"),
	];
	d.write("c.ts", body("c").replace("c1 = 1", "c1 = 7"));
	d.git("add", "c.ts");
	// The same size, in the same second as the index was written.
	d.write("c.ts", body("c").replace("c1 = 1", "c1 = 8"));
	const at = statSync(d.path(".git/index")).mtime;
	utimesSync(d.path("c.ts"), at, at);
	d.git("init", "-q", "inner");
	writeFileSync(d.path("inner/x"), "x");
	d.write("secret", "s");
	chmodSync(d.path("secret"), 0);
	d.write("big.log", Buffer.alloc(11 * 1024 * 1024, 97));
	d.write('say "hi".md', "hi\n");
	const before = index();
	const { review } = await desk.open(d.dir, "uncommitted");
	assert.deepEqual(index(), before);
	assert.deepEqual(review.facts.files.map((f) => f.path).sort(), ["c.ts", 'say "hi".md']);
	assert.match((await desk.filesOf(review.id, "c.ts")).new, /c1 = 8/);
	assert.deepEqual(
		review.source.missing?.sort((a, b) => (a.path < b.path ? -1 : 1)),
		[
			{ path: "big.log", why: "large" },
			{ path: "secret", why: "unreadable" },
		],
	);
	// A file git knows that can't be read: named as well, and the rest is there.
	d.edit("b.ts", "b1 = 1", "b1 = 3");
	chmodSync(d.path("c.ts"), 0);
	const again = (await desk.open(d.dir, "uncommitted")).review;
	assert.ok(again.source.missing?.some((m) => m.path === "c.ts"));
	assert.ok(again.facts.files.some((f) => f.path === "b.ts"));
	chmodSync(d.path("c.ts"), 0o644);
	chmodSync(d.path("secret"), 0o644);
});

test("a shallow clone says what is missing, and an empty change has nothing in it", async () => {
	const d = desktop();
	more(d);
	d.commit("two");
	const clone = join(TMP, `shallow${count}`);
	execFileSync("git", ["clone", "-q", "--depth=1", "--no-single-branch", `file://${d.dir}`, clone]);
	execFileSync("git", ["checkout", "-q", "work"], { cwd: clone });
	await assert.rejects(desk.open(clone, ""), /shallow clone/);
	await assert.rejects(desk.open(clone, "HEAD"), /shallow clone/);
	await assert.rejects(desk.open(d.dir, "0123456789"), /no commit "0123456789"/);
	assert.equal((await desk.open(d.dir, "HEAD..HEAD")).review.facts.files.length, 0);
	assert.equal((await desk.open(d.dir, "uncommitted")).review.facts.files.length, 0);
});

test("read marks of 0.1 keep what they said, and an unknown one never says read", async () => {
	const d = desktop();
	more(d);
	const all = (await desk.open(d.dir, "")).review;
	const only = (await desk.open(d.dir, "uncommitted")).review;
	const keyOf = ({ path, hash }: { path: string; hash: string }) => `${path}@${hash}`;
	const keys = [
		keyOf(only.facts.files[0]!),
		keyOf(all.facts.files.find((f) => f.path === "b.ts")!),
		"c.ts@old",
		"odd@name@x",
	];
	const made = await desk.translate(all.id, keys);
	const unknown = (path: string) => ({ path, from: "?", to: "?" });
	assert.deepEqual(made.slice(2), [unknown("c.ts"), unknown("odd@name")]);
	d.steps.push(...made.map((s) => ({ ...s, place: all.place, at: 1 })));
	// Of a.ts only the uncommitted edit was read: the commit's is left.
	const now = await d.look();
	assert.deepEqual([short(now["a.ts"]), short(now["b.ts"])], ["+1 -1", "read"]);

	const note = (id: string, n: number) => ({
		id,
		anchor: { kind: "part" as const, part: "p" },
		messages: Array.from({ length: n }, (_, i) => ({ by: "me" as const, text: `${i}` })),
	});
	const was = { read: ["a"], notes: [note("x", 1)] };
	// The earlier version ran again: what came meanwhile comes along, and nothing twice.
	const later = left({ read: ["a", "b"], notes: [note("x", 2), note("y", 1)] }, takenOf(was));
	assert.deepEqual(
		[later.read, later.notes.map((n) => n.id), later.more.map((n) => n.messages[0]!.text)],
		[["b"], ["y"], ["1"]],
	);
	assert.deepEqual(left(was, takenOf(was)), { notes: [], more: [], read: [] });
});

test("a tour stays when its code moves on, and says where", async () => {
	const d = desktop();
	const { review } = await desk.open(d.dir, "");
	const place = (file: string, line: string) => ({ file, line, lead: "" });
	const chapter = (title: string, ...code: object[]) => ({ title, text: "", code });
	const tour = {
		title: "T",
		background: "",
		change: "",
		terms: [],
		skim: [],
		chapters: [
			chapter("a", place("a.ts", "const a10 = 'mine';")),
			chapter("b", place("b.ts", "const b10 = 'mine';")),
		],
	};
	assert.deepEqual(await desk.handInTour(review.id, { tour } as never), []);
	assert.deepEqual((await desk.open(d.dir, "")).tour?.moved, []);
	more(d);
	const first = (await desk.open(d.dir, "")).tour;
	assert.deepEqual([first?.moved, first?.gone], [[0], []]);
	d.edit("a.ts", "a10 = 'mine'", "a10 = 'else'");
	const then = (await desk.open(d.dir, "")).tour;
	assert.deepEqual([then?.moved, then?.gone], [[0], ["0 0"]]);
	// One commit alone has maps and tours of its own.
	assert.equal((await desk.open(d.dir, "uncommitted")).tour, null);
});

test("3,000 files read, and main moved in half of them", { timeout: 120_000 }, async () => {
	const d = desktop();
	d.git("checkout", "-q", "main");
	mkdirSync(d.path("m"));
	const name = (i: number) => `m/f${i}.ts`;
	for (let i = 0; i < 3000; i++) d.write(name(i), body(`v${i}_`, 60));
	d.commit("many");
	d.git("checkout", "-qB", "work", "main");
	for (let i = 0; i < 3000; i++) d.edit(name(i), `v${i}_10 = 10`, `v${i}_10 = 1`);
	d.commit("mine");
	const lap = async <T>(what: string, work: () => Promise<T>, most: number) => {
		const from = performance.now();
		const done = await work();
		const took = Math.round(performance.now() - from);
		console.log(`${what}: ${took} ms`);
		assert.ok(took < most, `${what} took ${took} ms`);
		return done;
	};
	await lap("open and keep all", () => d.read(), 60_000);
	d.upstream(() => {
		for (let i = 0; i < 1500; i++) d.edit(name(i), `v${i}_40 = 40`, `v${i}_40 = 4`);
	});
	d.rebase();
	appendFileSync(d.path(name(1)), "// new\n");
	const now = await lap("open and look", () => d.look(), 60_000);
	const all = Object.values(now).map(short);
	assert.deepEqual([all.length, all.filter((s) => s === "read").length, short(now[name(1)])], [3000, 2999, "+1 -0"]);
});

test.after(() => rmSync(TMP, { recursive: true, force: true }));
