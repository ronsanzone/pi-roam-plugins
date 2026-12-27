// Choosing a project's icon: "Change icon…" in its rail row's menu opens a small sheet with the glyphs, the colours and
// the way back to the folder. A choice is kept at once, as the person's own mark on the project (`IconMark`), so the
// row beside the sheet shows it as it is made.
import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import { MyMarks, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ErrorLine, ImageIcon, RowSheet, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailRow, CodingRailSection, RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import { type CSSProperties, type FocusEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { IconMark } from "./contract.ts";
import { Folder, Glyph, ProjectRowIcon, Swatch } from "./glyph.tsx";
import styles from "./glyphs.module.css";
import {
	COLORS,
	COLUMNS,
	type ColorName,
	GLYPHS,
	type GlyphName,
	gridStep,
	type ProjectIcon,
	readIcon,
	writeIcon,
} from "./glyphs.ts";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";

const NO_READ = [] as const;

const GLYPH_NAME = {
	rocket: "glyphRocket",
	flask: "glyphFlask",
	book: "glyphBook",
	wrench: "glyphWrench",
	bug: "glyphBug",
	leaf: "glyphLeaf",
	bolt: "glyphBolt",
	heart: "glyphHeart",
	star: "glyphStar",
	house: "glyphHouse",
	globe: "glyphGlobe",
	chip: "glyphChip",
	prompt: "glyphPrompt",
	bubble: "glyphBubble",
	camera: "glyphCamera",
	note: "glyphNote",
	chart: "glyphChart",
	key: "glyphKey",
	cup: "glyphCup",
	flag: "glyphFlag",
	cube: "glyphCube",
	pi: "glyphPi",
	robot: "glyphRobot",
	cloud: "glyphCloud",
	moon: "glyphMoon",
	sun: "glyphSun",
	flame: "glyphFlame",
	gem: "glyphGem",
	lock: "glyphLock",
	tree: "glyphTree",
	ghost: "glyphGhost",
	bell: "glyphBell",
} as const satisfies Record<GlyphName, string>;

const COLOR_NAME = {
	accent: "colorAccent",
	coral: "colorCoral",
	green: "colorGreen",
	amber: "colorAmber",
	violet: "colorViolet",
	grey: "colorGrey",
} as const satisfies Record<ColorName, string>;

/** A group's choices in rows of `count` (`glyphs.module.css`). */
const inRowsOf = (count: number) => ({ "--projects-icon-columns": count }) as CSSProperties;

/**
 * Brings the keyboard's focus, as it enters a group from outside it, to the choice made there: a group of one choice
 * is entered on what is chosen. The control itself keeps its way in on its first choice, or the one last focused.
 */
function enterOnChosen(event: FocusEvent<HTMLDivElement>): void {
	const group = event.currentTarget;
	// A DOM event's targets: a trust boundary of the browser's.
	const { target, relatedTarget } = event;
	if (!(target instanceof HTMLElement) || (relatedTarget instanceof Node && group.contains(relatedTarget))) return;
	const chosen = group.querySelector<HTMLElement>('[aria-pressed="true"]');
	// The keyboard's focus alone: a press with the mouse stays on what it pressed.
	if (chosen !== null && chosen !== target && target.matches(":focus-visible")) chosen.focus();
}

/** The project whose icon is asked for, and what had the focus when it was: the item pressed in the row's menu. */
type Asked = {
	readonly project: WorkspaceId;
	readonly name: string;
	readonly icon: ProjectIcon | undefined;
	readonly from: Element | null;
};

/** Keeps the picker within reach of the rail's menu item, which has no hooks of its own. */
let ask: ((asked: Asked) => void) | undefined;

/** How long the picker waits for the menu it was asked from to go, before it opens over it. */
const MENU_GONE_WITHIN = 1_000;
/** How long it then waits for the focus the menu gives back. */
const FOCUS_BACK_WITHIN = 300;

/**
 * Calls `open` once the menu or sheet `from` was pressed in is gone and has given the focus back (to its ⋯, or to the
 * row a key opened it from). The rail closes a menu after its item ran, as it fades out: a sheet opened before that
 * would lose the focus to the row behind it, and on a phone would be closed with the row's own sheet. The focus the
 * menu gives back is also where the picker's close returns it. Answers what stops the wait.
 */
function afterMenu(from: Element | null, open: () => void): () => void {
	const menu = from?.closest('[role="menu"], [role="dialog"]') ?? null;
	const started = performance.now();
	let gone: number | undefined;
	let frame = requestAnimationFrame(function look(now) {
		const there = menu?.isConnected === true;
		if (!there) gone ??= now;
		const waiting = there
			? now - started < MENU_GONE_WITHIN
			: document.activeElement === document.body && now - (gone ?? now) < FOCUS_BACK_WITHIN;
		if (waiting) frame = requestAnimationFrame(look);
		else open();
	});
	return () => cancelAnimationFrame(frame);
}

/**
 * The picker's place in the rail, which stays mounted for the app's whole life: it draws nothing until a row's menu
 * asks.
 */
function IconPickerHost() {
	const [asked, setAsked] = useState<Asked>();
	const [shown, setShown] = useState<Asked>();
	useEffect(() => {
		ask = setAsked;
		return () => {
			if (ask === setAsked) ask = undefined;
		};
	}, []);
	useEffect(() => {
		if (asked === undefined) return;
		return afterMenu(asked.from, () => {
			setAsked(undefined);
			setShown(asked);
		});
	}, [asked]);
	return shown === undefined ? null : (
		<IconPicker asked={shown} key={shown.project} onClose={() => setShown(undefined)} />
	);
}

/**
 * The picker of one project, in a row's sheet: a small modal on a desktop, a bottom sheet on a phone, its head the
 * project's name with the icon as chosen so far.
 */
function IconPicker({
	asked: { project, name, icon: first },
	onClose,
}: {
	readonly asked: Asked;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction();
	const [icon, setIcon] = useState(first);
	// What the server has, to go back to when it refuses a choice; and the newest choice not sent yet. One call is out
	// at a time, so the last choice of several made quickly is the one that stays.
	const kept = useRef(first);
	const next = useRef<{ readonly icon: ProjectIcon | undefined }>(undefined);
	const sending = useRef(false);
	const done = useRef<HTMLButtonElement>(null);
	const glyphsLabel = useId();
	const colorsLabel = useId();
	const choose = async (chosen: ProjectIcon | undefined) => {
		if (marks === undefined) return;
		setIcon(chosen);
		next.current = { icon: chosen };
		if (sending.current) return;
		sending.current = true;
		while (next.current !== undefined) {
			const { icon: value } = next.current;
			next.current = undefined;
			const sent = await action.overlap((ctx) =>
				marks.set({ workspace: project, row: project, mark: IconMark.name, value: writeIcon(value) }, ctx),
			);
			if (sent.kind === "failed") {
				// A choice made meanwhile is still tried; without one the picker shows what is kept.
				if (next.current === undefined) setIcon(kept.current);
			} else kept.current = value;
		}
		sending.current = false;
	};
	// The preview in the sheet's head, a component of its own as the sheet asks for one.
	const Preview = useMemo(
		() =>
			function Preview() {
				return icon === undefined ? <Folder open="never" /> : <Glyph icon={icon} />;
			},
		[icon],
	);
	const color = icon?.color ?? COLORS[0];
	const failure = hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? hold.why : undefined;
	return (
		<RowSheet
			data={{ "data-projects-icon-picker": project }}
			Icon={Preview}
			line={
				<span data-projects-icon-choice="">
					{icon === undefined ? t("iconFolder") : `${t(GLYPH_NAME[icon.glyph])} · ${t(COLOR_NAME[icon.color])}`}
				</span>
			}
			onClose={onClose}
			title={t("iconFor", name)}
		>
			{({ close }) => (
				<div aria-busy={action.pending || undefined} className={styles.picker}>
					<div className={styles.group}>
						<span className={styles.label} id={glyphsLabel}>
							{t("iconGlyph")}
						</span>
						<SegmentedControl.Root<GlyphName>
							aria-labelledby={glyphsLabel}
							className={styles.choices}
							data-projects-glyphs=""
							disabled={marks === undefined}
							onFocus={enterOnChosen}
							// The control knows one row: Left and Right. Up, Down, Home and End move by the grid it is wrapped into.
							onKeyDown={(event) => {
								if (event.altKey || event.metaKey || event.shiftKey) return;
								const choices = [...event.currentTarget.querySelectorAll<HTMLElement>("button")];
								const at = choices.findIndex((each) => each.matches(":focus"));
								const to =
									at === -1 ? undefined : gridStep(event.key, at, choices.length, COLUMNS, event.ctrlKey);
								if (to === undefined) return;
								// Handled here, also where the focus stays put: the page doesn't scroll, the control doesn't move it.
								event.preventDefault();
								event.preventBaseUIHandler();
								choices[to]?.focus();
							}}
							style={inRowsOf(COLUMNS)}
							// Pressing the chosen one again asks for none: it stays, "Use the folder" is the way back.
							onValueChange={([glyph]) => {
								if (glyph !== undefined) void choose({ glyph, color });
							}}
							value={icon === undefined ? [] : [icon.glyph]}
						>
							{GLYPHS.map((glyph) => (
								<SegmentedControl.Item
									aria-label={t(GLYPH_NAME[glyph])}
									className={styles.choice}
									key={glyph}
									value={glyph}
								>
									<Glyph icon={{ glyph, color }} />
								</SegmentedControl.Item>
							))}
						</SegmentedControl.Root>
					</div>
					<div className={styles.group}>
						<span className={styles.label} id={colorsLabel}>
							{t("iconColor")}
						</span>
						<SegmentedControl.Root<ColorName>
							aria-labelledby={colorsLabel}
							className={styles.choices}
							data-projects-colors=""
							// A colour is a glyph's: the folder has the rail's own.
							disabled={marks === undefined || icon === undefined}
							onFocus={enterOnChosen}
							onValueChange={([chosen]) => {
								if (chosen !== undefined && icon !== undefined)
									void choose({ glyph: icon.glyph, color: chosen });
							}}
							style={inRowsOf(COLORS.length)}
							value={icon === undefined ? [] : [icon.color]}
						>
							{COLORS.map((each) => (
								<SegmentedControl.Item
									aria-label={t(COLOR_NAME[each])}
									className={styles.choice}
									key={each}
									value={each}
								>
									<Swatch color={each} />
								</SegmentedControl.Item>
							))}
						</SegmentedControl.Root>
					</div>
					<ErrorLine text={action.error ?? failure} />
					<div className={styles.buttons}>
						<Button
							data-projects-icon-folder=""
							disabled={marks === undefined || icon === undefined}
							hierarchy="tertiary"
							onClick={() => {
								// It turns off once pressed, and a button turned off loses the keyboard: Done takes it first.
								done.current?.focus();
								void choose(undefined);
							}}
						>
							{t("useFolder")}
						</Button>
						{/* Done never waits: a choice still on its way is kept all the same. */}
						<output className={styles.status}>
							{action.pending ? <span className={styles.saving}>{t("iconSaving")}</span> : null}
						</output>
						<Button data-projects-icon-done="" onClick={close} ref={done}>
							{t("iconDone")}
						</Button>
					</div>
				</div>
			)}
		</RowSheet>
	);
}

/** "Change icon…" on a project's row, right after Rename. */
const CHANGE_ICON: RailAction = {
	id: projectsPlugin.id("change-icon"),
	title: messages.message("changeIcon"),
	order: 31,
	icon: ImageIcon,
	run: async (row) => {
		if (row.kind !== "workspace" || row.presence.kind !== "present") return;
		ask?.({
			project: row.workspace,
			name: row.name,
			icon: readIcon(row.presence.marks[IconMark.name]),
			from: document.activeElement,
		});
	},
};

/** A project's row in the rail: its icon, and the menu item that changes it. */
export const PROJECT_ROW: CodingRailRow = { kind: Project.name, icon: ProjectRowIcon, actions: [CHANGE_ICON] };

/** After everything the rail lists: it has no rows of its own. */
export const ICON_PICKER: CodingRailSection = {
	slot: "body",
	part: projectsPlugin.id("icon-picker"),
	order: 99,
	component: IconPickerHost,
};
