// The person's reminders by list: tick one off, see what is due, add one at the bottom, where a thumb is.
import { Button, Checkbox, Collapsible, Dropdown, IconButton, Input } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ErrorLine,
	ExpandMoreIcon,
	type ThingViewProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import type { Board, List, Reminder, RemindersKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./reminders.module.css";
import { inOrder, isLate, momentOf, nearDay } from "./rules.ts";

export const REMINDERS_READ = ["board"] as const;
type Props = ThingViewProps<typeof RemindersKind, typeof REMINDERS_READ>;
/** How long a row ticked here stays where it is, so the next press hits what the eye saw, and a slip is undone. */
const STAY_MS = 4_000;

export function RemindersScreen({ held }: Props) {
	const { t } = useMessages(messages);
	const { board } = held.data;
	const { write, allow } = held.can;
	const asking = useAction(held);
	const ask = allow && (
		<Button
			data-reminders-ask=""
			onClick={() => void asking.run((ctx) => allow.ask({}, ctx))}
			pending={asking.pending}
		>
			{t(board.access === "refused" ? "again" : "ask")}
		</Button>
	);
	// Lists that were read stay when the helper starts anew.
	if (board.lists.length > 0 && board.access !== "refused" && board.access !== "unasked")
		return <Lists board={board} held={held} write={write} />;
	switch (board.access) {
		case "starting":
			return <Says title={t("starting")} />;
		case "asking":
			return <Says text={t("askingText")} title={t("asking")} />;
		case "refused":
			return (
				<Says text={t("refusedText")} title={t("refused")}>
					{ask}
				</Says>
			);
		case "unasked":
			return (
				<Says text={t("unaskedText")} title={t("unasked")}>
					{ask}
					<ErrorLine text={asking.error} />
				</Says>
			);
		case "broken":
			return <Says text={board.trouble} title={t("broken")} />;
		case "allowed":
			return <Says title={t("empty")} />;
	}
}

function Says({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
	return (
		<div className={styles.says} data-reminders-says="">
			<h2>{title}</h2>
			{text === undefined ? null : <p>{text}</p>}
			{children}
		</div>
	);
}

function useNow(): Date {
	const [now, setNow] = useState(() => new Date());
	useEffect(() => {
		const timer = setInterval(() => setNow(new Date()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

type Held = Props["held"];
type Write = Held["can"]["write"];

function Lists({ board, held, write }: { board: Board; held: Held; write: Write }) {
	const { t } = useMessages(messages);
	const now = useNow();
	const tick = useAction(held);
	/** What was pressed here, by reminder: how it stands now, before the Mac says so and a little after. */
	const [pressed, setPressed] = useState<Readonly<Record<string, boolean>>>({});
	useEffect(() => {
		if (Object.keys(pressed).length === 0) return;
		const timer = setTimeout(() => setPressed({}), STAY_MS);
		return () => clearTimeout(timer);
	}, [pressed]);

	const press = async (reminder: Reminder, done: boolean) => {
		if (write === undefined) return;
		setPressed((all) => ({ ...all, [reminder.id]: done }));
		const answer = await tick.run((ctx) => write.change({ id: reminder.id, done }, ctx));
		if (answer.kind === "done") return;
		setPressed(({ [reminder.id]: _, ...rest }) => rest);
	};
	const stays = (each: Reminder) => pressed[each.id] !== undefined;
	const open = board.reminders.filter((each) => !each.done || stays(each));
	const done = board.reminders.filter((each) => each.done && !stays(each));
	const row = (each: Reminder) => (
		<Row
			done={pressed[each.id] ?? each.done}
			key={each.id}
			now={now}
			onTick={write && ((to) => void press(each, to))}
			reminder={each}
		/>
	);
	return (
		<div className={styles.page} data-reminders="">
			<div className={styles.scroll}>
				{board.lists.map((list) => {
					const here = open.filter((each) => each.list === list.id).sort(inOrder);
					return (
						<section
							className={styles.list}
							data-reminders-list={list.name}
							key={list.id}
							style={{ "--list": list.color } as CSSProperties}
						>
							<h2 className={styles.head}>
								<span aria-hidden className={styles.dot} />
								{list.name}
								<span className={styles.count}>{here.length}</span>
							</h2>
							{here.length === 0 ? null : <ul className={styles.rows}>{here.map(row)}</ul>}
						</section>
					);
				})}
				{done.length === 0 ? null : (
					<Collapsible.Root className={styles.list}>
						<Collapsible.Trigger className={styles.head} data-reminders-done="">
							{t("doneToday")} <span className={styles.count}>{done.length}</span>
							<ExpandMoreIcon className={styles.chevron} />
						</Collapsible.Trigger>
						<Collapsible.Panel>
							<ul className={styles.rows}>{done.map(row)}</ul>
						</Collapsible.Panel>
					</Collapsible.Root>
				)}
			</div>
			<ErrorLine text={tick.error ?? (board.access === "broken" ? t("failed", board.trouble) : undefined)} />
			{write === undefined ? null : <NewOne board={board} held={held} write={write} />}
		</div>
	);
}

function Row({
	reminder,
	done,
	now,
	onTick,
}: {
	reminder: Reminder;
	done: boolean;
	now: Date;
	onTick: ((done: boolean) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const { title, notes, due, repeats } = reminder;
	return (
		<li className={styles.row} data-done={done || undefined} data-reminder={title}>
			{/* biome-ignore lint/a11y/noLabelWithoutControl: the checkbox is in it. */}
			<label className={styles.tick}>
				<Checkbox.Root
					aria-label={t("tickOff", title)}
					checked={done}
					disabled={onTick === undefined}
					onCheckedChange={(to) => onTick?.(to)}
				>
					<Checkbox.Indicator />
				</Checkbox.Root>
			</label>
			<div className={styles.what}>
				<span className={styles.title}>{title}</span>
				{notes === "" ? null : <span className={styles.notes}>{notes}</span>}
				{due === null ? null : (
					<span className={styles.due} data-late={(!done && isLate(due, now)) || undefined}>
						<Due due={due} now={now} />
						{repeats ? ` · ${t("repeats")}` : null}
					</span>
				)}
			</div>
		</li>
	);
}

function Due({ due, now }: { due: string; now: Date }) {
	const { t } = useMessages(messages);
	const at = momentOf(due);
	const near = nearDay(due, now);
	const day =
		near === undefined
			? at.toLocaleDateString(undefined, {
					weekday: "short",
					day: "numeric",
					month: "short",
					...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
				})
			: t(near === 0 ? "today" : near === 1 ? "tomorrow" : "yesterday");
	const time = due.includes("T") ? at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";
	return `${day} ${time}`.trim();
}

function NewOne({ board, held, write }: { board: Board; held: Held; write: NonNullable<Write> }) {
	const { t } = useMessages(messages);
	const adding = useAction(held);
	const [title, setTitle] = useState("");
	const [day, setDay] = useState("");
	const [time, setTime] = useState("");
	const [picked, setPicked] = useState<string>();
	const lists = board.lists.filter((each) => each.writable);
	const list = lists.find((each) => each.id === (picked ?? board.usual)) ?? lists[0];
	if (list === undefined) return null;
	const add = async () => {
		if (title.trim() === "" || adding.pending) return;
		const due = day === "" ? {} : { due: time === "" ? day : `${day}T${time}` };
		const answer = await adding.run((ctx) => write.add({ title: title.trim(), list: list.id, ...due }, ctx));
		if (answer.kind !== "done") return;
		setTitle("");
		setDay("");
		setTime("");
	};
	return (
		<form
			className={styles.add}
			data-reminders-add=""
			data-open={title !== "" || undefined}
			onSubmit={(event) => {
				event.preventDefault();
				void add();
			}}
		>
			<div className={styles.line}>
				<Input
					aria-label={t("newOne")}
					className={styles.title}
					enterKeyHint="done"
					onValueChange={(next) => setTitle(String(next))}
					placeholder={t("newOne")}
					value={title}
				/>
				<IconButton aria-label={t("add")} disabled={title.trim() === "" || adding.pending} type="submit">
					<AddIcon />
				</IconButton>
			</div>
			<div className={styles.more}>
				<ListPicker list={list} lists={lists} onPick={setPicked} />
				<Native label={t("day")} onChange={setDay} type="date" value={day} />
				{day === "" ? null : <Native label={t("time")} onChange={setTime} type="time" value={time} />}
			</div>
			<ErrorLine text={adding.error} />
		</form>
	);
}

/** A field the browser has a control for: Elanor's input, drawn as that. */
function Native({
	label,
	type,
	value,
	onChange,
}: {
	label: string;
	type: "date" | "time";
	value: string;
	onChange: (value: string) => void;
}) {
	return (
		<Input
			aria-label={label}
			className={styles.native}
			onValueChange={(next) => onChange(String(next))}
			render={<input type={type} />}
			value={value}
		/>
	);
}

function ListPicker({ list, lists, onPick }: { list: List; lists: readonly List[]; onPick: (id: string) => void }) {
	const { t } = useMessages(messages);
	return (
		<Dropdown.Root
			items={lists.map(({ id, name }) => ({ value: id, label: name }))}
			onValueChange={(next) => next !== null && onPick(next)}
			value={list.id}
		>
			<Dropdown.Trigger aria-label={t("list")} className={styles.picker}>
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{lists.map(({ id, name }) => (
								<Dropdown.Item key={id} value={id}>
									<Dropdown.ItemText>{name}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
