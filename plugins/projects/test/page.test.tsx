// The coordinator's parts in a page of a real browser, over a real project's plan: what shows in its session alone, and
// what the presses call.
// roam-test: server plugins/projects/test/unwatched.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type RequestId,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor, within } from "@testing-library/dom";
import type { ReactElement } from "react";
import { answering } from "../../../shared/page-tests/answers.ts";
import { type CoordinatorId, CoordinatorKind, EMPTY, IconMark, type Plan, type Session } from "../contract.ts";
import { ProjectRowIcon } from "../glyph.tsx";
import type { Ask } from "../groups.ts";
import { ICON_PICKER, iconSaves, PROJECT_ROW } from "../icon-picker.tsx";
import { OverviewView } from "../overview.tsx";
import { projectsPlugin } from "../plugin.ts";
import { StatusLine } from "../status.tsx";
import { usePlan } from "../use-plan.ts";
import { planOf, projectFolder, storePlan } from "./plan.node.ts";

let page: ComponentPage;

const PLAN: Plan = {
	...EMPTY,
	goals: [
		{
			id: "themes",
			title: "Pi has themes",
			done: "You can switch",
			state: "active",
			next: "Split it",
			ask: "",
			request: "",
			result: "",
			createdAt: 1,
			updatedAt: 1,
			nudged: false,
		},
	],
	workers: [
		{
			session: "s-one" as Session,
			name: "Palettes",
			call: "1",
			goal: "themes",
			awaiting: true,
			handed: true,
			note: "Mapping palette 17",
			startedAt: 1,
			last: null,
			news: [],
			more: 0,
			away: null,
			stopping: false,
			seen: { answered: 0, ended: 0 },
			outgoing: [],
		},
	],
	offers: [
		{ id: "o1", title: "Shortcuts", why: "Small", state: "offered" },
		{ id: "o2", title: "Density", why: "Asked", state: "offered" },
	],
};

const by = { kind: "plugin", plugin: projectsPlugin.name } as const;

/** What stands on the page's server: the project, its coordinator's session, and another session beside it. */
type World = { readonly project: WorkspaceId; readonly lead: SessionId; readonly other: SessionId };

/**
 * A project whose coordinator has `plan`, its page showing `body`. What a press on an offer sets off (a message to the
 * coordinator's agent) the test takes.
 */
async function shown(plan: Omit<Plan, "coordinator">, body: (world: World) => ReactElement) {
	const calls: string[] = [];
	page = await componentPage({
		builtIns: [
			"things",
			"transcript",
			"mentions",
			"preferences",
			"coding",
			"sessions",
			"chrome",
			"layout",
			"commands",
			"providers",
		],
	});
	const { team, things } = page;
	const input = { folder: await projectFolder() };
	const project = await things.makeWorkspace({
		kind: Project.name,
		workspace: team,
		name: "Pi themes",
		input,
		by,
	});
	const made = await things.make({
		kind: CoordinatorKind.name,
		workspace: project,
		name: "Coordinator",
		input: {},
		by,
	});
	const thing = made as CoordinatorId;
	const lead = await waitFor(async () => {
		const session = (await planOf(thing))?.coordinator;
		assert.ok(session);
		return session;
	});
	const kind = SessionWorkspace.name;
	const other = (await things.makeWorkspace({ kind, workspace: project, name: "Other", input: {}, by })) as string;
	await storePlan(thing, { ...plan, coordinator: lead });
	answering(page, CoordinatorKind.contract, {
		takeOffers: async ({ ids: taken }) => {
			calls.push(`start ${taken.join()}`);
			return null;
		},
		dismissOffers: async ({ ids: gone }) => {
			calls.push(`dismiss ${gone.join()}`);
			return null;
		},
	});
	const world = { project, lead, other: other as SessionId };
	page.render(body(world));
	return { calls, ...world };
}

function Overview({ lead, asks }: { readonly lead: SessionId; readonly asks?: readonly Ask[] }) {
	const planned = usePlan(lead);
	return planned === undefined ? null : <OverviewView asks={asks ?? []} planned={planned} />;
}

it("says what moves in the coordinator's session alone", async () => {
	await shown(PLAN, ({ lead, other }) => (
		<>
			<StatusLine session={lead} />
			<StatusLine session={other} />
		</>
	));
	await page.screen.findByRole("button", { name: "1 working" });
	// Once the other session's line has all it asks for too.
	await page.loaded();
	assert.equal(page.screen.getAllByRole("button", { name: "1 working" }).length, 1);
});

