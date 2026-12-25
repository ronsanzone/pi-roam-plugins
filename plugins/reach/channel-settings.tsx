// A way to reach the owner in Settings: what it is and how it does, and the two it can be.
import {
	ActionRow,
	ErrorLine,
	InputRow,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { ChannelKind } from "./contract.ts";
import { messages } from "./messages.ts";

export const CHANNEL_READ = ["channel"] as const;

export function ChannelSettings({ held, readOnly }: ThingSettingsProps<typeof ChannelKind, typeof CHANNEL_READ>) {
	const { channel } = held.data;
	const { provider, problem, heard, sent } = channel;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t, locale } = useMessages(messages);
	const [from, setFrom] = useState(channel.from.join(", "));
	const [address, setAddress] = useState("");
	const when = (at: number) =>
		at === 0
			? t("neverYet")
			: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(at);
	const theirs = from.split(",").flatMap((each) => (each.trim() === "" ? [] : [each.trim()]));
	return (
		<>
			{provider === null ? null : (
				<RowList>
					<ValueRow data={{ "data-reach-way": provider }} label={t("way")} value={t(provider)} />
					<ValueRow
						data={{ "data-reach-status": problem === "" ? "on" : "problem" }}
						label={t("status")}
						value={problem === "" ? t("working") : problem}
					/>
					<ValueRow label={t("heard")} value={when(heard)} />
					<ValueRow label={t("wrote")} value={when(sent)} />
				</RowList>
			)}
			<ErrorLine text={action.error} />
			{edit === undefined || provider === "hark" ? null : (
				<>
					<RowHeading>{t("texts")}</RowHeading>
					<RowNote>{t("textsHint")}</RowNote>
					<RowList>
						<InputRow
							data={{ "data-reach-from": "" }}
							description={t("fromHint")}
							label={t("from")}
							onChange={setFrom}
							placeholder="+14155550123, me@example.com"
							value={from}
						/>
						<ActionRow
							data={{ "data-reach-save-texts": "" }}
							label={t("saveTexts")}
							onChoose={() =>
								theirs.length > 0 &&
								void action.run((ctx) => edit.setUp({ provider: "texts", from: theirs }, ctx))
							}
						/>
					</RowList>
				</>
			)}
			{edit === undefined || provider === "texts" ? null : (
				<>
					<RowHeading>{t("hark")}</RowHeading>
					<RowNote>{t("harkHint")}</RowNote>
					<RowList>
						<InputRow
							data={{ "data-reach-address": "" }}
							description={t("addressHint")}
							label={t("address")}
							onChange={setAddress}
							placeholder="https://sidetone.page/hooks/whk_…"
							secret
							value={address}
						/>
						<ActionRow
							data={{ "data-reach-save-hark": "" }}
							label={t("saveHark")}
							onChoose={() =>
								address.trim() !== "" &&
								void action.run(async (ctx) => {
									await edit.setUp({ provider: "hark", address: address.trim() }, ctx);
									setAddress("");
								})
							}
						/>
					</RowList>
				</>
			)}
		</>
	);
}
