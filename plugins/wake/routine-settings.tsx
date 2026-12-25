// A routine's Settings part: when it runs, whether it is on, Run now, what it does and how its runs went. What it does
// and when are the agent's to change, asked in the session.
import {
	ActionRow,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import type { RoutineKind, Run } from "./contract.ts";
import styles from "./routine.module.css";
import { useWords } from "./words.ts";

export const SETTINGS_READ = ["routine"] as const;

export function RoutineSettings({ held, readOnly }: ThingSettingsProps<typeof RoutineKind, typeof SETTINGS_READ>) {
	const { routine } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t, moment, schedule } = useWords();
	const { paused, next, running, history } = routine;
	const zone = routine.schedule.kind === "every" ? undefined : routine.schedule.zone;
	return (
		<>
			<RowList>
				<ValueRow data={{ "data-routine-when": "" }} label={t("when")} value={schedule(routine)} />
				{zone === undefined ? null : <ValueRow label={t("zone")} value={zone.replaceAll("_", " ")} />}
				<ValueRow
					data={{ "data-routine-next": "" }}
					label={t("next")}
					value={paused ? t("pausedWord") : next === null ? t("never") : moment(next)}
				/>
				<SwitchRow
					checked={!paused}
					data={{ "data-routine-on": "" }}
					description={t("onHint")}
					disabled={action.pending}
					label={t("on")}
					{...(edit === undefined
						? {}
						: { onChange: (on) => void action.run((ctx) => edit.setPaused({ paused: !on }, ctx)) })}
				/>
				{edit === undefined || running !== null ? null : (
					<ActionRow
						data={{ "data-routine-run": "" }}
						label={t("runNow")}
						onChoose={() => void action.run((ctx) => edit.runNow({}, ctx))}
					/>
				)}
			</RowList>
			<ErrorLine text={action.error} />
			<RowHeading>{t("instruction")}</RowHeading>
			<p className={styles.instruction}>{routine.instruction}</p>
			{edit === undefined ? null : <RowNote>{t("changeHint")}</RowNote>}
			<RowHeading>{t("history")}</RowHeading>
			{running === null && history.length === 0 ? (
				<RowNote>{t("noRuns")}</RowNote>
			) : (
				<RowList>
					{(running === null ? history : [running, ...history]).map((run) => (
						<PastRun key={run.id} run={run} />
					))}
				</RowList>
			)}
		</>
	);
}

function PastRun({ run }: { readonly run: Run }) {
	const { t, moment } = useWords();
	const why =
		run.state === "missed"
			? t("missedWhy")
			: run.state === "skipped"
				? t("skippedWhy")
				: run.state === "unfinished"
					? t("unfinishedWhy")
					: run.said;
	const late = Math.floor((run.at - run.due) / 60_000);
	const notes = [
		...(run.manual ? [t("byHand")] : []),
		...(late > 0 && run.state !== "missed" && run.state !== "skipped" ? [t("ranLate", String(late))] : []),
		...(why === "" ? [] : [why]),
	];
	return (
		<ValueRow
			data={{ "data-routine-past": run.state }}
			description={notes.length === 0 ? undefined : <span className={styles.said}>{notes.join(" · ")}</span>}
			label={moment(run.due)}
			value={t(run.state)}
		/>
	);
}
