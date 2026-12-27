// Why Pi draws a colour other than the theme's, in words for people and agents.

import type { messages } from "./messages.ts";
import type { Use } from "./tokens.ts";

type Words = ReturnType<typeof messages.in>;

export function whyOf(t: Words, why: NonNullable<Use["why"]>): string {
	return why.kind === "contrast"
		? t("because", t("surfaceName", why.on.name), (Math.floor(why.has * 10) / 10).toFixed(1), String(why.needs))
		: t(why.kind === "hue" ? "gotHue" : "follows");
}
