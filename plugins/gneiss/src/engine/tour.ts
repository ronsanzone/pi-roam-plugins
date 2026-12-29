import { declared } from "../model/slice.ts";
import { bare, type Tour } from "../model/tour.ts";
import type { Review } from "../model/types.ts";
import type { FilePatch } from "./patch.ts";
import { QUOTED, quoted } from "./quoted.ts";
import type { Schema } from "./shape.ts";

const str = (description: string) => ({ type: "string", description });
const list = (items: Schema) => ({ type: "array", items });
const object = (properties: Record<string, Schema>, optional: string[] = []) => ({
	type: "object",
	properties,
	required: Object.keys(properties).filter((k) => !optional.includes(k)),
	additionalProperties: false,
});

export const TOUR_SCHEMA = object({
	title: str("what the change does, plainly, in at most 12 words"),
	background: str("Markdown"),
	change: str("Markdown"),
	terms: list(object({ term: str("as the text uses it"), means: str("one plain sentence") })),
	chapters: list(
		object(
			{
				title: str("what it covers"),
				text: str("Markdown"),
				code: list(
					object(
						{
							file: str("exact path of a changed file"),
							symbol: str("function or type, its bare name"),
							line: str("one line inside it the reader should find, copied exactly"),
							lead: str("what this code is and what to see in it"),
						},
						["symbol", "line"],
					),
				),
				concern: object({ ask: str("the question"), why: str("what goes wrong, and for whom") }),
			},
			["concern"],
		),
	),
	skim: list(object({ what: str("a group of files, in words"), why: str("why it needs no close reading") })),
});

export const TOUR_SYSTEM = `You explain a code change to one engineer, in writing, so that they can review it.

They are experienced, but they have never opened this repository and know none of its words. They read alone and can't ask you anything. When they finish they should be able to tell a colleague, in their own words: what this system is for, what was wrong or missing, what the change does about it, how that works, and where it could go wrong. If they could only repeat your sentences, you failed.

## Before you write
Read. You can't explain what you have only seen in a diff.
- What the project is: its README, and the docs for the parts this change touches.
- Why the change was made: what its author wrote, the commit messages, an issue those name. Hold what they claim against the code: where the two disagree, the reviewer has to know.
- How it worked before: the old code of the main path.
- How it works now: follow the main path through the new code from start to end, once, as if running it.
Then decide on one example, with real names and values from the code, the docs or the tests, that you can carry from the first page to the last.

## What to write
- background: the system before this change, for someone who has never seen it. What the program is, who runs it, the two to four pieces of it that matter here and what each does, and what those people could not do or what went wrong. 120 to 220 words.
- change: what is different now, seen from outside, told with your example. What someone sets or does, and what the system then does. 80 to 160 words.
- terms: the words of this project or its field that you use more than once and an engineer from another field would not know.
- chapters: 3 to 6, or 1 or 2 when the change is small. Whatever happens in your example has to be explained by one of them. They stand in the order in which each is easiest to understand after the one before. A chapter explains one mechanism from start to end: what sets it off, what happens step by step, why it is done that way, and what someone using the system notices. Use your example. 120 to 260 words each. Where something happens in 3 or more steps, a short numbered list of the steps is clearer than prose.
- code, in each chapter: the 1 to 4 places in the changed code where that mechanism is really decided, in the order the text speaks of them. \`lead\` stands above the code: it says what this function is, when it runs, and what to look for in it. One to three sentences.
- concern, in a chapter: something the reviewer has to judge, because the code can't settle it because the author says one thing and the code does another, or because you could not convince yourself that it is right. Say what would go wrong, and for whom. Leave it out when you have none. Never a quiz about the code.
- skim: the changed files that need no close reading, by kind, and why.

## How to write
Write the way a good colleague explains something at a desk: in connected sentences, each one following from the last.
- Introduce before you use. The first time a thing from this project appears, the same sentence says what it is or does. This holds for ordinary words used in a special sense as well, and for the names the code made up. After that, always use the same name for it.
- The subject of a sentence is a person or a piece of the system, and the verb is what it does. "The controller waits until every server has the new key", not "promotion is gated on convergence".
- Say why with because, so, otherwise. If you found the reason in a comment, a doc or the author's text, it is a reason. If you only suppose it, say "probably". If you don't know, leave it out.
- Cover the names in backticks: the sentence must still make sense.
- Prefer the longer sentence that explains to the shorter one that sounds good.

Do not write like this:
- Slogans and claims as titles or closing lines: "Order carries meaning", "Failure is visible, not silent", "One hash to rule the rollout". A title says what the chapter is about: "How a signing key is replaced".
- Contrast for effect: "X, not Y", "not just X but Y", "this isn't X, it's Y". Say what is so.
- Compressed notes: "Null must fail redirects." "Reached only after convergence." If a sentence needs the code beside it to be understood, it is not finished.
- Praise, stakes and filler: robust, seamless, critical, key, crucial, elegant, simply, ensures, leverages, under the hood, the heart of.
- Em dashes, rhetorical questions, lists of three for rhythm.

An example, about another system. Too compressed:
"Leases fence stale workers. A claim bumps the epoch; writes carrying an older one bounce. Requeue is therefore safe, not optimistic."
The same, explained:
"A worker that picks up a job has 30 seconds to finish it, and it can ask for more time while it works. If it goes quiet, for example because its machine was suspended, the queue gives the job to another worker. The first worker may still wake up and try to save its result, and then two results would exist for one job. To prevent that, the queue counts how often each job was handed out and gives the worker that number. A worker has to send it back with its result, and the queue refuses a result with an old number."

## Check before you answer
Go through every sentence as the reader who has never seen this repository. For each word that comes from the project: was it explained before this point? For each statement: did you see it in the code or the docs? Be careful with every, only, never and always, which are often wrong. Fix what fails.`;

