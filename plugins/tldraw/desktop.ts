// The tldraw office desktop app on this Mac: its local agent API (documented by its `/readme`), launching it, and which
// Tailscale address fronts its share port. `share` alone uses the app's internals (no API starts a share), so it is the
// part an app update may break; a person's pasted link is the way around it.
import { execFile } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const APP = "/Applications/tldraw office.app";
const SERVER_JSON = join(homedir(), "Library/Application Support/tldraw/server.json");
const TAILSCALE = [
	"/usr/local/bin/tailscale",
	"/opt/homebrew/bin/tailscale",
	"/Applications/Tailscale.app/Contents/MacOS/Tailscale",
];

/** The ports the app shares on: the first free one of these. */
export const SHARE_PORTS = { first: 8537, last: 8546 } as const;

/** A document open in the app, as its API lists it. */
export type Doc = {
	readonly id: string;
	readonly name: string;
	readonly filePath: string | null;
	readonly shared?: boolean;
	readonly unsavedChanges?: boolean | null;
	readonly hasScript?: boolean;
};

/** What the boards need of the app; tests give their own. */
export type Desktop = {
	installed(): Promise<boolean>;
	/** The open documents; `undefined` while the app isn't running. */
	docs(): Promise<readonly Doc[] | undefined>;
	launch(file?: string): Promise<void>;
	create(directory: string, name: string): Promise<void>;
	/** Runs `code` against a document's editor (`exec`) or the app's search API (`search`); answers its result. */
	run(target: { readonly doc: string } | "search", code: string): Promise<unknown>;
	/** The folder a document's script lives in while it is open; the app makes a starter `main.js` where there is none. */
	scriptFolder(doc: string): Promise<{ readonly scriptDir: string }>;
	scriptStatus(doc: string): Promise<{ readonly state: string; readonly lastApplyError: string | null }>;
	/** Shares a document (a document shared already stays so) and answers its invitation link. */
	share(doc: string): Promise<string>;
	/** The HTTPS origins Tailscale serves, by the local port each points to. */
	origins(): Promise<ReadonlyMap<number, string>>;
};

type Server = { readonly port: number; readonly token: string };

async function server(): Promise<Server | undefined> {
	try {
		const { port, token } = JSON.parse(await readFile(SERVER_JSON, "utf8")) as Partial<Server>;
		return typeof port === "number" && typeof token === "string" ? { port, token } : undefined;
	} catch {
		return undefined;
	}
}

type Answer = { readonly success?: boolean; readonly result?: unknown; readonly error?: unknown };

async function call(method: "GET" | "POST", path: string, body?: string, type = "text/plain"): Promise<unknown> {
	const at = await server();
	if (at === undefined) throw new Error("the app is not running");
	const response = await fetch(`http://127.0.0.1:${at.port}${path}`, {
		method,
		headers: { authorization: `Bearer ${at.token}`, "content-type": type },
		...(body === undefined ? {} : { body }),
		signal: AbortSignal.timeout(60_000),
	});
	const answer = (await response.json()) as Answer;
	if (!response.ok || answer.success !== true) {
		throw new Error(typeof answer.error === "string" ? answer.error : `the app answered ${response.status}`);
	}
	return answer.result;
}

const post = (path: string, body: string, type: string) => call("POST", path, body, type);

/** Finds the page's own bridge to the app among its module's exports (their names are minified), then shares. */
const SHARE = `
const url = performance.getEntriesByType("resource").map((e) => e.name).find((u) => /\\/assets\\/index-[^/]*\\.js/.test(u));
if (!url) throw new Error("no page module");
const host = Object.values(await import(url)).find((v) => v?.collaboration?.share && v.collaboration.getShareInfo);
if (!host) throw new Error("no sharing bridge");
const started = await host.collaboration.share();
if (!started.ok) throw new Error(started.error);
const info = await host.collaboration.getShareInfo();
if (!info.active) throw new Error("the share did not start");
return info.shareLink;`;

export const tldrawOffice: Desktop = {
	installed: () =>
		access(APP).then(
			() => true,
			() => false,
		),
	docs: async () => {
		try {
			return (await post("/api/search", "return await api.getDocs()", "text/plain")) as Doc[];
		} catch {
			return undefined;
		}
	},
	launch: async (file) => {
		await exec("/usr/bin/open", ["-g", "-a", APP, ...(file === undefined ? [] : [file])]);
	},
	create: async (directory, name) => {
		await post("/api/docs/create", JSON.stringify({ name, directory }), "application/json");
	},
	// The app matches a document's id raw: encoded, it isn't found.
	run: (target, code) => post(target === "search" ? "/api/search" : `/api/doc/${target.doc}/exec`, code, "text/plain"),
	scriptFolder: async (doc) =>
		(await call("POST", `/api/doc/${doc}/script-workspace`)) as { readonly scriptDir: string },
	scriptStatus: async (doc) =>
		(await call("GET", `/api/doc/${doc}/script-status`)) as {
			readonly state: string;
			readonly lastApplyError: string | null;
		},
	share: async (doc) => String(await post(`/api/doc/${doc}/exec`, SHARE, "text/plain")),
	origins: async () => {
		for (const command of TAILSCALE) {
			try {
				const { stdout } = await exec(command, ["serve", "status", "--json"], { timeout: 10_000 });
				return originsIn(JSON.parse(stdout));
			} catch {}
		}
		return new Map();
	},
};

/** The HTTPS origins in `tailscale serve status --json`, by the loopback port each one's root points to. */
export function originsIn(status: unknown): ReadonlyMap<number, string> {
	const { Web = {}, TCP = {} } = (status ?? {}) as {
		Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>;
		TCP?: Record<string, { HTTPS?: boolean }>;
	};
	const found = new Map<number, string>();
	for (const [address, { Handlers = {} }] of Object.entries(Web)) {
		const port = /^http:\/\/(?:127\.0\.0\.1|localhost):(\d+)\/?$/.exec(Handlers["/"]?.Proxy ?? "")?.[1];
		const at = address.lastIndexOf(":");
		if (port === undefined || TCP[address.slice(at + 1)]?.HTTPS !== true) continue;
		found.set(Number(port), new URL(`https://${address}`).origin);
	}
	return found;
}
