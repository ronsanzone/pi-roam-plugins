// The Automations page: every automation of this Pi, by whether it runs, and the one chosen beside the list.
import { Button } from "@earendil-works/elanor-react";
import { idOf } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ArrowBackIcon,
	ChatBubbleIcon,
	CodeIcon,
	type RouteShape,
	SearchField,
	TerminalIcon,
	type ThingViewProps,
	useThing,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type RailRow, StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import styles from "./automations.module.css";
import { BoardKind, type BoardRow } from "./board.ts";
import { RoutineKind } from "./contract.ts";
import { Detail, isDone, isFailing } from "./detail.tsx";
import { useWords } from "./words.ts";

export const BOARD_READ = ["rows"] as const;
/** What is open beside the list: an automation by id, or a new one's start. */
export const boardRoute: RouteShape<string | undefined> = {
	parse: ([chosen, ...inner]) => ({ value: chosen, inner }),
	format: (chosen) => (chosen === undefined ? [] : [chosen]),
};
const NEW = "new";

const bodyOf = ({ automation: { action } }: BoardRow) =>
	action.kind === "prompt" ? action.prompt : action.kind === "code" ? action.code : action.command;
const GROUPS = [
	["active", ({ automation }: BoardRow) => !automation.paused && !isDone(automation)],
	["paused", ({ automation }: BoardRow) => automation.paused],
	["completed", ({ automation }: BoardRow) => isDone(automation)],
] as const;
/** The soonest first; without a next run, the one that ran last. */
const inOrder = (a: BoardRow, b: BoardRow) =>
	(a.automation.next ?? Number.MAX_SAFE_INTEGER) - (b.automation.next ?? Number.MAX_SAFE_INTEGER) ||
	(b.automation.history[0]?.at ?? 0) - (a.automation.history[0]?.at ?? 0);

export function AutomationsPage({
	held,
	route,
	workspace,
}: ThingViewProps<typeof BoardKind, typeof BOARD_READ, string | undefined>) {
	const { t, trigger } = useWords();
	const [query, setQuery] = useState("");
	const { rows } = held.data;
	const wanted = query.trim().toLowerCase();
	const found = rows
		.filter((row) => [row.name, bodyOf(row), trigger(row.automation)].join("\n").toLowerCase().includes(wanted))
		.sort(inOrder);
	const chosen = route.value;
	const open = rows.find(({ thing }) => thing === chosen);
	// On a phone the list is a screen of its own, so nothing is chosen for the reader there.
	const beside = open ?? (chosen === undefined ? GROUPS.flatMap(([, is]) => found.filter(is))[0] : undefined);
	const starting = chosen === NEW || rows.length === 0;
	return (
		<div className={styles.page} data-automations="" data-open={open !== undefined || starting || undefined}>
			<nav aria-label={t("page")} className={styles.side}>
				<div className={styles.sideHead}>
					<h1 className={styles.title}>{t("page")}</h1>
					<Button
						aria-label={t("create")}
						density="compact"
						hierarchy="tertiary"
						iconStart={<AddIcon />}
						onClick={() => route.go(NEW)}
						data-automations-new=""
					/>
				</div>
				{rows.length === 0 ? null : (
					<SearchField autoFocus={false} onChange={setQuery} placeholder={t("search")} value={query} />
				)}
				<div className={styles.list}>
					{GROUPS.map(([group, is]) => {
						const shown = found.filter(is);
						return shown.length === 0 ? null : (
							<section className={styles.group} data-automations-group={group} key={group}>
								<h2 className={styles.label}>
									{t(group)} <span className={styles.count}>{shown.length}</span>
								</h2>
								{shown.map((row) => (
									<Row
										key={row.thing}
										onChoose={() => (open === undefined ? route.go : route.replace)(row.thing)}
										row={row}
										selected={!starting && row.thing === beside?.thing}
									/>
								))}
							</section>
						);
					})}
					{rows.length > 0 && found.length === 0 ? <p className={styles.quiet}>{t("nothingFound")}</p> : null}
				</div>
			</nav>
			<main className={styles.main}>
				<Button
					className={styles.back}
					density="compact"
					hierarchy="tertiary"
					iconStart={<ArrowBackIcon />}
					onClick={() => route.go(undefined)}
				>
					{t("back")}
				</Button>
				{starting ? (
					<div className={styles.start} data-automations-start="">
						<h2 className={styles.title}>{t(rows.length === 0 ? "emptyTitle" : "create")}</h2>
						<p className={styles.quiet}>{t("createHint")}</p>
						<StartComposer place={workspace} />
					</div>
				) : beside === undefined ? null : (
					<Chosen key={beside.thing} onGone={() => route.replace(undefined)} row={beside} />
				)}
			</main>
		</div>
	);
}

const ICONS = { prompt: ChatBubbleIcon, code: CodeIcon, shell: TerminalIcon } as const;

function Row({
	row,
	selected,
	onChoose,
}: {
	readonly row: BoardRow;
	readonly selected: boolean;
	readonly onChoose: () => void;
}) {
	const { t, trigger } = useWords();
	const { name, automation } = row;
	const Icon = ICONS[automation.action.kind];
	const mark = automation.running !== null ? "running" : isFailing(automation) ? "failed" : undefined;
	return (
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
			<span className={styles.sub}>{trigger(automation)}</span>
			{mark === undefined ? null : (
				<span className={styles.mark} title={t(mark)}>
					<SessionMark status={mark === "running" ? "working" : "failed"} />
				</span>
			)}
		</button>
	);
}

const NOTHING = [] as const;

function Chosen({ row, onGone }: { readonly row: BoardRow; readonly onGone: () => void }) {
	const { thing, workspace, name, automation } = row;
	const hold = useThing(RoutineKind, workspace, thing, NOTHING);
	const place = useWorkspace(workspace, NOTHING);
	const move = place.kind === "ready" ? place.held.can.move : undefined;
	return (
		<Detail
			automation={automation}
			edit={hold.kind === "ready" ? hold.held.can.edit : undefined}
			name={name}
			remove={
				move === undefined
					? undefined
					: async (ctx) => {
							await move.removeThing({ thing }, ctx);
							onGone();
						}
			}
			workspace={workspace}
		/>
	);
}

/** The page's row in the sidebar has a mark while something fails. */
export function RowMark({ row }: { readonly row: RailRow }) {
	const { t } = useWords();
	const thing = row.kind === "thing" ? idOf(BoardKind, { thing: row.thing, kind: row.thingKind }) : undefined;
	const hold = useThing(BoardKind, row.workspace, thing, BOARD_READ);
	if (hold.kind !== "ready") return null;
	const failing = hold.held.data.rows.filter(({ automation }) => !isDone(automation) && isFailing(automation)).length;
	if (failing === 0) return null;
	const words = t("failing", failing);
	return <span aria-label={words} className={styles.dot} role="img" title={words} />;
}
