// The coordinator's calls and wake-ups in the chat: a started worker as its live row, a goal set or closed, what is
// offered, and the workers' news as one short message. Every other call is a few words in the run's line.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { TaskAltIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type CardCall,
	type EntryRendererProps,
	type ItemCall,
	type Label,
	type ToolCard,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useRef, useState } from "react";
import type { Brief, Pressed, Wake } from "./contract.ts";
import { messages } from "./messages.ts";
import { OffersCard } from "./offers.tsx";
import { OverviewPane } from "./parts.ts";
import styles from "./projects.module.css";
import { usePlan } from "./use-plan.ts";
import { useOpenWorker, WorkerMark, WorkerRow } from "./worker-row.tsx";

/** A call's text argument, also from arguments kept only cut. */
function textOf({ args }: CardCall, field: string): string | undefined {
	if (args.kind === "object") {
		const value = args.value[field];
		return typeof value === "string" ? value : undefined;
	}
	const found = new RegExp(`"${field}":"((?:[^"\\\\]|\\\\.)*)"`).exec(args.text)?.[1];
	return found === undefined ? undefined : (JSON.parse(`"${found}"`) as string);
}
/** What the call kept of what it did (`subject`; its details while its script runs). */
const keptOf = (call: ItemCall): Readonly<Record<string, unknown>> => ({
	...(call.details as Readonly<Record<string, unknown>> | undefined),
	...call.subject,
});

type Word =
	| "cardStarted"
	| "cardStarting"
	| "cardTold"
	| "cardGoal"
	| "cardOffered"
	| "cardListed"
	| "cardRead"
	| "cardStopped"
	| "cardNoted";
const words = (word: Word): Label => ({ kind: "agent", verb: messages.message(word) });
const named = (word: "cardStartedNamed" | "cardStartingNamed", name: string): Label => ({
	kind: "agent",
	verb: messages.message(word, name),
	object: name,
});
const summed = (
	word: "sumStarted" | "sumTold" | "sumGoals" | "sumOffered" | "sumOther",
): Pick<ToolCard, "summary"> => ({
	summary: (count, place) => ({ message: messages.message(word, count, place), count }),
});

const plain = (word: Word, sum: Parameters<typeof summed>[0]): ToolCard => ({
	describe: () => words(word),
	...summed(sum),
});

export const CARDS: Readonly<Record<string, ToolCard>> = {
	start: {
		describe: (call) => {
			const name = textOf(call, "name");
			return name === undefined ? words("cardStarted") : named("cardStartedNamed", name);
		},
		running: (call) => {
			const name = textOf(call, "name");
			return name === undefined ? words("cardStarting") : named("cardStartingNamed", name);
		},
		...summed("sumStarted"),
		standalone: true,
		item: ({ call }) => <Started call={call} />,
	},
	goal: {
		...plain("cardGoal", "sumGoals"),
		// A row of its own only for a goal set or closed; a waiting one has its question's card.
		standalone: ({ kind, ...args }) => {
			if (kind === "cut") return false;
			const { title, done, state } = (args as { readonly value: Readonly<Record<string, unknown>> }).value;
			return (
				state === "done" ||
				(title !== undefined && done !== undefined && state !== "waiting" && state !== "dropped")
			);
		},
		item: ({ call }) => <GoalCard call={call} />,
	},
	offer: {
		...plain("cardOffered", "sumOffered"),
		standalone: true,
		item: ({ call }) => <Offered call={call} />,
	},
	tell: plain("cardTold", "sumTold"),
	list: plain("cardListed", "sumOther"),
	report: plain("cardRead", "sumOther"),
	stop: plain("cardStopped", "sumOther"),
	note: plain("cardNoted", "sumOther"),
};

function Started({ call }: { readonly call: ItemCall }) {
	const plan = usePlan(call.session)?.plan;
	const session = keptOf(call).session;
	const worker = plan?.workers.find((each) => each.session === session);
	return worker === undefined ? null : <WorkerRow boxed worker={worker} />;
}

/** A goal set or closed; the other changes show in the Overview alone. */
function GoalCard({ call }: { readonly call: ItemCall }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const plan = usePlan(call.session)?.plan;
	const { goal: id, change } = keptOf(call);
	const goal = plan?.goals.find((each) => each.id === id);
	if (goal === undefined || (change !== "made" && change !== "done")) return null;
	// Made waiting: its question's own card says it.
	if (change === "made" && textOf(call, "ask") !== undefined) return null;
	const closed = change === "done" || (change === "made" && textOf(call, "state") === "done");
	return (
		<button className={styles.goalCard} onClick={() => side?.open(OverviewPane, undefined)} type="button">
			<span aria-hidden="true" className={styles.mark} data-state={closed ? "done" : "goal"}>
				<TaskAltIcon />
			</span>
			<span className={styles.name}>{goal.title}</span>
			<span className={styles.line}>{closed ? goal.result : t("doneWhen", goal.done)}</span>
		</button>
	);
}

function Offered({ call }: { readonly call: ItemCall }) {
	const planned = usePlan(call.session);
	const { offers } = keptOf(call);
	return planned === undefined || !Array.isArray(offers) ? null : (
		<OffersCard ids={offers.filter((id) => typeof id === "string")} planned={planned} />
	);
}

/** The workers' news, inside the transcript's own message ("Workers" and the time are its). */
export function WakeBody({ entry }: EntryRendererProps<Wake>) {
	const { t } = useMessages(messages);
	const open = useOpenWorker();
	const { items, more, stalled } = entry.data;
	return (
		<div className={styles.news}>
			{items.map(({ session, name, kind, said }) => (
				<div className={styles.newsItem} key={session}>
					<WorkerMark state={kind} />
					<span className={styles.newsHead}>
						<button className={styles.newsName} onClick={() => open(session as SessionId)} type="button">
							{name}
						</button>
						<span className={styles.newsState} data-tone={kind === "failed" ? "negative" : undefined}>
							{t(`${kind}Lower`)}
						</span>
					</span>
					<span className={styles.newsSaid}>{said}</span>
				</div>
			))}
			{more > 0 && <span className={styles.newsState}>{t("andMore", String(more))}</span>}
			{stalled.map(({ id, title }) => (
				<span className={styles.newsState} key={id}>
					{t("stalled", title)}
				</span>
			))}
		</div>
	);
}

export function PressedBody({ entry }: EntryRendererProps<Pressed>) {
	const { t } = useMessages(messages);
	return <span>{t("pressedStart", entry.data.titles)}</span>;
}

/** A worker's brief in its chat: the coordinator's words and the goal; what every worker is told stays the model's. */
export function BriefBody({ entry }: EntryRendererProps<Brief>) {
	const { t } = useMessages(messages);
	const { brief, goal } = entry.data;
	const [whole, setWhole] = useState(false);
	const [long, setLong] = useState(false);
	const words = useRef<HTMLParagraphElement>(null);
	// Offered only where the cut hides something: measured while cut.
	useLayoutEffect(() => {
		const shown = words.current;
		if (shown !== null && !whole) setLong(shown.scrollHeight > shown.clientHeight + 1);
	}, [whole]);
	return (
		<div className={styles.news}>
			<p className={styles.brief} data-cut={whole ? undefined : ""} ref={words}>
				{brief}
			</p>
			{long && (
				<button className={styles.briefMore} onClick={() => setWhole(!whole)} type="button">
					{t(whole ? "showLess" : "showMore")}
				</button>
			)}
			{goal !== null && <span className={styles.briefGoal}>{t("forGoal", goal)}</span>}
		</div>
	);
}
