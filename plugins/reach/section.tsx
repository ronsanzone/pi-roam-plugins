// Notifications in the person's own settings: this device on or off, a test to it, and their other devices.
import {
	ActionRow,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	useAction,
	useHeld,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { type Device, MyDevices } from "./contract.ts";
import { blocker, endpointHere, labelOf, subscribe, unsubscribe } from "./device.ts";
import { messages } from "./messages.ts";

const READ = ["publicKey", "devices"] as const;
/** This browser's device, by its id: the list names no addresses. */
const HERE = "ronsanzone.reach.device";

export function NotificationsSection() {
	const { t, locale } = useMessages(messages);
	const hold = useHeld(MyDevices, {}, READ);
	const [here, setHere] = useState<string | null>(null);
	const [note, setNote] = useState<"dismissed" | "testSent">();
	const [why, setWhy] = useState(blocker);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	useEffect(() => {
		// The browser may have dropped it since: then this device is off, whatever was kept.
		endpointHere().then(
			(endpoint) => setHere(endpoint === null ? null : localStorage.getItem(HERE)),
			() => setHere(null),
		);
	}, []);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (held === undefined) return null;
	const { publicKey, devices } = held.data;
	const { add, remove, test } = held.plain;
	const mine = devices.find(({ id }) => id === here);
	const turnOn = () => {
		// Asked for right here: a phone answers only a press, so nothing may wait before it.
		const asked = Notification.requestPermission();
		setNote(undefined);
		void action.run(async (ctx) => {
			if ((await asked) !== "granted") {
				setWhy(blocker());
				setNote("dismissed");
				return;
			}
			const { id } = await add(
				{ subscription: await subscribe(publicKey), label: labelOf(navigator.userAgent) },
				ctx,
			);
			localStorage.setItem(HERE, id);
			setHere(id);
		});
	};
	const turnOff = (id: string) =>
		void action.run(async (ctx) => {
			await remove({ id }, ctx);
			if (id !== here) return;
			await unsubscribe();
			localStorage.removeItem(HERE);
			setHere(null);
			setNote(undefined);
		});
	const others = devices.filter(({ id }) => id !== mine?.id);
	const when = (at: number) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(at);
	const lastOf = ({ last }: Device) =>
		last === null
			? t("neverSent")
			: last.status === 0
				? t("unreached", when(last.at))
				: last.status < 300
					? t("arrived", when(last.at))
					: t("refused", when(last.at), String(last.status));
	return (
		<>
			<RowHeading>{t("thisDevice")}</RowHeading>
			{mine !== undefined ? (
				<RowList>
					<ValueRow
						data={{ "data-reach-here": "" }}
						description={lastOf(mine)}
						label={mine.label}
						value={t("isOn")}
					/>
					<ActionRow
						data={{ "data-reach-test": "" }}
						label={t("test")}
						onChoose={() =>
							void action.run(async (ctx) => {
								await test({ id: mine.id, seconds: 10 }, ctx);
								setNote("testSent");
							})
						}
					/>
					<ActionRow danger label={t("turnOff")} onChoose={() => turnOff(mine.id)} />
				</RowList>
			) : why !== undefined ? (
				<RowNote data={{ "data-reach-blocked": why }}>{t(why)}</RowNote>
			) : publicKey === "" ? null : (
				<RowList>
					<ActionRow data={{ "data-reach-on": "" }} label={t("turnOn")} onChoose={turnOn} />
				</RowList>
			)}
			<RowNote>
				{note !== undefined
					? t(note)
					: mine !== undefined
						? t("testHint")
						: why === undefined
							? t("turnOnHint")
							: ""}
			</RowNote>
			<ErrorLine text={action.error} />
			{others.length === 0 ? null : (
				<>
					<RowHeading>{t("others")}</RowHeading>
					<RowList>
						{others.map((device) => (
							<ValueRow
								description={`${t("added", when(device.addedAt))} · ${lastOf(device)}`}
								key={device.id}
								label={device.label}
								onChoose={() => turnOff(device.id)}
								value={t("remove")}
							/>
						))}
					</RowList>
				</>
			)}
		</>
	);
}
