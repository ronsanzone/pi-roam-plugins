/**
 * The site's and the README's text for each plugin. `line` is also the first paragraph of the plugin's README, which
 * `site-layout.test.ts` checks.
 */
export type PluginCopy = {
	readonly slug: string;
	/** What it does, in one sentence. */
	readonly line: string;
	/** What it needs beside Pi Roam; none: nothing. */
	readonly needs?: string;
	/** Whose plugin it is a fork of. */
	readonly fork?: string;
	/** The pictures there are, each by day and by night: `<slug>-<shape>-<light|dark>.webp`. */
	readonly shots: readonly ("wide" | "phone")[];
	/** What the picture shows. */
	readonly alt?: string;
	/** Under the picture, where it needs a word. */
	readonly caption?: string;
};

export type PluginGroup = { readonly title: string; readonly plugins: readonly PluginCopy[] };

export const GROUPS: readonly PluginGroup[] = [
	{
		title: "Agents",
		plugins: [
			{
				slug: "projects",
				line: "A session that starts worker sessions for a project's goals and is woken when one finishes, fails or stops.",
				shots: ["wide", "phone"],
				alt: "A coordinator's chat beside its Overview, which lists two questions for you, one failure and the goals in progress",
			},
			{
				slug: "gneiss",
				line: "Shows a large code change as a map: its layers, the flows through it, and the code behind each part.",
				needs: "Node 22 or newer and git on the session's machine. Pull requests also need the GitHub command gh, signed in.",
				shots: ["wide", "phone"],
				alt: "A map beside a chat: a change that lets parcels go to lockers, in numbered steps from taking the order to delivering it",
			},
			{
				slug: "wake",
				line: "Runs prompts, shell commands or code on a schedule and lists past runs.",
				shots: ["wide", "phone"],
				alt: "The Automations page: six automations, and one that backs up a folder every night, with its last runs",
			},
			{
				slug: "outlet",
				line: "Lets programs on this machine pair with this Pi and use its models and agents.",
				shots: [],
			},
			{
				slug: "reach",
				line: "Sends messages from agents to your phone by notification, iMessage or Hark.",
				needs: "A device that allows notifications. iMessage needs a Mac and a separate Apple Account.",
				shots: ["wide", "phone"],
				alt: "Notification settings: quiet hours from 10 pm to 7 am, and a message an agent sent",
			},
		],
	},
	{
		title: "Status and cost",
		plugins: [
			{
				slug: "bots",
				line: "Shows a project in the sidebar as a figure with its status and the latest line it wrote.",
				shots: ["wide", "phone"],
				alt: "A sidebar with a small figure in a bowler hat, and a bubble that says what it is working on",
			},
			{
				slug: "usage",
				line: "Charts tokens, estimated cost and prompt caching by model for the last 7 or 30 days.",
				fork: "Rui Carmo's usage 0.1.8",
				shots: ["wide", "phone"],
				alt: "The Usage pane beside a chat: a bar for each of seven days, colored by model",
			},
			{
				slug: "subscriptions",
				line: "Shows used quota, reset times and prepaid credit for each AI provider.",
				needs: "An account with a supported provider, such as OpenAI Codex, Anthropic or OpenRouter.",
				fork: "Rui Carmo's subscriptions 0.1.12",
				shots: ["wide", "phone"],
				alt: "The Subscriptions pane: five-hour and weekly limits, with how far ahead of or behind a steady pace each one is",
			},
		],
	},
	{
		title: "Panes",
		plugins: [
			{
				slug: "panes",
				line: "Adds icons to split and zoom a pane at the end of its tabs, and a zoom that covers the sidebar too.",
				shots: [],
			},
		],
	},
	{
		title: "Themes, boards and reminders",
		plugins: [
			{
				slug: "themes",
				line: "Color themes Yuki-akari, Yama-budo and Waffle Cat, layout styles and a theme editor.",
				shots: ["wide", "phone"],
				alt: "Theme settings: the pairs Yuki-akari and Yama-budo, seven papers and the color scheme",
			},
			{
				slug: "apple",
				line: "Shows this Mac's Reminders in a project and lets its agents add, change and tick them off.",
				needs: "Pi running on a Mac that has your reminders, and Apple's command line tools.",
				shots: ["wide", "phone"],
				alt: "Reminders by list: a box to tick each one off, when it is due, and a field to add one at the bottom",
			},
			{
				slug: "tldraw",
				line: "Opens .tldraw files beside a session. Agents can read and edit them.",
				needs: "A Mac with the tldraw desktop app, and Tailscale.",
				shots: [],
			},
		],
	},
	{
		title: "iPhone",
		plugins: [
			{
				slug: "duo",
				line: "Fits Pi to the iPhone Duo's screen, closed and open.",
				needs: "An iPhone Duo. The buttons beside the clock need iOS 27.3 and Pi on the home screen.",
				shots: ["wide", "phone"],
				alt: "Pi on an open iPhone Duo: a chat on the left half, code changes on the right half",
				caption: "Emulated screen. iOS draws the clock in the empty strip.",
			},
			{
				slug: "homescreen",
				line: "Adds a field for a sign-in link to Pi's signed-out page.",
				needs: "An iPhone or iPad.",
				shots: ["phone"],
				alt: "Pi's signed-out page with a field named Paste sign-in link",
			},
		],
	},
];

export const COPY: ReadonlyMap<string, PluginCopy> = new Map(
	GROUPS.flatMap(({ plugins }) => plugins).map((each) => [each.slug, each]),
);