/** More files than this are listed by folder: the brief goes into a chat. */
const LISTED = 500;
/** What the writer starts from: where the code is, what its author said, and which files changed. */
export function tourBrief({ source, facts }: Review, focus?: string): string {
	const { base, head } = source;
	const size = (add: number, del: number) => (source.kind === "whole" ? `${add} lines` : `+${add}/-${del}`);
	const files =
		facts.files.length <= LISTED
			? facts.files.map((f) => `${f.path} (${size(f.add, f.del)})${f.noise ? ` ${f.noise}` : ""}`).join("\n")
			: [...Map.groupBy(facts.files, (f) => f.path.split("/").slice(0, -1).join("/"))]
					.map(([folder, all]) => ({
						folder,
						all,
						add: all.reduce((n, f) => n + f.add, 0),
						del: all.reduce((n, f) => n + f.del, 0),
					}))
					.sort((a, b) => b.add + b.del - a.add - a.del)
					.slice(0, LISTED)
					.map(({ folder, all, add, del }) => `${folder || "."}/ ${all.length} files (${size(add, del)})`)
					.join("\n");
	const wish = focus ? [`What they asked for: ${focus}`] : [];
	if (source.kind === "whole")
		return [
			`This time there is no change to review. Explain the code as it is at commit ${head}, for an engineer who is about to work on it. Read files with \`git show ${head}:path\`, search with \`git grep pattern ${head}\`; \`git log\` often says why something is as it is.
So, where your instructions speak of a change: background is what this is, who uses it, what it runs inside of and what that gives it, and the pieces that matter. change is one use of it told from outside, start to end, with your example. The chapters follow that example through the code. A concern is a weakness or an open decision that whoever works on it should know of. skim is what they can leave unread. Code you point at can be in any file listed.`,
			...wish,
			QUOTED,
			`Files:\n${quoted(files)}`,
		].join("\n\n");
	return [
		head
			? `The change is ${base}..${head} in this repository. The working tree may be on another commit: read new code with \`git show ${head}:path\`, old code with \`git show ${base}:path\`, and the diff with \`git diff ${base} ${head} -- path\`.`
			: `The change is the uncommitted work in this folder against ${base}: read new code from the files, old code with \`git show ${base}:path\`, and the diff with \`git diff ${base} -- path\`.`,
		...wish,
		QUOTED,
		`What its author wrote about it:\n${quoted(source.description || "(nothing)")}`,
		`Changed files:\n${quoted(files)}`,
	].join("\n\n");
}

/** A place of a tour whose code is not there, by chapter and place from 0, and why in words its writer can act on. */
export interface Astray {
	chapter: number;
	place: number;
	why: string;
}

export function checkTour(tour: Tour, { facts }: Review, patches: FilePatch[]): Astray[] {
	return tour.chapters.flatMap((chapter, i) =>
		chapter.code.flatMap(({ file, symbol, line }, n) => {
			const patch = patches.find((p) => p.file.path === file);
			const wrong: string[] = [];
			if (!patch) wrong.push(`${file} is not among the files`);
			else {
				if (
					symbol &&
					!facts.symbols.some((s) => s.path === file && s.name === bare(symbol)) &&
					!declared(patch.text, bare(symbol))
				)
					wrong.push(`${file} shows no function or type "${symbol}"`);
				if (line && !patch.text.split("\n").some((l) => l.slice(1).trim() === line.trim()))
					wrong.push(`${file} shows no line "${line}"`);
				if (!symbol && !line) wrong.push(`${file} needs a symbol or a line to show`);
			}
			return wrong.map((why) => ({ chapter: i, place: n, why }));
		}),
	);
}

export const MEND_SCHEMA = object({
	places: list(
		object(
			{
				chapter: { type: "integer" },
				place: { type: "integer" },
				file: str("exact path"),
				symbol: str("its bare name"),
				line: str("copied exactly"),
				lead: str("what this code is and what to see in it"),
			},
			["symbol", "line"],
		),
	),
});

/** Asks for the wrong places alone: asked for all of it again, a writer hands in less than it had. */
export const mendBrief = (tour: Tour, astray: Astray[]) =>
	`You wrote this tour:\n${JSON.stringify(tour)}\n\nThese places in its code are not there (chapter and place count from 0):\n${astray.map((a) => `chapter ${a.chapter}, place ${a.place}: ${a.why}`).join("\n")}\n\nFor each, give the place that shows what you meant. Look at the file first. The text stays as it is.`;

export type Mended = Tour["chapters"][number]["code"][number] & { chapter: number; place: number };
export function mend(tour: Tour, places: Mended[]): Tour {
	const put = new Map(places.map(({ chapter, place, ...code }) => [`${chapter} ${place}`, code]));
	return {
		...tour,
		chapters: tour.chapters.map((c, i) => ({ ...c, code: c.code.map((p, n) => put.get(`${i} ${n}`) ?? p) })),
	};
}
/** Without the places that are not there: what a chapter says stands without them. */
export function without(tour: Tour, astray: Astray[]): Tour {
	const out = new Set(astray.map((a) => `${a.chapter} ${a.place}`));
	return {
		...tour,
		chapters: tour.chapters.map((c, i) => ({ ...c, code: c.code.filter((_, n) => !out.has(`${i} ${n}`)) })),
	};
}
