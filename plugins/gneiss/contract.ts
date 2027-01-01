import {
	arr,
	bool,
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
import { ConversationKey, LocationInput, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { gneissPlugin } from "./plugin.ts";

/** The engine on the session's machine, and the way to its agent. What goes through is JSON, zipped: a review is megabytes. */
const Ways = arr(obj({ path: str(), from: str(), to: str() }));

export const Reviews = gneissPlugin.remote("reviews", {
	version: 3,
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
					"holdContents",
					"follow",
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
		/** What people and agents left on a place: `Left` of src/ui/host.ts. `conversation`: where the page is. */
		left: method(obj({ at: LocationInput, place: str(), conversation: ConversationKey }), unknown()),
		/** Where a review named by its id is, and what one would type there; nothing when there is none. */
		whereIs: method(obj({ review: str() }), obj({ at: opt(LocationInput), spec: opt(str()) })),
		/**
		 * What people left on review `id`: `Left` with `steps`, as JSON, zipped. `was`: the names its place had, whose notes
		 * and read marks come along. `paths`: the files whose steps are wanted.
		 */
		kept: method(
			obj({
				at: LocationInput,
				id: str(),
				place: str(),
				repo: str(),
				was: arr(str()),
				paths: arr(str()),
				conversation: ConversationKey,
			}),
			str(),
		),
		/** Steps a person read, and files that are unread again in this review. */
		read: method(obj({ at: LocationInput, place: str(), repo: str(), add: Ways, clear: arr(str()) })),
		/** One change of a note (`MarkOp`). */
		mark: method(obj({ at: LocationInput, place: str(), op: unknown() })),
		/** What is written in a note, by itself and at once, to the agent: a question, for which it changes nothing. */
		ask: method(obj({ at: LocationInput, id: str(), place: str(), note: str(), conversation: ConversationKey })),
		/**
		 * Finishes a round: all notes written for it go out as one message. `key` names it, and sent again under it, it is
		 * the same one. `here`: to the conversation the page is in, not the one the review belongs to.
		 */
		finish: method(
			obj({
				at: LocationInput,
				id: str(),
				place: str(),
				key: str(),
				expect: int(),
				verdict: oneOf("changes", "approved"),
				word: str(),
				notes: arr(str()),
				spec: str(),
				title: str(),
				newer: bool(),
				foreign: bool(),
				here: bool(),
				conversation: ConversationKey,
			}),
		),
		/** Sends a round on its way once more, under its own name; or takes it back, as it did not arrive. */
		again: method(obj({ at: LocationInput, place: str(), key: str(), back: bool() })),
		/** Asks the agent to go on with the round it has. `times`: how often it was asked, as far as the page knows. */
		nudge: method(obj({ at: LocationInput, place: str(), times: int() })),
		/** What an agent said of a round was looked at. */
		looked: method(obj({ at: LocationInput, place: str(), ready: int() })),
		/** An agent's word that a change can be read: the first time, or again with what became of each note. */
		ready: method(
			obj({
				at: LocationInput,
				conversation: ConversationKey,
				review: opt(str()),
				change: opt(str()),
				title: opt(str()),
				summary: str(),
				notes: arr(obj({ note: str(), did: oneOf("fixed", "answered", "not_done"), text: str(), at: arr(str()) })),
			}),
			obj({ review: str(), round: int(), sees: str(), missing: arr(str()), doubts: arr(str()), next: str() }),
		),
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

/** `ready` has none: with one more, the version before could not read the switches people set. */
export const SWITCHES = ["reply", "tour", "explain", "show"] as const;
export const ToolsKind = gneissPlugin.thing("tools", toolSwitches(SWITCHES, "Map tools"));
