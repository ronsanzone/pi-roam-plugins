// The Overview beside the chat: what needs the person, what moves, what is offered, what is done. Goals are titles over
// their workers; a worker of no goal is a row of its own, so without goals this is a list of workers.
import { Button, TextArea } from "@earendil-works/elanor-react";
import type { EpochMs, RequestId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages, useRequest } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useState } from "react";
import type { Worker } from "./contract.ts";
import { type Ask, type Asking, type GoalBlock, overviewOf } from "./groups.ts";
import { messages } from "./messages.ts";
import { OfferRow, useOfferActions } from "./offers.tsx";
import styles from "./projects.module.css";
import { useAsks } from "./use-asks.ts";
import { type Planned, usePlan } from "./use-plan.ts";
import { WorkerRow } from "./worker-row.tsx";

const FEW = 5;

export function OverviewPaneView({ session }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const planned = usePlan(session);
	const asks = useAsks(planned?.plan);
	if (planned === undefined) return <p className={styles.quiet}>{t("notHere")}</p>;
	return <OverviewView asks={asks} planned={planned} />;
}

export function OverviewView({
	planned,
	asks = [],
}: {
	readonly planned: Planned;
	/** The open questions the plan's workers asked the reader (`useAsks`). */
	readonly asks?: readonly Ask[];
}) {
	const { t } = useMessages(messages);
	const { plan } = planned;
	const { needs, progress, done, offers, needsYou, failed, working } = overviewOf(plan, asks);
	const actions = useOfferActions(planned);
	const empty = plan.goals.length === 0 && plan.workers.length === 0;
	const count = (list: {
		readonly goals: readonly unknown[];
		readonly workers: readonly unknown[];
		readonly asking?: readonly unknown[];
	}) => list.goals.length + list.workers.length + (list.asking?.length ?? 0);
	return (
		<div className={styles.overview} data-projects-overview="">
			{(plan.aim !== "" || empty) && <Aim key={plan.aim} planned={planned} />}
			{count(needs) > 0 && (
				<Section fact={String(needsYou + failed)} head={t("needsYou")} tone="warning">
					{needs.goals.map((block) => (
						<Goal block={block} key={block.goal.id} />
					))}
					{needs.asking.map((asking) => (
						<Asks asking={asking} key={asking.worker.session} />
					))}
					<Rows workers={needs.workers} />
				</Section>
			)}
			{count(progress) > 0 && (
				<Section
					fact={
						working === 0
							? t("noneWorking")
							: working >= plan.limit
								? t("workingLimit", String(working))
								: t("workingCount", String(working))
					}
					head={t("inProgress")}
				>
					{progress.goals.map((block) => (
						<Goal block={block} key={block.goal.id} />
					))}
					<Rows workers={progress.workers} />
				</Section>
			)}
			{offers.length > 0 && (
				<Section
					end={
						offers.length > 1 &&
						actions.can && (
							<button
								className={styles.quietButton}
								disabled={actions.pending}
								onClick={() => actions.start(offers.map(({ id }) => id))}
								type="button"
							>
								{offers.length === 2 ? t("startBoth") : t("startAll", String(offers.length))}
							</button>
						)
					}
					fact={String(offers.length)}
					head={t("suggested")}
				>
					<div>
						{offers.map((offer) => (
							<OfferRow actions={actions} key={offer.id} offer={offer} />
						))}
					</div>
					<ErrorLine text={actions.error} />
				</Section>
			)}
			{count(done) > 0 && (
				<Section fact={String(count(done))} head={t("done")}>
					<Few
						items={[
							...done.goals.map((block) => <Goal block={block} key={block.goal.id} />),
							...done.workers.map((worker) => <WorkerRow key={worker.session} worker={worker} />),
						]}
						more={(hidden) => t("showAll", String(hidden))}
					/>
				</Section>
			)}
			{empty && (
				<div className={styles.empty}>
					<h2>{t("nothingYet")}</h2>
					<p>{t("howItWorks")}</p>
				</div>
			)}
			{plan.aim === "" && !empty && <Aim planned={planned} />}
		</div>
	);
}

function Section({
	head,
	fact,
	tone,
	end,
	children,
}: {
	readonly head: string;
	readonly fact: string;
	readonly tone?: "warning";
	readonly end?: ReactNode;
	readonly children: ReactNode;
}) {
	return (
		<section aria-label={head} className={styles.section}>
			<header className={styles.head}>
				<span data-tone={tone}>{head}</span>
				<span className={styles.fact}>{fact}</span>
				{end}
			</header>
			<div className={styles.blocks}>{children}</div>
		</section>
	);
}

function Rows({ workers }: { readonly workers: readonly Worker[] }) {
	return workers.length === 0 ? null : (
		<div>
			{workers.map((worker) => (
				<WorkerRow key={worker.session} worker={worker} />
			))}
		</div>
	);
}

