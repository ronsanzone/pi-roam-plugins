// What a board does through the desktop app, on an app the test plays.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BOARDS_FOLDER, Boards, fileFor } from "../boards.ts";
import { type Desktop, type Doc, originsIn } from "../desktop.ts";

let folder: string;
beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(homedir(), ".pi-tldraw-test-")));
});
afterEach(() => rm(folder, { recursive: true }));

type Open = {
	id: string;
	name: string;
	filePath: string;
	documentId: string;
	shared: boolean;
	unsavedChanges: boolean;
};

/** An app sharing one document at a time, a new link per share. */
function app(options: { running?: boolean; installed?: boolean; origins?: ReadonlyMap<number, string> } = {}) {
	const docs: Open[] = [];
	const calls: string[] = [];
	let running = options.running ?? true;
	let shares = 0;
	const desktop: Desktop = {
		installed: async () => options.installed ?? true,
		docs: async () => (running ? (docs.map((doc) => ({ ...doc })) as Doc[]) : undefined),
		launch: async (file) => {
			calls.push(`launch ${file === undefined ? "" : file.slice(folder.length + 1)}`.trim());
			running = true;
			if (file === undefined) return;
			const documentId = `d${docs.length}`;
			docs.push({
				id: `tldr:${documentId}`,
				name: documentId,
				filePath: file,
				documentId,
				shared: false,
				unsavedChanges: false,
			});
		},
		create: async () => assert.fail("nothing is created here"),
		run: async (target, code) => {
			if (code.includes("saveDoc")) calls.push(`save ${target === "search" ? "" : target.doc}`);
			return code.startsWith("throw") ? Promise.reject(new Error("boom")) : { ran: code };
		},
		scriptFolder: async () => {
			await mkdir(join(folder, "script"), { recursive: true });
			for (const doc of docs) Object.assign(doc, { hasScript: true });
			return { scriptDir: join(folder, "script") };
		},
		scriptStatus: async () => {
			const main = await readFile(join(folder, "script/main.js"), "utf8").catch(() => "");
			return main.includes("bad")
				? { state: "error", lastApplyError: "bad" }
				: { state: "applied", lastApplyError: null };
		},
		share: async (id) => {
			for (const doc of docs) doc.shared = doc.id === id;
			shares += 1;
			return `http://a-b-c.local:8537/f/${id.slice(5)}#token${shares}`;
		},
		origins: async () => options.origins ?? new Map([[8537, "https://mac.example.ts.net:10001"]]),
	};
	return { desktop, docs, calls };
}

async function file(name: string): Promise<string> {
	await writeFile(join(folder, name), "");
	return join(folder, name);
}

it("starts the app, opens the file and frames its share at the Tailscale address", async () => {
	const played = app({ running: false });
	const boards = new Boards(played.desktop);
	const a = await file("a.tldraw");
	assert.equal((await boards.status(a)).app, "stopped");
	const live = await boards.goLive(a, undefined);
	assert.equal(live.url, "https://mac.example.ts.net:10001/f/d0#token1");
	assert.deepEqual(played.calls, ["launch", "launch a.tldraw"]);
	const status = await boards.status(a);
	assert.deepEqual([status.live, status.share, status.other], [true, live.share, null]);
	assert.deepEqual(await boards.goLive(a, undefined), live, "a live board keeps its link");
});

it("moves the live place to another board, saving the first", async () => {
	const played = app();
	const boards = new Boards(played.desktop);
	const [a, b] = [await file("a.tldraw"), await file("b.tldraw")];
	await boards.goLive(a, undefined);
	await boards.goLive(b, undefined);
	assert.ok(played.calls.includes("save tldr:d0"));
	const status = await boards.status(a);
	assert.deepEqual([status.live, status.share, status.other], [false, null, "d1"]);
});

it("opens a file once for two calls at once", async () => {
	const played = app();
	const boards = new Boards(played.desktop);
	const a = await file("a.tldraw");
	await Promise.all([boards.run(a, "1"), boards.read(a), boards.goLive(a, undefined)]);
	assert.equal(played.calls.filter((call) => call.startsWith("launch")).length, 1);
});

