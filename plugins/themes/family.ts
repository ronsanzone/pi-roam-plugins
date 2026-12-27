// A draft as the server keeps it: with its last changes, oldest first, each with both sides as they were before it.

import { arr, nullable, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { Change, ChangeV1, Draft, Theme } from "./contract.ts";

const SIDES = { light: nullable(Theme), dark: nullable(Theme) };

export const Family = obj({
	draft: Draft,
	past: arr(
		obj({
			change: Change,
			/** The session and the request to its agent this was made for; `null` for a person's. */
			request: nullable(str()),
			...SIDES,
		}),
	),
});
export type Family = Static<typeof Family>;

/** As 0.4.0 kept it. */
const FamilyV1 = obj({ draft: Draft, past: arr(obj({ change: ChangeV1, ...SIDES })) });
export type FamilyV1 = Static<typeof FamilyV1>;

export const familyFrom = ({ draft, past }: FamilyV1): Family => ({
	draft,
	past: past.map((entry) => ({ ...entry, request: null })),
});
