import { short } from "../model/loop.ts";
import type { Note } from "../model/marks.ts";
import { reviewOf } from "./desk.ts";
import { follow } from "./follow.ts";
import { QUOTED, quoted } from "./quoted.ts";
import { whereIs } from "./where.ts";

export interface RoundAsked {
	round: number;
	verdict: "changes" | "approved";
	word: string;
	notes: Note[];
	/** What one would type to open it. */
	spec: string;
	/** Nobody here made the change: a colleague's pull request. */
	foreign: boolean;
	/** The code went on after what was read. */
	newer: boolean;
}

/** What one is told once a review is finished: all notes in one message, each under what it is about. */
export async function roundText(id: string, asked: RoundAsked): Promise<string> {
	const { review } = await reviewOf(id);
	const { source, facts, atlas, place } = review;
	const { round, verdict, word, notes, spec, foreign, newer } = asked;
	const at = await follow(
		source,
		facts.files,
		notes.flatMap(({ id, anchor }) => (anchor.kind === "lines" ? [{ id, anchor }] : [])),
	);
	const partOf = (part: string) => atlas.parts.find((p) => p.id === part)?.name ?? part;
	const blocks = notes.map((note) => {
		const { anchor, messages } = note;
		const spot = at[note.id];
		const about: string[] = [];
		if (anchor.kind === "lines" && spot) {
			const lines = spot.endLine > spot.line ? `${spot.line}-${spot.endLine}` : `${spot.line}`;
			about.push(
				spot.state === "gone"
					? `${spot.path}, lines that are gone by now`
					: `${spot.path}:${lines}${anchor.side === "old" ? " (before the change)" : ""}${spot.state === "edited" ? ", edited since it was written" : ""}`,
				...(anchor.words
					? [`In the rendered text${spot.rewritten ? ", since rewritten" : ""}: "${anchor.words.slice(0, 1500)}"`]
					: []),
				anchor.quote
					.trimEnd()
					.split("\n")
					.slice(0, 30)
					.map((l) => `> ${l}`)
					.join("\n"),
			);
		} else if (anchor.kind === "symbol") about.push(anchor.symbol);
		else if (anchor.kind === "link") about.push(`The link from "${partOf(anchor.part)}" to "${partOf(anchor.to)}"`);
		else if (anchor.kind === "step") {
			const flow = atlas.flows.find((f) => f.id === anchor.flow);
			about.push(
				`Step ${anchor.step + 1} of "${flow?.name ?? anchor.flow}": ${flow?.steps[anchor.step]?.text ?? ""}`,
			);
		} else {
			const files = atlas.parts.find((p) => p.id === anchor.part)?.files ?? [];
			about.push(`The part "${partOf(anchor.part)}"${files.length ? `: ${files.slice(0, 12).join(", ")}` : ""}`);
		}
		const before = messages.slice(0, -1);
		const earlier = before.length
			? `Earlier in it:\n${before.map((m) => `${m.by === "me" ? "They" : "An agent"}: ${m.text}`).join("\n")}\nNow:\n`
			: "";
		return `## ${short(note.id)}\n${quoted(about.join("\n"))}\n${earlier}${plain(messages.at(-1)!.text)}`;
	});
	const sees =
		source.kind === "pr"
			? ""
			: source.head === null
				? `It looks at the folder ${source.repo}, committed or not.`
				: `It looks at \`${spec || source.label}\` in ${source.repo}: what is done elsewhere counts once it is committed there.`;
	const then = `Who did the work calls \`tools.ronsanzone__gneiss__tools__ready({ review: "${place}", summary, notes: [{ note, did, text, at }] })\`, this agent or another of this session it gave the work to. \`note\` is the name after ##, \`did\` is "fixed", "answered" or "not_done" with why in \`text\`, and \`at\` is where you edited, such as ["src/a.ts:12-20"]. Name every note. It is held against git. ${sees} Then end your turn: what they say next comes as a message.`;
	const what =
		verdict === "approved"
			? `They approved the change as they read it. The review is over.${notes.length ? " The notes are remarks: change nothing because of them." : ""} This is no permission to merge, push, publish or release anything.`
			: foreign
				? `This is somebody else's pull request. Change no code and post nothing. Answer each note with what you find or would propose, in the note: \`tools.ronsanzone__gneiss__tools__reply({ note, text })\`, \`note\` the name after ##. Then end your turn.`
				: `Do what the notes ask. Where one only asks a question, answer it and change nothing for it. Where you think they are wrong, say so in place of doing it.\n${then}`;
	return [
		`<map-review review="${place}" round="${round}" verdict="${verdict === "approved" ? "approved" : "changes requested"}">`,
		whereIs(source),
		...(newer ? ["The code went on after what they read: look at what is there now."] : []),
		...(notes.length ? [QUOTED] : []),
		...(word.trim() ? [`They say of all of it:\n${plain(word.trim())}`] : []),
		...blocks,
		"</map-review>",
		what,
	].join("\n\n");
}
/** Nobody's words end the block they stand in. */
const plain = (text: string) => text.replace(/<\/(\s*map-)/gi, "< /$1");
