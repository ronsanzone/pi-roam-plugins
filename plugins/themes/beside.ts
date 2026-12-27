// What a draft can be compared with: its own other side, the other drafts a person has here, and the themes the plugin
// ships. A draft in a session reaches those of the session and of the places above it, as Pi's own lists do.

import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Access, useHeldEach, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { type Draft, type DraftId, DraftKind, type Side } from "./contract.ts";
import { messages } from "./messages.ts";
import type { PickGroup } from "./pick.tsx";
import { DEFAULT_PAIR, isPair, sideOf, WEARABLES, type Wearable, wearableOf } from "./themes/catalogue.ts";
import type { ThemeData } from "./themes/theme.ts";

const READ = ["draft"] as const;
const OTHER = "other";

/** A draft as a frame shows it: what it takes to comment on it where it stands. */
export type Commented = {
	readonly thing: DraftId;
	readonly name: string;
	readonly comments: Draft["comments"];
	readonly discuss: Access<typeof DraftKind.contract, "discuss"> | undefined;
};

export type Beside = {
	readonly value: string;
	readonly label: string;
	/** `null`: the draft's own other side, still empty. */
	readonly theme: ThemeData | null;
	/** The other draft it is; none for a theme or the draft's own other side. */
	readonly of?: Commented;
};

/**
 * The choices beside `side` of `draft`, and the one `picked`; without one, what the draft started from, else the next
 * draft. Another draft or a theme shows the same side, or the one it has. `steps` go one by one: the other drafts, else the themes.
 */
export function useBeside(
	{ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: DraftId },
	draft: Draft,
	side: Side,
	picked: string | null,
): {
	readonly groups: readonly PickGroup[];
	readonly beside: Beside;
	readonly steps: readonly string[];
	readonly name: string;
} {
	const { t } = useMessages(messages);
	const list = useThings(workspace, { kind: DraftKind });
	const all = useMemo(
		() =>
			(list.kind === "ready" ? list.rows : []).flatMap((row) => {
				const id = idOf(DraftKind, row);
				return id === undefined || row.hidden || !row.letIn ? [] : [{ id, name: row.name }];
			}),
		[list],
	);
	const params = useMemo(() => all.map(({ id }) => ({ workspace, thing: id })), [all, workspace]);
	const holds = useHeldEach(DraftKind.contract, params, READ);

	const other: Side = side === "light" ? "dark" : "light";
	const own = all.findIndex(({ id }) => id === thing);
	const name = all[own]?.name || t("draftKind");
	const drafts = all.flatMap(({ id, name }, at): (Beside & { readonly at: number })[] => {
		const hold = holds[at];
		if (id === thing || hold?.kind !== "ready") return [];
		const { [side]: same, [other]: only, comments } = hold.held.data.draft;
		const theme = same ?? only;
		if (theme === null) return [];
		const label = same === null ? t("sideOf", name, other) : name;
		return [{ value: id, label, theme, of: { thing: id, name, comments, discuss: hold.held.can.discuss }, at }];
	});
	const mine: Beside = { value: OTHER, label: t("sideOf", name, other), theme: draft[other] };
	const shipped = (one: Wearable): Beside => {
		const alone = !isPair(one) && one.appearance !== side;
		return { value: one.id, label: alone ? t("sideOf", one.name, other) : one.name, theme: sideOf(one, side) };
	};
	const themes = WEARABLES.map(shipped);
	const groups = [
		{ label: t("drafts"), options: mine.theme === null ? drafts : [...drafts, mine] },
		{ label: t("themes"), options: themes },
	];
	const found = (value: string) => {
		const one = wearableOf(value);
		return [...drafts, mine].find((each) => each.value === value) ?? (one && shipped(one));
	};
	/** What it started from, or the default pair where that is gone; not a theme of the other side alone. */
	const from = draft.from === null ? undefined : (wearableOf(draft.from) ?? DEFAULT_PAIR);
	const first =
		from !== undefined && sideOf(from, side).appearance === side
			? shipped(from)
			: (drafts.find(({ at }) => at > own) ?? drafts[0] ?? (mine.theme === null ? shipped(DEFAULT_PAIR) : mine));
	return {
		groups,
		beside: (picked === null ? undefined : found(picked)) ?? first,
		steps: (drafts.length > 0 ? drafts : themes).map(({ value }) => value),
		name,
	};
}
