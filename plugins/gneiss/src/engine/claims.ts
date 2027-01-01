import type { Unasked } from "../model/loop.ts";
import type { Claim, Note, Spot } from "../model/marks.ts";
import { NOTHING, type Step } from "../model/seen.ts";
import type { Review } from "../model/types.ts";
import { editsOf } from "./edits.ts";
import { follow, type Lines } from "./follow.ts";
import type { FilePatch } from "./patch.ts";
import { newSince } from "./seen.ts";
import { frozen } from "./store.ts";

export interface Said {
	note: string;
	did: Claim["did"];
	at: Spot[];
}
/** How far from a note an edit still is at it, and how far from where it is said to be: a deletion has no line of its own. */
const NEAR = 10;
const SLACK = 2;

/**
 * What an agent says it did, held against git: the edits between the code as it was sent back (`key`) and as it is now,
 * without the base branch's own. It says that something changed there, and never that it is right.
 */
export async function checkClaims(
	review: Review,
	patches: FilePatch[],
	key: string,
	notes: Note[],
	said: Said[],
): Promise<{ claims: (Said & Pick<Claim, "seen">)[]; unasked: Unasked[] }> {
	const { source, facts, atlas } = review;
	const before = await frozen(source.store, review.place, key);
	const places = new Map(facts.files.map((f) => [f.path, f]));
	const named = (spot: Spot): Spot => {
		if (places.has(spot.path)) return spot;
		// A thread in a worktree of its own may name a file by its whole path.
		const path = [...places.keys()].find((p) => spot.path.endsWith(`/${p}`));
		return path ? { ...spot, path } : spot;
	};
	const claims = said.map((s) => ({ ...s, at: s.at.map(named) }));
	if (!before)
		return { claims: claims.map((c) => (c.did === "fixed" ? { ...c, seen: "unknown" as const } : c)), unasked: [] };

	const steps: Step[] = [...before].map(([path, { old, now }]) => ({
		path,
		from: old,
		to: now,
		place: review.place,
		at: 1,
	}));
	const edits: Spot[] = [];
	const unsure = new Set<string>();
	const asks = facts.files.flatMap((f) => {
		const names = steps.filter((s) => s.path === f.path || s.path === f.oldPath);
		return names.length ? [{ path: f.path, steps: names }] : [];
	});
	const fresh = facts.files.filter((f) => !asks.some((a) => a.path === f.path)).map((f) => f.path);
	const used = new Set(asks.flatMap((a) => a.steps.map((s) => s.path)));
	const loose = steps.filter((s) => !used.has(s.path) && s.to !== NOTHING);
	const since = await newSince(source, facts.files, {
		ask: asks,
		fresh: loose.length ? fresh : [],
		loose: fresh.length ? loose : [],
	});
	const renamed = new Set(Object.values(since).flatMap((s) => s.as ?? []));
	for (const [path, s] of Object.entries(since)) {
		if (s.state === "read") continue;
		if (s.patch) edits.push(...editsOf(path, s.patch));
		else if (s.why === "lost") unsure.add(path);
		// Its mode, or a base that is another: something is different, and no line says where.
		else edits.push({ path, line: 1, endLine: 1 });
	}
	// New in the change: all of it is.
	for (const path of fresh)
		if (!since[path]) edits.push(...editsOf(path, patches.find((p) => p.file.path === path)?.text ?? ""));
	// Left the change: put back as it is on the base branch.
	for (const s of steps)
		if (!used.has(s.path) && !renamed.has(s.path)) edits.push({ path: s.path, line: 1, endLine: 1e9 });

	const of = new Map(notes.map((n) => [n.id, n]));
	const lines = notes.flatMap(({ id, anchor }) => (anchor.kind === "lines" ? [{ id, anchor: anchor as Lines }] : []));
	const followed = await follow(source, facts.files, lines);
	/** What of the code a note is about. */
	const about = (id: string): Spot[] => {
		const note = of.get(id);
		if (!note) return [];
		const at = followed[id];
		if (at)
			return [
				{ path: at.path, line: at.side === "old" ? 1 : at.line, endLine: at.side === "old" ? 1e9 : at.endLine },
			];
		const { anchor } = note;
		if (anchor.kind === "symbol") {
			const path = anchor.symbol.split("#")[0]!;
			const symbol = facts.symbols.find((s) => s.id === anchor.symbol && s.change !== "removed");
			return [{ path, line: symbol?.line ?? 1, endLine: symbol?.endLine ?? 1e9 }];
		}
		const files =
			atlas.parts.find((p) => p.id === anchor.part)?.files ?? (anchor.kind === "part" ? (anchor.files ?? []) : []);
		return files.map((path) => ({ path, line: 1, endLine: 1e9 }));
	};
	const touches = (e: Spot, s: Spot, by: number) =>
		e.path === s.path && e.endLine >= s.line - by && e.line <= s.endLine + by;
	const covered = new Set<Spot>();
	const checked = claims.map((claim) => {
		if (claim.did !== "fixed") return claim;
		const near = edits.filter((e) => about(claim.note).some((s) => touches(e, s, NEAR)));
		const there = edits.filter((e) => claim.at.some((s) => touches(e, s, SLACK)));
		for (const e of claim.at.length ? there : near) covered.add(e);
		const places = claim.at.length ? claim.at : about(claim.note);
		const seen: Claim["seen"] = there.length
			? near.length
				? "there"
				: "elsewhere"
			: near.length
				? claim.at.length
					? "near"
					: "there"
				: places.some((s) => unsure.has(s.path))
					? "unknown"
					: "none";
		return { ...claim, seen };
	});
	return { claims: checked, unasked: edits.filter((e) => !covered.has(e)) };
}
