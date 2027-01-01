// A session's automations beside its chat: a view of its area, and the button under its message box that opens it.
import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { ArrowBackIcon, plugin } from "@earendil-works/pi-roam/v1/web";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComposerButtonProps,
	type SidePartProps,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./automations.module.css";
import { Chosen, inOrder, isRed, Row } from "./automations.tsx";
import { WakeIcon } from "./icon.tsx";
import { wakePlugin } from "./plugin.ts";
import { useRows } from "./rows.ts";
import { useWords } from "./words.ts";

/** The view, at one automation or at the session's list. */
export const AutomationsPane = plugin(wakePlugin.name).sidePart<string | undefined>("pane");

/** A session's own, as the page has them in order; `undefined` until they are here. */
function useOwn(session: SessionId) {
	// A session's id is its workspace's.
	return useRows()
		?.filter(({ workspace }) => (workspace as string) === session)
		.sort(inOrder);
}

export function AutomationsPaneView({ session, route }: SidePartProps<string | undefined>) {
	const { t } = useWords();
	const rows = useOwn(session);
	if (rows === undefined) return null;
	const open = rows.find(({ thing }) => thing === route.value);
	return (
		<div className={styles.pane} data-automations-pane="">
			{open === undefined ? (
				rows.length === 0 ? (
					<p className={styles.quiet}>{t("noneHere")}</p>
				) : (
					<ul className={styles.rows}>
						{rows.map((row) => (
							<Row key={row.thing} onChoose={() => route.go(row.thing)} row={row} selected={false} />
						))}
					</ul>
				)
			) : (
				<>
					<Button
						className={styles.paneBack}
						density="compact"
						hierarchy="tertiary"
						iconStart={<ArrowBackIcon />}
						onClick={() => route.go(undefined)}
					>
						{t("backHere")}
					</Button>
					<Chosen key={open.thing} onGone={() => route.replace(undefined)} row={open} />
				</>
			)}
		</div>
	);
}

/** Under the message box of a session that has any: how many, and whether one fails. */
export function AutomationsButton({ where: { session, conversation } }: ComposerButtonProps) {
	// A subagent's box has none: they are the session's.
	return session === undefined || (conversation !== undefined && conversation !== ROOT_MAIN) ? null : (
		<Count session={session} />
	);
}

function Count({ session }: { readonly session: SessionId }) {
	const { t } = useWords();
	const rows = useOwn(session);
	const side = useSessionSide();
	if (side === undefined || rows === undefined || rows.length === 0) return null;
	const failing = rows.filter(isRed).length;
	const label = failing > 0 ? t("failingCount", failing) : t("countHere", rows.length);
	return (
		<button
			aria-label={label}
			className={styles.here}
			onClick={() => side.open(AutomationsPane, undefined)}
			title={label}
			type="button"
			data-automations-here=""
		>
			{failing > 0 ? <SessionMark status="failed" /> : <WakeIcon size={16} />}
			{rows.length}
		</button>
	);
}
