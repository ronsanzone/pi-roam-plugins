import {
	arr,
	int,
	method,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { LocationInput, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { gneissPlugin } from "./plugin.ts";

/** The engine on the session's machine, and the way to its agent. What goes through is JSON, zipped: a review is megabytes. */
const Ways = arr(obj({ path: str(), from: str(), to: str() }));

export const Reviews = gneissPlugin.remote("reviews", {
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	/** The place whose notes an answer last changed, and how many did. */
	state: { answered: obj({ place: str(), count: int() }) },
	methods: {
		/** One of the engine's functions (`src/engine/cli.ts`), its arguments as JSON. */
		engine: method(
			obj({
				at: LocationInput,
				name: oneOf(
					"open",
					"peek",
					"since",
					"hold",
					"describe",
					"keepAtlas",
					"patchesOf",
					"filesOf",
					"filmOf",
					"tourOf",
				),
				args: str(),
			}),
			str(),
		),
		/** The notes of a place (`Note`s of src/model/marks.ts). */
		notes: method(obj({ at: LocationInput, place: str() }), unknown()),
		/**
		 * What people left on review `id`: `{ notes, steps }` as JSON, zipped. `was`: the names its place had, whose notes
		 * and read marks come along. `paths`: the files whose steps are wanted.
		 */
		kept: method(
			obj({ at: LocationInput, id: str(), place: str(), repo: str(), was: arr(str()), paths: arr(str()) }),
			str(),
		),
		/** Steps a person read, and files that are unread again in this review. */
		read: method(obj({ at: LocationInput, place: str(), repo: str(), add: Ways, clear: arr(str()) })),
		/** One change of a note (`MarkOp`). */
		mark: method(obj({ at: LocationInput, place: str(), op: unknown() })),
		/** The last thing said in a note, to the session's agent. */
		send: method(obj({ at: LocationInput, id: str(), place: str(), note: str(), requestId: str() })),
		/** Has the session's agent write the explainer. */
		askFilm: method(obj({ at: LocationInput, id: str(), requestId: str() })),
		/** The agent's script; answers what is wrong with it, nothing when it is kept. */
		keepFilm: method(obj({ at: LocationInput, id: str(), film: unknown() }), arr(str())),
		/** Has the session's agent write the tour. */
		askTour: method(obj({ at: LocationInput, id: str(), requestId: str() })),
		/** The agent's tour, or the places in it that were wrong; answers what is wrong with it, nothing when it is kept. */
		handInTour: method(obj({ at: LocationInput, id: str(), given: unknown() }), arr(str())),
		/** The agent's answer. */
		reply: method(obj({ at: LocationInput, place: opt(str()), note: str(), text: str() })),
	},
});

/** The map being drawn, on the session's worker: the only place a session's models are. */
export const Drawings = gneissPlugin.remote("drawings", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	/** `Drawing` of src/ui/host.ts, or null. */
	state: { now: unknown() },
	methods: { draw: method(obj({ at: LocationInput, id: str() })) },
	ticks: { read: { gives: ["now"] }, send: { gives: ["draw"] } },
});

/** What a person said on the map, as it stands in the transcript. */
export type Sent = {
	/** What it is about: a part, a function, `file:line`. */
	about: string;
	quote: string;
	text: string;
};
export const SentNote = gneissPlugin.entry<Sent>("note");

export const SWITCHES = ["reply", "tour", "explain", "show"] as const;
export const ToolsKind = gneissPlugin.thing("tools", toolSwitches(SWITCHES, "Map tools"));