it("takes a person's own link for this board only", async () => {
	const boards = new Boards(app().desktop);
	const a = await file("a.tldraw");
	assert.equal(
		(await boards.goLive(a, "http://192.168.0.8:8537/f/d0#mine")).url,
		"https://mac.example.ts.net:10001/f/d0#mine",
	);
	for (const link of [
		"http://x.local:8537/f/other#t",
		"https://evil.example/f/d0#t",
		"http://x.local:22/f/d0",
		"nonsense",
	]) {
		await assert.rejects(boards.goLive(a, link), /not a share link/);
	}
});

it("says what is missing: the app, an address, the app's own error", async () => {
	const a = await file("a.tldraw");
	await assert.rejects(
		new Boards(app({ running: false, installed: false }).desktop).goLive(a, undefined),
		/not installed/,
	);
	await assert.rejects(new Boards(app({ origins: new Map() }).desktop).goLive(a, undefined), /port 8537/);
	await assert.rejects(new Boards(app().desktop).run(a, "throw 1"), /boom/);
});

it("takes only .tldraw files in the home folder, and names a new one safely", async () => {
	const a = await file("a.tldraw");
	assert.equal(await fileFor({ path: a }, "x"), a);
	const outside = await mkdtemp(join(tmpdir(), "pi-tldraw-"));
	try {
		await writeFile(join(outside, "o.tldraw"), "");
		await symlink(join(outside, "o.tldraw"), join(folder, "link.tldraw"));
		for (const path of [
			join(outside, "o.tldraw"),
			join(folder, "link.tldraw"),
			await file("n.txt"),
			"a.tldraw",
			join(folder, "none.tldraw"),
		]) {
			await assert.rejects(fileFor({ path }, "x"), /not a .tldraw file/);
		}
	} finally {
		await rm(outside, { recursive: true });
	}
	assert.equal(await fileFor({ name: "../../Plan: Q3" }, "0000-123456"), join(BOARDS_FOLDER, "Plan Q3 123456.tldraw"));
});

it("reads the HTTPS addresses from tailscale's status", () => {
	const proxy = (port: number) => ({ Handlers: { "/": { Proxy: `http://127.0.0.1:${port}` } } });
	const found = originsIn({
		TCP: { 443: { HTTPS: true }, 10001: { HTTPS: true }, 8787: { HTTP: true } },
		Web: { "m.ts.net:443": proxy(3000), "m.ts.net:10001": proxy(8537), "m.ts.net:8787": proxy(8538) },
	});
	assert.deepEqual(
		[...found],
		[
			[3000, "https://m.ts.net"],
			[8537, "https://m.ts.net:10001"],
		],
	);
	assert.equal(originsIn(null).size, 0);
});

it("says to look at the Mac when macOS holds the launch", async () => {
	const { desktop } = app({ running: false });
	const held: Desktop = { ...desktop, launch: () => Promise.reject(new Error("Command failed: open -1712")) };
	await assert.rejects(new Boards(held).goLive(await file("a.tldraw"), undefined), /macOS may be asking/);
});

it("writes a script, reads it back, deletes a file, and says what the app found wrong", async () => {
	const played = app();
	const boards = new Boards(played.desktop);
	const a = await file("a.tldraw");
	assert.deepEqual(await boards.readScript(a), { state: "none", error: null, files: [] });
	const written = await boards.writeScript(a, [
		{ path: "main.js", content: "ok" },
		{ path: "lib/x.js", content: "x" },
	]);
	assert.equal(written.state, "applied");
	assert.deepEqual(written.files.map(({ path }) => path).sort(), ["lib/x.js", "main.js"]);
	assert.ok(played.calls.includes("save tldr:d0"));
	const failed = await boards.writeScript(a, [
		{ path: "lib/x.js", content: null },
		{ path: "main.js", content: "bad" },
	]);
	assert.deepEqual(failed, { state: "error", error: "bad", files: [{ path: "main.js", content: "bad" }] });
});

it("keeps a script's files in its folder, writing nothing when one path leads out", async () => {
	const boards = new Boards(app().desktop);
	const a = await file("a.tldraw");
	await mkdir(join(folder, "script"));
	await symlink(homedir(), join(folder, "script/out"));
	for (const path of ["../x.js", "/tmp/x.js", "lib/../../x.js", "out/x.js", ".", "lib/"]) {
		const files = [
			{ path: "main.js", content: "ok" },
			{ path, content: "x" },
		];
		await assert.rejects(boards.writeScript(a, files), /not a path inside/, path);
	}
	await assert.rejects(readFile(join(folder, "script/main.js")));
});
