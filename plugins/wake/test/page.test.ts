// The Automations page as a person uses it, in a real browser on a real server with real runs: the way there from the
// sidebar, the groups, a failure and its fix, a run under way, a change by hand, making one, pause and delete. Full page: the sidebar, the page and
// the session's own transcript take part. Runs only with `CHROMIUM_BIN`; `WAKE_SHOTS` names a folder for screenshots.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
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
import {
	type ActionGiven,
	type AutomationId,
	AutomationKind,
	bodyOf,
	type MakeGiven,
	type TriggerGiven,
} from "../contract.ts";
import { Automations } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHOTS = process.env.WAKE_SHOTS;
const BROWSER = { timeout: 45_000, skip: process.env.CHROMIUM_BIN === undefined ? "no CHROMIUM_BIN" : false };
process.env.RONSANZONE_WAKE_TICK_MS = "100";

let folder: string;
let page: OpenedPage;
/** The session the person is in. */
let day: WorkspaceId;
/** The automation the tests change. */
let watch: AutomationId;
type Scope = Parameters<Parameters<OpenedPage["server"]["host"]["root"]>[0]>[0];
const server = <R>(fn: (ctx: Scope) => Promise<R>) => page.server.host.root(fn, context);
const rows = () => server(async (ctx) => (await ctx.get(Automations, {})).all({}, ctx));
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
	const make = async (
		workspace: WorkspaceId,
		name: string,
		action: ActionGiven,
		trigger: TriggerGiven,
		times = 0,
		more: Partial<MakeGiven> = {},
	) => {
		const { thing } = await server(async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				AutomationKind,
				{ workspace, name, input: { action, trigger, ...more }, by },
				ctx,
			),
		);
		for (let n = 1; n <= times; n++) {
			await server(async (ctx) =>
				(await ctx.get(Automations, {})).byHand({ thing, id: `${name}${n}`, now: Date.now() }, ctx),
			);
			for (;;) {
				const { routine } = (await rows()).find((row) => row.thing === thing)!;
				if (routine.running === null && routine.history.length === n) break;
				await new Promise((resolve) => setTimeout(resolve, 50));
			}
		}
		return thing as AutomationId;
	};
	day = await session(
		"Mycroft",
		"## Today\n\n- **9:30** Dana, about the budget\n- **14:00** Dentist\n\n## Needs a reply\n\n1. The lease renewal, due *Friday*\n2. Three meetings today clash with `standup`; move one",
	);
	const code = await session("Roam plugins", "The token had expired. I signed in again and ran it: the check passes.");
	await make(
		day,
		"Morning brief",
		{
			kind: "prompt",
			prompt:
				"Look at my calendar and unread mail for today. Say what needs me, soonest first, in at most five lines. If mail can't be read, say so and go on with the calendar.",
			to: "fresh",
		},
		{ kind: "cron", cron: "0 8 * * 1-5" },
		2,
	);
	watch = await make(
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
		code,
		"Mirror the photos",
		{
			kind: "code",
			code: `const at = "/Volumes/photos";\nconst { output, exitCode } = await tools.bash({ command: \`ls \${at}\` });\nif (exitCode !== 0) throw new Error(output);`,
		},
		{ kind: "cron", cron: "0 */6 * * *" },
		5,
	);
	await make(
		day,
		"Water the plants",
		{ kind: "prompt", prompt: "Remind me to water the plants." },
		{ kind: "cron", cron: "0 18 * * 0,3" },
	);
	const plants = (await rows()).find(({ routine }) =>
		JSON.stringify(routine.action).includes("Remind me to water"),
	)!.thing;
	await server(async (ctx) =>
		(await ctx.get(Automations, {})).setPaused({ thing: plants, paused: true, now: Date.now() }, ctx),
	);
	await make(
		code,
		"Release check",
		{ kind: "shell", command: 'for target in darwin linux windows; do\n  echo "checking $target"\n  sleep 20\ndone' },
		{ kind: "every", hours: 6 },
	);
	await make(day, "Send the invoice", { kind: "code", code: `return { done: true }` }, { kind: "in", minutes: 60 }, 1);
}

