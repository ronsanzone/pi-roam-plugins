// One automation whole: how it stands, what it does, what came of it, and what a person may do with it. The page's
// right side, and the thing's own Settings.
import { Button, Heading, IconButton, Link, Notice } from "@earendil-works/elanor-react";
import { type Context, sessionOf, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Access,
	ConfirmSheet,
	DeleteIcon,
	DescriptionIcon,
	ErrorLine,
	ForumIcon,
	Menu,
	MoreHorizIcon,
	useAction,
	useHeld,
	useLinks,
	useNarrowViewport,
	usePageSlot,
	usePopup,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useEffect, useState } from "react";
import styles from "./automations.module.css";
import { Code, Fold, Output } from "./content.tsx";
import { type Address, type Automation, type AutomationKind, bodyOf } from "./contract.ts";
import { Drafts, EditForm } from "./form.tsx";
import { IN_CODING } from "./places.ts";
import { FAILURES_MAX, isDone, isFailing, isOwn, LIMIT } from "./rules.ts";
import { Runs } from "./runs.tsx";
import { useNow, useWords } from "./words.ts";

export type Editing = Access<typeof AutomationKind.contract, "edit">;
type Act = ((ctx: Context) => Promise<unknown>) | undefined;
const INFO = ["info"] as const;
const NO_READ = [] as const;

type Props = {
	readonly thing: string;
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly automation: Automation;
	readonly edit: Editing | undefined;
	readonly rename?: ((name: string, ctx: Context) => Promise<unknown>) | undefined;
	readonly remove?: Act;
	/** Whether its form is open, and how to open and close it. */
	readonly editing: boolean;
	readonly onEditing: (editing: boolean) => void;
};

export function Detail(props: Props) {
	const { thing, workspace, name, automation, edit, editing, onEditing } = props;
	const { running, state } = automation;
	const { t } = useWords();
	const [drafts, setDrafts] = usePageSlot(Drafts);
	/** Whether the form was open just now: the focus goes back to the button that opened it. */
	const [back, setBack] = useState(false);
	const close = () => {
		setBack(true);
		onEditing(false);
	};
	if (editing && edit !== undefined) return <EditForm {...props} edit={edit} onClose={close} />;
	const needs = running === null && (automation.why !== "" || isFailing(automation));
	return (
		<article className={styles.detail} data-automation-detail="">
			<Head {...props} back={back} />
			<Status automation={automation} workspace={workspace} />
			{drafts[thing] === undefined || edit === undefined ? null : (
				<Notice.Root live={false} data-automation-draft="">
					<Notice.Icon />
					<Notice.Title>{t("draftWaits")}</Notice.Title>
					<Notice.Actions>
						<Notice.Action onClick={() => onEditing(true)}>{t("goOn")}</Notice.Action>
						<Notice.Action onClick={() => setDrafts(({ [thing]: _gone, ...others }) => others)}>
							{t("discard")}
						</Notice.Action>
					</Notice.Actions>
				</Notice.Root>
			)}
			{automation.waits === null || needs ? null : <Waits waits={automation.waits} />}
			{needs ? <Trouble automation={automation} name={name} workspace={workspace} /> : null}
			<section className={styles.part}>
				<h3 className={styles.label}>
					<How automation={automation} />
				</h3>
				{automation.action.kind === "prompt" ? (
					<p className={styles.prompt}>{automation.action.prompt}</p>
				) : (
					<Code code={bodyOf(automation.action)} language={automation.action.kind} />
				)}
				{state === null ? null : (
					<Fold data="data-automation-state" label={t("state")}>
						<Code code={typeof state === "string" ? state : JSON.stringify(state, null, 2)} language="json" />
					</Fold>
				)}
			</section>
			{automation.trigger.kind === "event" && edit !== undefined ? <AddressPart edit={edit} /> : null}
			<Runs automation={automation} workspace={workspace} />
		</article>
	);
}

