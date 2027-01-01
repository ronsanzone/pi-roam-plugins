import type { Spot } from "../model/marks.ts";

/** Each run of changed lines of a patch, where it is on the new side. What is only gone is at the lines around it. */
export function editsOf(path: string, patch: string): Spot[] {
	const out: Spot[] = [];
	let line = 0;
	let run: { from: number; added: number } | undefined;
	const end = () => {
		if (!run) return;
		const { from, added } = run;
		out.push(
			added ? { path, line: from, endLine: from + added - 1 } : { path, line: Math.max(1, from - 1), endLine: from },
		);
		run = undefined;
	};
	let left: [number, number] = [0, 0];
	for (const text of patch.split("\n")) {
		if (left[0] <= 0 && left[1] <= 0) {
			end();
			const at = text.match(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
			if (!at) continue;
			left = [Number(at[1] ?? 1), Number(at[3] ?? 1)];
			// Of a hunk that adds nothing git names the line before it.
			line = Number(at[2]) + (left[1] === 0 ? 1 : 0);
			continue;
		}
		if (text[0] === "\\") continue;
		if (text[0] === "+") {
			run ??= { from: line, added: 0 };
			run.added++;
			line++;
			left[1]--;
		} else if (text[0] === "-") {
			run ??= { from: line, added: 0 };
			left[0]--;
		} else {
			end();
			line++;
			left[0]--;
			left[1]--;
		}
	}
	end();
	return out;
}