/** The first few of `items`, the rest behind a press. */
function Few({ items, more }: { readonly items: readonly ReactNode[]; readonly more: (hidden: number) => string }) {
	const [all, setAll] = useState(false);
	const hidden = items.length - FEW;
	return (
		<>
			{all || hidden <= 0 ? items : items.slice(0, FEW)}
			{!all && hidden > 0 && (
				<button className={styles.more} onClick={() => setAll(true)} type="button">
					{more(hidden)}
				</button>
			)}
		</>
	);
}

function Goal({ block: { goal, workers } }: { readonly block: GoalBlock }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const closed = goal.state === "done" || goal.state === "dropped";
	const sub =
		goal.state === "done"
			? goal.result
			: goal.state === "active"
				? goal.next !== ""
					? t("next", goal.next)
					: workers.length === 0
						? t("notStarted")
						: ""
				: "";
	return (
		<div data-goal={goal.state}>
			<button aria-expanded={open} className={styles.goal} onClick={() => setOpen(!open)} type="button">
				<span className={styles.goalTitle}>{goal.title}</span>
				{goal.state === "done" && <TimeAgo at={goal.updatedAt as EpochMs} className={styles.when} />}
				{goal.state === "dropped" && <span className={styles.when}>{t("dropped")}</span>}
				{sub !== "" && <span className={styles.goalSub}>{sub}</span>}
				{open && goal.done !== "" && <span className={styles.goalSub}>{t("doneWhen", goal.done)}</span>}
			</button>
			{goal.state === "waiting" &&
				(goal.request === "" ? (
					<p className={styles.ask}>{goal.ask}</p>
				) : (
					<Question fallback={goal.ask} key={goal.request} request={goal.request as RequestId} />
				))}
			{(!closed || open) && (
				<Few
					items={workers.map((worker) => <WorkerRow key={worker.session} worker={worker} />)}
					more={(hidden) => t("earlier", String(hidden))}
				/>
			)}
		</div>
	);
}

/** A worker that waits for the person: its row, its goal, and each of its questions to answer here. */
function Asks({ asking: { worker, goal, asks } }: { readonly asking: Asking }) {
	const { t } = useMessages(messages);
	return (
		<div data-asking={worker.session}>
			<WorkerRow asks worker={worker} />
			{goal !== undefined && <p className={styles.askGoal}>{t("forGoal", goal.title)}</p>}
			{asks.map(({ request, description }) => (
				<Question fallback={description} key={request} request={request} />
			))}
		</div>
	);
}

/** Pi Roam's own question, answered here as in the chat and the Inbox: the first answer settles it everywhere. */
function Question({ request, fallback }: { readonly request: RequestId; readonly fallback: string }) {
	const state = useRequest(request);
	return (
		<div className={styles.question}>
			<p className={styles.words}>{state.shown?.available ? state.renderDescription(state.shown) : fallback}</p>
			{state.renderForm(() => {})}
		</div>
	);
}

/** What the project is for, in the person's words: a line, a press to change it. */
function Aim({ planned: { plan, held } }: { readonly planned: Planned }) {
	const { t } = useMessages(messages);
	const edit = held.can.edit;
	const action = useAction(held);
	const first = plan.aim === "" && plan.goals.length === 0 && plan.workers.length === 0;
	const [draft, setDraft] = useState<string | undefined>(first ? "" : undefined);
	if (edit === undefined && plan.aim === "") return null;
	if (draft === undefined) {
		return plan.aim === "" ? (
			<button className={styles.more} data-start="" onClick={() => setDraft("")} type="button">
				{t("addAim")}
			</button>
		) : (
			<div className={styles.aim}>
				<span className={styles.label}>{t("aim")}</span>
				{edit === undefined ? (
					<span className={styles.aimText}>{plan.aim}</span>
				) : (
					<button
						aria-label={t("changeAim", plan.aim)}
						className={styles.aimText}
						onClick={() => setDraft(plan.aim)}
						type="button"
					>
						{plan.aim}
					</button>
				)}
			</div>
		);
	}
	const save = async () => {
		if (edit === undefined) return;
		const saved = await action.run((ctx) => edit.setAim({ aim: draft.trim() }, ctx));
		if (saved.kind === "done") setDraft(first && draft.trim() === "" ? "" : undefined);
	};
	return (
		<div className={styles.aim}>
			<label className={styles.label} htmlFor="projects-aim">
				{t("aim")}
			</label>
			<TextArea
				id="projects-aim"
				maxLength={300}
				onChange={(event) => setDraft(event.target.value)}
				placeholder={t("aimHint")}
				rows={2}
				value={draft}
			/>
			{(draft !== plan.aim || !first) && (
				<div className={styles.actions}>
					<Button density="compact" onClick={() => void save()} pending={action.pending}>
						{t("save")}
					</Button>
					<Button density="compact" hierarchy="tertiary" onClick={() => setDraft(first ? "" : undefined)}>
						{t("cancel")}
					</Button>
				</div>
			)}
			<ErrorLine text={action.error} />
		</div>
	);
}
