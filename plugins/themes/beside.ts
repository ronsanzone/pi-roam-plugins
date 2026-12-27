// What a draft can be compared with: its own other side, the other drafts a person has here, and the themes the plugin
// ships. A draft in a session reaches those of the session and of the places above it, as Pi's own lists do.

import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useHeldEach, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { type Draft, type DraftId, DraftKind, type Side } from "./contract.ts";
import { messages } from "./messages.ts";
import type { PickGroup } from "./pick.tsx";
import { DEFAULT_THEME, THEMES, themeOf, themesOf } from "./themes/catalogue.ts";
import type { ThemeData } from "./themes/theme.ts";

const READ = ["draft"] as const;
const SIDES: readonly Side[] = ["light", "dark"];
const OTHER = "other";

export type Beside = {
	readonly value: string;
	readonly label: string;
	/** `null`: the draft's own other side, still empty. */
	readonly theme: ThemeData | null;
};

const optionsOf = (themes: readonly ThemeData[]) => themes.map(({ id, name }) => ({ value: id, label: name }));

/** Another draft's side, `value`, on `side` instead, where that draft has it; any other choice as it is. */
export function onSide(value: string, side: Side, groups: readonly PickGroup[]): string {
	const [draft, own] = value.split("/");
	const next = `${draft}/${side}`;
	return own !== undefined && groups.some(({ options }) => options.some((each) => each.value === next)) ? next : value;
}

/** The choices beside `side` of `draft`, and the one `picked`; where that is gone, what the draft started from. */
export function useBeside(
	{ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: DraftId },
	draft: Draft,
	side: Side,
	picked: string | null,
): { readonly groups: readonly PickGroup[]; readonly beside: Beside; readonly name: string } {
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
	const rows = useMemo(() => all.filter(({ id }) => id !== thing), [all, thing]);
	const params = useMemo(() => rows.map(({ id }) => ({ workspace, thing: id })), [rows, workspace]);
	const holds = useHeldEach(DraftKind.contract, params, READ);

	const other: Side = side === "light" ? "dark" : "light";
	const drafts: Beside[] = [{ value: OTHER, label: t("draftSide", other), theme: draft[other] }];
	for (const [at, { id, name }] of rows.entries()) {
		const hold = holds[at];
		if (hold?.kind !== "ready") continue;
		for (const each of SIDES) {
			const theme = hold.held.data.draft[each];
			if (theme !== null) drafts.push({ value: `${id}/${each}`, label: t("sideOf", name, each), theme });
		}
	}
	const groups = [
		{ label: t("drafts"), options: drafts.filter(({ theme }) => theme !== null) },
		{ label: t("lightThemes"), options: optionsOf(themesOf.light) },
		{ label: t("darkThemes"), options: optionsOf(themesOf.dark) },
	];
	const shipped = (id: string): Beside => ({ value: id, label: themeOf(id).name, theme: themeOf(id) });
	const found = (value: string) =>
		drafts.find((each) => each.value === value) ??
		(THEMES.some(({ id }) => id === value) ? shipped(value) : undefined);
	const first =
		draft.from !== null && themeOf(draft.from).appearance === side
			? shipped(draft.from)
			: draft[other] === null
				? shipped(DEFAULT_THEME[side])
				: drafts[0]!;
	return {
		groups,
		beside: (picked === null ? undefined : found(picked)) ?? first,
		name: all.find(({ id }) => id === thing)?.name || t("draftKind"),
	};
}
