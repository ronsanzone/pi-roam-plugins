// The program that talks to Reminders (`helper.swift`): built on this Mac when it is new, started, and asked line by
// line. It is an app of its own to macOS, "Apple for Pi", which is what a person allows once.
import { type ChildProcessWithoutNullStreams, execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { pluginFile } from "@earendil-works/chord/plugins";

const run = promisify(execFile);
const PATIENCE_MS = 20_000;
const IDENTITY = "ronsanzone.apple.helper";
const APP = join(homedir(), "Library/Application Support/Apple for Pi/Apple for Pi.app");
const PROGRAM = join(APP, "Contents/MacOS/apple-for-pi");

const INFO = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${IDENTITY}</string>
<key>CFBundleName</key><string>Apple for Pi</string>
<key>CFBundleExecutable</key><string>apple-for-pi</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
<key>NSRemindersFullAccessUsageDescription</key><string>Pi shows your reminders and lets your bot add, change and tick them off.</string>
</dict></plist>
`;

/** The program, built unless this very source was already. */
async function built(): Promise<string> {
	if (process.platform !== "darwin") throw new Error("Pi has to run on a Mac");
	const source = await readFile(pluginFile("helper.swift"), "utf8");
	const mark = join(APP, "../built");
	const wanted = createHash("sha256").update(source).update(INFO).digest("hex");
	if ((await readFile(mark, "utf8").catch(() => "")) === wanted) return PROGRAM;
	await rm(mark, { force: true });
	await rm(APP, { recursive: true, force: true });
	await mkdir(join(APP, "Contents/MacOS"), { recursive: true });
	await writeFile(join(APP, "Contents/Info.plist"), INFO);
	const code = join(APP, "../main.swift");
	await writeFile(code, source);
	await run("swiftc", ["-O", code, "-o", PROGRAM], { timeout: 180_000 }).catch((error: Error) => {
		throw new Error(`the helper didn't build. It needs Apple's tools: xcode-select --install (${error.message})`);
	});
	// Named by its identity alone, so what was allowed stays allowed when a later version is built.
	const requirement = `-r=designated => identifier "${IDENTITY}"`;
	await run("codesign", ["--force", "--sign", "-", requirement, APP], { timeout: 60_000 });
	await writeFile(mark, wanted);
	return PROGRAM;
}

type Waiting = { readonly done: (value: unknown) => void; readonly failed: (error: Error) => void };

/** One running helper. */
export class Helper {
	#child: ChildProcessWithoutNullStreams;
	#next = 0;
	#waiting = new Map<number, Waiting>();

	private constructor(child: ChildProcessWithoutNullStreams, onChanged: () => void, onEnded: (why: Error) => void) {
		this.#child = child;
		let over = false;
		const ended = (why: Error) => {
			if (over) return;
			over = true;
			for (const { failed } of this.#waiting.values()) failed(why);
			this.#waiting.clear();
			onEnded(why);
		};
		child.on("error", (error) => ended(new Error(`the helper didn't start: ${error.message}`)));
		child.on("exit", (code, signal) => ended(new Error(`the helper ended (${code ?? signal})`)));
		child.stdin.on("error", () => {});
		child.stderr.resume();
		createInterface({ input: child.stdout }).on("line", (line) => {
			const said = JSON.parse(line) as { id?: number; event?: string; result?: unknown; error?: string };
			if (said.event === "changed") return onChanged();
			const asked = said.id === undefined ? undefined : this.#waiting.get(said.id);
			if (said.id === undefined || asked === undefined) return;
			this.#waiting.delete(said.id);
			if (said.error === undefined) asked.done(said.result);
			else asked.failed(new Error(said.error));
		});
	}

	static async start(onChanged: () => void, onEnded: (why: Error) => void): Promise<Helper> {
		// A test's own, with made-up reminders.
		const other = process.env.RONSANZONE_APPLE_HELPER;
		const child = other === undefined ? spawn(await built()) : spawn(process.execPath, [other]);
		return new Helper(child, onChanged, onEnded);
	}

	/** `patient`: a person answers this one, in their own time. */
	ask<T>(method: string, params: object = {}, patient = false): Promise<T> {
		const id = ++this.#next;
		return new Promise<T>((resolve, reject) => {
			const timer = patient
				? undefined
				: setTimeout(() => {
						this.#waiting.delete(id);
						reject(new Error("no answer from Reminders"));
						this.end();
					}, PATIENCE_MS);
			const over =
				<A>(then: (value: A) => void) =>
				(value: A) => {
					clearTimeout(timer);
					then(value);
				};
			this.#waiting.set(id, { done: over(resolve as (value: unknown) => void), failed: over(reject) });
			this.#child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
		});
	}

	end(): void {
		this.#child.kill();
	}
}