it("shows goals over their workers, and starts and dismisses what is offered", async () => {
	const { calls } = await shown(PLAN, ({ lead }) => <Overview lead={lead} />);
	await page.screen.findByText("Next: Split it");
	await page.screen.findByText("Mapping palette 17");
	await page.screen.findByRole("button", { name: "Palettes, Working" });
	await page.user.click(await page.screen.findByRole("button", { name: "Start: Shortcuts" }));
	await page.user.click(await page.screen.findByRole("button", { name: "Dismiss: Density" }));
	await page.user.click(await page.screen.findByRole("button", { name: "Start both" }));
	assert.deepEqual(calls, ["start o1", "dismiss o2", "start o1,o2"]);
});

it("shows a worker whose session is archived or deleted as that, with nothing to press", async () => {
	const [palettes] = PLAN.workers;
	const away = (name: string, how: "archived" | "deleted") => ({
		...palettes!,
		session: `s-${name}` as Session,
		name,
		goal: null,
		awaiting: false,
		note: "",
		last: { kind: "finished", at: 5, said: `${name} reported this` } as const,
		away: how,
	});
	await shown(
		{ ...PLAN, workers: [palettes!, away("Shelved", "archived"), away("Binned", "deleted")] },
		({ lead }) => (
			<>
				<Overview lead={lead} />
				<StatusLine session={lead} />
			</>
		),
	);
	await page.screen.findByText("Archived");
	await page.screen.findByText("Deleted");
	await page.screen.findByText("Shelved reported this");
	await page.screen.findByRole("button", { name: "Palettes, Working" });
	assert.ok(!page.screen.queryByRole("button", { name: /Shelved|Binned/ }), "not to be opened");
	// Out of sight until its row is under the pointer: counted wherever it is.
	await page.user.hover(page.screen.getByRole("button", { name: "Palettes, Working" }));
	await page.screen.findByRole("button", { name: "Open in full" });
	assert.equal(page.screen.getAllByLabelText("Open in full").length, 1, "only the one that is there");
	await page.screen.findByRole("region", { name: "Done" });
	assert.equal((await page.screen.findAllByRole("button", { name: "1 working" })).length, 1);
});

it("sets a worker that asked the person a question under Needs you, with its goal and the question", async () => {
	const [palettes] = PLAN.workers;
	const asks = [
		{ request: "r1" as RequestId, session: palettes!.session, raisedAt: 1, description: "Light or dark first?" },
	];
	// It asked and ended its turn: at rest, and not finished at all.
	const rests = {
		...palettes!,
		awaiting: false,
		handed: false,
		note: "",
		last: { kind: "finished", at: 5, said: "I asked you." } as const,
	};
	await shown({ ...PLAN, workers: [rests] }, ({ lead }) => <Overview asks={asks} lead={lead} />);
	const needs = within(await page.screen.findByRole("region", { name: "Needs you" }));
	await needs.findByRole("button", { name: "Palettes, asks you" });
	assert.ok(!needs.queryByRole("button", { name: "Palettes, Finished" }));
	await needs.findByText("Goal: Pi has themes");
	await needs.findByText("Light or dark first?");
	// Still a plain row of its goal, which is in progress: there it is what it last came to.
	const progress = within(await page.screen.findByRole("region", { name: "In progress" }));
	await progress.findByText("Next: Split it");
	await progress.findByRole("button", { name: "Palettes, Finished" });
});

it("takes the project's goal in a new coordinator's Overview", async () => {
	await shown(EMPTY, ({ lead }) => <Overview lead={lead} />);
	await page.screen.findByText("Nothing started yet");
	await page.user.type(await page.screen.findByRole("textbox", { name: "Goal" }), "Make Pi themeable");
	await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
	await page.screen.findByRole("button", { name: /^Make Pi themeable/ });
	assert.deepEqual(
		page.calls.log.filter(({ method }) => method === "setAim").map(({ args }) => args[0]),
		[{ aim: "Make Pi themeable" }],
	);
});

/** A project's rail row as the person stands at it, with their marks on it; without marks, one they only pass through. */
const projectRow = (project: WorkspaceId, marks?: Record<string, string | boolean>): RailRow => ({
	kind: "workspace",
	workspace: project,
	workspaceKind: Project.name,
	name: "Pi themes",
	path: [page.pi, page.team, project],
	access: undefined,
	presence:
		marks === undefined
			? { kind: "inert" }
			: { kind: "present", touchedAt: 1 as EpochMs, attention: "none", summary: null, marks },
});
/** The pictures drawn in a row's icon's place: a glyph with its colour, or a folder. */
const drawn = () =>
	[...document.querySelectorAll("[data-projects-glyph], [data-projects-folder]")].map((each) => {
		const glyph = each.getAttribute("data-projects-glyph");
		const what =
			glyph === null ? each.getAttribute("data-projects-folder") : `${glyph}:${each.getAttribute("data-color")}`;
		return `${what}${each.getAttribute("aria-hidden") === "true" ? "" : " (named)"}`;
	});

