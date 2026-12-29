// The runs of one automation, newest first: a line each, which opens on what the run said.
import { Collapsible, Link } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CheckIcon, ExpandMoreIcon, StopCircleIcon, useLinks } from "@earendil-works/pi-roam/v1/web";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { SubagentPane } from "@earendil-works/pi-roam/v1/web/subagents";
import { useState } from "react";
import styles from "./automations.module.css";
import { Answer, Output } from "./content.tsx";
import type { Automation, Run } from "./contract.ts";
import { IN_CODING } from "./places.ts";
import { lateBy } from "./rules.ts";
import { begun, useNow, useWords } from "./words.ts";

type Props = { readonly automation: Automation; readonly workspace: WorkspaceId };

export function Runs({ automation, workspace }: Props) {
	const { t } = useWords();
	const { running, history, missed } = automation;
	const runs = running === null ? history : [running, ...history];
	return (
		<section className={styles.part}>
			<h3 className={styles.label}>{t("runs")}</h3>
			{missed === 0 ? null : <p className={styles.gap}>{t("missedSince", missed)}</p>}
			{runs.length === 0 ? <p className={styles.quiet}>{t("noRuns")}</p> : null}
			<ol className={styles.runs}>
				{runs.map((run, n) => (
					<RunRow
						automation={automation}
						// A failure is told above already.
						first={n === 0 && run.state !== "failed" && run.state !== "unfinished"}
						key={run.id}
						run={run}
						workspace={workspace}
					/>
				))}
			</ol>
		</section>
	);
}

const lastLine = (text: string) =>
	text
		.trim()
		.split("\n")
		.at(-1)!
		// A Markdown mark is no word.
		.replace(/^[#>*\s-]+|\*\*|`/g, "");

function RunRow({ run, automation, workspace, first }: Props & { readonly run: Run; readonly first: boolean }) {
	const { t, moment, ago, lasted } = useWords();
	const now = useNow(run.ended === null ? 1_000 : 30_000);
	const links = useLinks();
	const [open, setOpen] = useState(first);
	const { state, said, at, ended, manual, conversation, send, skipped, missed } = run;
	const byAgent = automation.action.kind === "prompt" || send !== null;
	const text = state === "unfinished" ? t("unfinishedWhy") : said;
	const late = manual ? 0 : lateBy(run);
	const notes = [
		...(manual ? [t("byHand")] : []),
		...(late > 0 ? [t("ranLate", late)] : []),
		...(send === null ? [] : [t("handedOn")]),
		...(skipped === 0 ? [] : [t("skipped", skipped)]),
	];
	const took = lasted((ended ?? now) - at);
	const where =
		conversation === null
			? undefined
			: links.href(
					{ kind: "workspace", workspace },
					{ ...IN_CODING, piece: ["~side", SubagentPane.part, conversation] },
				);
	return (
		<li className={styles.run} data-automation-run-state={state}>
			<Collapsible.Root onOpenChange={setOpen} open={open}>
				<Collapsible.Trigger className={styles.runHead} title={moment(at)}>
					<span className={styles.runMark}>
						<Mark state={state} />
					</span>
					<span className={styles.runWhen}>{ended === null ? t("running") : begun(ago(at, now))}</span>
					<span className={styles.runTook}>{took}</span>
					<span className={styles.runSaid}>{open || text === "" ? notes.join(" · ") : lastLine(text)}</span>
					<ExpandMoreIcon className={styles.chevron} />
				</Collapsible.Trigger>
				<Collapsible.Panel>
					<div className={styles.runBody}>
						{text === "" ? (
							<p className={styles.quiet}>{t(ended === null ? "saidNothingYet" : "saidNothing")}</p>
						) : byAgent && state === "done" ? (
							<Answer text={text} />
						) : (
							<Output text={text} />
						)}
						<p className={styles.runFoot}>
							<span>{moment(at)}</span>
							{where === undefined ? null : (
								<Link href={where} variant="inherit" data-automation-open-run="">
									{t("openRun")}
								</Link>
							)}
						</p>
					</div>
				</Collapsible.Panel>
			</Collapsible.Root>
			{missed === 0 ? null : <p className={styles.gap}>{t("missedBefore", missed)}</p>}
		</li>
	);
}

/** A run's state, by shape as well as color. */
function Mark({ state }: { readonly state: Run["state"] }) {
	const { t } = useWords();
	if (state === "running") return <SessionMark status="working" />;
	if (state === "failed" || state === "unfinished") return <SessionMark status="failed" />;
	const Icon = state === "done" ? CheckIcon : StopCircleIcon;
	return <Icon aria-label={t(state)} role="img" />;
}
