import type { Anchor, Message } from "../model/marks.ts";
import { reviewOf } from "./desk.ts";
import { QUOTED, quoted } from "./quoted.ts";

/**
 * What a person points at, in words, for the model that is to answer. `short` leaves the diffs out: a session's agent
 * reads them itself.
 */
export async function about(id: string, anchor: Anchor, messages: Message[], short: boolean): Promise<string> {
	const { review, patches } = await reviewOf(id);
	const { atlas, facts, source } = review;
	const where = source.head
		? `It goes from commit ${source.base} to ${source.head} in ${source.repo}. The working tree may be on another commit: read files with \`git show ${source.head}:path\` and search with \`git grep pattern ${source.head}\`.`
		: `It is the uncommitted work in ${source.repo}, against ${source.base}.`;
	const out = [`The change: ${atlas.title}. ${atlas.thesis}`];
	if (!short)
		out.push(
			`The map of it: ${atlas.layers
				.map(
					(l) =>
						`${l.name}: ${atlas.parts
							.filter((p) => p.layer === l.id)
							.map((p) => p.name)
							.join(", ")}`,
				)
				.join(" / ")}`,
		);
	const part = atlas.parts.find((p) => p.id === anchor.part);
	if (part)
		out.push(
			`They are at the part "${part.name}": ${part.role} ${part.summary}\nIts files:\n${part.files.slice(0, short ? 25 : 60).join("\n")}`,
		);

	const show = (path: string, max: number) => {
		const text = patches.find((p) => p.file.path === path)?.text;
		if (text && !short) out.push(`Diff of ${path}:\n${text.length > max ? `${text.slice(0, max)}\n[cut]` : text}`);
	};
	if (anchor.kind === "link") {
		const to = atlas.parts.find((p) => p.id === anchor.to);
		out.push(`They point at the link from "${part?.name}" to "${to?.name}". ${to?.role ?? ""} ${to?.summary ?? ""}`);
		const inside = (p: typeof to, symbol: string) => p?.files.includes(symbol.split("#")[0]!);
		const edges = facts.edges.filter((e) => inside(part, e.from) && inside(to, e.to));
		out.push(
			`Calls and uses across it in the code:\n${
				edges
					.slice(0, short ? 20 : 60)
					.map((e) => `${e.change} ${e.from} -> ${e.to}`)
					.join("\n") || "none found by name"
			}`,
		);
	} else if (anchor.kind === "symbol") {
		const symbol = facts.symbols.find((s) => s.id === anchor.symbol);
		out.push(`They point at ${anchor.symbol} (${symbol?.change}, line ${symbol?.line}).`);
		show(anchor.symbol.split("#")[0]!, 40_000);
	} else if (anchor.kind === "lines") {
		out.push(
			`They point at ${anchor.path}, lines ${anchor.line} to ${anchor.endLine} of the ${anchor.side} side:\n${anchor.quote}`,
		);
		show(anchor.path, 40_000);
	} else if (anchor.kind === "step") {
		const flow = atlas.flows.find((f) => f.id === anchor.flow);
		out.push(
			`They point at step ${anchor.step + 1} of the flow "${flow?.name}" (${flow?.trigger}):\n${flow?.steps.map((s, i) => `${i + 1}. [${s.change}] ${s.symbol ?? s.part}: ${s.text}`).join("\n")}`,
		);
		const symbol = flow?.steps[anchor.step]?.symbol;
		if (symbol) show(symbol.split("#")[0]!, 40_000);
	} else if (part) {
		for (const path of part.files.slice(0, 5)) show(path, 10_000);
	}
	const said = messages.map((m) => `${m.by === "me" ? "They said" : "You answered"}: ${m.text}`);
	return [where, QUOTED, quoted(out.join("\n\n")), ...said].join("\n\n");
}
