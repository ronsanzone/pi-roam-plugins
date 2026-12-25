// The coordinator on the page. Its workers show beside its chat, opened by a button under the message box of the
// coordinator session; the thing itself is configuration, so the project lists only the session.
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, idOf, type SessionId, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	GroupIcon,
	plugin,
	Recommended,
	type ThingViewProps,
	thingPage,
	useLinks,
	useMessages,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import {
	type ComposerButtonProps,
	composerPart,
	SessionParts,
	sidePart,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type Board, CoordinatorKind, WorkersView } from "./contract.ts";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";

const READ = ["board"] as const;
const WorkersPane = plugin("ronsanzone.projects").sidePart<undefined>("workers");

export default defineFacet((_host, self) => {
	thingPage(self, CoordinatorKind, {
		title: messages.message("kindTitle"),
		icon: GroupIcon,
		configuration: true,
		views: [{ id: WorkersView, title: messages.message("view"), area: "main", component: View, read: READ }],
	});
	self.contribute(Recommended, [{ place: Project, kinds: [CoordinatorKind] }]);
	self.contribute(SessionParts, [
		sidePart({
			token: WorkersPane,
			title: messages.message("view"),
			icon: GroupIcon,
			component: Pane,
			// Not in every session's "+" menu: only the button opens it.
			opens: "open",
		}),
	]);
	composerPart(self, { slot: "footer", part: projectsPlugin.id("workers-button"), component: WorkersButton });
	self.contribute(Translations, messages.translations);
});

/** The board of the coordinator whose session is `session`; `undefined` in any other session, and while it loads. */
function useBoard(session: SessionId): Board | undefined {
	const workspace = session as string as WorkspaceId;
	const things = useThings(workspace, { kind: CoordinatorKind });
	const row = things.kind === "ready" ? things.rows.findLast((each) => !each.hidden) : undefined;
	const hold = useThing(CoordinatorKind, workspace, row && idOf(CoordinatorKind, row), READ);
	const board = hold.kind === "ready" ? hold.held.data.board : undefined;
	return board?.coordinator === session ? board : undefined;
}

/** Opens the workers beside the chat, saying how many work or need a look. */
export function WorkersButton({ where }: ComposerButtonProps) {
	return where.session === undefined ? null : <OpenWorkers session={where.session} />;
}

export function OpenWorkers({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const board = useBoard(session);
	if (board === undefined || board.workers.length === 0) return null;
	const { needsLook, working } = grouped(board);
	const label =
		needsLook.length > 0
			? t("buttonNeedsLook", String(needsLook.length))
			: working.length > 0
				? t("buttonWorking", String(working.length))
				: t("view");
	return (
		<Button hierarchy="tertiary" onClick={() => side?.open(WorkersPane, undefined)}>
			{label}
		</Button>
	);
}

function Pane({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const board = useBoard(session);
	return board === undefined ? <Text>{t("notHere")}</Text> : <Workers board={board} />;
}

function View({ held }: ThingViewProps<typeof CoordinatorKind, typeof READ>) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { board } = held.data;
	return (
		<Stack gap="medium">
			{board.coordinator === null ? (
				<Text>{t("preparing")}</Text>
			) : (
				<a href={links.href({ kind: "workspace", workspace: board.coordinator as string as WorkspaceId })}>
					{t("openCoordinator")}
				</a>
			)}
			<Workers board={board} />
		</Stack>
	);
}

const grouped = ({ workers }: Board) => ({
	needsLook: workers.filter(({ awaiting, last }) => !awaiting && last !== null && last.kind !== "finished"),
	working: workers.filter(({ awaiting }) => awaiting),
	reported: workers.filter(({ awaiting, last }) => !awaiting && last?.kind === "finished"),
});

/** The workers by what they need, each a link to its session. */
function Workers({ board }: { readonly board: Board }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const groups = grouped(board);
	return (
		<Stack gap="medium">
			{board.workers.length === 0 && <Text>{t("none")}</Text>}
			{(["needsLook", "working", "reported"] as const).map(
				(title) =>
					groups[title].length > 0 && (
						<Stack gap="small" key={title}>
							<Text>{`${t(title)} · ${groups[title].length}`}</Text>
							{groups[title].map(({ session, name, last }) => (
								<Stack gap="small" key={session}>
									<a href={links.href({ kind: "workspace", workspace: session as string as WorkspaceId })}>
										{name}
									</a>
									{last !== null && <Text>{last.said.slice(0, 200)}</Text>}
								</Stack>
							))}
						</Stack>
					),
			)}
		</Stack>
	);
}
