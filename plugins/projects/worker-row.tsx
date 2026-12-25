// A worker as every place shows it: its mark, its name, what it does or came to, and since when. Plain in the Overview,
// boxed in the chat. A press opens it beside the chat, else its session.
import { IconButton } from "@earendil-works/elanor-react";
import type { EpochMs, SessionId } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	ErrorIcon,
	OpenInFullIcon,
	StopCircleIcon,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useSessionSide, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import type { News, Worker } from "./contract.ts";
import { messages } from "./messages.ts";
import { WorkerPane } from "./parts.ts";
import styles from "./projects.module.css";
import { workspaceOf } from "./use-plan.ts";

export type WorkerState = "working" | News["kind"] | "idle";
export const stateOf = ({ awaiting, last }: Worker): WorkerState => (awaiting ? "working" : (last?.kind ?? "idle"));

export function WorkerMark({ state }: { readonly state: WorkerState }) {
	return (
		<span aria-hidden="true" className={styles.mark} data-state={state}>
			{state === "working" ? (
				<WorkingMark working={true} />
			) : state === "failed" ? (
				<ErrorIcon />
			) : state === "stopped" ? (
				<StopCircleIcon />
			) : (
				<CheckIcon />
			)}
		</span>
	);
}

/** Opens a worker beside the chat, where there is a place beside it; else goes to its session. */
export function useOpenWorker() {
	const side = useSessionSide();
	const links = useLinks();
	return (session: SessionId) =>
		side === undefined
			? links.open({ kind: "workspace", workspace: workspaceOf(session) })
			: side.open(WorkerPane, session, { pending: true });
}

export function WorkerRow({ worker, boxed = false }: { readonly worker: Worker; readonly boxed?: boolean }) {
	const { t } = useMessages(messages);
	const open = useOpenWorker();
	const links = useLinks();
	const state = stateOf(worker);
	const line = state === "working" ? worker.note || t("starting") : worker.last?.said || t("stoppedWord");
	return (
		<div className={styles.row} data-boxed={boxed ? "" : undefined} data-worker={state}>
			<button
				aria-label={`${worker.name}, ${t(state === "idle" ? "finishedWord" : `${state}Word`)}`}
				className={styles.press}
				onClick={() => open(worker.session)}
				type="button"
			/>
			<WorkerMark state={state} />
			<span className={styles.name}>{worker.name}</span>
			<TimeAgo
				at={(state === "working" ? worker.startedAt : (worker.last?.at ?? 0)) as EpochMs}
				className={styles.when}
			/>
			<IconButton
				aria-label={t("openFull")}
				className={styles.full}
				density="compact"
				hierarchy="tertiary"
				onClick={() => links.open({ kind: "workspace", workspace: workspaceOf(worker.session) })}
			>
				<OpenInFullIcon />
			</IconButton>
			<span className={styles.line} data-tone={state === "failed" ? "negative" : undefined}>
				{line}
			</span>
		</div>
	);
}
