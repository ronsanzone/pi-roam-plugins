import { createHash } from "node:crypto";
import type { Change, FileChange, Hunk } from "../model/types.ts";

export interface FilePatch {
	file: FileChange;
	/** This file's piece of the patch, as git wrote it. */
	text: string;
	/** Exactly the lines that changed, 1-based. */
	added: number[];
	deleted: number[];
}

/** Those the engine reads symbols from: each has its queries in symbols.ts. */
const LANGS: Record<string, string> = {
	ts: "typescript",
	mts: "typescript",
	cts: "typescript",
	tsx: "tsx",
	js: "javascript",
	mjs: "javascript",
	cjs: "javascript",
	jsx: "tsx",
	py: "python",
	go: "go",
	rs: "rust",
	java: "java",
};

const LOCKFILE =
	/(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|go\.sum|poetry\.lock|uv\.lock|Gemfile\.lock|composer\.lock)$/;
const GENERATED =
	/(^|\/)(dist|vendor|__generated__|generated|node_modules)\/|\.(min\.(js|css)|map|pb\.go|g\.dart)$|\.gen\.|_pb2?\./;
const SNAPSHOT =
	/__snapshots__\/|\.snap$|(^|\/)(drizzle|migrations)\/.*snapshot.*\.json$|(^|\/)(fixtures|__fixtures__)\//;
const TEST = /(^|\/)(tests?|__tests__|e2e|spec)\/|[._-](test|spec)\.[a-z]+$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$/;

/** What the engine reads symbols of it as, if it does. */
export const langOf = (path: string): string | undefined => LANGS[path.slice(path.lastIndexOf(".") + 1)];
export const toolWrote = (path: string) => GENERATED.test(path) || SNAPSHOT.test(path);

/** One pass over the patch's characters: a 10 MB patch must not become a million strings. */
export function splitPatch(patch: string): FilePatch[] {
	const out: FilePatch[] = [];
	let at = patch.startsWith("diff --git ") ? 0 : patch.indexOf("\ndiff --git ") + 1;
	while (at < patch.length && patch.startsWith("diff --git ", at)) {
		const next = patch.indexOf("\ndiff --git ", at);
		const end = next === -1 ? patch.length : next + 1;
		out.push(readFile(patch.slice(at, end)));
		at = end;
	}
	return out;
}

function readFile(text: string): FilePatch {
	const firstHunk = text.indexOf("\n@@ ");
	const head = firstHunk === -1 ? text : text.slice(0, firstHunk + 1);
	const field = (name: string) => head.match(new RegExp(`^${name}(.*)$`, "m"))?.[1]?.replace(/\t$/, "");
	const from = field("rename from ") ?? field("--- a/");
	const to = field("rename to ") ?? field("\\+\\+\\+ b/");
	const fallback = head.match(/^diff --git a\/(.*) b\/\1$/m)?.[1];
	const change: Change = /^new file mode/m.test(head)
		? "added"
		: /^deleted file mode/m.test(head)
			? "removed"
			: "modified";
	const path = (change === "removed" ? from : to) ?? fallback ?? from ?? "unknown";

	const hunks: Hunk[] = [];
	const added: number[] = [];
	const deleted: number[] = [];
	let at = firstHunk === -1 ? text.length : firstHunk + 1;
	let oldLine = 0;
	let newLine = 0;
	let oldLeft = 0;
	let newLeft = 0;
	while (at < text.length) {
		const code = text.charCodeAt(at);
		let eol = text.indexOf("\n", at);
		if (eol === -1) eol = text.length;
		if (oldLeft <= 0 && newLeft <= 0) {
			const m = code === 64 ? text.slice(at, eol).match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/) : null;
			if (m) {
				const hunk = { oldStart: +m[1]!, oldLines: +(m[2] ?? 1), newStart: +m[3]!, newLines: +(m[4] ?? 1) };
				hunks.push(hunk);
				oldLine = hunk.oldStart;
				newLine = hunk.newStart;
				oldLeft = hunk.oldLines;
				newLeft = hunk.newLines;
			}
		} else if (code === 43) {
			added.push(newLine++);
			newLeft--;
		} else if (code === 45) {
			deleted.push(oldLine++);
			oldLeft--;
		} else if (code !== 92) {
			oldLine++;
			newLine++;
			oldLeft--;
			newLeft--;
		}
		at = eol + 1;
	}

	const moved = from !== undefined && to !== undefined && from !== to;
	const ext = path.slice(path.lastIndexOf(".") + 1);
	const noise = LOCKFILE.test(path)
		? "lockfile"
		: SNAPSHOT.test(path)
			? "snapshot"
			: GENERATED.test(path)
				? "generated"
				: /^(Binary files|GIT binary patch)/m.test(head)
					? "binary"
					: moved && added.length + deleted.length === 0
						? "moved"
						: undefined;
	return {
		file: {
			path,
			...(moved ? { oldPath: from } : {}),
			change,
			add: added.length,
			del: deleted.length,
			...(LANGS[ext] ? { lang: LANGS[ext] } : {}),
			...(noise ? { noise } : {}),
			test: TEST.test(path),
			hunks,
			hash: createHash("sha1").update(text).digest("base64url").slice(0, 10),
		},
		text,
		added,
		deleted,
	};
}
