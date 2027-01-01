import "./dist/view.css";
import "./pi.css";
import { IconButton } from "@earendil-works/elanor-react";
import { defineFacet, Translations, uuidv7 } from "@earendil-works/pi-roam/v1";
import { type Location, ShownThings } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	LayersIcon,
	OpenInFullIcon,
	useAction,
	useEvents,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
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
import type { Note } from "./src/model/marks.ts";
import { judge, type Since, type Step } from "./src/model/seen.ts";
import type { StandingTour } from "./src/model/tour.ts";
import type { Drawing, Host, Opened } from "./src/ui/host.ts";
import { MapPane } from "./web-token.ts";

const { useCallback, useEffect, useMemo, useRef, useState } = React;
/** How often a page in sight looks whether the code changed, while the agent works; otherwise a sixth as often. */
const LOOK_MS = 10_000;
/** close_fullscreen of Pi's icon set (Material Symbols), which its API has no counterpart for. */
const ShrinkIcon = () => (
	<svg aria-hidden="true" fill="currentColor" height="1em" viewBox="0 -960 960 960" width="1em">
		<path d="m147-96-51-51 261-261H192v-72h288v288h-72v-165L147-96Zm333-384v-288h72v165l261-261 51 51-261 261h165v72H480Z" />
	</svg>
);
const Tool: Host["Tool"] = ({ icon, label, press }) => (
	<IconButton density="default" aria-label={label} title={label} hierarchy="secondary" onClick={press}>
		{icon === "expand" ? <OpenInFullIcon /> : <ShrinkIcon />}
	</IconButton>
);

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
		async <T,>(
			name: "open" | "peek" | "since" | "hold" | "patchesOf" | "filesOf" | "filmOf" | "tourOf",
			...args: unknown[]
		): Promise<T> =>
			unpack<T>(
				await act<string>((ctx) =>
					now.current.held!.plain.engine({ at: now.current.at, name, args: JSON.stringify(args) }, ctx),
				),
			),
		[act],
	);

	const notes = useCallback(
		(place: string) => act<Note[]>((ctx) => now.current.held!.plain.notes({ at: now.current.at, place }, ctx)),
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
	const root = useRef<HTMLDivElement>(null);
	const id = `${session} ${conversation} ${at.machine} ${at.folder} ${spec}`;
	const fixed = useMemo<Omit<Host, "dark" | "place">>(
		() => ({
			id,
			spec,
			review: async () => {
				const opened = await engine<Omit<Opened, "notes" | "steps" | "since">>("open", spec);
				const { id, place, source, facts } = opened.review;
				const { files } = facts;
				const { notes, steps } = await unpack<{ notes: Note[]; steps: Step[] }>(
					await act<string>((ctx) =>
						now.current.held!.plain.kept(
							{
								...{ at: now.current.at, id, place, repo: source.repoKey, was: source.was },
								paths: files.flatMap((f) => (f.oldPath ? [f.path, f.oldPath] : [f.path])),
							},
							ctx,
						),
					),
				);
				const { ask, fresh, loose } = judge(files, steps, place);
				const since =
					ask.length || loose.length
						? await engine<Record<string, Since>>("since", id, { ask, fresh, loose })
						: {};
				return { ...opened, notes, steps, since };
			},
			goTo: (to) => now.current.route.go(placeOf(to, undefined)),
			patches: (id, paths) => engine("patchesOf", id, paths),
			files: (id, path, from) => engine("filesOf", id, path, ...(from === undefined ? [] : [from])),
			async read({ id, place, source }, add, clear) {
				await act((ctx) =>
					now.current.held!.plain.read({ at: now.current.at, place, repo: source.repoKey, add, clear }, ctx),
				);
				// The mark is made. Without the contents the next change shows all of the file, so this may fail.
				if (add.length)
					void engine(
						"hold",
						id,
						add.map((a) => a.path),
					).catch((error) => console.error("gneiss: what was read could not be kept", error));
			},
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
						void engine<StandingTour | null>("tourOf", id).then((tour) => tour && on(tour));
					last = answered.count;
				});
			},
			watchMarks(where, on) {
				let last: number | undefined;
				return watchAnswered((answered) => {
					if (!answered) return;
					if (last !== undefined && answered.count !== last && answered.place === where)
						void notes(where).then(on);
					last = answered.count;
				});
			},
			watchCode({ source }, on) {
				const seen = `${source.base} ${source.tree}`;
				let told = seen;
				let looking = false;
				let last = Date.now();
				// A look at a huge folder takes seconds: it may use a twentieth of the time, no more.
				let took = 0;
				let was = false;
				let busy = false;
				const look = async () => {
					if (looking || document.hidden || !root.current?.offsetParent) return;
					looking = true;
					last = Date.now();
					try {
						const state = await engine<string>("peek", spec);
						took = Date.now() - last;
						// Told again when it went on, or back.
						if (state !== told) await on();
						told = state;
					} catch (error) {
						console.warn("gneiss: could not look whether the code changed", error);
						// What is shown stands; the next look may do.
					} finally {
						looking = false;
					}
				};
				const stop = watchBusy((is) => {
					busy = is === true;
					if (was && !busy) void look();
					was = busy;
				});
				// A pull request asks GitHub: only when somebody comes back to it.
				const every = source.kind === "pr" ? Number.POSITIVE_INFINITY : LOOK_MS;
				const timer = setInterval(() => {
					if (Date.now() - last >= Math.max(busy ? every : every * 6, took * 20)) void look();
				}, LOOK_MS);
				const back = () => Date.now() - last > LOOK_MS / 2 && void look();
				document.addEventListener("visibilitychange", back);
				window.addEventListener("focus", back);
				return () => {
					stop();
					clearInterval(timer);
					document.removeEventListener("visibilitychange", back);
					window.removeEventListener("focus", back);
				};
			},
			Tool,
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
		[id, spec, engine, notes, act, watchDrawing, watchAnswered, watchBusy],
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
			<div className="gneiss-at" ref={root}>
				<View host={host} />
			</div>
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
