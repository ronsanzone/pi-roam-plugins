// Built by build.mjs, not by Pi: the page, with Pi's own code colors for its highlighter.
import elanor from "@earendil-works/elanor-code-themes/highlights";
import { registerCustomTheme } from "@pierre/diffs";

export { View } from "./src/ui/View.tsx";

registerCustomTheme(
	"pi",
	async () =>
		({
			...elanor,
			name: "pi",
			cssVariables: {
				...elanor.cssVariables,
				defaults: { ...elanor.cssVariables.defaults, background: "var(--sheet)" },
			},
			style: { ...elanor.style, background: "background", text: "foreground" },
		}) as never,
	"zed",
);
