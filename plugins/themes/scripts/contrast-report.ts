// Writes `docs/contrast.md`: every colour a theme brought that missed its contrast in Pi, and what is used instead.
// Run after a change to a palette or the mapping: `npm run contrast`.

import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { THEMES, themesOf } from "../themes/catalogue.ts";
import { onPaper, papersFor } from "../themes/papers.ts";
import { mapTheme } from "../tokens.ts";

const sheets = themesOf.light.flatMap((theme) =>
	papersFor(theme).flatMap((paper) =>
		paper === "own" ? [] : [{ ...onPaper(theme, paper), name: `${theme.name}, paper ${paper}` }],
	),
);

const sections = [...THEMES, ...sheets].map((theme) => {
	const rows = mapTheme(theme, true).corrections.map(
		({ token, from, to, before, after, needed }) =>
			`| \`${token}\` | \`${from}\` | \`${to}\` | ${before.toFixed(2)} | ${after.toFixed(2)} | ${needed} |`,
	);
	return [
		`## ${theme.name}`,
		"",
		...(rows.length === 0
			? ["Nothing corrected."]
			: ["| Token | From | Used | Was | Is | Needs |", "| --- | --- | --- | --- | --- | --- |", ...rows]),
	].join("\n");
});

mkdirSync(fileURLToPath(new URL("../docs/", import.meta.url)), { recursive: true });
writeFileSync(
	fileURLToPath(new URL("../docs/contrast.md", import.meta.url)),
	`# Contrast corrections

Every colour a theme brings that missed its contrast somewhere in Pi, and the colour used instead, for the tinted
interface. The palettes themselves are unchanged. "Was" and "Is" are the least WCAG contrast over every background the
token is drawn on: 4.5 for text, 3 for the edges and marks a control is told by. Written by \`npm run contrast\`.

${sections.join("\n\n")}
`,
);
