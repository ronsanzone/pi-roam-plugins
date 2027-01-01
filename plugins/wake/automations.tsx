// The Automations page: every automation of this Pi, by whether it runs, and the one chosen beside the list.
import {
	Button,
	Collapsible,
	Heading,
	IconButton,
	Notice,
	SegmentedControl,
	TextArea,
} from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ArrowBackIcon,
	ChatBubbleIcon,
	CodeIcon,
	ErrorLine,
	ExpandMoreIcon,
	plugin,
	type RouteShape,
	SearchField,
	TerminalIcon,
	useAction,
	useHeld,
	useLinks,
	usePageSlot,
	useThing,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import styles from "./automations.module.css";
import { type BoardRow, Desk } from "./board.ts";
import { Code } from "./content.tsx";
import { AutomationKind } from "./contract.ts";
import { Detail } from "./detail.tsx";
import { Drafts, NEW, NewForm } from "./form.tsx";
import { IN_CODING } from "./places.ts";
import { wakePlugin } from "./plugin.ts";
import { isDone } from "./rules.ts";
import { useNow, useWords } from "./words.ts";

/** What is open beside the list: an automation by id, or a new one. */
export const boardRoute: RouteShape<string | undefined> = {
	parse: ([chosen, ...inner]) => ({ value: chosen, inner }),
	format: (chosen) => (chosen === undefined ? [] : [chosen]),
};

export const isRed = ({ last, running }: BoardRow) => running === null && last?.failed === true;
const GROUPS = [
	["activeGroup", (row: BoardRow) => !row.archived && !row.paused && !isDone(row)],
	["waitingGroup", (row: BoardRow) => row.archived && !row.paused && !isDone(row)],
	["pausedGroup", (row: BoardRow) => row.paused],
	["completedGroup", (row: BoardRow) => isDone(row)],
] as const;
/** What failed first, then the soonest; without a next run, the one that ran last. */
export const inOrder = (a: BoardRow, b: BoardRow) =>
	Number(isRed(b)) - Number(isRed(a)) ||
	(a.next ?? Number.MAX_SAFE_INTEGER) - (b.next ?? Number.MAX_SAFE_INTEGER) ||
	(b.last?.at ?? 0) - (a.last?.at ?? 0);

type Props = { readonly rows: readonly BoardRow[]; readonly route: ViewRoute<string | undefined> };

export function AutomationsPage({ rows, route }: Props) {
	const { t, trigger } = useWords();
	const [query, setQuery] = useState("");
	const wanted = query.trim().toLowerCase();
	const found = rows
		.filter((row) => [row.name, row.text, trigger(row)].join("\n").toLowerCase().includes(wanted))
		.sort(inOrder);
	const chosen = route.value;
	const open = rows.find(({ thing }) => thing === chosen);
	const starting = chosen === NEW || rows.length === 0;
	// On a phone the list is a screen of its own, so nothing is chosen for the reader there.
	const beside =
		open ?? (starting ? undefined : (found.find(isRed) ?? GROUPS.flatMap(([, is]) => found.filter(is))[0]));
	const list = (shown: readonly BoardRow[]) => (
		<ul className={styles.rows}>
			{shown.map((row) => (
				<Row
					key={row.thing}
					onChoose={() => (open === undefined ? route.go : route.replace)(row.thing)}
					row={row}
					selected={row.thing === beside?.thing}
				/>
			))}
		</ul>
	);
	return (
		<div className={styles.page} data-automations="" data-open={open !== undefined || starting || undefined}>
			<nav aria-label={t("page")} className={styles.side}>
				<div className={styles.sideHead}>
					<Heading className={styles.title} level={1} size={5}>
						{t("page")}
					</Heading>
					<IconButton
						aria-label={t("create")}
						density="compact"
						hierarchy="tertiary"
						onClick={() => route.go(NEW)}
						semantic="neutral"
						data-automations-new=""
					>
						<AddIcon />
					</IconButton>
				</div>
				{rows.length === 0 ? null : (
					<SearchField autoFocus={false} onChange={setQuery} placeholder={t("search")} value={query} />
				)}
				<div className={styles.list}>
					{GROUPS.map(([group, is]) => {
						const shown = found.filter(is);
						if (shown.length === 0) return null;
						const head = (
							<>
								{t(group)} <span className={styles.count}>{shown.length}</span>
							</>
						);
						return (
							<section className={styles.listGroup} data-automations-group={group} key={group}>
								{group === "completedGroup" ? (
									<Collapsible.Root defaultOpen={wanted !== "" || shown.length === found.length} key={wanted}>
										<Collapsible.Trigger className={styles.listLabel}>
											{head}
											<ExpandMoreIcon className={styles.chevron} />
										</Collapsible.Trigger>
										<Collapsible.Panel>{list(shown)}</Collapsible.Panel>
									</Collapsible.Root>
								) : (
									<>
										<h2 className={styles.listLabel}>{head}</h2>
										{list(shown)}
									</>
								)}
							</section>
						);
					})}
					{rows.length > 0 && found.length === 0 ? <p className={styles.quiet}>{t("nothingFound")}</p> : null}
				</div>
			</nav>
			<main className={styles.main}>
				{rows.length === 0 ? null : (
					<Button
						className={styles.back}
						density="compact"
						hierarchy="tertiary"
						iconStart={<ArrowBackIcon />}
						onClick={() => route.go(undefined)}
					>
						{t("back")}
					</Button>
				)}
				{starting ? (
					<New
						onCancel={rows.length === 0 ? undefined : () => route.replace(undefined)}
						onMade={(thing) => route.replace(thing)}
					/>
				) : beside === undefined ? null : (
					<Chosen key={beside.thing} onGone={() => route.replace(undefined)} row={beside} />
				)}
			</main>
		</div>
	);
}

