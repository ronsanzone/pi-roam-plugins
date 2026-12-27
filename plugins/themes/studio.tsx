// A draft's view: two frames of the person's own page, in the draft and in what it is compared to; every colour of the
// side shown, with what Pi draws in its place and why; and the comments. The draft is the same for everyone who has it
// open; the side shown, what it is compared to and the colour picked are each person's own.

import { IconButton, Modal, SegmentedControl } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import {
	CloseIcon,
	ErrorLine,
	type MakeProps,
	OpenInFullIcon,
	PickRow,
	plugin,
	RefreshIcon,
	RowList,
	type ThingViewProps,
	useAction,
	useMakeState,
	useMessages,
	usePageSlot,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { CommandScopeProvider, useOverlayCommandScope } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { AskAgent } from "./ask-agent.tsx";
import { type Beside, onSide, useBeside } from "./beside.ts";
import { type ColorName, withColor } from "./colors.ts";
import { type DraftInput, type DraftKind, type Side, View } from "./contract.ts";
import { messages } from "./messages.ts";
import { copyPage, isLoading, type PageCopy, STUDIO } from "./page-copy.ts";
import { Pick } from "./pick.tsx";
import styles from "./studio.module.css";
import { Changes } from "./studio-changes.tsx";
import { ColorDetail, ColorList } from "./studio-colors.tsx";
import { Comments } from "./studio-comments.tsx";
import { THEMES, themeOf, themesOf } from "./themes/catalogue.ts";
import type { ThemeData } from "./themes/theme.ts";
import { TwinFrame } from "./twin-frame.tsx";

export const STUDIO_READ = ["draft", "changes"] as const;

/** What each person looks at on each draft, in this browser: it outlasts another tab in its place, and a reload. */
const Looking = plugin("ronsanzone.themes").pageSlot<Static<typeof View>>("looking", {
	initial: { side: null, beside: null, samples: false, color: "accent" },
	stored: { version: 1, schema: View },
});

/** How long a colour rests before it is saved: a colour picker gives one at every move. */
const SAVE_MS = 250;

/** The least width a page is laid out in: in a pane, a desktop's sidebar and chat; in the whole window, true size. */
const PANE_WIDTH = 720;
const FULL_WIDTH = 560;

/** The sheet of the frames in the whole window. */
const FULL = "full";

type Trying = { readonly side: Side; readonly name: ColorName; readonly value: string };

const optionsOf = (themes: readonly ThemeData[]) => themes.map(({ id, name }) => ({ value: id, label: name }));

export function Studio({ held, workspace, thing }: ThingViewProps<typeof DraftKind, typeof STUDIO_READ>) {
	const { t } = useMessages(messages);
	const { draft, changes } = held.data;
	const { edit, discuss } = held.can;
	const [looking, look] = usePageSlot(Looking, thing);
	const side: Side = looking.side ?? (draft.dark === null && draft.light !== null ? "light" : "dark");
	const name = looking.color;
	const see = (next: Partial<typeof looking>) => look((now) => ({ ...now, ...next }));
	const action = useAction(held);

	// A colour as it is being picked: in the frame at once, in the draft once it rests.
	const [trying, setTrying] = useState<Trying>();
	const save = useEffectEvent(async (now: Trying) => {
		if (edit === undefined) return;
		await action.overlap((ctx) => edit.setColor({ side: now.side, color: now.name, value: now.value }, ctx));
		setTrying((latest) => (latest === now ? undefined : latest));
	});
	const waiting = useRef<Trying>(undefined);
	useEffect(() => {
		if (trying === undefined) return;
		waiting.current = trying;
		const timer = setTimeout(() => {
			waiting.current = undefined;
			void save(trying);
		}, SAVE_MS);
		return () => clearTimeout(timer);
	}, [trying]);
	/** Saves what still waits, before another colour takes its place. */
	const settle = useEffectEvent(() => {
		const now = waiting.current;
		waiting.current = undefined;
		if (now !== undefined) void save(now);
	});
	useEffect(() => () => settle(), []);
	const pick = (next: ColorName) => {
		settle();
		see({ color: next });
	};
	const show = (next: Side) => {
		settle();
		see({ side: next, beside: looking.beside === null ? null : onSide(looking.beside, next, groups) });
	};

	const saved = draft[side];
	const theme = saved !== null && trying?.side === side ? withColor(saved, trying.name, trying.value) : saved;

	const { groups, beside, name: draftName } = useBeside({ workspace, thing }, draft, side, looking.beside);

	// `undefined` until the page beside is there whole, so its copy has no placeholders; `null`: nothing to copy.
	const [copy, setCopy] = useState<PageCopy | null>();
	const copyNow = () => setCopy(copyPage() ?? null);
	const firstCopy = useEffectEvent(copyNow);
	useEffect(() => {
		let waits = isLoading() ? 40 : 0;
		if (waits === 0) return firstCopy();
		const timer = setInterval(() => {
			waits -= 1;
			if (waits > 0 && isLoading()) return;
			clearInterval(timer);
			firstCopy();
		}, 250);
		return () => clearInterval(timer);
	}, []);
	// The frames follow what the person scrolls on the page beside them.
	useEffect(() => {
		if (copy === null || copy === undefined) return;
		const scrolled = ({ target }: Event) => {
			if (target instanceof Element) copy.follow(target);
		};
		document.addEventListener("scroll", scrolled, { capture: true, passive: true });
		return () => document.removeEventListener("scroll", scrolled, { capture: true });
	}, [copy]);
	const page = looking.samples ? null : copy;
	const sheet = useSheet();

	const openOn = (color: ColorName) =>
		draft.comments.filter(({ about, resolved }) => !resolved && about?.side === side && about.color === color).length;

	const bar = (end: ReactNode) => (
		<div className={styles.bar}>
			<SegmentedControl.Root
				aria-label={t("side")}
				onValueChange={([next]) => {
					if (next !== undefined) show(next as Side);
				}}
				value={[side]}
			>
				<SegmentedControl.Item value="light">{t("light")}</SegmentedControl.Item>
				<SegmentedControl.Item value="dark">{t("dark")}</SegmentedControl.Item>
			</SegmentedControl.Root>
			<div className={styles.beside}>
				<Pick
					groups={groups}
					label={t("compareWith")}
					onPick={(value) => see({ beside: value })}
					value={beside.value}
				/>
			</div>
			<SegmentedControl.Root
				aria-label={t("framesShow")}
				onValueChange={([next]) => {
					if (next !== undefined) see({ samples: next === "samples" });
				}}
				value={[page === null ? "samples" : "page"]}
			>
				<SegmentedControl.Item disabled={copy === null} value="page">
					{t("yourPage")}
				</SegmentedControl.Item>
				<SegmentedControl.Item value="samples">{t("samples")}</SegmentedControl.Item>
			</SegmentedControl.Root>
			<div className={styles.end}>
				<IconButton
					aria-label={t("copyAgain")}
					data-themes-copy=""
					onClick={copyNow}
					title={`${t("copyAgain")}. ${t("copyMeans")}`}
				>
					<RefreshIcon />
				</IconButton>
				{end}
			</div>
			{copy === null ? <p>{t("noCopy")}</p> : null}
		</div>
	);
	const frames = (least: number) => (
		<div className={styles.frames}>
			<Framed beside={{ label: t("draftSide", side), theme }} copy={page} least={least} />
			<Framed beside={beside} copy={page} least={least} />
		</div>
	);

	return (
		<div className={styles.studio} {...{ [STUDIO]: "" }}>
			{bar(
				<IconButton aria-label={t("full")} data-themes-full="" onClick={() => sheet.open(FULL)} title={t("full")}>
					<OpenInFullIcon />
				</IconButton>,
			)}
			{frames(PANE_WIDTH)}
			{sheet.isOpen(FULL) ? (
				<Full close={sheet.close}>
					{bar(
						<IconButton aria-label={t("close")} data-themes-close="" onClick={sheet.close} title={t("close")}>
							<CloseIcon />
						</IconButton>,
					)}
					{frames(FULL_WIDTH)}
				</Full>
			) : null}
			<div className={styles.workbench}>
				{theme === null ? null : <ColorList name={name} onPick={pick} openOn={openOn} theme={theme} />}
				<div className={styles.side}>
					{theme !== null ? (
						<ColorDetail
							name={name}
							onChange={edit === undefined ? undefined : (value) => setTrying({ side, name, value })}
							theme={theme}
						/>
					) : (
						<div className={styles.empty}>
							<p>{t("isEmpty", side)}</p>
							{edit === undefined ? null : (
								<Pick
									label={t("fillFrom")}
									onPick={(id) => {
										const start = themeOf(id);
										void action.run((ctx) => edit.setSide({ side, theme: start }, ctx));
									}}
									groups={[
										{
											label: t(side === "light" ? "lightThemes" : "darkThemes"),
											options: optionsOf(themesOf[side]),
										},
									]}
									value={null}
								/>
							)}
						</div>
					)}
					<ErrorLine text={action.error} />
					{edit === undefined ? null : <Changes changes={changes} edit={edit} />}
					<Comments
						ask={<AskAgent comments={draft.comments} draft={{ workspace, thing }} name={draftName} />}
						about={theme === null ? null : { side, color: name }}
						comments={draft.comments}
						discuss={discuss}
						onShow={(about) => {
							show(about.side);
							pick(about.color);
						}}
					/>
				</div>
			</div>
		</div>
	);
}

function Framed(props: {
	readonly beside: Omit<Beside, "value">;
	readonly copy: PageCopy | null | undefined;
	readonly least: number;
}) {
	const {
		beside: { label, theme },
		copy,
		least,
	} = props;
	const { t } = useMessages(messages);
	return (
		<figure className={styles.framed}>
			<figcaption>{label}</figcaption>
			{theme === null ? (
				<p className={styles.noFrame}>{t("noSide")}</p>
			) : copy === undefined ? (
				<div className={styles.box} style={{ background: theme.background }} />
			) : (
				<TwinFrame copy={copy} least={least} theme={theme} title={t("copyOf", label)} />
			)}
		</figure>
	);
}

/** The frames in the whole window, a sheet: Back and Escape close it. */
function Full({ children, close }: { readonly children: ReactNode; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const scope = useOverlayCommandScope();
	return (
		<Modal.Root
			onOpenChange={(open) => {
				if (!open) close();
			}}
			open
		>
			<Modal.Portal>
				<Modal.Viewport className={styles.fullPlace}>
					<Modal.Popup aria-label={t("full")} className={styles.full} data-themes-whole="" ref={scope.ref}>
						<CommandScopeProvider scope={scope}>{children}</CommandScopeProvider>
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

/** The make form: the theme a draft starts from. */
export function DraftMake({ onState, prefill }: MakeProps<Static<typeof DraftInput>>) {
	const { t } = useMessages(messages);
	const [from, setFrom] = useState<string>(prefill?.from ?? "waffle-cat");
	useMakeState(onState, () => ({ kind: "ready", input: from === "" ? {} : { from: themeOf(from).id } }), [from]);
	return (
		<RowList>
			<PickRow
				data={{ "data-themes-from": "" }}
				description={t("startMeans")}
				label={t("startFrom")}
				onPick={setFrom}
				options={[{ value: "", label: t("nothing") }, ...optionsOf(THEMES)]}
				value={from}
			/>
		</RowList>
	);
}
