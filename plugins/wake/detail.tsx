// One automation whole: what it does and when, the last run and those before it, and what a person may do with it. The
// page's right side, and the thing's own Settings.
import { Button, CodeSnippet } from "@earendil-works/elanor-react";
import { type Context, type JsonValue, sessionOf, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Access,
	ConfirmPopover,
	ErrorLine,
	useAction,
	useHeld,
	useLinks,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { SubagentPane } from "@earendil-works/pi-roam/v1/web/subagents";
import { useEffect, useState } from "react";
import styles from "./automations.module.css";
import type { Automation, RoutineKind, Run } from "./contract.ts";
import { EditForm } from "./edit.tsx";
import { useWords } from "./words.ts";

export type Editing = Access<typeof RoutineKind.contract, "edit">;
/** Sessions show in Coding: without a word a link stays in the app it is in. */
export const IN_CODING = { kind: "app", app: CodingApp } as const;
const INFO = ["info"] as const;
const NO_READ = [] as const;

/** The time, again every half minute. */
export function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

export const isDone = ({ next, paused, running }: Automation) => next === null && !paused && running === null;
/** Whether the newest run that ran failed. */
export const isFailing = ({ history }: Automation) => {
	const last = history.find(({ state }) => state !== "skipped" && state !== "missed");
	return last?.state === "failed" || last?.state === "unfinished";
};

type Props = {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly automation: Automation;
	readonly edit: Editing | undefined;
	readonly remove?: ((ctx: Context) => Promise<void>) | undefined;
};

export function Detail({ workspace, name, automation, edit, remove }: Props) {
	const { t } = useWords();
	const action = useAction();
	const [editing, setEditing] = useState(false);
	const { running, paused, action: does, history } = automation;
	const [last, ...earlier] = running === null ? history : [running, ...history];
	return (
		<article className={styles.detail} data-automation-detail="">
			<header className={styles.head}>
				<h2 className={styles.title}>{name}</h2>
				{edit === undefined || editing ? null : (
					<div className={styles.acts}>
						<Button
							disabled={action.pending || running !== null}
							hierarchy="secondary"
							onClick={() => void action.run((ctx) => edit.runNow({}, ctx))}
							data-automation-run=""
						>
							{t(running === null ? "runNow" : "running")}
						</Button>
						{isDone(automation) ? null : (
							<Button
								disabled={action.pending}
								hierarchy="secondary"
								onClick={() => void action.run((ctx) => edit.setPaused({ paused: !paused }, ctx))}
								data-automation-pause=""
							>
								{t(paused ? "resume" : "pause")}
							</Button>
						)}
						<Button hierarchy="tertiary" onClick={() => setEditing(true)} data-automation-edit="">
							{t("edit")}
						</Button>
						{remove === undefined ? null : (
							<ConfirmPopover
								act={t("remove")}
								onConfirm={remove}
								text={t("removeText")}
								title={t("removeTitle", name)}
								trigger={
									<Button hierarchy="tertiary" semantic="negative" data-automation-remove="">
										{t("remove")}
									</Button>
								}
							/>
						)}
					</div>
				)}
			</header>
			<ErrorLine text={action.error} />
			{editing && edit !== undefined ? (
				<EditForm automation={automation} edit={edit} onClose={() => setEditing(false)} />
			) : (
				<>
					<Facts automation={automation} workspace={workspace} />
					<div className={styles.columns}>
						<div className={styles.column}>
							<Does does={does} />
							{automation.state === null ? null : (
								<section className={styles.part}>
									<h3 className={styles.label}>{t("state")}</h3>
									<CodeSnippet className={styles.code}>{shown(automation.state)}</CodeSnippet>
								</section>
							)}
						</div>
						<div className={styles.column}>
							{last === undefined ? (
								<p className={styles.quiet}>{t("noRuns")}</p>
							) : (
								<section className={styles.part}>
									<h3 className={styles.label}>{t("lastRun")}</h3>
									<RunRow first name={name} run={last} workspace={workspace} />
								</section>
							)}
							{earlier.length === 0 ? null : (
								<section className={styles.part} data-earlier="">
									<h3 className={styles.label}>{t("history")}</h3>
									{earlier.map((run) => (
										<RunRow key={run.id} name={name} run={run} workspace={workspace} />
									))}
								</section>
							)}
						</div>
					</div>
				</>
			)}
		</article>
	);
}

const shown = (value: JsonValue) => (typeof value === "string" ? value : JSON.stringify(value, null, 2));

function Facts({ automation, workspace }: { readonly automation: Automation; readonly workspace: WorkspaceId }) {
	const { t, moment, away, trigger } = useWords();
	const now = useNow();
	const links = useLinks();
	const place = useWorkspace(workspace, INFO);
	const { next, paused, why, expires, timeout, runs, trigger: when } = automation;
	const zone = when.kind === "every" ? undefined : when.zone;
	const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const facts: [string, React.ReactNode][] = [
		[
			t("when"),
			`${trigger(automation)}${zone === undefined || zone === here ? "" : ` (${zone.replaceAll("_", " ")})`}`,
		],
		...(next === null ? [] : [[t("next"), `${away(next, now)}, ${moment(next)}`] as [string, string]]),
		...(expires === null ? [] : [[t("expires"), moment(expires)] as [string, string]]),
		...(timeout === null ? [] : [[t("timeout"), t("seconds", timeout)] as [string, string]]),
		[t("runCount"), String(runs)],
		[
			t("inSession"),
			<a className={styles.link} href={links.href({ kind: "workspace", workspace }, IN_CODING)} key="session">
				{place.kind === "ready" ? place.held.data.info.name : "…"}
			</a>,
		],
	];
	return (
		<>
			{paused ? (
				<p className={styles.notice} data-tone={why === "" ? undefined : "failed"}>
					{why === "" ? t("paused") : t("pausedItself", why)}
				</p>
			) : null}
			<dl className={styles.facts}>
				{facts.map(([label, value]) => (
					<div className={styles.fact} key={label}>
						<dt>{label}</dt>
						<dd>{value}</dd>
					</div>
				))}
			</dl>
		</>
	);
}

function Does({ does }: { readonly does: Automation["action"] }) {
	const { t } = useWords();
	const label =
		does.kind !== "prompt"
			? t(does.kind)
			: does.to.kind === "session"
				? t("promptOwn")
				: does.to.model === undefined
					? t("promptFresh")
					: t("promptModel", does.to.model.model);
	return (
		<section className={styles.part}>
			<h3 className={styles.label}>{label}</h3>
			{does.kind === "prompt" ? (
				<p className={styles.prompt}>{does.prompt}</p>
			) : (
				<CodeSnippet className={styles.code}>{does.kind === "code" ? does.code : does.command}</CodeSnippet>
			)}
		</section>
	);
}

const WHY = { missed: "missedWhy", skipped: "skippedWhy", unfinished: "unfinishedWhy" } as const;

function RunRow({
	run,
	name,
	workspace,
	first = false,
}: {
	readonly run: Run;
	readonly name: string;
	readonly workspace: WorkspaceId;
	readonly first?: boolean;
}) {
	const { t, moment } = useWords();
	const links = useLinks();
	const { state, said, at, due, manual, conversation, send } = run;
	const late = Math.floor((at - due) / 60_000);
	const ran = state !== "missed" && state !== "skipped";
	const notes = [
		moment(due),
		...(manual ? [t("byHand")] : []),
		...(late > 0 && ran ? [t("ranLate", String(late))] : []),
		...(send === null ? [] : [t("handedOn")]),
	];
	const text = state in WHY ? t(WHY[state as keyof typeof WHY]) : said;
	const bad = state === "failed" || state === "unfinished";
	return (
		<div className={styles.run} data-automation-run-state={state} data-first={first || undefined}>
			<div className={styles.runHead}>
				<span className={styles.state} data-state={state}>
					{t(state)}
				</span>
				<span className={styles.quiet}>{notes.join(" · ")}</span>
				{conversation === null ? null : (
					<a
						className={styles.link}
						href={links.href(
							{ kind: "workspace", workspace },
							{ ...IN_CODING, piece: ["~side", SubagentPane.part, conversation] },
						)}
					>
						{t("openRun")}
					</a>
				)}
			</div>
			{text === "" ? null : <p className={styles.said}>{text}</p>}
			{first && bad ? <Fix name={name} said={text} workspace={workspace} /> : null}
		</div>
	);
}

/** Has the session's agent look into it, and goes there. */
function Fix({
	name,
	said,
	workspace,
}: {
	readonly name: string;
	readonly said: string;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useWords();
	const action = useAction();
	const links = useLinks();
	const hold = useHeld(
		AgentConversation,
		{ session: sessionOf(workspace), conversation: ROOT_MAIN as ConversationKey },
		NO_READ,
	);
	const send = hold.kind === "ready" ? hold.held.can.send : undefined;
	if (send === undefined) return null;
	return (
		<div>
			<Button
				density="compact"
				hierarchy="primary"
				pending={action.pending}
				onClick={() =>
					void action.run(async (ctx) => {
						await send.submit(
							{ parts: [t("fixPrompt", name, said)], whenBusy: "followUp", requestId: uuidv7() },
							ctx,
						);
						links.open({ kind: "workspace", workspace }, IN_CODING);
					})
				}
				data-automation-fix=""
			>
				{t("fix")}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}
