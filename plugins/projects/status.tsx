// Under the coordinator's message box: the line that says what needs the person and what moves, opening the Overview; and
// in a new coordinator's session, a few ways to begin.
import { Chip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useMessages, useNarrowViewport, usePageSlot, ViewAgendaIcon } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, useSessionSide, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { overviewOf } from "./groups.ts";
import { messages } from "./messages.ts";
import { OpenedOnce, OverviewPane } from "./parts.ts";
import styles from "./projects.module.css";
import { useAsks } from "./use-asks.ts";
import { usePlan } from "./use-plan.ts";

export function StatusButton({ where }: ComposerButtonProps) {
	return where.session === undefined ? null : <StatusLine session={where.session} />;
}

export function StatusLine({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const narrow = useNarrowViewport();
	const plan = usePlan(session)?.plan;
	const asks = useAsks(plan);
	const [opened, setOpened] = usePageSlot(OpenedOnce, session);
	const here = plan !== undefined;
	// Beside the chat by itself the first time, on a screen with room for both; the person's from then on.
	useEffect(() => {
		if (!here || opened || narrow || side === undefined) return;
		setOpened(true);
		side.open(OverviewPane, undefined, { focus: false });
	}, [here, opened, narrow, side, setOpened]);
	if (plan === undefined || (plan.goals.length === 0 && plan.workers.length === 0)) return null;
	const { needsYou, failed, working, progress, needs } = overviewOf(plan, asks);
	const facts = [
		needsYou > 0 && { key: "warning", text: t("statusNeedsYou", String(needsYou)) },
		failed > 0 && { key: "negative", text: t("statusFailed", String(failed)) },
		working > 0 && { key: "plain", text: t("workingCount", String(working)) },
	].filter((fact) => fact !== false);
	const open = progress.goals.length + needs.goals.length > 0;
	const shown = facts.length > 0 ? facts : [{ key: "plain", text: open ? t("overview") : t("allDone") }];
	return (
		<button
			className={styles.status}
			data-projects-status=""
			onClick={() => side?.open(OverviewPane, undefined)}
			title={t("openOverview")}
			type="button"
		>
			{working > 0 ? <WorkingMark working={true} /> : <ViewAgendaIcon />}
			{(narrow ? shown.slice(0, 1) : shown).map(({ key, text }) => (
				<span className={styles.statusFact} data-tone={key} key={key}>
					{text}
				</span>
			))}
		</button>
	);
}

const STARTERS = ["Suggest", "SideBySide", "Goal"] as const;

export function Starters({ where, insert, focus }: ComposerButtonProps) {
	return where.session === undefined ? null : <StarterChips focus={focus} insert={insert} session={where.session} />;
}

function StarterChips({
	session,
	insert,
	focus,
}: Pick<ComposerButtonProps, "insert" | "focus"> & { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const plan = usePlan(session)?.plan;
	if (plan === undefined || plan.goals.length + plan.workers.length + plan.offers.length > 0) return null;
	return STARTERS.map((starter) => (
		<Chip.Root
			key={starter}
			render={
				<button
					onClick={() => {
						insert(t(`starterText${starter}`));
						focus();
					}}
					type="button"
				/>
			}
			variant="outline"
		>
			<Chip.Label>{t(`starter${starter}`)}</Chip.Label>
		</Chip.Root>
	));
}
