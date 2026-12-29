import "./dist/view.css";
import "./pi.css";
import { defineFacet, Translations, uuidv7 } from "@earendil-works/pi-roam/v1";
import { type Location, ShownThings } from "@earendil-works/pi-roam/v1/harness";
import { CheckRow, LayersIcon, useAction, useEvents, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { useConversationLocation, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { entryRenderer, SessionParts, type SidePartProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import { Drawings, Reviews, SentNote, SWITCHES, ToolsKind } from "./contract.ts";
import viewUrl from "./dist/view.JS?url";
import workerUrl from "./dist/worker.JS?url";
import { messages } from "./messages.ts";
import { placeOf, readPlace } from "./place.ts";
import type { Film } from "./src/model/film.ts";
import type { Marks } from "./src/model/marks.ts";
import type { Tour } from "./src/model/tour.ts";
import type { Drawing, Host } from "./src/ui/host.ts";
import { MapPane } from "./web-token.ts";

const { useCallback, useEffect, useMemo, useRef, useState } = React;
type ViewType = React.ComponentType<{ host: Host }>;

const SHARED: Record<string, unknown> = { react: React, "react-dom": ReactDOM, "react/jsx-runtime": jsxRuntime };
let loaded: Promise<{ default: ViewType }> | undefined;
/** The page is a script of ours, loaded when the pane first opens: Pi's build has no `import()`. */
const View = React.lazy(
	() =>
		(loaded ??= new Promise((resolve, reject) => {
			const script = document.createElement("script");
			script.src = viewUrl;
			script.onload = () => {
				const make = (globalThis as unknown as { __gneissView(get: (id: string) => unknown): { View: ViewType } })
					.__gneissView;
				resolve({ default: make((id) => SHARED[id]).View });
			};
			script.onerror = () => reject(new Error("gneiss: the map did not load"));
			document.head.append(script);
		})),
);

async function unpack<T>(packed: string): Promise<T> {
	const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
	const answer = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
	if (answer.error !== undefined) throw new Error(answer.error);
	return answer.ok;
}

/**
 * Whether the page is dark where the map is, by its colors: a theme may be light on a device set to dark. Asked again
 * when Pi says its colors may have changed (as its terminals do).
 */
function isDark(): boolean {
	const probe = document.createElement("i");
	probe.style.color = "var(--semantic-color-background-canvas)";
	document.body.append(probe);
	const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
	pen.fillStyle = getComputedStyle(probe).color;
	probe.remove();
	pen.fillRect(0, 0, 1, 1);
	const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
	return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 128;
}
function useDark(): boolean {
	const [dark, setDark] = useState(isDark);
	useEffect(() => {
		const look = () => setDark(isDark());
		// A theme's stylesheet may land a moment after the page says so.
		const changed = () => {
			look();
			setTimeout(look, 150);
		};
		const media = matchMedia("(prefers-color-scheme: dark)");
		const root = new MutationObserver(changed);
		root.observe(document.documentElement, { attributes: true });
		media.addEventListener("change", changed);
		changed();
		return () => {
			root.disconnect();
			media.removeEventListener("change", changed);
		};
	}, []);
	return dark;
}

/** Tells those who listen when `value` changes, with the newest; `Host` is made of functions, Pi of hooks. */
function useTold<T>(value: T): (on: (value: T) => void) => () => void {
	const listeners = useRef(new Set<(value: T) => void>());
	const newest = useRef(value);
	useEffect(() => {
		newest.current = value;
		for (const on of listeners.current) on(value);
	}, [value]);
	return useCallback((on) => {
		listeners.current.add(on);
		on(newest.current);
		return () => void listeners.current.delete(on);
	}, []);
}

function MapPaneView({ session, conversation, route }: SidePartProps<string | undefined>) {
	const { t } = useMessages(messages);
	// Pi leaves the place of the pane that has the focus alone, so ours goes where the agent shows it by itself.
	const shows = useHeld(ShownThings, { session }, [] as const);
	useEvents(shows.kind === "ready" ? shows.held.can.read?.shownPart : undefined, ({ value }) => {
		if (value.part === MapPane.part && value.value !== route.value) route.go(value.value);
	});
	const where = useConversationLocation(session, conversation);
	const said = where.kind !== "ready" ? t("loading") : where.chosen === null ? t("nowhere") : undefined;
	if (said !== undefined || where.kind !== "ready" || where.chosen === null)
		return (
			<div className="gneiss">
				<div className="wait">{said}</div>
			</div>
		);
	const { review } = readPlace(route.value);
	return (
		<Review
			at={where.chosen}
			conversation={conversation}
			key={`${where.chosen.machine} ${where.chosen.folder} ${review}`}
			route={route}
			session={session}
			spec={review}
		/>
	);
}

function Review({
	session,
	conversation,
	at,
	route,
	spec,
}: {
	session: SidePartProps<string>["session"];
	conversation: SidePartProps<string>["conversation"];
	at: Location;
	route: SidePartProps<string | undefined>["route"];
	spec: string;
}) {
	const { t } = useMessages(messages);
	const reviews = useHeld(Reviews, { session }, ["answered"] as const);
	const drawings = useHeld(Drawings, { session }, ["now"] as const);
	const held = reviews.kind === "ready" ? reviews.held : undefined;
	const drawer = drawings.kind === "ready" ? drawings.held : undefined;

	// The newest of everything, for functions that stay the same.
	const now = useRef({ held, drawer, at, route });
	now.current = { held, drawer, at, route };
	const { overlap } = useAction();
	const act = useCallback(
		async <T,>(work: Parameters<typeof overlap>[0]): Promise<T> => {
			const done = await overlap(work);
			if (done.kind === "failed") throw new Error(done.error);
			return done.value as T;
		},
		[overlap],
	);
	const engine = useCallback(
		async <T,>(name: "open" | "patchesOf" | "filesOf" | "filmOf" | "tourOf", ...args: unknown[]): Promise<T> =>
			unpack<T>(
				await act<string>((ctx) =>
					now.current.held!.plain.engine({ at: now.current.at, name, args: JSON.stringify(args) }, ctx),
				),
			),
		[act],
	);

	const marks = useCallback(
		(place: string) => act<Marks>((ctx) => now.current.held!.plain.marks({ at: now.current.at, place }, ctx)),
		[act],
	);

	const watchDrawing = useTold((drawer?.data.now ?? null) as Drawing | null);
	const watchAnswered = useTold(held?.data.answered);
	const agent = useSessionAgent(session, ["conversations"] as const);
	const busy =
		agent.kind === "ready" &&
		agent.held.data.conversations.rows.find((row) => row.conversation === conversation)?.run.kind === "busy";
	const watchBusy = useTold(busy);

	const { at: place } = readPlace(route.value);
	// An address as an older version wrote it can't be reloaded: write it anew.
	useEffect(() => {
		if (route.value !== undefined && route.value !== placeOf(spec, place)) route.go(placeOf(spec, place));
	}, [route, place, spec]);
	// Where the page itself just went is no order to go there.
	const own = useRef<string | undefined>(undefined);
	const [target, setTarget] = useState<{ at: string } | undefined>(place ? { at: place } : undefined);
	useEffect(() => {
		if (place && place !== own.current) setTarget({ at: place });
	}, [place]);

	const dark = useDark();
	const fixed = useMemo<Omit<Host, "dark" | "place">>(
		() => ({
			spec,
			review: async () => {
				const opened = await engine<Awaited<ReturnType<Host["review"]>>>("open", spec);
				return { ...opened, marks: await marks(opened.review.place) };
			},
			goTo: (to) => now.current.route.go(placeOf(to, undefined)),
			patches: (id, paths) => engine("patchesOf", id, paths),
			files: (id, path) => engine("filesOf", id, path),
			mark: (where, op) =>
				act((ctx) => now.current.held!.plain.mark({ at: now.current.at, place: where, op: op as never }, ctx)),
			drawsAlone: false,
			draw: (id) =>
				act(async (ctx) => {
					const draw = now.current.drawer?.can.send;
					if (!draw)
						throw new Error(
							"This session's agent is not up yet, or you may not send to it. Try again in a moment.",
						);
					return draw.draw({ at: now.current.at, id }, ctx);
				}),
			watchDrawing: (id, on) => watchDrawing((drawing) => drawing?.id === id && on(drawing)),
			ask: (id, where, note) =>
				act((ctx) =>
					now.current.held!.plain.send(
						{ at: now.current.at, id, place: where, note: note.id, requestId: uuidv7() },
						ctx,
					),
				),
			askFilm: (id) =>
				act((ctx) => now.current.held!.plain.askFilm({ at: now.current.at, id, requestId: uuidv7() }, ctx)),
			watchFilm(id, where, on) {
				let last: number | undefined;
				return watchAnswered((answered) => {
					if (!answered) return;
					if (last !== undefined && answered.count !== last && answered.place === where)
						void engine<Film | null>("filmOf", id).then((film) => film && on(film));
					last = answered.count;
				});
			},
			askTour: (id) =>
				act((ctx) => now.current.held!.plain.askTour({ at: now.current.at, id, requestId: uuidv7() }, ctx)),
			watchTour(id, where, on) {
				let last: number | undefined;
				return watchAnswered((answered) => {
					if (!answered) return;
					if (last !== undefined && answered.count !== last && answered.place === where)
						void engine<Tour | null>("tourOf", id).then((tour) => tour && on(tour));
					last = answered.count;
				});
			},
			watchMarks(where, on) {
				let last: number | undefined;
				return watchAnswered((answered) => {
					if (!answered) return;
					if (last !== undefined && answered.count !== last && answered.place === where)
						void marks(where).then(on);
					last = answered.count;
				});
			},
			watchCode(on) {
				let was = false;
				return watchBusy((is) => {
					if (was && !is) on();
					was = is;
				});
			},
			who: "The agent",
			worker: () => new Worker(workerUrl, { type: "module" }),
			colors: { theme: { light: "pi", dark: "pi" }, preferredHighlighter: "highlights" },
			onPlace(to) {
				if (to === own.current) return;
				own.current = to;
				const { route } = now.current;
				if (readPlace(route.value).at !== to) route.go(placeOf(spec, to));
			},
		}),
		[spec, engine, marks, act, watchDrawing, watchAnswered, watchBusy],
	);
	const host = useMemo<Host>(() => ({ ...fixed, dark, place: target }), [fixed, dark, target]);
	const wait = (
		<div className="gneiss">
			<div className="wait">{t("loading")}</div>
		</div>
	);
	if (held === undefined) return wait;
	return (
		<React.Suspense fallback={wait}>
			<View host={host} />
		</React.Suspense>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: MapPane,
			title: messages.message("title"),
			icon: LayersIcon,
			component: MapPaneView,
			keepMounted: true,
			route: {
				parse: (segments) => ({
					value: segments.length === 0 ? undefined : segments.map(encodeURIComponent).join("/"),
					inner: [],
				}),
				format: (place) => (place === undefined ? [] : place.split("/").map(decodeURIComponent)),
			},
		}),
	]);
	entryRenderer(self, SentNote, ({ entry }) => (
		<div data-gneiss-sent="">
			<div style={{ color: "var(--semantic-color-text-secondary)" }}>{entry.data.about}</div>
			{entry.data.quote ? (
				<pre style={{ overflow: "auto", margin: "4px 0", font: "var(--semantic-typography-code-secondary)" }}>
					{entry.data.quote}
				</pre>
			) : null}
			<div>{entry.data.text}</div>
		</div>
	));
	switchesPage(self, ToolsKind, {
		makeRow: CheckRow,
		title: messages.message("tools"),
		icon: LayersIcon,
		switches: SWITCHES,
		labels: {
			reply: { label: messages.message("reply") },
			tour: { label: messages.message("tour") },
			explain: { label: messages.message("explain") },
			show: { label: messages.message("show") },
		},
	} as never);
	self.contribute(Translations, messages.translations);
});
