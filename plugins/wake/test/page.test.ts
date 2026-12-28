// The Automations page as a person uses it, in a real browser on a real server with real runs: the way there from the
// sidebar, the groups, a failure and its fix, a change by hand, pause and delete. Full page: the sidebar, the page and
// the session's own transcript take part. Runs only with `CHROMIUM_BIN`; `WAKE_SHOTS` names a folder for screenshots.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { type ActionInput, type RoutineId, RoutineKind, type TriggerInput } from "../contract.ts";
import { Routines } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHOTS = process.env.WAKE_SHOTS;
const BROWSER = { timeout: 45_000, skip: process.env.CHROMIUM_BIN === undefined ? "no CHROMIUM_BIN" : false };
process.env.RONSANZONE_WAKE_TICK_MS = "100";

let folder: string;
let page: OpenedPage;
/** The session the person is in. */
let day: WorkspaceId;
type Scope = Parameters<Parameters<OpenedPage["server"]["host"]["root"]>[0]>[0];
const server = <R>(fn: (ctx: Scope) => Promise<R>) => page.server.host.root(fn, context);
const rows = () => server(async (ctx) => (await ctx.get(Routines, {})).all({}, ctx));
const shot = async (name: string) => {
	if (SHOTS === undefined) return;
	await new Promise((resolve) => setTimeout(resolve, 600));
	await page.browser.screenshot(join(SHOTS, `${name}.png`));
};
const says = (selector: string, text: string) =>
	`(document.querySelector(${JSON.stringify(selector)})?.innerText ?? "").includes(${JSON.stringify(text)})`;

async function world(): Promise<void> {
	const home = await server(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const by = { kind: "person", person: page.as.person } as const;
	const session = async (name: string, ...script: string[]): Promise<WorkspaceId> => {
		const provider = await testModelProvider(page.server, { workspace: home, by: page.as, script }, context);
		const model: ModelChoice = { provider, model: ids.model("faux-1"), thinking: "off" };
		const input = { model };
		return server(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{ workspace: home, name, input, by },
						ctx,
					)
				).workspace,
		);
	};
	const make = async (workspace: WorkspaceId, name: string, action: ActionInput, trigger: TriggerInput, times = 0) => {
		const { thing } = await server(async (ctx) =>
			makeThing(await ctx.get(Things, {}), RoutineKind, { workspace, name, input: { action, trigger }, by }, ctx),
		);
		for (let n = 1; n <= times; n++) {
			await server(async (ctx) =>
				(await ctx.get(Routines, {})).byHand({ thing, id: `${name}${n}`, now: Date.now() }, ctx),
			);
			for (;;) {
				const { routine } = (await rows()).find((row) => row.thing === thing)!;
				if (routine.running === null && routine.history.length === n) break;
				await new Promise((resolve) => setTimeout(resolve, 50));
			}
		}
		return thing as RoutineId;
	};
	day = await session(
		"Mycroft",
		"Three meetings today, the first at 9:30 with Dana. Two messages need a reply: the lease renewal, due Friday, and the dentist asking to move Thursday.",
	);
	const code = await session("Roam plugins", "The token had expired. I signed in again and ran it: the check passes.");
	await make(
		day,
		"Morning brief",
		{
			kind: "prompt",
			prompt:
				"Look at my calendar and unread mail for today. Say what needs me, soonest first, in at most five lines. If mail can't be read, say so and go on with the calendar.",
			to: { kind: "fresh" },
		},
		{ kind: "cron", cron: "0 8 * * 1-5" },
		2,
	);
	await make(
		code,
		"PR checks",
		{
			kind: "code",
			code: `const { output } = await tools.bash({ command: "echo pass pass pass" });
if (output === state?.last) return;
console.log("checks:", output.trim());
return { state: { last: output, seen: (state?.seen ?? 0) + 1 } };`,
		},
		{ kind: "every", seconds: 120 },
		3,
	);
	await make(
		code,
		"Nightly backup",
		{
			kind: "shell",
			command: "echo 'rsync: connecting to nas.local'; echo 'rsync error: unauthorized (code 5)' >&2; exit 5",
		},
		{ kind: "cron", cron: "30 2 * * *" },
		1,
	);
	await make(
		day,
		"Water the plants",
		{ kind: "prompt", prompt: "Remind me to water the plants." },
		{ kind: "cron", cron: "0 18 * * 0,3" },
	);
	const plants = (await rows()).at(-1)!.thing;
	await server(async (ctx) =>
		(await ctx.get(Routines, {})).setPaused({ thing: plants, paused: true, now: Date.now() }, ctx),
	);
	await make(day, "Send the invoice", { kind: "code", code: `return { done: true }` }, { kind: "in", minutes: 60 }, 1);
}

const SIDEBAR = "[data-automations-open]";
const ROW = (name: string) => `[data-automation-row][data-name="${name}"]`;

