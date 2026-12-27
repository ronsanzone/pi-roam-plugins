// A draft's view. It opens for choosing: two large frames of the person's own page, in the draft and in what it is
// compared to, which they go through one by one. Editing opens the rest: every colour of the side shown, with what Pi
// draws in its place and why, the changes and the comments. The draft is the same for everyone who has it
// open; the side shown, what it is compared to and the colour picked are each person's own.

import { Button, IconButton, Modal, SegmentedControl } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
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
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { AskAgent } from "./ask-agent.tsx";
import { type Commented, useBeside } from "./beside.ts";
import { type ColorName, withColor } from "./colors.ts";
import { type DraftInput, type DraftKind, type Side, View } from "./contract.ts";
import { useLook } from "./look.tsx";
import { messages } from "./messages.ts";
import { copyPage, isLoading, type PageCopy, STUDIO } from "./page-copy.ts";
import { Pick } from "./pick.tsx";
import styles from "./studio.module.css";
import { Changes } from "./studio-changes.tsx";
import { ColorDetail, ColorList } from "./studio-colors.tsx";
import { Comments, Remark } from "./studio-comments.tsx";
import { DEFAULT_PAIR, themeOf, themesOf, WEARABLES } from "./themes/catalogue.ts";
import type { ThemeData } from "./themes/theme.ts";
import { TwinFrame } from "./twin-frame.tsx";

export const STUDIO_READ = ["draft", "changes"] as const;

/** What each person looks at on each draft, in this browser: it outlasts another tab in its place, and a reload. */
const Looking = plugin("ronsanzone.themes").pageSlot<Static<typeof View>>("looking", {
	initial: { side: null, beside: null, editing: false, samples: false, color: "accent" },
	stored: { version: 2, schema: View },
});

/** How long a colour rests before it is saved: a colour picker gives one at every move. */
const SAVE_MS = 250;

/** The least width a page is laid out in: in a pane, a desktop's sidebar and chat; in the whole window, true size. */
const PANE_WIDTH = 720;
const FULL_WIDTH = 560;

/** The sheet of the frames in the whole window. */
const FULL = "full";

type Trying = { readonly side: Side; readonly name: ColorName; readonly value: string };

const optionsOf = (themes: readonly { readonly id: string; readonly name: string }[]) =>
	themes.map(({ id, name }) => ({ value: id, label: name }));

export function Studio({ held, workspace, thing }: ThingViewProps<typeof DraftKind, typeof STUDIO_READ>) {
	const { t } = useMessages(messages);
	const { draft, changes } = held.data;
	const { edit, discuss } = held.can;
	const [looking, look] = usePageSlot(Looking, thing);
	// First the side the person's own page shows, where the draft has it.
	const { shown } = useLook();
	const side: Side = looking.side ?? (draft[shown] !== null ? shown : draft.light !== null ? "light" : "dark");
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
		see({ side: next });
	};

	const saved = draft[side];
	const theme = saved !== null && trying?.side === side ? withColor(saved, trying.name, trying.value) : saved;

	const { groups, beside, steps, name: draftName } = useBeside({ workspace, thing }, draft, side, looking.beside);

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
	const { editing } = looking;
	const page = editing && looking.samples ? null : copy;
	const sheet = useSheet();

	const openOn = (color: ColorName) =>
		draft.comments.filter(({ about, resolved }) => !resolved && about?.side === side && about.color === color).length;

	const step = (by: 1 | -1) => {
		if (steps.length < 2) return;
		const at = steps.indexOf(beside.value);
		const next = at < 0 ? (by === 1 ? 0 : steps.length - 1) : (at + by + steps.length) % steps.length;
		see({ beside: steps[next]! });
	};
	/** Left and Right go through the themes, wherever they do nothing else. */
	const stepped = (event: KeyboardEvent<HTMLElement>) => {
		const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key] as 1 | -1 | undefined;
		const target = event.target as Element;
		if (by === undefined || event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey) return;
		if (!event.currentTarget.contains(target) || target.closest("textarea, [aria-pressed]") !== null) return;
		event.preventDefault();
		step(by);
	};
	const next = useRef<HTMLButtonElement>(null);

	const sides = (
		<SegmentedControl.Root
			aria-label={t("side")}
			onValueChange={([chosen]) => {
				if (chosen !== undefined) show(chosen as Side);
			}}
			value={[side]}
		>
			<SegmentedControl.Item value="light">{t("light")}</SegmentedControl.Item>
			<SegmentedControl.Item value="dark">{t("dark")}</SegmentedControl.Item>
		</SegmentedControl.Root>
	);
	const place = steps.indexOf(beside.value);
	const choice = (whole: boolean) => {
		const pick = (
			<Pick
				groups={groups}
				label={t("compareWith")}
				onPick={(value) => see({ beside: value })}
				value={beside.value}
			/>
		);
		if (steps.length < 2) return pick;
		return (
			<>
				<IconButton
					aria-label={t("previous")}
					data-themes-previous=""
					onClick={() => step(-1)}
					title={t("previous")}
				>
					<ChevronLeftIcon />
				</IconButton>
				{pick}
				<IconButton
					aria-label={t("next")}
					data-themes-next=""
					onClick={() => step(1)}
					ref={whole ? next : undefined}
					title={t("next")}
				>
					<ChevronRightIcon />
				</IconButton>
				{place < 0 ? null : (
					<small className={styles.place}>{t("placeOf", String(place + 1), String(steps.length))}</small>
				)}
			</>
		);
	};
	const mine = { thing, name: draftName, comments: draft.comments, discuss };
	const frames = (whole: boolean) => {
		const shared = { copy: page, least: whole ? FULL_WIDTH : PANE_WIDTH };
		const remark = (of: Commented | undefined) =>
			whole && of?.discuss !== undefined ? <Remark key={of.thing} of={of} workspace={workspace} /> : null;
		return (
			<div className={styles.frames}>
				<Framed
					{...shared}
					empty={t("noSide", draftName, side)}
					label={draftName}
					remark={remark(mine)}
					theme={theme}
				>
					<strong className={styles.draft}>{draftName}</strong>
				</Framed>
				<Framed {...shared} empty="" label={beside.label} remark={remark(beside.of)} theme={beside.theme}>
					{choice(whole)}
				</Framed>
			</div>
		);
	};
	const workbench = (
		<>
			<div className={styles.shown}>
				<SegmentedControl.Root
					aria-label={t("framesShow")}
					density="compact"
					onValueChange={([chosen]) => {
						if (chosen !== undefined) see({ samples: chosen === "samples" });
					}}
					value={[page === null ? "samples" : "page"]}
				>
					<SegmentedControl.Item disabled={copy === null} value="page">
						{t("yourPage")}
					</SegmentedControl.Item>
					<SegmentedControl.Item value="samples">{t("samples")}</SegmentedControl.Item>
				</SegmentedControl.Root>
				<IconButton
					aria-label={t("copyAgain")}
					data-themes-copy=""
					onClick={copyNow}
					title={`${t("copyAgain")}. ${t("copyMeans")}`}
				>
					<RefreshIcon />
				</IconButton>
			</div>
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
											label: t("themes"),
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
		</>
	);

	const hint = copy === null ? <p className={styles.hint}>{t("noCopy")}</p> : null;

	return (
		<div className={styles.studio} data-editing={editing || undefined} {...{ [STUDIO]: "" }}>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: the keys pressed on the controls inside. */}
			<div className={styles.choosing} onKeyDown={stepped}>
				<div className={styles.bar}>
					{sides}
					<div className={styles.end}>
						<Button
							data-themes-full=""
							hierarchy="secondary"
							iconStart={<OpenInFullIcon />}
							onClick={() => sheet.open(FULL)}
						>
							{t("full")}
						</Button>
						<Button
							data-themes-edit=""
							hierarchy={editing ? "primary" : "secondary"}
							onClick={() => {
								settle();
								see({ editing: !editing });
							}}
						>
							{t(editing ? "done" : edit === undefined ? "details" : "edit")}
						</Button>
					</div>
				</div>
				{hint}
				{frames(false)}
			</div>
			{sheet.isOpen(FULL) ? (
				<Full close={sheet.close} focus={next} onKeyDown={stepped}>
					<div className={styles.bar}>
						{sides}
						<div className={styles.end}>
							<IconButton aria-label={t("close")} data-themes-close="" onClick={sheet.close} title={t("close")}>
								<CloseIcon />
							</IconButton>
						</div>
					</div>
					{hint}
					{frames(true)}
				</Full>
			) : null}
			{editing ? workbench : null}
		</div>
	);
}

