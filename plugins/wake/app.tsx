// Automations as an app of its own: the ways there (Home's tile, a button in the sidebar, the command menu), and what a
// link to the thing it reads shows. Offered to who may see every automation of this Pi.
import { ButtonLink } from "@earendil-works/elanor-react";
import { type AppProps, type Command, navigate, useCommand, useLinkHref } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useLayoutEffect } from "react";
import styles from "./automations.module.css";
import { AutomationsPage, isRed } from "./automations.tsx";
import type { BoardRow } from "./board.ts";
import { WakeIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { appPath } from "./places.ts";
import { wakePlugin } from "./plugin.ts";
import { useRows } from "./rows.ts";
import { useWords } from "./words.ts";

const APP = appPath();

const failingIn = (rows: readonly BoardRow[]) => rows.filter(isRed).length;

export function AutomationsAppView({ route }: AppProps<string | undefined>) {
	const { t } = useWords();
	const rows = useRows();
	if (rows === null) return <p className={styles.refused}>{t("notYours")}</p>;
	if (rows === undefined) return null;
	return <AutomationsPage route={route} rows={rows} />;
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
				<span className={styles.railMark} title={t("failingCount", failing)}>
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
