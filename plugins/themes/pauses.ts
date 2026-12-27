// Where a conversation paused, as a pure rule over the rows the page has drawn.
//
// 1. A person comes back: they write an hour or more after a person last wrote. Agents that reported meanwhile neither
//    cause a mark nor hide one, and it stands right above the person's words.
// 2. A day begins: the first thing said on another day, by whomever, after an hour in which nobody said anything. So a
//    chat only agents write in has its days, one mark each at most, and working past midnight is still one sitting.
// 3. A mark says the day when it isn't the day last said, else only the time.
//
// The page holds the newest rows and gets older ones in pieces. What an earlier piece could still change is not marked.

const HOUR_MS = 3_600_000;

export type Seen =
	/** The top of what is drawn: the conversation's start, or more above it. A gap in the middle is `more` as well. */
	| { readonly key: string; readonly edge: "start" | "more" }
	/** Something said at `at`, by a person or not. */
	| { readonly key: string; readonly at: number; readonly person: boolean };

export type Pause = { readonly at: number; readonly kind: "day" | "pause" };

export type Pauses = {
	readonly pauses: ReadonlyMap<string, Pause>;
	/** When the conversation began, once its start is drawn. */
	readonly began: number | undefined;
};

/** `dayOf`: a day as one word, in the reader's time zone. */
export function pausesOf(rows: readonly Seen[], dayOf: (at: number) => string): Pauses {
	const pauses = new Map<string, Pause>();
	let began: number | undefined;
	let fromStart = false;
	let last: number | undefined;
	/** When a person last wrote, else the oldest thing known since: they wrote no later than that, or never. */
	let wrote = 0;
	/** The day last said on the page. */
	let said: string | undefined;
	for (const row of rows) {
		if ("edge" in row) {
			fromStart = row.edge === "start";
			last = undefined;
			said = undefined;
			continue;
		}
		const { key, at, person } = row;
		if (last === undefined) {
			wrote = at;
			// At the start its day stands in the start's own line; under more rows nothing is known about it yet.
			if (fromStart) {
				began = at;
				said = dayOf(at);
			}
		} else if ((person && at - wrote >= HOUR_MS) || (at - last >= HOUR_MS && dayOf(at) !== dayOf(last))) {
			pauses.set(key, { at, kind: dayOf(at) === said ? "pause" : "day" });
			said = dayOf(at);
		}
		if (person) wrote = at;
		last = at;
	}
	return { pauses, began };
}
