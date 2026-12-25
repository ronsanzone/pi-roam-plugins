// A board's view: the app's live canvas in a frame while this board is the one shared, else its picture and a way to
// make it live. It asks how the board stands every few seconds; it never takes the live place from another board, nor
// starts the app, without a press.
import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type MakeProps,
	type ThingViewProps,
	useAction,
	useMakeState,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import styles from "./board.module.css";
import type { BoardInput, BoardKind, Live, Screenshot, Status } from "./contract.ts";
import { messages } from "./messages.ts";

const POLL_MS = 4_000;

export const BOARD_READ = ["path"] as const;

export function BoardScreen({ held }: ThingViewProps<typeof BoardKind, typeof BOARD_READ>) {
	const { t } = useMessages(messages);
	const path = held.data.path;
	const { look, draw } = held.can;
	const [status, setStatus] = useState<Static<typeof Status>>();
	const [live, setLive] = useState<Static<typeof Live>>();
	const [picture, setPicture] = useState<Static<typeof Screenshot>>();
	const [link, setLink] = useState("");
	const poll = useAction(held);
	const going = useAction(held);
	const saving = useAction(held);
	const shooting = useAction(held);
	/** Counts what changed the board's standing here: a poll asked before it is dropped. */
	const turn = useRef(0);
	/** Whether this view made the board live by itself already: once, so two panes never take it from each other. */
	const tried = useRef(false);

	/** The polls and pictures under way: a slow app's answer is waited for, never asked again beside it. */
	const busy = useRef({ ask: false, shoot: false, live: false });

	const goLive = async (pasted?: string) => {
		if (draw === undefined || busy.current.live) return;
		busy.current.live = true;
		tried.current = true;
		turn.current += 1;
		const answer = await going.run((ctx) => draw.goLive(pasted === undefined ? {} : { link: pasted }, ctx));
		busy.current.live = false;
		turn.current += 1;
		if (answer.kind !== "done") return;
		setLive(answer.value);
		setStatus({ app: "running", open: true, live: true, unsaved: false, share: answer.value.share, other: null });
	};

	const ask = async () => {
		if (look === undefined || document.hidden || busy.current.ask) return;
		busy.current.ask = true;
		const asked = turn.current;
		const answer = await poll.run((ctx) => look.status({}, ctx));
		busy.current.ask = false;
		if (answer.kind !== "done" || asked !== turn.current) return;
		setStatus(answer.value);
		// Stopped: what failed before says nothing about the app once it runs again.
		if (answer.value.app !== "running") tried.current = false;
		// What people drew in the frame: the app leaves saving to whoever drives it.
		if (answer.value.live && answer.value.unsaved && draw !== undefined && !saving.pending) {
			await saving.run((ctx) => draw.save({}, ctx));
		}
	};
	const latest = useRef({ ask, goLive });
	latest.current = { ask, goLive };

	useEffect(() => {
		void latest.current.ask();
		const timer = setInterval(() => void latest.current.ask(), POLL_MS);
		return () => clearInterval(timer);
	}, []);

	const framed = status?.live === true && live !== undefined && live.share === status.share ? live.url : undefined;
	const running = status?.app === "running";
	const free = running && framed === undefined && (status.live || status.other === null);
	useEffect(() => {
		if (free && !tried.current) void latest.current.goLive();
	}, [free]);

	// The picture while the board is open but not live here (a file not open yet has none without opening it).
	const pictured = running && status.open && framed === undefined && !going.pending;
	const shoot = useRef(async () => {});
	shoot.current = async () => {
		if (look === undefined || busy.current.shoot) return;
		busy.current.shoot = true;
		const answer = await shooting.run((ctx) => look.screenshot({}, ctx));
		busy.current.shoot = false;
		if (answer.kind === "done") setPicture(answer.value);
	};
	useEffect(() => {
		if (pictured) void shoot.current();
	}, [pictured]);

	if (framed !== undefined && draw !== undefined) {
		return (
			<div className={styles.view} data-tldraw="live">
				<iframe
					allow="clipboard-read; clipboard-write"
					className={styles.frame}
					key={framed}
					referrerPolicy="no-referrer"
					sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-modals"
					src={framed}
					title={t("frameTitle")}
				/>
				<ErrorLine text={saving.error} />
			</div>
		);
	}
	const line =
		status === undefined || going.pending
			? t("loading")
			: status.app === "missing"
				? t("appMissing")
				: status.app === "stopped"
					? t("appStopped")
					: status.other !== null
						? t("otherLive", status.other)
						: t("notLive");
	return (
		<div className={styles.view} data-tldraw="idle">
			<Stack gap="small">
				<Text>{line}</Text>
				<Text>{path}</Text>
				{draw === undefined ? (
					<Text>{t("readOnly")}</Text>
				) : (
					status !== undefined &&
					status.app !== "missing" && (
						<Button data-tldraw-live="" onClick={() => void goLive()} pending={going.pending}>
							{status.app === "stopped" ? t("start") : t("makeLive")}
						</Button>
					)
				)}
				<ErrorLine text={going.error ?? poll.error} />
				{running && going.error !== undefined && draw !== undefined && (
					<Stack gap="small">
						<Text>{t("linkHelp")}</Text>
						<Input aria-label={t("linkLabel")} onValueChange={(value: string) => setLink(value)} value={link} />
						<Button hierarchy="secondary" onClick={() => void goLive(link)}>
							{t("useLink")}
						</Button>
					</Stack>
				)}
			</Stack>
			{picture !== undefined && running && (
				<img
					alt={t("pictureAlt")}
					className={styles.picture}
					src={`data:${picture.mimeType};base64,${picture.data}`}
				/>
			)}
		</div>
	);
}

/** The make form: nothing for a new board, or a file's path. */
export function BoardMake({ onState, prefill }: MakeProps<Static<typeof BoardInput>>) {
	const { t } = useMessages(messages);
	const [path, setPath] = useState(prefill?.path ?? "");
	useMakeState(onState, () => ({ kind: "ready", input: path.trim() === "" ? {} : { path: path.trim() } }), [path]);
	return (
		<Stack gap="small">
			<Text>{t("makeHint")}</Text>
			<Input aria-label={t("makePath")} onValueChange={(value: string) => setPath(value)} value={path} />
		</Stack>
	);
}