describe("the Automations page", () => {
	before(async () => {
		if (BROWSER.skip !== false) return;
		folder = await realpath(await mkdtemp(join(tmpdir(), "wake-page-")));
		const copy = join(folder, "plugin");
		await mkdir(copy);
		for (const name of await readdir(ROOT)) {
			if (/\.(tsx?|json|css|svg|md)$/.test(name)) await cp(join(ROOT, name), join(copy, name));
		}
		if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
		page = await openPage({ plugins: [copy, TEST_MODEL_PROVIDER], as: machineOwner, viewport: DESKTOP }, context);
		await world();
	});
	after(async () => {
		if (BROWSER.skip !== false) return;
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it("opens from Home on what runs next, and shows a failure with its fix", BROWSER, async () => {
		const b = page.browser;
		await b.colorScheme("light");
		await page.open("/");
		const tile = '[data-app-tile="ronsanzone.wake.tile"]';
		await b.wait(says(tile, "Automations: 1 failing"));
		await shot("home-light");
		await page.open(`/at/w/${day}`);
		await b.wait(`document.querySelector("[data-automations-open]") !== null`);
		await shot("sidebar-light");
		await page.open("/");
		await b.click(tile);
		await b.wait(says("[data-automations]", "Morning brief"));
		assert.deepEqual(
			await b.evaluate(
				`[...document.querySelectorAll("[data-automations-group]")].map((group) => [group.dataset.automationsGroup, group.querySelectorAll("[data-automation-row]").length])`,
			),
			[
				["active", 3],
				["paused", 1],
				["completed", 1],
			],
		);
		await b.click(ROW("Morning brief"));
		await b.wait(says("[data-automation-detail]", "Weekdays at 8:00"));
		await b.wait(says("[data-automation-detail]", "Three meetings today"));
		await shot("prompt-light");
		await b.click(ROW("PR checks"));
		await b.wait(says("[data-automation-detail]", "What it remembers"));
		await shot("code-light");
		await b.click(ROW("Nightly backup"));
		await b.wait(says("[data-automation-detail]", "unauthorized (code 5)"));
		await shot("failed-light");
		await b.colorScheme("dark");
		await shot("failed-dark");
		await b.colorScheme("light");
		await b.click("[data-automation-fix]");
		await b.wait(says("body", "The token had expired."));
		// A run opens in its session, in Coding.
		await b.click(SIDEBAR);
		await b.click(ROW("Morning brief"));
		await b.wait(says("[data-automation-detail]", "Three meetings today"));
		await b.click('[data-automation-detail] a[href*="~side"]');
		await b.wait(says("body", 'Automation "Morning brief"'));
	});

	it("changes, pauses, runs and deletes one", BROWSER, async () => {
		const b = page.browser;
		const checks = async () =>
			(await rows()).find(({ routine }) => routine.action.kind === "code" && routine.next !== null)?.routine;
		await b.click(SIDEBAR);
		await b.click(ROW("PR checks"));
		await b.wait(says("[data-automation-detail]", "Every 2 minutes"));
		await b.click("[data-automation-edit]");
		await b.click(
			'[data-automation-form] button[value="days"], [data-automation-form] [role="group"] button:nth-child(3)',
		);
		await b.wait(`document.querySelector('[data-automation-form] input[type="time"]') !== null`);
		await shot("edit-light");
		await b.click('[data-automation-form] button[type="submit"]');
		await b.wait(says("[data-automation-detail]", "Weekdays at 8:00"));
		assert.deepEqual((await checks())?.trigger.kind, "cron");
		await b.click("[data-automation-run]");
		await b.wait(`document.querySelectorAll("[data-automation-run-state]").length === 4`);
		await b.click("[data-automation-pause]");
		await b.wait(says('[data-automations-group="paused"]', "PR checks"));
		await b.click("[data-automation-remove]");
		await b.wait(says("body", "Delete PR checks?"));
		await b.evaluate(
			`[...document.querySelectorAll("[data-open] button")].find((each) => each.textContent === "Delete" && !each.hasAttribute("data-automation-remove")).click()`,
		);
		await b.wait(`document.querySelector(${JSON.stringify(ROW("PR checks"))}) === null`);
		assert.equal((await rows()).length, 4);
	});

	it("is one screen at a time on a phone, and starts a new one", BROWSER, async () => {
		const b = page.browser;
		await b.size(PHONE);
		await page.open("/?app=ronsanzone.wake.app");
		await b.wait(says("[data-automations]", "Morning brief"));
		await shot("phone-list");
		await b.click(ROW("Morning brief"));
		await b.wait(says("[data-automation-detail]", "Three meetings today"));
		await shot("phone-detail");
		await b.back();
		await b.wait(`document.querySelector("[data-automations][data-open]") === null`);
		await b.click("[data-automations-new]");
		await b.wait(says("[data-automations-start]", "Every weekday at 8"));
		await shot("phone-new");
		await b.size(DESKTOP);
		await shot("new-light");
		await b.type(
			"[data-automations-start] [contenteditable], [data-automations-start] textarea",
			"Every day at 9, say hello.",
		);
		await b.enter();
		await b.wait(`document.querySelector("[data-automations]") === null`);
		await b.wait(says("body", "Every day at 9, say hello."));
	});
});
