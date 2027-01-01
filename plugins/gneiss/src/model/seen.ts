import type { FileChange } from "./types.ts";

/**
 * What a person read: a file's way from one content to another. Contents are git's ids of them (`FileChange.old` and
 * `now`), so a commit, a squash or a push that leaves them alone changes nothing.
 */
export interface Step {
	path: string;
	from: string;
	to: string;
	/** The review it was read in. */
	place: string;
	/** When, in milliseconds. */
	at: number;
}
/** Read at a time nobody knows the content of any more: kept from an earlier version. */
export const UNKNOWN = "?";
export const NOTHING = "0";

export type ReadState = "unread" | "read" | "changed";

/** What of a file is new since it was read. */
export interface Since {
	state: "read" | "changed";
	add: number;
	del: number;
	/** The new edits alone. Without it the whole change is all there is to show. */
	patch?: string;
	/** What they start from: what was read, with what the base branch did since. */
	from?: string;
	/** `clash`: the base branch changed the same lines. `lost`: what was read is not there any more. */
	why?: "clash" | "lost";
	/** The base branch changed this file as well. */
	moved?: true;
	/** The name it was read under, when it was another. */
	as?: string;
}

/** Everywhere `steps` lead from a content, with when the last step there was made. */
export function reach(from: string, steps: Step[]): Map<string, number> {
	const found = new Map([[from, 0]]);
	const next = [from];
	for (let here = next.pop(); here !== undefined; here = next.pop())
		for (const s of steps)
			if (s.from === here && !found.has(s.to)) {
				found.set(s.to, s.at);
				next.push(s.to);
			}
	return found;
}

/** Whether these steps are the whole way from the old content to the new one. */
export function covers({ old, now }: Pick<FileChange, "old" | "now">, steps: Step[]): boolean {
	if (old === undefined || now === undefined) return false;
	// Only moved: one has to have read just that.
	if (old === now) return steps.some((s) => s.from === old && s.to === now);
	return reach(old, steps).has(now);
}

export interface Judged {
	states: Map<string, ReadState>;
	/** Read once, and not as it is now: what is new takes git to say. */
	ask: { path: string; steps: Step[] }[];
	/** Without a step of their own, and the steps of files that are gone: one may be the other, renamed. */
	fresh: string[];
	loose: Step[];
}

/**
 * What the ids alone can tell. Steps of any review of the repository count when they are the whole way; what changed
 * since is asked of this review's own, or another branch would make a file nobody opened "changed". In doubt never read.
 */
export function judge(files: FileChange[], steps: Step[], place: string): Judged {
	const byPath = Map.groupBy(steps, (s) => s.path);
	const states = new Map<string, ReadState>();
	const ask: Judged["ask"] = [];
	const fresh: string[] = [];
	const used = new Set<string>();
	for (const file of files) {
		used.add(file.path);
		if (file.oldPath) used.add(file.oldPath);
		const all = [...(byPath.get(file.path) ?? []), ...(file.oldPath ? (byPath.get(file.oldPath) ?? []) : [])];
		const known = all.filter((s) => s.to !== UNKNOWN);
		const own = known.filter((s) => s.place === place);
		if (covers(file, known)) states.set(file.path, "read");
		else if (own.length) {
			states.set(file.path, "changed");
			ask.push({ path: file.path, steps: own });
		} else if (all.some((s) => s.to === UNKNOWN && s.place === place)) states.set(file.path, "changed");
		else {
			states.set(file.path, "unread");
			if (file.now !== NOTHING) fresh.push(file.path);
		}
	}
	const loose = steps.filter((s) => s.place === place && !used.has(s.path) && s.to !== UNKNOWN && s.to !== NOTHING);
	return { states, ask, fresh: loose.length ? fresh : [], loose: fresh.length ? loose : [] };
}