function Head({ name, workspace, automation, edit, remove, onEditing, back }: Props & { readonly back: boolean }) {
	const { t } = useWords();
	const narrow = useNarrowViewport();
	const action = useAction();
	const popup = usePopup();
	const links = useLinks();
	const [asking, setAsking] = useState(false);
	const { running, paused } = automation;
	const press = (call: Act) => () => void (call === undefined ? undefined : action.run(call));
	return (
		<>
			<header className={styles.head}>
				<Heading className={styles.title} level={2} size={narrow ? 5 : 4}>
					{name}
				</Heading>
				<div className={styles.acts}>
					{edit === undefined ? null : (
						<>
							{running === null ? (
								<Button
									disabled={action.pending}
									hierarchy="secondary"
									onClick={press((ctx) => edit.runNow({}, ctx))}
									semantic="neutral"
									data-automation-run=""
								>
									{t("runNow")}
								</Button>
							) : (
								<Button
									hierarchy="secondary"
									onClick={press((ctx) => edit.stop({}, ctx))}
									pending={action.pending}
									semantic="neutral"
									data-automation-stop=""
								>
									{t("stop")}
								</Button>
							)}
							{isDone(automation) ? null : (
								<Button
									disabled={action.pending}
									hierarchy="tertiary"
									onClick={press((ctx) => edit.setPaused({ paused: !paused }, ctx))}
									semantic="neutral"
									data-automation-pause=""
								>
									{t(paused ? "resume" : "pause")}
								</Button>
							)}
							<Button
								autoFocus={back}
								hierarchy="tertiary"
								onClick={() => onEditing(true)}
								semantic="neutral"
								data-automation-edit=""
							>
								{t("edit")}
							</Button>
						</>
					)}
					<Menu.Root popup={popup}>
						<Menu.Trigger
							render={
								<IconButton
									aria-label={t("more")}
									hierarchy="tertiary"
									semantic="neutral"
									data-automation-more=""
								>
									<MoreHorizIcon />
								</IconButton>
							}
						/>
						<Menu.Portal>
							<Menu.Positioner align="end" sideOffset={4}>
								<Menu.Popup>
									<Menu.Item
										icon={<ForumIcon />}
										onClick={() => links.open({ kind: "workspace", workspace }, IN_CODING)}
									>
										{t("openSession")}
									</Menu.Item>
									<Menu.Item
										icon={<DescriptionIcon />}
										onClick={() => void navigator.clipboard.writeText(bodyOf(automation.action))}
									>
										{t("copyBody")}
									</Menu.Item>
									{remove === undefined ? null : (
										<Menu.Item
											icon={<DeleteIcon />}
											onClick={() => setAsking(true)}
											data-automation-remove=""
										>
											{t("remove")}
										</Menu.Item>
									)}
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				</div>
			</header>
			<ErrorLine text={action.error} />
			{asking && remove !== undefined ? (
				<ConfirmSheet
					act={t("remove")}
					onClose={() => setAsking(false)}
					onConfirm={remove}
					text={t("removeText")}
					title={t("removeTitle", name)}
				/>
			) : null}
		</>
	);
}

/** How it stands, in a line: its state, when it runs, when next, and where. */
function Status({ automation, workspace }: { readonly automation: Automation; readonly workspace: WorkspaceId }) {
	const { t, moment, away, trigger, lasted } = useWords();
	const { next, paused, why, running, expires, timeout, trigger: when, action, waiting, waits } = automation;
	const near = running !== null || (next !== null && next - Date.now() < 90_000);
	const now = useNow(near ? 1_000 : 30_000);
	const links = useLinks();
	const place = useWorkspace(workspace, INFO);
	const zone = "zone" in when ? when.zone : undefined;
	const elsewhere = zone !== undefined && zone !== Intl.DateTimeFormat().resolvedOptions().timeZone;
	const failing = why !== "" || isFailing(automation);
	const over = isDone(automation);
	const word =
		running !== null
			? t("runningFor", lasted(now - running.leg))
			: why !== ""
				? t("pausedItself")
				: paused
					? t("paused")
					: failing
						? t(over ? "failedOnce" : "failing")
						: waits !== null
							? t("waitsFor", waits.for)
							: t(over ? "completed" : "active");
	const parts: [string, ReactNode][] = [
		["when", `${trigger(automation)}${elsewhere ? ` (${zone.replaceAll("_", " ")})` : ""}`],
		...(next === null
			? []
			: [
					[
						"next",
						<span key="next" title={moment(next)}>
							{next <= now ? t("dueNow") : t("nextIn", away(next, now))}
						</span>,
					] as [string, ReactNode],
				]),
		...(waiting === 0 ? [] : [["calls", t("callsWait", waiting)] as [string, string]]),
		...(expires === null || over ? [] : [["ends", t("endsAt", moment(expires))] as [string, string]]),
		...(isOwn(action) || timeout === null || timeout === LIMIT
			? []
			: [["limit", t("limitOf", lasted(timeout * 1000))] as [string, string]]),
		[
			"session",
			<Link href={links.href({ kind: "workspace", workspace }, IN_CODING)} key="session" variant="inherit">
				{place.kind === "ready" ? place.held.data.info.name : t("openSession")}
			</Link>,
		],
	];
	return (
		<div className={styles.status} data-automation-status="">
			<p className={styles.facts}>
				<span className={styles.stand}>
					{running !== null ? (
						<SessionMark status="working" />
					) : failing ? (
						<SessionMark status="failed" />
					) : (
						<span
							aria-hidden
							className={styles.dot}
							data-on={!paused && !over && waits === null ? "" : undefined}
						/>
					)}
					{word}
				</span>
				{parts.map(([key, part]) => (
					<span className={styles.fact} key={key}>
						{part}
					</span>
				))}
			</p>
		</div>
	);
}

