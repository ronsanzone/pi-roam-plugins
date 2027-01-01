// The form for a new automation and for one that is there: its name, when it runs, what it does and who answers. What
// is written stays until it is saved or cancelled, also while something else is looked at.
import { Button, Dropdown, Field, Heading, Input, SegmentedControl, TextArea } from "@earendil-works/elanor-react";
import { type Context, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, plugin, useAction, useHeld, usePageSlot, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { type ReactNode, useEffect, useState } from "react";
import styles from "./automations.module.css";
import { Desk } from "./board.ts";
import { Fold } from "./content.tsx";
import type { Automation } from "./contract.ts";
import type { Editing } from "./detail.tsx";
import { blank, changeFrom, type Draft, draftOf, lacks, madeFrom, triggerFrom, type Unit } from "./draft.ts";
import { wakePlugin } from "./plugin.ts";
import { useWords } from "./words.ts";

/** What is written of each automation and not saved yet, by its thing; a new one under `NEW`. */
export const Drafts = plugin(wakePlugin.name).pageSlot<Readonly<Record<string, { first: Draft; now: Draft }>>>(
	"drafts",
	{
		initial: {},
	},
);
export const NEW = "new";

function useDraft(key: string, begin: () => Draft) {
	const [drafts, setDrafts] = usePageSlot(Drafts);
	const [first] = useState(begin);
	const kept = drafts[key] ?? { first, now: first };
	return {
		...kept,
		changed: JSON.stringify(kept.first) !== JSON.stringify(kept.now),
		set: (over: Partial<Draft>) =>
			setDrafts((all) => {
				const { first: from, now } = all[key] ?? { first, now: first };
				return { ...all, [key]: { first: from, now: { ...now, ...over } } };
			}),
		drop: () => setDrafts(({ [key]: _gone, ...others }) => others),
	};
}
type Set = (over: Partial<Draft>) => void;

export function EditForm({
	thing,
	workspace,
	name,
	automation,
	edit,
	rename,
	onClose,
}: {
	readonly thing: string;
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly automation: Automation;
	readonly edit: Editing;
	readonly rename?: ((name: string, ctx: Context) => Promise<unknown>) | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useWords();
	const { first, now, changed, set, drop } = useDraft(thing, () => draftOf(name, automation, Date.now()));
	const close = () => {
		drop();
		onClose();
	};
	return (
		<Form
			act={t("save")}
			draft={now}
			model={<Model agents="own" draft={now} set={set} workspace={workspace} />}
			onCancel={close}
			onSave={async (ctx) => {
				// First what may be refused, so that a refused change leaves the name too.
				await edit.change(changeFrom(now, first), ctx);
				if (rename !== undefined && now.name.trim() !== first.name) {
					await rename(now.name.trim(), ctx);
					// The page reads the names again with a change.
					await edit.change({}, ctx);
				}
				close();
			}}
			ready={changed}
			sameTimes={changeFrom(now, first).trigger === undefined}
			set={set}
			title={t("editTitle", name)}
			unnamed={rename === undefined}
		/>
	);
}

const HOME = ["info", "children"] as const;
/** How many sessions a new one may choose among. */
const SESSIONS = 30;

export function NewForm({
	onMade,
	onCancel,
}: {
	readonly onMade: (thing: string) => void;
	readonly onCancel: (() => void) | undefined;
}) {
	const { t } = useWords();
	const { now, set, drop } = useDraft(NEW, () => blank(Date.now()));
	const desk = useHeld(Desk, {}, []);
	const place = useWorkspace(PI_WORKSPACE, HOME);
	const sessions = (place.kind === "ready" ? place.held.data.children.rows : []).filter(
		(row) => row.kind === SessionWorkspace.name,
	);
	const where = now.session as WorkspaceId | null;
	const pi = place.kind === "ready" ? place.held.data.info.workspace : undefined;
	return (
		<Form
			act={t("make")}
			draft={now}
			model={<Model agents={where === null ? "new" : "own"} draft={now} set={set} workspace={where ?? pi} />}
			onCancel={
				onCancel === undefined
					? undefined
					: () => {
							drop();
							onCancel();
						}
			}
			onSave={async (ctx) => {
				if (desk.kind !== "ready") return;
				const { thing } = await desk.held.plain.make(
					{ name: now.name.trim(), given: madeFrom(now), in: where },
					ctx,
				);
				drop();
				onMade(thing);
			}}
			ready
			session={
				<Choice
					label={t("inSession")}
					onChoose={(session) => set({ session: session === "" ? null : session })}
					options={[
						["", t("sharedSession")],
						...sessions.slice(0, SESSIONS).map((row) => [row.workspace as string, row.name] as const),
					]}
					value={now.session ?? ""}
				>
					{now.session === null ? t("sharedHint") : undefined}
				</Choice>
			}
			set={set}
		/>
	);
}

/** A field that takes the focus by itself raises the keyboard there. */
const TOUCH = () => matchMedia("(pointer: coarse)").matches;
const WHENS = { once: "editOnce", every: "editEvery", days: "editDays", cron: "editCron", event: "editEvent" } as const;
const CALLED = { prompt: "promptCalled", shell: "commandCalled", code: "scriptCalled" } as const;
const DOES = { prompt: "doesPrompt", shell: "doesShell", code: "doesCode" } as const;
const TOS = { session: "toSession", fresh: "toFresh" } as const;
const BODIES = { prompt: "prompt", shell: "command", code: "script" } as const;
const HINTS = { prompt: "promptHint", shell: "commandHint", code: "scriptHint" } as const;

function Form({
	title,
	act,
	draft,
	set,
	ready,
	model,
	session,
	unnamed = false,
	sameTimes = false,
	onSave,
	onCancel,
}: {
	/** None where the page has one above it. */
	readonly title?: string;
	readonly act: string;
	readonly draft: Draft;
	readonly set: Set;
	/** Whether there is anything to save. */
	readonly ready: boolean;
	readonly model: ReactNode;
	/** Where a new one goes, and what it may be: only a new one has them. */
	readonly session?: ReactNode;
	readonly unnamed?: boolean;
	/** Its times are as they were: then they may lie in the past. */
	readonly sameTimes?: boolean;
	readonly onSave: (ctx: Context) => Promise<void>;
	readonly onCancel: (() => void) | undefined;
}) {
	const { t } = useWords();
	const save = useAction();
	const ahead = usePreview(draft, sameTimes);
	const [tried, setTried] = useState(false);
	const missing = lacks(draft);
	const own = draft.does === "prompt" && draft.to === "session";
	return (
		<form
			className={styles.form}
			data-automation-form=""
			onSubmit={(event) => {
				event.preventDefault();
				setTried(true);
				if (missing === undefined && ahead.problem === "") void save.run(onSave);
			}}
		>
			{title === undefined ? null : (
				<header className={styles.head}>
					<Heading className={styles.title} level={2} size={4}>
						{title}
					</Heading>
				</header>
			)}
			{unnamed ? null : (
				<Field.Root invalid={tried && missing === "name"}>
					<Field.Label>{t("name")}</Field.Label>
					<Input
						maxLength={120}
						autoFocus={!TOUCH()}
						name="name"
						onValueChange={(name) => set({ name })}
						placeholder={t("nameHint")}
						value={draft.name}
					/>
					{tried && missing === "name" ? <Field.Error match>{t("nameNeeded")}</Field.Error> : null}
				</Field.Root>
			)}
			<div className={styles.group}>
				<Pick label={t("when")} onPick={(when) => set({ when })} value={draft.when} words={WHENS} />
				<WhenFields draft={draft} set={set} />
				<p
					className={styles.ahead}
					data-tone={ahead.problem === "" ? undefined : "failed"}
					data-automation-ahead=""
					role={ahead.problem === "" ? undefined : "alert"}
				>
					{ahead.text}
				</p>
			</div>
			{session === undefined ? null : (
				<Pick label={t("does")} onPick={(does) => set({ does })} value={draft.does} words={DOES} />
			)}
			<Field.Root invalid={tried && missing === "body"}>
				<Field.Label>{t(BODIES[draft.does])}</Field.Label>
				<TextArea
					monospace={draft.does !== "prompt"}
					name="body"
					onValueChange={(value) => set({ body: String(value) })}
					rows={Math.min(20, Math.max(draft.does === "shell" ? 2 : 5, draft.body.split("\n").length + 1))}
					value={draft.body}
				/>
				{tried && missing === "body" ? (
					<Field.Error match>{t("bodyNeeded")}</Field.Error>
				) : (
					<Field.Description>
						{[t(HINTS[draft.does]), ...(draft.when === "event" ? [t(CALLED[draft.does])] : [])].join(" ")}
					</Field.Description>
				)}
			</Field.Root>
			{draft.does === "prompt" ? (
				<div className={styles.group}>
					<Pick label={t("who")} onPick={(to) => set({ to })} value={draft.to} words={TOS} />
					<p className={styles.ahead}>{t(draft.to === "session" ? "toSessionHint" : "toFreshHint")}</p>
					{draft.to === "fresh" ? model : null}
				</div>
			) : null}
			{session}
			<Fold data="data-automation-form-more" label={t("moreFields")} open={draft.ends !== "" || draft.limit !== ""}>
				<div className={styles.extra}>
					<Native
						label={t("ends")}
						note={t("endsHint")}
						onChange={(ends) => set({ ends })}
						type="datetime-local"
						value={draft.ends}
					/>
					{own ? null : (
						<div className={styles.fields}>
							<Native
								label={t("limit")}
								min={1}
								onChange={(limit) => set({ limit })}
								placeholder={draft.limitUnit === "minutes" ? "60" : ""}
								type="number"
								value={draft.limit}
							/>
							<Units
								label={t("limit")}
								onPick={(limitUnit) => set({ limitUnit })}
								units={["seconds", "minutes", "hours"]}
								value={draft.limitUnit}
							/>
						</div>
					)}
				</div>
			</Fold>
			<footer className={styles.formFoot}>
				<ErrorLine text={save.error} />
				<div className={styles.acts}>
					<Button disabled={!ready} hierarchy="primary" pending={save.pending} type="submit">
						{act}
					</Button>
					{onCancel === undefined ? null : (
						<Button hierarchy="tertiary" onClick={onCancel} data-automation-cancel="">
							{t("cancel")}
						</Button>
					)}
				</div>
			</footer>
		</form>
	);
}

/** When the trigger as written is due next, or what is wrong with it, as the server that will run it reads it. */
function usePreview(draft: Draft, same: boolean): { readonly text: string; readonly problem: string } {
	const { t, moment } = useWords();
	const desk = useHeld(Desk, {}, []);
	const plain = desk.kind === "ready" ? desk.held.plain : undefined;
	const { overlap } = useAction();
	const [seen, setSeen] = useState<{ next: readonly number[]; zone: string; problem: string }>();
	const trigger = JSON.stringify(triggerFrom(draft));
	const does = draft.does;
	useEffect(() => {
		if (plain === undefined) return;
		let gone = false;
		const timer = setTimeout(async () => {
			const answer = await overlap((ctx) => plain.preview({ trigger: JSON.parse(trigger), does }, ctx));
			if (!gone && answer.kind === "done") setSeen(answer.value);
		}, 150);
		return () => {
			gone = true;
			clearTimeout(timer);
		};
	}, [plain, trigger, does, overlap]);
	if (draft.when === "event") return { text: t("eventHint"), problem: "" };
	if (draft.when === "days" && draft.days.length === 0) return { text: t("daysNeeded"), problem: "days" };
	if (seen === undefined) return { text: "\u00a0", problem: "" };
	if (seen.problem !== "" && draft.when === "once")
		return same ? { text: t("timeRan"), problem: "" } : { text: t("timePassed"), problem: "past" };
	if (seen.problem !== "")
		return { text: `${seen.problem[0]!.toUpperCase()}${seen.problem.slice(1)}.`, problem: seen.problem };
	const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const zone = seen.zone === here || draft.when === "every" ? "" : ` (${seen.zone.replaceAll("_", " ")})`;
	const times = seen.next.slice(0, 2).map((at) => moment(at, seen.zone));
	return {
		text: `${times.length > 1 ? t("nextTwo", times[0]!, times[1]!) : t("nextOne", times[0] ?? "")}${zone}`,
		problem: "",
	};
}

/** One of a few, all in sight. */
function Pick<const V extends string>({
	label,
	words,
	value,
	onPick,
}: {
	readonly label: string;
	readonly words: Readonly<Record<V, Parameters<ReturnType<typeof useWords>["t"]>[0]>>;
	readonly value: V;
	readonly onPick: (value: V) => void;
}) {
	const { t } = useWords();
	return (
		<div className={styles.field}>
			<span className={styles.fieldLabel}>{label}</span>
			<SegmentedControl.Root
				aria-label={label}
				density="compact"
				onValueChange={([picked]) => picked !== undefined && onPick(picked as V)}
				value={[value]}
			>
				{(Object.entries(words) as [V, "editOnce"][]).map(([each, word]) => (
					<SegmentedControl.Item key={each} value={each}>
						{t(word)}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
		</div>
	);
}

const UNIT_WORDS = { seconds: "unitSeconds", minutes: "unitMinutes", hours: "unitHours", days: "unitDays" } as const;
function Units({
	label,
	units,
	value,
	onPick,
}: {
	readonly label: string;
	readonly units: readonly Unit[];
	readonly value: Unit;
	readonly onPick: (unit: Unit) => void;
}) {
	const { t } = useWords();
	return (
		<Choice
			hidden
			label={`${label}: ${t("unit")}`}
			onChoose={(unit) => onPick(unit as Unit)}
			options={units.map((unit) => [unit, t(UNIT_WORDS[unit])])}
			value={value}
		/>
	);
}

function Choice({
	label,
	options,
	value,
	onChoose,
	hidden = false,
	children,
}: {
	readonly label: string;
	readonly options: readonly (readonly [string, string])[];
	readonly value: string;
	readonly onChoose: (value: string) => void;
	/** The label is only read out. */
	readonly hidden?: boolean;
	/** A word on the choice, under it. */
	readonly children?: ReactNode;
}) {
	return (
		<div className={styles.field}>
			{hidden ? null : <span className={styles.fieldLabel}>{label}</span>}
			<Dropdown.Root
				items={options.map(([each, text]) => ({ value: each, label: text }))}
				onValueChange={(next) => next !== null && onChoose(next)}
				value={value}
			>
				<Dropdown.Trigger aria-label={label}>
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner>
						<Dropdown.Popup>
							<Dropdown.List>
								{options.map(([each, text]) => (
									<Dropdown.Item key={each} value={each}>
										<Dropdown.ItemText>{text}</Dropdown.ItemText>
										<Dropdown.ItemIndicator />
									</Dropdown.Item>
								))}
							</Dropdown.List>
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
			{children === undefined ? null : <p className={styles.ahead}>{children}</p>}
		</div>
	);
}

/** A field the browser has a control for: Elanor's input, drawn as that. */
function Native({
	label,
	note,
	type,
	value,
	onChange,
	min,
	placeholder,
}: {
	readonly label: string;
	readonly note?: string;
	readonly type: "number" | "time" | "datetime-local";
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly min?: number;
	readonly placeholder?: string;
}) {
	return (
		<Field.Root className={styles.native} data-type={type}>
			<Field.Label>{label}</Field.Label>
			<Input
				onValueChange={(next) => onChange(String(next))}
				placeholder={placeholder}
				render={<input min={min} type={type} />}
				value={value}
			/>
			{note === undefined ? null : <Field.Description>{note}</Field.Description>}
		</Field.Root>
	);
}

function WhenFields({ draft, set }: { readonly draft: Draft; readonly set: Set }) {
	const { t } = useWords();
	switch (draft.when) {
		case "event":
			return null;
		case "once":
			return (
				<Native
					label={t("editAt")}
					onChange={(at) => set({ at: at.slice(0, 16) })}
					type="datetime-local"
					value={draft.at}
				/>
			);
		case "every":
			return (
				<div className={styles.fields}>
					<Native
						label={t("editNumber")}
						min={1}
						onChange={(count) => set({ count })}
						type="number"
						value={draft.count}
					/>
					<Units
						label={t("editNumber")}
						onPick={(unit) => set({ unit })}
						units={["seconds", "minutes", "hours", "days"]}
						value={draft.unit}
					/>
				</div>
			);
		case "days":
			return (
				<div className={styles.fields}>
					<Days days={draft.days} onChange={(days) => set({ days })} />
					<Native label={t("editTime")} onChange={(time) => set({ time })} type="time" value={draft.time} />
				</div>
			);
		case "cron":
			return (
				<Field.Root className={styles.cron}>
					<Field.Label>{t("editCronLabel")}</Field.Label>
					<Input name="cron" onValueChange={(cron) => set({ cron })} value={draft.cron} />
				</Field.Root>
			);
	}
}

/** The days of the week, any number of them. */
function Days({ days, onChange }: { readonly days: readonly number[]; readonly onChange: (days: number[]) => void }) {
	const { t } = useWords();
	const [names] = useState(() => {
		const name = (weekday: "short" | "long") => new Intl.DateTimeFormat(undefined, { weekday, timeZone: "UTC" });
		// 7 January 2024 was a Sunday.
		return [1, 2, 3, 4, 5, 6, 0].map((day) => {
			const at = Date.UTC(2024, 0, 7 + day);
			return [day, name("short").format(at), name("long").format(at)] as const;
		});
	});
	return (
		<fieldset className={styles.days}>
			<legend className={styles.fieldLabel}>{t("editDays")}</legend>
			{names.map(([day, short, long]) => (
				<Button
					aria-label={long}
					aria-pressed={days.includes(day)}
					className={styles.day}
					hierarchy="tertiary"
					key={day}
					onClick={() =>
						onChange(
							(days.includes(day) ? days.filter((each) => each !== day) : [...days, day]).sort((a, b) => a - b),
						)
					}
				>
					{short}
				</Button>
			))}
		</fieldset>
	);
}

/** The model a new agent answers on; none: as the session's own. */
function Model({
	workspace,
	agents,
	draft,
	set,
}: {
	readonly workspace: WorkspaceId | undefined;
	readonly agents: "own" | "new";
	readonly draft: Draft;
	readonly set: Set;
}) {
	const { t } = useWords();
	const models = useSessionModels(workspace, agents);
	return (
		<div className={styles.field}>
			<span className={styles.fieldLabel}>{t("model")}</span>
			<ModelPicker
				models={models.kind === "ready" ? models.rows : undefined}
				onChange={(model) => set({ model })}
				onNone={() => set({ model: null })}
				value={draft.model}
			/>
			{draft.model === null ? <p className={styles.ahead}>{t("modelHint")}</p> : null}
			<ErrorLine
				text={models.kind === "failed" ? models.error : models.kind === "unavailable" ? models.why : undefined}
			/>
		</div>
	);
}