const SIDEBAR = "[data-automations-open]";
const DETAIL = "[data-automation-detail]";
const PANE = "[data-automations-pane]";
const AHEAD = "[data-automation-ahead]";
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

	it("opens from Home on what failed, and shows it with its fix", BROWSER, async () => {
		const b = page.browser;
		await b.colorScheme("light");
		await page.open("/");
		const tile = '[data-app-tile="ronsanzone.wake.tile"]';
		await b.wait(says(tile, "Automations: 2 failing"));
		await page.open(`/at/w/${day}`);
		await b.wait(`document.querySelector("[data-automations-open]") !== null`);
		await page.open("/");
		await b.click(tile);
		await b.wait(says(DETAIL, "unauthorized (code 5)"));
		assert.deepEqual(
			await b.evaluate(
				`[...document.querySelectorAll("[data-automations-group]")].map((group) => [group.dataset.automationsGroup, group.querySelectorAll("[data-automation-row]").length])`,
			),
			// Those that are over are folded away.
			[
				["activeGroup", 4],
				["pausedGroup", 2],
				["completedGroup", 0],
			],
		);
		await b.wait(says("[data-automation-trouble]", "Failed"));
		await shot("failed-light");
		await b.click(ROW("Morning brief"));
		await b.wait(says("[data-automation-status]", "Weekdays at 8:00"));
		await b.wait(`document.querySelector("[data-automation-answer] h2") !== null`);
		await shot("prompt-light");
		await b.colorScheme("dark");
		await shot("prompt-dark");
		await b.click(ROW("PR checks"));
		await b.wait(says(DETAIL, "What it remembers"));
		await b.click("[data-automation-state]");
		await shot("code-dark");
		await b.colorScheme("light");
		await shot("code-light");
		await b.click(ROW("Mirror the photos"));
		await b.wait(says("[data-automation-trouble]", "Paused itself after 5 failures in a row"));
		await b.wait(says("[data-automation-trouble]", "No such file or directory"));
		await b.wait(says("[data-automation-pause]", "Resume"));
		await shot("paused-itself-light");
		await b.click(ROW("Nightly backup"));
		await b.click("[data-automation-fix]");
		await b.wait(says("body", "The token had expired."));
		// The session says itself that one of its automations gave up.
		await b.wait(says("body", "Automation “Mirror the photos”: paused: 5 runs failed in a row"));
		await shot("session-light");
		// A run opens in its session, in Coding: a call's, and an agent's at where it begins.
		for (const [name, seen] of [
			["Nightly backup", "Ran a command"],
			["PR checks", "Ran "],
		] as const) {
			await b.click(SIDEBAR);
			await b.click(ROW(name));
			await b.wait(says(DETAIL, "Runs"));
			await b.evaluate(
				`void (document.querySelector("[data-automation-open-run]") ?? document.querySelector("[data-automation-run-state] button").click())`,
			);
			await b.click("[data-automation-open-run]");
			await b.wait(says("body", seen));
			await shot(`open-run-${name === "PR checks" ? "code" : "command"}`);
			assert.ok(!(await b.evaluate<boolean>(says("body", "This message is unavailable"))));
		}
		await b.click(SIDEBAR);
		await b.click(ROW("Morning brief"));
		await b.click("[data-automation-open-run]");
		await b.wait(says("body", 'Automation "Morning brief"'));
	});

	it("shows a run under way, and stops it", BROWSER, async () => {
		const b = page.browser;
		await b.click(SIDEBAR);
		await b.click(ROW("Release check"));
		await b.click("[data-automation-run]");
		await b.wait(says("[data-automation-status]", "Running for 1"));
		await b.wait(`document.querySelector("[data-automation-open-run]") !== null`);
		await shot("running-light");
		await b.click("[data-automation-stop]");
		await b.wait(`document.querySelector('[data-automation-run-state="stopped"]') !== null`);
		await b.wait(`document.querySelector("[data-automation-run]") !== null`);
		await shot("stopped-light");
	});

	it("changes everything of one, says what is wrong first, and keeps what isn't saved", BROWSER, async () => {
		const b = page.browser;
		const checks = async () => {
			const row = (await rows()).find(({ thing }) => thing === watch)!;
			return {
				...row.routine,
				name: await server(async (ctx) => (await ctx.get(Things, {})).nameOf({ thing: watch }, ctx)),
			};
		};
		const pick = (text: string) =>
			b.evaluate(
				`[...document.querySelectorAll("[data-automation-form] button")].find((each) => each.textContent === ${JSON.stringify(text)}).click()`,
			);
		/** Types over what a field holds. */
		const over = async (field: string, text: string) => {
			await b.evaluate(
				`(() => { const field = document.querySelector(${JSON.stringify(field)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ""); field.dispatchEvent(new Event("input", { bubbles: true })); })()`,
			);
			await b.type(field, text);
		};
		await b.click(ROW("PR checks"));
		await b.wait(says("[data-automation-status]", "Every 2 minutes"));
		await b.click("[data-automation-edit]");
		await pick("Cron");
		await over('[data-automation-form] input[name="cron"]', "0 25 * * *");
		await b.wait(says(AHEAD, "no such hour: 25"));
		await shot("edit-wrong-light");
		await pick("Days");
		await b.wait(says(AHEAD, "Next: "));
		await over('[data-automation-form] input[name="name"]', "Checks of PR 12");
		await b.click("[data-automation-form-more]");
		await shot("edit-light");
		// Looking at another one loses nothing.
		await b.click(ROW("Morning brief"));
		await b.wait(says(DETAIL, "Needs a reply"));
		await b.wait(says(ROW("PR checks"), "Not saved yet"));
		await b.click(ROW("PR checks"));
		await b.wait(says("[data-automation-draft]", "Go on editing"));
		await shot("draft-light");
		await b.click("[data-automation-edit]");
		await b.click('[data-automation-form] button[type="submit"]');
		await b.wait(says(DETAIL, "Weekdays at 8:00"));
		const { trigger, name, state } = await checks();
		assert.deepEqual([trigger.kind, name], ["cron", "Checks of PR 12"]);
		assert.notEqual(state, null, "a change leaves what it remembers");
		const saved = Date.now();
		await b.wait(says("[data-automation-detail] h2", "Checks of PR 12"));
		assert.ok(Date.now() - saved < 2_000, "the new name shows at once");
		await b.click("[data-automation-pause]");
		await b.wait(says('[data-automations-group="pausedGroup"]', "Checks of PR 12"));
		await b.click("[data-automation-more]");
		await b.click("[data-automation-remove]");
		await b.wait(says("body", "Delete Checks of PR 12?"));
		await b.evaluate(
			`[...document.querySelectorAll('[role="dialog"] button, [role="alertdialog"] button')].find((each) => each.textContent === "Delete").click()`,
		);
		await b.wait(`document.querySelector(${JSON.stringify(ROW("Checks of PR 12"))}) === null`);
	});

	it("keeps what is written in one's Settings out of another's", BROWSER, async () => {
		const b = page.browser;
		const { thing: plants } = (await rows()).find(({ routine }) => bodyOf(routine.action).includes("the plants"))!;
		const { thing: brief } = (await rows()).find(({ routine }) => bodyOf(routine.action).includes("my calendar"))!;
		const settings = (thing: string) => `/at/w/${day}/t/${thing}/settings`;
		/** Goes there without loading the page anew, which would forget what is written. */
		const go = (path: string) =>
			b.evaluate(
				`(() => { history.pushState(null, "", ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent("popstate")); })()`,
			);
		await page.open(settings(plants));
		await b.wait(says(DETAIL, "Remind me to water the plants."));
		await b.click("[data-automation-edit]");
		await b.type('[data-automation-form] textarea[name="body"]', " All of them.");
		await go(settings(brief));
		await b.wait(says(DETAIL, "Look at my calendar"));
		await shot("settings-light");
		assert.equal(await b.evaluate(`document.querySelector("[data-automation-draft]") === null`), true);
		await go(settings(plants));
		await b.wait(says("[data-automation-draft]", "Go on editing"));
		await b.click("[data-automation-edit]");
		await b.wait(
			`document.querySelector('[data-automation-form] textarea[name="body"]').value.includes("All of them.")`,
		);
		await page.open("/?app=ronsanzone.wake.app");
	});

	it("makes one by hand, and by asking an agent", BROWSER, async () => {
		const b = page.browser;
		await b.click("[data-automations-new]");
		await b.wait(says("[data-automations-say]", "Set it up"));
		await shot("new-say-light");
		await b.click('[data-automations-way="form"]');
		await b.wait(says(AHEAD, "Next: "));
		await b.wait(`document.querySelector('[data-automation-form] [data-providers-picker="loading"]') === null`);
		await shot("new-light");
		await b.click('[data-automation-form] button[type="submit"]');
		await b.wait(says("[data-automation-form]", "Give it a name."));
		await b.type('[data-automation-form] input[name="name"]', "Tides");
		await b.type('[data-automation-form] textarea[name="body"]', "Say when the tide is high.");
		await b.click('[data-automation-form] button[type="submit"]');
		await b.wait(says(DETAIL, "Say when the tide is high."));
		await b.wait(`document.querySelector(${JSON.stringify(ROW("Tides"))}) !== null`);
		await b.click("[data-automations-new]");
		await b.click('[data-automations-way="say"]');
		await b.type("[data-automations-say] textarea", "Every day at 9, say hello.");
		await b.click("[data-automations-ask]");
		await b.wait(`document.querySelector("[data-automations]") === null`);
		await b.wait(says("body", "Every day at 9, say hello."));
	});

	it("changes one that is over, without a new time for it", BROWSER, async () => {
		const b = page.browser;
		const over = (await rows()).find(({ routine }) => routine.expires !== null)!.thing;
		await server(async (ctx) => {
			const store = await ctx.get(Automations, {});
			const row = (await store.read({ thing: over }, ctx))!;
			await store.clear({ thing: over }, ctx);
			const trigger = { kind: "once", at: "2026-12-01T10:00", zone: "UTC" } as const;
			await store.put({ ...row, routine: { ...row.routine, trigger, expires: null } }, ctx);
		});
		await page.open(`/-/${over}?app=ronsanzone.wake.app`);
		await b.wait(says("[data-automation-status]", "Completed"));
		await b.click("[data-automation-edit]");
		await b.wait(says(AHEAD, "It ran then."));
		await b.type('[data-automation-form] input[name="name"]', " again");
		await b.click('[data-automation-form] button[type="submit"]');
		await b.wait(says("[data-automation-detail] h2", "Send the invoice again"));
	});

	it("shows one whose session is archived, and restores that", BROWSER, async () => {
		const b = page.browser;
		await (await page.server.client(page.as, context)).root(async (ctx) => {
			const pi = withTicks(await ctx.get(Workspace, { workspace: PI_WORKSPACE }), "move")!;
			await pi.archiveWorkspace({ workspace: day, archived: true }, ctx);
		}, context);
		await page.open("/?app=ronsanzone.wake.app");
		await b.wait(says('[data-automations-group="waitingGroup"]', "Morning brief"));
		await b.click(ROW("Morning brief"));
		await b.wait(says(DETAIL, "Its session is archived"));
		await shot("archived-light");
		await b.click("[data-automation-restore]");
		await b.wait(says(DETAIL, "Needs a reply"));
	});

	it("makes one that is called, and shows where", BROWSER, async () => {
		const b = page.browser;
		await page.open("/-/new?app=ronsanzone.wake.app");
		await b.click('[data-automations-way="form"]');
		const pick = (text: string) =>
			b.evaluate(
				`[...document.querySelectorAll("[data-automation-form] button")].find((each) => each.textContent === ${JSON.stringify(text)}).click()`,
			);
		await b.wait(`document.querySelector("[data-automation-form]") !== null`);
		await pick("When called");
		await pick("Run a command");
		await b.wait(says(AHEAD, "an address of its own"));
		await b.type('[data-automation-form] input[name="name"]', "After a push");
		await b.type('[data-automation-form] textarea[name="body"]', 'echo "pushed: $AUTOMATION_EVENT"');
		await shot("event-form-light");
		await b.click('[data-automation-form] button[type="submit"]');
		await b.wait(says("[data-automation-address]", "/x/ronsanzone.wake/run/"));
		await b.wait(says("[data-automation-status]", "When its address is called"));
		const url = await b.evaluate<string>(
			`/http\\S+/.exec(document.querySelector("[data-automation-address]").innerText)[0]`,
		);
		assert.equal((await fetch(url.replace("localhost", "127.0.0.1"), { method: "POST", body: "main" })).status, 202);
		await b.wait(says(DETAIL, "pushed: main"));
		await shot("event-light");
		await b.click("[data-automation-renew]");
		await b.wait(says("body", "Make a new address?"));
		await b.evaluate(
			`[...document.querySelectorAll('[role="dialog"] button, [role="alertdialog"] button')].find((each) => each.textContent === "Make a new one").click()`,
		);
		await b.wait(`!${says("[data-automation-address]", url)}`);
		assert.equal((await fetch(url.replace("localhost", "127.0.0.1"), { method: "POST" })).status, 404);
	});

	it("stands beside its session's chat", BROWSER, async () => {
		const b = page.browser;
		await page.open(`/at/w/${day}`);
		await b.click("[data-automations-here]");
		await b.wait(says(PANE, "Morning brief"));
		assert.ok(!(await b.evaluate<boolean>(says(PANE, "Nightly backup"))), "only the session's own");
		await shot("pane-list-light");
		await b.click(`${PANE} ${ROW("Morning brief")}`);
		await b.wait(says(`${PANE} [data-automation-detail]`, "Needs a reply"));
		await shot("pane-detail-light");
		await b.colorScheme("dark");
		await shot("pane-detail-dark");
		await b.colorScheme("light");
		await b.click(`${PANE} [data-automation-edit]`);
		await b.wait(says(AHEAD, "Next: "));
		await shot("pane-edit-light");
		await b.click("[data-automation-cancel]");
	});

	it("is one screen at a time on a phone", BROWSER, async () => {
		const b = page.browser;
		await b.size(PHONE);
		await page.open("/?app=ronsanzone.wake.app");
		await b.wait(says("[data-automations]", "Morning brief"));
		await shot("phone-list");
		await b.click(ROW("Nightly backup"));
		await b.wait(says(DETAIL, "unauthorized (code 5)"));
		await shot("phone-failed");
		await b.back();
		await b.wait(`document.querySelector("[data-automations][data-open]") === null`);
		await b.click(ROW("Morning brief"));
		await b.wait(says(DETAIL, "Needs a reply"));
		await shot("phone-detail");
		await b.click("[data-automation-edit]");
		await b.wait(says(AHEAD, "Next: "));
		await shot("phone-edit");
	});
});