/** Who does it, or that no model does. */
function How({ automation: { action } }: { readonly automation: Automation }) {
	const { t } = useWords();
	if (action.kind !== "prompt") return t(action.kind);
	if (action.to.kind === "session") return t("promptOwn");
	return action.to.model === undefined ? t("promptFresh") : t("promptModel", action.to.model.model);
}

/** What went wrong last, first of all: the end of what it said, and the way on. */
function Trouble({ automation, name, workspace }: Pick<Props, "automation" | "name" | "workspace">) {
	const { t, ago } = useWords();
	const now = useNow();
	const { why, failures, history } = automation;
	const last = history[0];
	const said = last === undefined ? "" : last.state === "unfinished" ? t("unfinishedWhy") : last.said;
	const fix = useFix(name, said, workspace);
	const title =
		why !== ""
			? t("pausedAfter", failures)
			: t("failedAgo", failures, last === undefined ? "" : ago(last.ended ?? last.at, now), FAILURES_MAX);
	return (
		<section className={styles.trouble} data-automation-trouble="">
			<Notice.Root live={false} semantic="negative">
				<Notice.Icon />
				<Notice.Title>{title}</Notice.Title>
				<Notice.Actions>
					{fix.run === undefined ? null : (
						<Notice.Action disabled={fix.pending} onClick={fix.run} data-automation-fix="">
							{t("fix")}
						</Notice.Action>
					)}
				</Notice.Actions>
			</Notice.Root>
			{said === "" ? null : <Output text={said} />}
			<ErrorLine text={fix.error} />
		</section>
	);
}

/** Has the session's agent look into it, and goes there. */
function useFix(name: string, said: string, workspace: WorkspaceId) {
	const { t } = useWords();
	const { run, pending, error } = useAction();
	const links = useLinks();
	const hold = useHeld(
		AgentConversation,
		{ session: sessionOf(workspace), conversation: ROOT_MAIN as ConversationKey },
		NO_READ,
	);
	const send = hold.kind === "ready" ? hold.held.can.send : undefined;
	const fix = () =>
		void run(async (ctx) => {
			await send!.submit({ parts: [t("fixPrompt", name, said)], whenBusy: "followUp", requestId: uuidv7() }, ctx);
			links.open({ kind: "workspace", workspace }, IN_CODING);
		});
	return { run: send === undefined ? undefined : fix, pending, error };
}

/** The tool its code lacks: nobody need do anything yet. */
function Waits({ waits }: { readonly waits: NonNullable<Automation["waits"]> }) {
	const { t, ago } = useWords();
	const now = useNow();
	return (
		<Notice.Root live={false} semantic="warning" data-automation-waits="">
			<Notice.Icon />
			<Notice.Title>{t("waitsSince", waits.for, ago(waits.since, now))}</Notice.Title>
		</Notice.Root>
	);
}

/** Where it is called, as a line to paste. Asked for as it shows: it is a secret, and in no state. */
function AddressPart({ edit }: { readonly edit: Editing }) {
	const { t } = useWords();
	const { run, pending, error } = useAction();
	const [address, setAddress] = useState<Address>();
	const [asking, setAsking] = useState(false);
	useEffect(() => {
		void run((ctx) => edit.address({}, ctx)).then((answer) => answer.kind === "done" && setAddress(answer.value));
	}, [edit, run]);
	return (
		<section className={styles.part} data-automation-address="">
			<h3 className={styles.label}>{t("address")}</h3>
			{address === undefined ? null : (
				<>
					<Code code={address.here} language="shell" />
					{address.outside === null ? null : (
						<>
							<p className={styles.quiet}>{t("addressOutside")}</p>
							<Code code={address.outside} language="shell" />
						</>
					)}
				</>
			)}
			<div className={styles.sayFoot}>
				<span className={styles.quiet}>{t("addressText")}</span>
				<Button
					density="compact"
					disabled={pending}
					hierarchy="tertiary"
					onClick={() => setAsking(true)}
					data-automation-renew=""
				>
					{t("renew")}
				</Button>
			</div>
			<ErrorLine text={error} />
			{asking ? (
				<ConfirmSheet
					act={t("renewAct")}
					onClose={() => setAsking(false)}
					onConfirm={async (ctx) => setAddress(await edit.address({ renew: true }, ctx))}
					text={t("renewText")}
					title={t("renewTitle")}
				/>
			) : null}
		</section>
	);
}
