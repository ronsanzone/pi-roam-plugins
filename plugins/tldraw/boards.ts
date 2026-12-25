// What a board does through the desktop app: found by its file, opened, shared, drawn on, saved. The app shares one
// board at a time, so everything that opens or shares runs one after the other.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import { invalid } from "@earendil-works/pi-roam/v1";
import { type Desktop, type Doc, SHARE_PORTS } from "./desktop.ts";
import { messages } from "./messages.ts";

/** Where new boards go: outside Documents, which macOS would ask the person about. */
export const BOARDS_FOLDER = join(homedir(), "tldraw");

const START_MS = 30_000;
const SHARE_MS = 15_000;
const SCRIPT_MS = 20_000;
/** What a read of a script answers of one file, and of all. */
const SCRIPT_BYTES = 400_000;

const refuse = {
	badPath: () =>
		invalid("args", "tldraw: not a .tldraw file in the home folder", { message: messages.message("badPath") }),
	noApp: () => invalid("args", "tldraw: the app is not installed", { message: messages.message("noApp") }),
	noStart: () =>
		invalid(
			"args",
			"tldraw: the app did not answer; macOS may be asking on the Mac's screen whether to open it (a person must answer)",
			{ message: messages.message("noStart") },
		),
	noOpen: () => invalid("args", "tldraw: the app did not open the file", { message: messages.message("noOpen") }),
	noShare: (why: string) =>
		invalid("args", `tldraw: sharing did not start: ${why}`, { message: messages.message("noShare") }),
	noAddress: (port: number) =>
		invalid("args", `tldraw: no Tailscale HTTPS address points to port ${port}`, {
			message: messages.message("noAddress", String(port)),
		}),
	badScript: (path: string) =>
		invalid("args", `tldraw: not a path inside the script's folder: ${path}`, {
			message: messages.message("badScript"),
		}),
	badRecipe: (recipe: string) =>
		invalid("args", `tldraw: no recipe "${recipe}"; leave it out to list them`, {
			message: messages.message("badRecipe", recipe),
		}),
	badLink: () => invalid("args", "tldraw: not a share link for this board", { message: messages.message("badLink") }),
	failed: (error: unknown) => {
		const why = (error instanceof Error ? error.message : String(error)).slice(0, 2_000);
		return invalid("args", `tldraw: ${why}`, { message: messages.message("failed", why) });
	},
};

/** The file a new board gets: `path` checked, else a free name in `BOARDS_FOLDER` (made at the first open). */
export async function fileFor(input: { path?: string; name?: string }, id: string): Promise<string> {
	if (input.path !== undefined) {
		const asked = input.path.startsWith("~/") ? join(homedir(), input.path.slice(2)) : input.path;
		if (!isAbsolute(asked) || extname(asked).toLowerCase() !== ".tldraw") throw refuse.badPath();
		const file = await realpath(asked).catch(() => undefined);
		if (file === undefined || extname(file).toLowerCase() !== ".tldraw") throw refuse.badPath();
		const inHome = file.startsWith((await realpath(homedir())) + sep);
		if (!inHome || !(await stat(file)).isFile()) throw refuse.badPath();
		return file;
	}
	const name = (input.name ?? "Board")
		.replace(/[^\p{L}\p{N} _-]+/gu, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 80);
	return join(BOARDS_FOLDER, `${name || "Board"} ${id.replaceAll("-", "").slice(-6)}.tldraw`);
}

export class Boards {
	readonly #app: Desktop;
	/** The live share's link by its board's file: one at most. */
	#live: { readonly file: string; readonly url: string; readonly share: string } | undefined;
	#queue: Promise<unknown> = Promise.resolve();

	constructor(app: Desktop) {
		this.#app = app;
	}

