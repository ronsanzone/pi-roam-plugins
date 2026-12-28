// Automations as an app of its own: the ways there (Home's tile, a button in the sidebar, the command menu), and what a
// link to the thing it reads shows. Offered to who may see every automation of this Pi.
import { ButtonLink } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, ThingsList } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	type Command,
	homePath,
	navigate,
	useCommand,
	useHeld,
	useLinkHref,
	useThing,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useLayoutEffect } from "react";
import styles from "./automations.module.css";
import { AutomationsPage } from "./automations.tsx";
import { AutomationsApp, BoardKind, type BoardRow } from "./board.ts";
import { isDone, isFailing } from "./detail.tsx";
import { WakeIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { wakePlugin } from "./plugin.ts";
import { useWords } from "./words.ts";

const LIST = ["list"] as const;
const ROWS = ["rows"] as const;
const INFO = ["info"] as const;
const APP = homePath([], AutomationsApp);

/** Every automation of this Pi; `undefined` until they are here, `null` for a reader who may not see them. */
function useRows(): readonly BoardRow[] | null | undefined {
	const list = useHeld(ThingsList, { workspace: PI_WORKSPACE, kind: BoardKind.name, from: "" }, LIST);
	const row = list.kind === "ready" ? list.held.data.list.rows[0] : undefined;
	const thing = row === undefined ? undefined : idOf(BoardKind, row);
	const board = useThing(BoardKind, PI_WORKSPACE, thing, ROWS);
	if (board.kind === "ready") return board.held.data.rows;
	const none =
		list.kind === "ready" ? thing === undefined || board.kind === "unavailable" : list.kind === "unavailable";
	return none ? null : undefined;
}

const failingIn = (rows: readonly BoardRow[]) =>
	rows.filter(({ automation }) => !isDone(automation) && isFailing(automation)).length;

export function AutomationsAppView({ route }: AppProps<string | undefined>) {
	const { t } = useWords();
	const rows = useRows();
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	if (rows === null) return <p className={styles.refused}>{t("notYours")}</p>;
	if (rows === undefined || pi.kind !== "ready") return null;
	return <AutomationsPage pi={pi.held.data.info.workspace} route={route} rows={rows} />;
}

/** A clock at three. */
const CLOCK: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 1, "blue"],
		[0, 2, "blue"],
		[0, 3, "blue"],
		[1, 0, "blue"],
		[1, 2, "coral"],
		[1, 4, "blue"],
		[2, 0, "blue"],
		[2, 2, "coral"],
		[2, 3, "yellow"],
		[2, 4, "blue"],
		[3, 0, "blue"],
		[3, 4, "blue"],
		[4, 1, "blue"],
		[4, 2, "blue"],
		[4, 3, "blue"],
	],
};

/** Tells Home its tile, whose name says so while something fails: a tile has room for nothing else. */
export function AutomationsTile({ onTile }: HomeTileProps) {
	const { t } = useWords();
	const rows = useRows();
	const failing = failingIn(rows ?? []);
	const title = rows == null ? undefined : failing > 0 ? t("pageFailing", failing) : t("page");
	useLayoutEffect(() => {
		onTile(title === undefined ? null : { title, glyph: CLOCK, path: APP });
	}, [onTile, title]);
	return null;
}

/** Below Search in the sidebar. */
export function RailButton() {
	const { t } = useWords();
	const href = useLinkHref();
	const rows = useRows();
	if (rows == null) return null;
	const failing = failingIn(rows);
	return (
		<ButtonLink
			className={styles.rail}
			hierarchy="tertiary"
			href={href(APP)}
			iconStart={<WakeIcon />}
			data-automations-open=""
		>
			<span>{t("page")}</span>
			{failing === 0 ? null : (
				<span className={styles.railMark} title={t("failing", failing)}>
					<SessionMark status="failed" />
				</span>
			)}
		</ButtonLink>
	);
}

export const OpenAutomations: Command = {
	id: wakePlugin.id("open"),
	title: messages.message("openPage"),
	searchTerms: [messages.message("openTerms")],
	icon: WakeIcon,
};
/** Handles the command from every page. */
export function CommandHold() {
	useCommand(OpenAutomations, useRows() == null ? undefined : () => navigate(APP));
	return null;
}

/** What the thing itself shows, for a link to it. */
export function BoardSettings() {
	const { t } = useWords();
	const href = useLinkHref();
	return (
		<div>
			<ButtonLink hierarchy="primary" href={href(APP)}>
				{t("openPage")}
			</ButtonLink>
		</div>
	);
}
