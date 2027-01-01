import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import type { Film } from "../model/film.ts";
import type { Tour } from "../model/tour.ts";
import { about } from "./about.ts";
import { ATLAS_SCHEMA, ATLAS_SYSTEM } from "./atlas-model.ts";
import * as desk from "./desk.ts";
import { filmBrief } from "./film.ts";
import { briefOf, holdPass, planOf, toolsOf } from "./reading.ts";
import { roundText } from "./round.ts";
import { type Mended, TOUR_SCHEMA, TOUR_SYSTEM, tourBrief } from "./tour.ts";
import { usesOf } from "./uses.ts";

/** The engine as a program: a name and its arguments as JSON in, `{ ok }` or `{ error }` out, zipped, on one line. */
const does: Record<string, (...args: never[]) => Promise<unknown>> = {
	open: desk.open,
	/** All a model needs to draw the map. */
	describe: async (id: string) => ({ system: ATLAS_SYSTEM, schema: ATLAS_SCHEMA, content: await desk.describe(id) }),
	keepAtlas: desk.keepAtlas,
	patchesOf: desk.patchesOf,
	filesOf: desk.filesOf,
	peek: desk.peek,
	since: desk.since,
	hold: desk.holdFiles,
	holdContents: desk.holdContents,
	follow: desk.followed,
	freeze: desk.freezeRound,
	claims: desk.claimsOf,
	roundText,
	/** For readers of their own: what they would get, what they get, and what they ask for. */
	planOf,
	holdPass,
	briefOf,
	toolsOf,
	/** Who uses what changed, without a model. */
	usesOf,
	translate: desk.translate,
	filmBrief: async (id: string) => filmBrief((await desk.reviewOf(id)).review),
	keepFilm: async (id: string, film: Film) => ({
		wrong: await desk.keepFilm(id, film),
		place: (await desk.reviewOf(id)).review.place,
	}),
	filmOf: desk.filmOf,
	tourBrief: async (id: string) =>
		`${TOUR_SYSTEM}\n\n# The change\n\n${tourBrief((await desk.reviewOf(id)).review)}\n\nThe tour is JSON of this shape:\n${JSON.stringify(TOUR_SCHEMA)}`,
	handInTour: async (id: string, given: { tour: Tour } | { places: Mended[] }) => ({
		wrong: await desk.handInTour(id, given),
		place: (await desk.reviewOf(id)).review.place,
	}),
	tourOf: desk.tourOf,
	/** For notes kept here before Pi kept them. */
	marksOf: desk.marksOf,
	about,
};
const [name, args] = process.argv.slice(2);
// Much to read comes in a file: Linux takes no single argument above 128 KB.
const given = args!.startsWith("@") ? await readFile(args!.slice(1), "utf8") : args!;
const answer = await does[name!]!(...(JSON.parse(given) as never[])).then(
	(ok) => ({ ok }),
	(error: Error) => ({ error: error.message }),
);
process.stdout.write(gzipSync(JSON.stringify(answer), { level: 4 }).toString("base64"));
