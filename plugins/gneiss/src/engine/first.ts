// What to read first, by what the changed lines do: plain reading of the code, without a model. Its reasons say where
// care is due. In trials its order found no more faults than beginning with the largest file, and nothing here says so.

import type { Facts, Sym } from "../model/types.ts";
import type { Care } from "../model/way.ts";
import type { FilePatch } from "./patch.ts";

const MOST = 5;
/** What a line that came or went does, by its words. `path`: what a file is for, whatever its lines say. */
const KINDS: { id: string; weight: number; line: RegExp; needs?: RegExp; path?: RegExp; says: string }[] = [
	{
		id: "stored",
		weight: 9,
		line: /\bmigrat\w*\b|\.table\(|\b(ALTER|CREATE|DROP)\s+TABLE\b|\b(sqliteTable|pgTable)\(/,
		path: /\.sql$|(^|\/)(migrations?|drizzle)\/|schema\.\w+$/i,
		says: "What is stored, or how old data is converted",
	},
	{
		id: "may",
		weight: 7,
		line: /\b(admit\w*|authori[sz]e\w*|forbidden|permission\w*|isAdmin|requireAuth\w*|atLeast)\b/,
		says: "Who may do what",
	},
	{
		id: "secret",
		weight: 7,
		line: /\b(access_?token|refresh_?token|secret\w*|password|credential\w*|decrypt\w*|verifySignature)\b/i,
		says: "Keys and tokens",
	},
	{
		id: "gone",
		weight: 6,
		line: /\bawait [\w.!?()]*\.?(delete|remove|drop|truncate)\w*\(|\btx\.delete\w*\(|\b(unlink|rmdir|rmtree|RemoveAll)\(|\bDELETE FROM\b/,
		says: "Deletes things",
	},
	{
		id: "runs",
		weight: 5,
		line: /\b(exec|execFile|spawn|Popen)\(|\bexec\.Command\(/,
		needs: /child_process|env\.exec|subprocess|os\/exec/,
		says: "Starts programs",
	},
	{
		id: "net",
		weight: 4,
		line: /\bfetch\(|HttpClient|https?\.request|\brequests\.(get|post|put|delete)\(/,
		says: "Calls other services",
	},
	{
		id: "time",
		weight: 5,
		line: /\b(setTimeout|setInterval|clearTimeout|abort\w*|Promise\.race|lock\w*|Mutex)\b/,
		says: "Waits, stops, or does several things at once",
	},
];
const COMMENT = /^\s*(\/\/|\*|\/\*|#|import\b|from\b)/;
const NO_CODE = /\.(mdx?|rst|adoc|css|svg|txt|html|jsonc?|ya?ml|toml|snap)$|\.lock$/i;

/** A declaration without its spaces and remarks, piece by piece, to see whether more than an optional piece came. */
const pieces = (sig: string) =>
	new Set(
		sig
			.split(/[;,{}\n]/)
			.map((p) => p.replace(/\s+/g, " ").trim())
			.filter((p) => p && !/^(\/[/*]|\*)/.test(p)),
	);
const breaks = ({ sigOld, sigNew }: Sym): boolean => {
	if (!sigOld || !sigNew || sigOld === sigNew) return false;
	const [was, is] = [pieces(sigOld), pieces(sigNew)];
	return [...was].some((p) => !is.has(p)) || [...is].some((p) => !was.has(p) && !/\?:/.test(p));
};

export function careOf(facts: Facts, patches: FilePatch[]): Care[] {
	const symbols = Map.groupBy(facts.symbols, (s) => s.path);
	const users = Map.groupBy(facts.edges, (e) => e.to);
	const found = patches.flatMap(({ file, text }) => {
		if (file.noise || file.test || NO_CODE.test(file.path)) return [];
		const own = symbols.get(file.path) ?? [];
		const holder = (line: number) =>
			own
				.filter((s) => s.change !== "removed" && line >= s.line && line <= s.endLine)
				.sort((a, b) => a.endLine - a.line - (b.endLine - b.line))[0]?.name;
		const hits = new Map<string, { kind: (typeof KINDS)[number]; n: number; at: Map<string, number> }>();
		const hit = (kind: (typeof KINDS)[number]) =>
			hits.get(kind.id) ?? hits.set(kind.id, { kind, n: 0, at: new Map() }).get(kind.id)!;
		let line = 0;
		for (const row of text.split("\n")) {
			const hunk = row.match(/^@@ -\d+\S* \+(\d+)/);
			if (hunk) {
				line = Number(hunk[1]);
				continue;
			}
			if (!line) continue;
			if (/^[+-]/.test(row) && !COMMENT.test(row.slice(1)))
				for (const kind of KINDS)
					if (kind.line.test(row) && (!kind.needs || kind.needs.test(text))) {
						const one = hit(kind);
						one.n++;
						// What went has no place in the code as it is: it is named by the function it went from, or not at all.
						const name = holder(line);
						if (name) one.at.set(name, (one.at.get(name) ?? 0) + 1);
					}
			if (row[0] !== "-") line++;
		}
		for (const kind of KINDS) if (kind.path?.test(file.path) && !hits.has(kind.id)) hit(kind).n++;

		const reasons: { weight: number; says: string }[] = [];
		for (const { kind, n, at } of hits.values()) {
			const names = [...at].sort((a, b) => b[1] - a[1]).slice(0, 2);
			// A reason that names no code is one only where the file itself is it.
			if (!names.length && !kind.path?.test(file.path)) continue;
			reasons.push({
				weight: kind.weight * Math.min(2, 1 + Math.log2(n) / 4),
				says: kind.says + (names.length ? `: ${names.map(([name]) => `\`${name}\``).join(", ")}` : ""),
			});
		}
		const still = own
			.filter(breaks)
			.map((s) => ({ s, n: (users.get(s.id) ?? []).filter((e) => e.change === "same").length }))
			.sort((a, b) => b.n - a.n)[0];
		if (still?.n)
			reasons.push({
				weight: Math.min(8, 3 + still.n),
				says: `\`${still.s.name}\` takes or gives something else, and ${still.n} ${still.n === 1 ? "use" : "uses"} did not change`,
			});
		if (file.add > 80 && file.del > 80) reasons.push({ weight: 4, says: "Mostly written anew" });
		if (!reasons.length) return [];
		const lines = file.add + file.del;
		reasons.sort((a, b) => b.weight - a.weight);
		const weight = reasons.reduce((sum, r) => sum + r.weight, 0) * Math.min(1.6, 0.5 + Math.log10(1 + lines) / 2.2);
		const stored = hits.has("stored") && (lines < 200 || hits.size === 1);
		return [{ path: file.path, weight, stored, why: reasons.slice(0, 2).map((r) => r.says) }];
	});
	found.sort((a, b) => b.weight - a.weight);
	const out: (Care & { stored: boolean })[] = [];
	for (const { path, weight, stored, why } of found) {
		if (weight < 3) break;
		// A converter says nothing without the shapes it goes between: small files about what is stored are read as one.
		const kin = stored && out.find((c) => c.stored && c.files.length < 4);
		if (kin) kin.files.push(path);
		else if (out.length < MOST) out.push({ files: [path], why, stored });
	}
	return out.map(({ files, why }) => ({ files, why }));
}
