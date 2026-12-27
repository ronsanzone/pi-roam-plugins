// A worker beside the coordinator's chat: its transcript over its own message box, so the person reads and steers it
// without leaving, as the subagents plugin shows a subagent. A tab per worker, named after it.
import { IconButton } from "@earendil-works/elanor-react";
import type { EpochMs, SessionId } from "@earendil-works/pi-roam/v1";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { OpenInFullIcon, useHeld, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	AttachDrop,
	type Quote,
	SessionComposer,
	type SessionComposerHandle,
	type SidePartProps,
	type SideTabNameProps,
	Transcript,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useRef } from "react";
import { messages } from "./messages.ts";
import styles from "./projects.module.css";
import { usePlan, workspaceOf } from "./use-plan.ts";
import { stateOf, WorkerMark } from "./worker-row.tsx";

const NO_READ = [] as const;

export function WorkerPaneView({ session: lead, route }: SidePartProps<SessionId>) {
	const session = route.value;
	const { t } = useMessages(messages);
	const links = useLinks();
	const plan = usePlan(lead)?.plan;
	const worker = plan?.workers.find((each) => each.session === session);
	const goal = plan?.goals.find(({ id }) => id === worker?.goal);
	const feed = useHeld(AgentConversation, { session, conversation: ROOT_MAIN }, NO_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const composer = useRef<SessionComposerHandle>(null);
	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), []);
	const pickModel = useCallback(() => composer.current?.pickModel(), []);
	const state = worker && stateOf(worker);
	// A tab left open on a worker a person archived or deleted since: it says so, and offers nothing that leads nowhere.
	const away = state === "archived" || state === "deleted";
	return (
		<div className={styles.peek} data-projects-worker={session}>
			<header className={styles.peekHead}>
				{worker && state && (
					<>
						<WorkerMark state={state} />
						<span>{t(state === "idle" ? "finishedWord" : `${state}Word`)}</span>
						{!away && (
							<TimeAgo
								at={(state === "working" ? worker.startedAt : (worker.last?.at ?? 0)) as EpochMs}
								className={styles.dotted}
							/>
						)}
					</>
				)}
				{goal && <span className={styles.peekGoal}>{goal.title}</span>}
				{!away && (
					<IconButton
						aria-label={t("openFull")}
						className={styles.peekOpen}
						density="compact"
						hierarchy="tertiary"
						onClick={() => links.open({ kind: "workspace", workspace: workspaceOf(session) })}
					>
						<OpenInFullIcon />
					</IconButton>
				)}
			</header>
			<AttachDrop to={composer}>
				<div className={styles.peekChat}>
					<Transcript
						conversation={ROOT_MAIN}
						onPickModel={writes ? pickModel : undefined}
						onQuote={writes ? quote : undefined}
						revealPlacement="side"
						session={session}
					/>
					{writes && (
						<TranscriptDock>
							<SessionComposer conversation={ROOT_MAIN} key={session} ref={composer} session={session} />
						</TranscriptDock>
					)}
				</div>
			</AttachDrop>
		</div>
	);
}

export function WorkerTabName({ session, value, onName }: SideTabNameProps<SessionId>) {
	const name = usePlan(session)?.plan.workers.find((worker) => worker.session === value)?.name;
	useEffect(() => onName(name), [name, onName]);
	return null;
}