const WAYS = { say: "byWords", form: "byForm" } as const;
type Way = keyof typeof WAYS;
/** The way to a new one a person took last, and what they were saying. */
const wakeWeb = plugin(wakePlugin.name);
const LastWay = wakeWeb.pageSlot<Way>("way", { initial: "say" });
const Said = wakeWeb.pageSlot<string>("said", { initial: "" });

function New(props: { readonly onMade: (thing: string) => void; readonly onCancel: (() => void) | undefined }) {
	const { t } = useWords();
	const [way, setWay] = usePageSlot(LastWay);
	return (
		<div className={styles.detail}>
			<header className={styles.head}>
				<Heading className={styles.title} level={2} size={4}>
					{t("create")}
				</Heading>
				<SegmentedControl.Root
					aria-label={t("create")}
					density="compact"
					onValueChange={([picked]) => picked !== undefined && setWay(picked as Way)}
					value={[way]}
				>
					{(Object.entries(WAYS) as [Way, "byWords"][]).map(([each, word]) => (
						<SegmentedControl.Item data-automations-way={each} key={each} value={each}>
							{t(word)}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
			</header>
			{way === "say" ? <Say /> : <NewForm {...props} />}
		</div>
	);
}

/** The short way to a new one: said in words, and an agent sets it up. */
function Say() {
	const { t } = useWords();
	const [text, setText] = usePageSlot(Said);
	const ask = useAction();
	const links = useLinks();
	const desk = useHeld(Desk, {}, []);
	return (
		<section className={styles.say} data-automations-say="">
			<label className={styles.fieldLabel} htmlFor="automations-say">
				{t("sayLabel")}
			</label>
			<TextArea id="automations-say" onValueChange={(value) => setText(String(value))} rows={3} value={text} />
			<div className={styles.examples}>
				{(["sayOne", "sayTwo", "sayThree"] as const).map((each) => (
					<button className={styles.example} key={each} onClick={() => setText(t(each))} type="button">
						{t(each)}
					</button>
				))}
			</div>
			<div className={styles.sayFoot}>
				<Button
					disabled={text.trim() === "" || desk.kind !== "ready"}
					hierarchy="primary"
					onClick={() =>
						void ask.run(async (ctx) => {
							if (desk.kind !== "ready") return;
							const { workspace } = await desk.held.plain.ask({ text: text.trim() }, ctx);
							links.open({ kind: "workspace", workspace }, IN_CODING);
						})
					}
					pending={ask.pending}
					data-automations-ask=""
				>
					{t("sayAct")}
				</Button>
				<span className={styles.quiet}>{t("sayHint")}</span>
			</div>
			<ErrorLine text={ask.error} />
		</section>
	);
}

const ICONS = { prompt: ChatBubbleIcon, code: CodeIcon, shell: TerminalIcon } as const;

export function Row({
	row,
	selected,
	onChoose,
}: {
	readonly row: BoardRow;
	readonly selected: boolean;
	readonly onChoose: () => void;
}) {
	const { t, trigger, away, ago, lasted } = useWords();
	const now = useNow(row.running === null ? 30_000 : 1_000);
	const [drafts] = usePageSlot(Drafts);
	const { name, running, last, next, archived, paused, waiting, waits } = row;
	const Icon = ICONS[row.does];
	const red = isRed(row);
	const stands =
		drafts[row.thing] !== undefined
			? t("unsaved")
			: archived
				? t("archived")
				: running !== null
					? t("runningFor", lasted(now - running))
					: [
							...(red && last !== null ? [t("failedAgo", 1, ago(last.at, now), 0)] : []),
							waits === null ? trigger(row) : t("waitsFor", waits),
							...(red
								? []
								: waiting > 0
									? [t("callsWait", waiting)]
									: next !== null
										? [next <= now ? t("dueNow") : away(next, now)]
										: last !== null && !paused
											? [ago(last.at, now)]
											: []),
						].join(" · ");
	return (
		<li>
			<button
				aria-current={selected || undefined}
				className={styles.row}
				data-automation-row={row.thing}
				data-name={name}
				onClick={onChoose}
				type="button"
			>
				<span aria-hidden className={styles.icon}>
					<Icon />
				</span>
				<span className={styles.name}>{name}</span>
				<span className={styles.sub}>{stands}</span>
				{running !== null || red ? (
					<span className={styles.mark}>
						<SessionMark status={running === null ? "failed" : "working"} />
					</span>
				) : null}
			</button>
		</li>
	);
}

const WHOLE = ["automation"] as const;
const NOTHING = [] as const;
type ChosenProps = { readonly row: BoardRow; readonly onGone: () => void };

export function Chosen(props: ChosenProps) {
	return props.row.archived ? <Away {...props} /> : <Here {...props} />;
}

function Here({ row, onGone }: ChosenProps) {
	const { thing, workspace, name } = row;
	const hold = useThing(AutomationKind, workspace, thing, WHOLE);
	const place = useWorkspace(workspace, NOTHING);
	const [editing, setEditing] = useState(false);
	if (hold.kind === "loading") return null;
	if (hold.kind !== "ready") return <p className={styles.quiet}>{hold.kind === "failed" ? hold.error : hold.why}</p>;
	const { automation } = hold.held.data;
	const can = place.kind === "ready" ? place.held.can : undefined;
	const move = can?.move;
	const rename = can?.rename;
	if (automation === null) return null;
	return (
		<Detail
			automation={automation}
			edit={hold.held.can.edit}
			editing={editing}
			name={name}
			onEditing={setEditing}
			remove={
				move === undefined
					? undefined
					: async (ctx) => {
							await move.removeThing({ thing }, ctx);
							onGone();
						}
			}
			rename={rename === undefined ? undefined : (to, ctx) => rename.renameThing({ thing, name: to }, ctx)}
			thing={thing}
			workspace={workspace}
		/>
	);
}

/** One whose session is archived: nobody may read it there, so what the list knows is all there is. */
function Away({ row }: ChosenProps) {
	const { t, trigger } = useWords();
	const restore = useAction();
	const pi = useWorkspace(PI_WORKSPACE, NOTHING);
	const can = pi.kind === "ready" ? pi.held.can.move : undefined;
	return (
		<article className={styles.detail} data-automation-detail="">
			<header className={styles.head}>
				<Heading className={styles.title} level={2} size={4}>
					{row.name}
				</Heading>
			</header>
			<p className={styles.quiet}>{trigger(row)}</p>
			<Notice.Root live={false} semantic="warning">
				<Notice.Icon />
				<Notice.Title>{t("archivedText")}</Notice.Title>
				{can === undefined ? null : (
					<Notice.Actions>
						<Notice.Action
							disabled={restore.pending}
							onClick={() =>
								void restore.run((ctx) =>
									can.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx),
								)
							}
							data-automation-restore=""
						>
							{t("restore")}
						</Notice.Action>
					</Notice.Actions>
				)}
			</Notice.Root>
			<ErrorLine text={restore.error} />
			{row.does === "prompt" ? (
				<p className={styles.prompt}>{row.text}</p>
			) : (
				<Code code={row.text} language={row.does} />
			)}
		</article>
	);
}
