// Changing an automation by hand: when it runs, what it does and when it ends.
import { Button, Field, Input, SegmentedControl, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./automations.module.css";
import type { ActionInput, Automation, Change, TriggerInput } from "./contract.ts";
import { parseCron } from "./cron.ts";
import type { Editing } from "./detail.tsx";
import { useWords } from "./words.ts";

type Kind = "once" | "every" | "days" | "cron";
const KINDS = { once: "editOnce", every: "editEvery", days: "editDays", cron: "editCron" } as const;
const UNITS = { seconds: 1, minutes: 60, hours: 3600 } as const;
type Unit = keyof typeof UNITS;
const UNIT_WORDS = { seconds: "unitSeconds", minutes: "unitMinutes", hours: "unitHours" } as const;
const two = (n: number) => String(n).padStart(2, "0");

/** What the form holds: each kind's own fields, so changing one's mind loses nothing. */
type Draft = {
	kind: Kind;
	at: string;
	count: string;
	unit: Unit;
	days: readonly number[];
	time: string;
	cron: string;
	zone: string | undefined;
};

function draftOf({ trigger }: Automation): Draft {
	const soon = new Date(Date.now() + 3_600_000);
	const day = `${soon.getFullYear()}-${two(soon.getMonth() + 1)}-${two(soon.getDate())}`;
	const draft: Draft = {
		...{ kind: trigger.kind, at: `${day}T${two(soon.getHours())}:00`, count: "1", unit: "hours" },
		...{ days: [1, 2, 3, 4, 5], time: "08:00", cron: "0 8 * * 1-5" },
		zone: trigger.kind === "every" ? undefined : trigger.zone,
	};
	if (trigger.kind === "once") return { ...draft, at: trigger.at };
	if (trigger.kind === "every") {
		const unit = (["hours", "minutes", "seconds"] as const).find((each) => trigger.seconds % UNITS[each] === 0)!;
		return { ...draft, unit, count: String(trigger.seconds / UNITS[unit]) };
	}
	const cron = parseCron(trigger.cron);
	if (typeof cron === "string") return { ...draft, cron: trigger.cron };
	const { minutes, hours, days, months, weekdays } = cron;
	const simple = minutes.length === 1 && hours.length === 1 && days.length === 31 && months.length === 12;
	return simple
		? { ...draft, kind: "days", cron: trigger.cron, days: weekdays, time: `${two(hours[0]!)}:${two(minutes[0]!)}` }
		: { ...draft, cron: trigger.cron };
}

function triggerFrom({ kind, at, count, unit, days, time, cron, zone }: Draft): TriggerInput {
	const place = zone === undefined ? {} : { zone };
	switch (kind) {
		case "once":
			return { kind, at, ...place };
		case "every":
			return { kind, seconds: Math.round(Number(count) * UNITS[unit]) };
		case "days": {
			const [hour, minute] = time.split(":").map(Number);
			return { kind: "cron", cron: `${minute} ${hour} * * ${days.length === 7 ? "*" : days.join(",")}`, ...place };
		}
		case "cron":
			return { kind, cron, ...place };
	}
}

const bodyOf = (action: ActionInput) =>
	action.kind === "prompt" ? action.prompt : action.kind === "code" ? action.code : action.command;
const withBody = (action: ActionInput, body: string): ActionInput =>
	action.kind === "prompt"
		? { ...action, prompt: body }
		: action.kind === "code"
			? { ...action, code: body }
			: { ...action, command: body };

export function EditForm({
	automation,
	edit,
	onClose,
}: {
	readonly automation: Automation;
	readonly edit: Editing;
	readonly onClose: () => void;
}) {
	const { t } = useWords();
	const save = useAction();
	const [first] = useState(() => draftOf(automation));
	const [draft, setDraft] = useState(first);
	const [body, setBody] = useState(bodyOf(automation.action));
	const set = (over: Partial<Draft>) => setDraft((now) => ({ ...now, ...over }));
	const { action } = automation;
	const label = action.kind === "prompt" ? "prompt" : action.kind === "code" ? "script" : "command";
	const change: Change = {
		...(JSON.stringify(draft) === JSON.stringify(first) ? {} : { trigger: triggerFrom(draft) }),
		...(body === bodyOf(action) ? {} : { action: withBody(action, body) }),
	};
	const ready =
		Object.keys(change).length > 0 && body.trim() !== "" && (draft.kind !== "days" || draft.days.length > 0);
	return (
		<form
			className={styles.form}
			data-automation-form=""
			onSubmit={(event) => {
				event.preventDefault();
				void save.run(async (ctx) => {
					await edit.change(change, ctx);
					onClose();
				});
			}}
		>
			<Field.Root>
				<Field.Label>{t("when")}</Field.Label>
				<SegmentedControl.Root
					aria-label={t("when")}
					density="compact"
					onValueChange={([kind]) => kind !== undefined && set({ kind: kind as Kind })}
					value={[draft.kind]}
				>
					{Object.entries(KINDS).map(([kind, word]) => (
						<SegmentedControl.Item key={kind} value={kind}>
							{t(word)}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
			</Field.Root>
			<TriggerFields draft={draft} set={set} />
			<Field.Root>
				<Field.Label>{t(label)}</Field.Label>
				<TextArea
					monospace={action.kind !== "prompt"}
					onValueChange={(value) => setBody(String(value))}
					rows={action.kind === "code" ? 14 : 6}
					value={body}
				/>
			</Field.Root>
			<ErrorLine text={save.error} />
			<div className={styles.acts}>
				<Button density="compact" disabled={!ready} hierarchy="primary" pending={save.pending} type="submit">
					{t("save")}
				</Button>
				<Button density="compact" hierarchy="tertiary" onClick={onClose}>
					{t("cancel")}
				</Button>
			</div>
		</form>
	);
}

function TriggerFields({ draft, set }: { readonly draft: Draft; readonly set: (over: Partial<Draft>) => void }) {
	const { t } = useWords();
	const [names] = useState(() => {
		const name = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
		return [1, 2, 3, 4, 5, 6, 0].map((day) => [day, name.format(Date.UTC(2024, 0, 7 + day))] as const);
	});
	switch (draft.kind) {
		case "once":
			return (
				<label className={styles.field}>
					{t("editAt")}
					<input
						className={styles.native}
						onChange={({ target }) => set({ at: target.value.slice(0, 16) })}
						required
						type="datetime-local"
						value={draft.at}
					/>
				</label>
			);
		case "every":
			return (
				<div className={styles.fields}>
					<label className={styles.field}>
						{t("editNumber")}
						<input
							className={styles.native}
							min={1}
							onChange={({ target }) => set({ count: target.value })}
							required
							type="number"
							value={draft.count}
						/>
					</label>
					<SegmentedControl.Root
						aria-label={t("editNumber")}
						density="compact"
						onValueChange={([unit]) => unit !== undefined && set({ unit: unit as Unit })}
						value={[draft.unit]}
					>
						{Object.entries(UNIT_WORDS).map(([unit, word]) => (
							<SegmentedControl.Item key={unit} value={unit}>
								{t(word)}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
				</div>
			);
		case "days":
			return (
				<div className={styles.fields}>
					<fieldset className={styles.days}>
						{names.map(([day, name]) => (
							<label className={styles.day} data-on={draft.days.includes(day) || undefined} key={day}>
								<input
									checked={draft.days.includes(day)}
									onChange={({ target }) =>
										set({
											days: [
												...draft.days.filter((each) => each !== day),
												...(target.checked ? [day] : []),
											].sort((a, b) => a - b),
										})
									}
									type="checkbox"
								/>
								{name}
							</label>
						))}
					</fieldset>
					<label className={styles.field}>
						{t("editAt")}
						<input
							className={styles.native}
							onChange={({ target }) => set({ time: target.value })}
							required
							type="time"
							value={draft.time}
						/>
					</label>
				</div>
			);
		case "cron":
			return (
				<Field.Root>
					<Field.Label>{t("editCronLabel")}</Field.Label>
					<Input onValueChange={(cron) => set({ cron })} value={draft.cron} />
				</Field.Root>
			);
	}
}
