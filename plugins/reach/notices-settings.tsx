// The Pi's notifications in Settings: the quiet hours and what agents sent.
import {
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import type { NoticesKind, Quiet } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./reach.module.css";

export const NOTICES_READ = ["quiet", "log"] as const;

export function NoticesSettings({ held, readOnly }: ThingSettingsProps<typeof NoticesKind, typeof NOTICES_READ>) {
	const { quiet, log } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t, locale } = useMessages(messages);
	const set = (change: Partial<Quiet>) => {
		if (edit !== undefined) void action.run((ctx) => edit.setQuiet({ ...quiet, ...change }, ctx));
	};
	const when = (at: number) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(at);
	const time = (key: "from" | "to", label: string) => (
		<ValueRow
			control={
				<input
					aria-label={label}
					className={styles.time}
					data-reach-quiet={key}
					// A half-typed time is "": it changes nothing.
					onChange={(event) => event.currentTarget.value !== "" && set({ [key]: event.currentTarget.value })}
					type="time"
					value={quiet[key]}
				/>
			}
			label={label}
		/>
	);
	const words = {
		waiting: (due: number) => t("stateWaiting", when(due)),
		sent: () => t("stateSent"),
		failed: () => t("stateFailed"),
		nowhere: () => t("stateNowhere"),
	};
	return (
		<>
			<RowList>
				<SwitchRow
					checked={quiet.on}
					data={{ "data-reach-quiet-on": "" }}
					description={t("quietHint")}
					label={t("quiet")}
					{...(edit === undefined ? {} : { onChange: (on) => set({ on }) })}
				/>
				{quiet.on && edit !== undefined ? time("from", t("quietFrom")) : null}
				{quiet.on && edit !== undefined ? time("to", t("quietTo")) : null}
			</RowList>
			<ErrorLine text={action.error} />
			<RowHeading>{t("log")}</RowHeading>
			{log.length === 0 ? (
				<RowNote>{t("logEmpty")}</RowNote>
			) : (
				<RowList>
					{log.map(({ id, title, text, state, at, due }) => (
						<ValueRow
							data={{ "data-reach-notice": state }}
							description={`${text} · ${when(at)}`}
							key={id}
							label={title}
							value={words[state](due)}
						/>
					))}
				</RowList>
			)}
		</>
	);
}
