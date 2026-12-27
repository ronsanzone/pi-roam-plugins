// A draft's view: two frames of the person's own page, in the draft and in what it is compared to; every colour of the
// side shown, with what Pi draws in its place and why; and the comments. The draft is the same for everyone who has it
// open; the side shown, what it is compared to and the colour picked are each person's own.

import { IconButton, SegmentedControl } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type MakeProps,
	PickRow,
	RefreshIcon,
	RowList,
	type ThingViewProps,
	useAction,
	useMakeState,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { type ColorName, withColor } from "./colors.ts";
import type { DraftInput, DraftKind, Side } from "./contract.ts";
import { messages } from "./messages.ts";
import { copyPage, type PageCopy, STUDIO } from "./page-copy.ts";
import { Pick } from "./pick.tsx";
import styles from "./studio.module.css";
import { ColorDetail, ColorList } from "./studio-colors.tsx";
import { Comments } from "./studio-comments.tsx";
import { DEFAULT_THEME, THEMES, themeOf, themesOf } from "./themes/catalogue.ts";
import type { ThemeData } from "./themes/theme.ts";
import { TwinFrame } from "./twin-frame.tsx";

export const STUDIO_READ = ["draft"] as const;

/** How long a colour rests before it is saved: a colour picker gives one at every move. */
const SAVE_MS = 250;

type Trying = { readonly side: Side; readonly name: ColorName; readonly value: string };

const optionsOf = (themes: readonly ThemeData[]) => themes.map(({ id, name }) => ({ value: id, label: name }));

export function Studio({ held }: ThingViewProps<typeof DraftKind, typeof STUDIO_READ>) {
	const { t } = useMessages(messages);
	const { draft } = held.data;
	const { edit, discuss } = held.can;
	const [side, setSide] = useState<Side>(draft.dark === null && draft.light !== null ? "light" : "dark");
	const other: Side = side === "light" ? "dark" : "light";
	const [name, setName] = useState<ColorName>("accent");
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
		setName(next);
	};
	const show = (next: Side) => {
		settle();
		setSide(next);
	};

	const saved = draft[side];
	const theme = saved !== null && trying?.side === side ? withColor(saved, trying.name, trying.value) : saved;

	// What the draft stands beside: what the person picked, else what it started from, else its other side.
	const [picked, setPicked] = useState<string>();
	const first =
		draft.from !== null && themeOf(draft.from).appearance === side
			? draft.from
			: draft[other] === null
				? DEFAULT_THEME[side]
				: "other";
	const beside = picked ?? first;
	const compared = beside === "other" ? draft[other] : themeOf(beside);
	const otherName = t("draftSide", other);

	const [copy, setCopy] = useState<PageCopy>();
	const [samples, setSamples] = useState(false);
	const page = samples ? undefined : copy;
	// Before the first paint of the studio's frames, once everything beside it stands.
	useLayoutEffect(() => setCopy(copyPage()), []);

	const openOn = (color: ColorName) =>
		draft.comments.filter(({ about, resolved }) => !resolved && about?.side === side && about.color === color).length;

	return (
		<div className={styles.studio} {...{ [STUDIO]: "" }}>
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
				<Pick
					label={t("compareWith")}
					onPick={setPicked}
					options={[{ value: "other", label: otherName }, ...optionsOf(THEMES)]}
					value={beside}
				/>
			</div>
			<div className={styles.frames}>
				<Framed copy={page} label={t("draftSide", side)} side={side} theme={theme} />
				<Framed
					copy={page}
					label={beside === "other" ? otherName : themeOf(beside).name}
					side={beside === "other" ? other : side}
					theme={compared}
				/>
			</div>
			<div className={styles.shown}>
				<SegmentedControl.Root
					aria-label={t("framesShow")}
					density="compact"
					onValueChange={([next]) => {
						if (next !== undefined) setSamples(next === "samples");
					}}
					value={[page === undefined ? "samples" : "page"]}
				>
					<SegmentedControl.Item disabled={copy === undefined} value="page">
						{t("yourPage")}
					</SegmentedControl.Item>
					<SegmentedControl.Item value="samples">{t("samples")}</SegmentedControl.Item>
				</SegmentedControl.Root>
				<IconButton
					aria-label={t("copyAgain")}
					data-themes-copy=""
					onClick={() => setCopy(copyPage())}
					title={`${t("copyAgain")}. ${t("copyMeans")}`}
				>
					<RefreshIcon />
				</IconButton>
				{copy === undefined ? <p>{t("noCopy")}</p> : null}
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
									options={optionsOf(themesOf[side])}
									value={null}
								/>
							)}
						</div>
					)}
					<ErrorLine text={action.error} />
					<Comments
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
	readonly theme: ThemeData | null;
	readonly copy: PageCopy | undefined;
	readonly label: string;
	readonly side: Side;
}) {
	const { theme, copy, label, side } = props;
	const { t } = useMessages(messages);
	return (
		<figure className={styles.framed}>
			<figcaption>{label}</figcaption>
			{theme === null ? (
				<p className={styles.noFrame}>{t("isEmpty", side)}</p>
			) : (
				<TwinFrame copy={copy} theme={theme} title={t("copyOf", label)} />
			)}
		</figure>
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