	async status(file: string) {
		const docs = await this.#app.docs();
		if (docs === undefined) {
			const app = (await this.#app.installed()) ? ("stopped" as const) : ("missing" as const);
			return { app, open: false, live: false, unsaved: false, share: null, other: null };
		}
		const doc = await docOf(docs, file);
		const live = doc?.shared === true;
		return {
			app: "running" as const,
			open: doc !== undefined,
			live,
			unsaved: doc?.unsavedChanges === true,
			share: live && this.#live?.file === file ? this.#live.share : null,
			other: docs.find((each) => each.shared === true && each !== doc)?.name ?? null,
		};
	}

	/** Shares `file` and answers its address in a pane; `link` is a person's own invitation from the app's Share. */
	goLive(file: string, link: string | undefined): Promise<{ url: string; share: string }> {
		return this.#one(async () => {
			const doc = await this.#opened(file);
			if (doc.shared === true && link === undefined && this.#live?.file === file) return withoutFile(this.#live);
			// The board that stops being live keeps what people drew on it.
			for (const other of (await this.#app.docs()) ?? []) {
				if (other.shared === true && other.id !== doc.id && other.filePath !== null) await this.#save(other.id);
			}
			const invitation = parsed(link ?? (await this.#share(doc.id)));
			if (invitation === undefined) throw link === undefined ? refuse.noShare("no link") : refuse.badLink();
			const id = (doc as Doc & { readonly documentId?: string }).documentId;
			if (id !== undefined && invitation.pathname !== `/f/${id}`) throw refuse.badLink();
			const origin = (await this.#app.origins()).get(Number(invitation.port));
			if (origin === undefined) throw refuse.noAddress(Number(invitation.port));
			const url = `${origin}${invitation.pathname}${invitation.search}${invitation.hash}`;
			this.#live = { file, url, share: createHash("sha256").update(url).digest("hex").slice(0, 16) };
			return withoutFile(this.#live);
		});
	}

	async save(file: string): Promise<void> {
		const doc = await docOf((await this.#app.docs()) ?? [], file);
		if (doc !== undefined) await this.#save(doc.id);
	}

	async run(file: string, code: string): Promise<{ json: string }> {
		const doc = await this.#one(() => this.#opened(file));
		const result = await this.#ready(() => this.#app.run({ doc: doc.id }, code));
		await this.#save(doc.id);
		return { json: JSON.stringify(result ?? null) };
	}

	async read(file: string): Promise<{ json: string }> {
		const id = JSON.stringify((await this.#one(() => this.#opened(file))).id);
		const code =
			`const [page, bindings, comments] = await Promise.all([api.getShapes(${id}), api.getBindings(${id}), ` +
			`api.getComments(${id})]); return { page, bindings, comments };`;
		return { json: JSON.stringify((await this.#ready(() => this.#app.run("search", code))) ?? null) };
	}

	async screenshot(file: string) {
		const id = JSON.stringify((await this.#one(() => this.#opened(file))).id);
		const shot = (await this.#ready(() =>
			this.#app.run("search", `return await api.getScreenshot(${id}, { size: "medium" })`),
		)) as { filePath: string; width: number; height: number };
		const data = await readFile(shot.filePath);
		return {
			data: data.toString("base64"),
			mimeType: "image/jpeg",
			width: Math.round(shot.width),
			height: Math.round(shot.height),
		};
	}

	/** The app's recipes: asked of the app, so they are its version's. */
	async recipes(file: string, recipe: string | undefined): Promise<{ json: string }> {
		await this.#one(() => this.#opened(file));
		const code =
			recipe === undefined
				? "return Object.values(api.recipes).map(({ id, title, whenToUse }) => ({ id, title, whenToUse }))"
				: `return api.recipes[${JSON.stringify(recipe)}]?.body ?? null`;
		const found = await this.#ready(() => this.#app.run("search", code));
		if (found === null || found === undefined) throw refuse.badRecipe(recipe ?? "");
		return { json: JSON.stringify(found) };
	}

	async readScript(file: string) {
		const doc = await this.#one(() => this.#opened(file));
		// Asking for the folder makes a starter script: a board without one is left as it is.
		if (doc.hasScript !== true) return { state: "none" as const, error: null, files: [] };
		return this.#script(doc.id);
	}

	/** Writes the script's files, waits until the app took them up, saves; `error` is what the app says is wrong. */
	writeScript(file: string, files: readonly { readonly path: string; readonly content: string | null }[]) {
		return this.#one(async () => {
			const doc = await this.#opened(file);
			const { scriptDir } = await this.#ready(() => this.#app.scriptFolder(doc.id));
			// Every path checked before the first write: a refused one changes nothing.
			const targets = await Promise.all(
				files.map(async (each) => ({ ...each, at: await inside(scriptDir, each.path) })),
			);
			for (const { at, content } of targets) {
				if (content === null) await rm(at, { force: true });
				else {
					await mkdir(dirname(at), { recursive: true });
					await writeFile(at, content);
				}
			}
			const until = Date.now() + SCRIPT_MS;
			for (;;) {
				await pause(400);
				const { state } = await this.#ready(() => this.#app.scriptStatus(doc.id));
				if (state === "applied" || state === "error" || Date.now() > until) break;
			}
			await this.#save(doc.id);
			return this.#script(doc.id);
		});
	}

	async #script(doc: string) {
		const { scriptDir } = await this.#ready(() => this.#app.scriptFolder(doc));
		const { state, lastApplyError } = await this.#ready(() => this.#app.scriptStatus(doc));
		const files: { path: string; content: string }[] = [];
		let room = SCRIPT_BYTES;
		for (const each of await readdir(scriptDir, { recursive: true, withFileTypes: true })) {
			// Text only: a script's pictures and fonts travel with it, and say nothing as text.
			if (!each.isFile() || !/\.(js|mjs|json|css|txt|md|svg)$/i.test(each.name)) continue;
			const at = join(each.parentPath, each.name);
			const content = await readFile(at, "utf8");
			room -= content.length;
			if (room < 0) break;
			files.push({ path: relative(scriptDir, at), content });
		}
		return {
			state: state === "applied" || state === "error" ? (state as "applied" | "error") : ("pending" as const),
			error: lastApplyError,
			files,
		};
	}

	/** Runs `work` after what is under way. */
	#one<T>(work: () => Promise<T>): Promise<T> {
		const run = this.#queue.then(work, work);
		this.#queue = run.catch(() => undefined);
		return run;
	}

	/** The app's own failure, in its words. */
	async #ready<T>(work: () => Promise<T>): Promise<T> {
		try {
			return await work();
		} catch (error) {
			throw refuse.failed(error);
		}
	}

	#save(doc: string): Promise<unknown> {
		return this.#ready(() => this.#app.run({ doc }, "await helpers.saveDoc()"));
	}

	/** A window just opened isn't connected yet: tried again for a while. */
	async #share(doc: string): Promise<string> {
		const until = Date.now() + SHARE_MS;
		for (;;) {
			try {
				return await this.#app.share(doc);
			} catch (error) {
				if (Date.now() > until) throw refuse.noShare(error instanceof Error ? error.message : String(error));
				await pause(500);
			}
		}
	}

	/** `file` open in the app: the app started, the file made when it is new. */
	async #opened(file: string): Promise<Doc> {
		let docs = await this.#app.docs();
		const open = await docOf(docs ?? [], file);
		if (open !== undefined) return open;
		if (!(await this.#app.installed())) throw refuse.noApp();
		if (docs === undefined) {
			// macOS's first-open prompt holds the launch until it times out: said as such, not as a failed command.
			await this.#app.launch().catch(() => {
				throw refuse.noStart();
			});
			docs = await waited(() => this.#app.docs());
			if (docs === undefined) throw refuse.noStart();
		}
		const exists = await stat(file).then(
			() => true,
			() => false,
		);
		if (exists) await this.#ready(() => this.#app.launch(file));
		else if (dirname(file) === BOARDS_FOLDER) {
			await mkdir(BOARDS_FOLDER, { recursive: true });
			await this.#ready(() => this.#app.create(BOARDS_FOLDER, basename(file)));
		} else throw refuse.noOpen();
		const doc = await waited(async () => docOf((await this.#app.docs()) ?? [], file));
		if (doc === undefined) throw refuse.noOpen();
		// Listed before its editor answers.
		await waited(() => this.#app.run({ doc: doc.id }, "return true").catch(() => undefined));
		return doc;
	}
}

function withoutFile({ url, share }: { readonly url: string; readonly share: string }) {
	return { url, share };
}

/** `path` in `folder`, refused when it leads out of it, by itself or through a link. */
async function inside(folder: string, path: string): Promise<string> {
	const at = join(folder, path);
	if (isAbsolute(path) || !at.startsWith(folder + sep) || at.endsWith(sep)) throw refuse.badScript(path);
	const root = await realpath(folder);
	for (let near = at; near !== folder; near = dirname(near)) {
		const real = await realpath(near).catch(() => undefined);
		if (real === undefined) continue;
		if (!real.startsWith(root + sep)) throw refuse.badScript(path);
		break;
	}
	return at;
}

/** An invitation of the app's: plain http on one of its share ports, naming a board. */
function parsed(link: string): URL | undefined {
	const url = URL.canParse(link.trim()) ? new URL(link.trim()) : undefined;
	const port = Number(url?.port);
	const ours = url?.protocol === "http:" && port >= SHARE_PORTS.first && port <= SHARE_PORTS.last;
	return ours && /^\/f\/[\w-]+$/.test(url.pathname) ? url : undefined;
}

async function docOf(docs: readonly Doc[], file: string): Promise<Doc | undefined> {
	const real = (path: string) => realpath(path).catch(() => path);
	const wanted = await real(file);
	for (const doc of docs) if (doc.filePath !== null && (await real(doc.filePath)) === wanted) return doc;
	return undefined;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What `ask` answers once it answers something, `undefined` after `START_MS`. */
async function waited<T>(ask: () => Promise<T | undefined>): Promise<T | undefined> {
	const until = Date.now() + START_MS;
	while (Date.now() < until) {
		const answer = await ask();
		if (answer !== undefined) return answer;
		await pause(300);
	}
	return undefined;
}