it("draws a project's own icon in its row, and the rail's folder without one", async () => {
	const { project } = await shown(PLAN, ({ project }) => (
		<ProjectRowIcon row={projectRow(project, { [IconMark.name]: "flask:violet" })} />
	));
	await waitFor(() => assert.deepEqual(drawn(), ["flask:violet"]));
	// Squares of one size with a hairline between them, on the glyph's grid.
	const squares = [...document.querySelectorAll("[data-projects-glyph] rect")].map((each) =>
		["x", "y", "width", "height"].map((name) => Number(each.getAttribute(name))),
	);
	assert.ok(squares.length > 14);
	for (const [x, y, width, height] of squares) assert.deepEqual([x! % 1, y! % 1, width, height], [0, 0, 0.75, 0.75]);

	// Both folders, for the stylesheet to show the one the row's fold asks for; neither named, as the row's name says it.
	page.render(<ProjectRowIcon row={projectRow(project, {})} />);
	await waitFor(() => assert.deepEqual(drawn(), ["closed", "open"]));
	// A glyph of a newer version, on a project another plugin marked too.
	page.render(
		<ProjectRowIcon row={projectRow(project, { [IconMark.name]: "dragon:coral", "ronsanzone.bots.bot": true })} />,
	);
	await waitFor(() => assert.deepEqual(drawn(), ["closed", "open"]));
	page.render(<ProjectRowIcon row={projectRow(project, { [IconMark.name]: "rocket:teal" })} />);
	await waitFor(() => assert.deepEqual(drawn(), ["rocket:accent"]));
	page.render(<ProjectRowIcon row={projectRow(project)} />);
	await waitFor(() => assert.deepEqual(drawn(), ["open"]));
});

it("shows, when the picker opens again, a refusal that came after it closed, with what the server kept", async () => {
	const starred = (project: WorkspaceId) => projectRow(project, { [IconMark.name]: "star:accent" });
	const Picker = ICON_PICKER.component;
	// The rail's model is nothing the picker's place reads. The words beside it tell when both are on the page.
	const { project } = await shown(PLAN, ({ project }) => (
		<>
			<Picker model={undefined as never} root={page.pi} />
			<span>the rail</span>
			<ProjectRowIcon row={starred(project)} />
		</>
	));
	const row = starred(project);
	await page.screen.findByText("the rail");
	// A choice whose save the server refused once Done had closed the picker: nobody was there to be told.
	iconSaves.open(project, "star:accent");
	await iconSaves.choose(
		project,
		"heart:coral",
		() => Promise.reject(new Error("refused")),
		() => "The server did not keep it.",
	);
	// The row draws what its mark says and nothing of a choice on its way or refused: it never showed the heart.
	assert.deepEqual(drawn(), ["star:accent"]);
	await PROJECT_ROW.actions![0]!.run(row, context, { open: () => {} });
	const picker = within(await page.screen.findByRole("dialog", { name: "Icon for Pi themes" }));
	assert.equal((await picker.findByRole("alert")).textContent, "The server did not keep it.");
	// The row's own icon, not the refused one: chosen in its group, and said in words.
	assert.equal(picker.getByRole("button", { name: "Star", pressed: true }).getAttribute("aria-pressed"), "true");
	assert.equal(picker.getByRole("button", { name: "Heart" }).getAttribute("aria-pressed"), "false");
	assert.ok(picker.getByText("Star · Accent"));

	// The next choice goes to the server as the person's own mark, and the refusal is no longer said.
	await page.user.click(picker.getByRole("button", { name: "Moon" }));
	await waitFor(() => assert.ok(picker.getByText("Moon · Accent")));
	await waitFor(() => assert.ok(!picker.queryByRole("alert")));
	assert.deepEqual(
		page.calls.log.filter(({ method }) => method === "set").map(({ args }) => args[0]),
		[{ workspace: project, row: project, mark: IconMark.name, value: "moon:accent" }],
	);
	assert.deepEqual(iconSaves.read(project), {
		kept: "moon:accent",
		sending: undefined,
		waiting: undefined,
		error: undefined,
	});
});