function Framed(props: {
	readonly theme: ThemeData | null;
	readonly copy: PageCopy | null | undefined;
	readonly least: number;
	readonly label: string;
	/** What stands in the place of a side that is empty. */
	readonly empty: string;
	readonly remark: ReactNode;
	/** What the frame shows, in its heading's place. */
	readonly children: ReactNode;
}) {
	const { theme, copy, least, label, empty, remark, children } = props;
	const { t } = useMessages(messages);
	return (
		<figure className={styles.framed}>
			<figcaption>
				{children}
				{remark}
			</figcaption>
			{theme === null ? (
				<p className={styles.noFrame}>{empty}</p>
			) : copy === undefined ? (
				<div className={styles.box} style={{ background: theme.background }} />
			) : (
				<TwinFrame copy={copy} least={least} theme={theme} title={t("copyOf", label)} />
			)}
		</figure>
	);
}

/** The frames in the whole window, a sheet: Back and Escape close it. */
function Full(props: {
	readonly children: ReactNode;
	readonly close: () => void;
	readonly focus: RefObject<HTMLButtonElement | null>;
	readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}) {
	const { children, close, focus, onKeyDown } = props;
	const { t } = useMessages(messages);
	const scope = useOverlayCommandScope();
	return (
		<Modal.Root
			onOpenChange={(open, details) => {
				if (open) return;
				// Escape in the box of a comment closes that alone.
				if (details.reason === "escape-key" && document.activeElement?.closest("[data-themes-remark-box]"))
					details.cancel();
				else close();
			}}
			open
		>
			<Modal.Portal>
				<Modal.Viewport className={styles.fullPlace}>
					<Modal.Popup
						aria-label={t("full")}
						className={styles.full}
						data-themes-whole=""
						initialFocus={focus}
						onKeyDown={onKeyDown}
						ref={scope.ref}
					>
						<CommandScopeProvider scope={scope}>{children}</CommandScopeProvider>
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

/** The make form: the pair or the theme a draft starts from. */
export function DraftMake({ onState, prefill }: MakeProps<Static<typeof DraftInput>>) {
	const { t } = useMessages(messages);
	const [from, setFrom] = useState<string>(prefill?.from ?? DEFAULT_PAIR.id);
	useMakeState(onState, () => ({ kind: "ready", input: from === "" ? {} : { from } }), [from]);
	return (
		<RowList>
			<PickRow
				data={{ "data-themes-from": "" }}
				description={t("startMeans")}
				label={t("startFrom")}
				onPick={setFrom}
				options={[{ value: "", label: t("nothing") }, ...optionsOf(WEARABLES)]}
				value={from}
			/>
		</RowList>
	);
}
