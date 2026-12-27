import { iconVars } from "../generate-icons.ts";
import { CATALOG_COLOURS, CATALOG_FONTS } from "./catalog-theme.ts";

const surface = (scheme: "light" | "dark") => {
	const c = CATALOG_COLOURS[scheme];
	return `--paper: ${c.paper}; --shade: ${c.sidebar}; --raised: ${c.raised}; --hairline: ${c.hairline};
    --fg: ${c.fg}; --muted: ${c.muted}; --link: ${c.link}; --solid: ${c.solid}; --on-solid: ${c.onSolid}; --selection: ${c.selection};
    ${iconVars(scheme)};`;
};

/** The whole stylesheet (DESIGN.md). */
export const SITE_CSS = `
:root {
  color-scheme: light dark;
  ${surface("light")}
  --font-sans: ${CATALOG_FONTS.sans};
  --font-mono: ${CATALOG_FONTS.mono};
  --gutter: clamp(1.25rem, 5vw, 3.5rem);
  --col-prose: 40rem;
  --col-wide: 70rem;
}
@media (prefers-color-scheme: dark) { :root { ${surface("dark")} } }

*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; scroll-behavior: smooth; }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
body { margin: 0; background: var(--paper); color: var(--fg); font: 400 1.0625rem/1.55 var(--font-sans); font-kerning: normal; }
::selection { background: var(--selection); }
img, svg { display: block; max-width: 100%; }
a { color: var(--link); text-decoration-thickness: 1px; text-underline-offset: .2em; }
a:hover { text-decoration-thickness: 2px; }
:focus-visible { outline: 2px solid var(--link); outline-offset: 3px; border-radius: 4px; }
h1, h2, h3, h4 { margin: 0; font-weight: 600; line-height: 1.2; text-wrap: balance; }
p { margin: 0; text-wrap: pretty; }
.wide, .topbar, .site-footer { width: 100%; max-width: calc(var(--col-wide) + 2 * var(--gutter)); margin-inline: auto; padding-inline: var(--gutter); }

.skip { position: absolute; left: -999px; } .skip:focus { left: 1rem; top: 1rem; }
.topbar { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem 1.75rem; padding-block: 1.25rem; }
.brand { display: flex; align-items: center; gap: .6rem; margin-right: auto; color: var(--fg); font-weight: 600; text-decoration: none; }
.topbar nav { display: flex; gap: 1.5rem; }
.topbar nav a { padding-block: .6rem; color: var(--muted); text-decoration: none; }
.topbar nav a:hover, .topbar nav [aria-current] { color: var(--fg); text-decoration: underline; }

/* The home page */
.hero { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 3rem 5rem; padding-block: clamp(1.5rem, 5vw, 3.5rem) clamp(2.5rem, 6vw, 4.5rem); }
.hero h1 { max-width: 14em; font-size: clamp(2.1rem, 1.2rem + 3.4vw, 3.6rem); line-height: 1.08; letter-spacing: -.022em; }
.hero p { max-width: 34em; margin-top: 1.25rem; font-size: 1.1875rem; color: var(--muted); }
.hero .mark { width: clamp(9rem, 17vw, 13rem); height: auto; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem 1.5rem; margin-top: 1.75rem; }
.button { display: inline-block; padding: .7rem 1.25rem; border-radius: 8px; background: var(--solid); color: var(--on-solid); font-weight: 600; text-decoration: none; }
.button:hover { text-decoration: underline; }

.groups { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3.25rem 5rem; }
.groups h2 { margin-bottom: 1.1rem; font-size: 1rem; color: var(--muted); }
.plugins { display: grid; gap: 1.5rem; margin: 0; padding: 0; list-style: none; }
.plugin { position: relative; display: grid; grid-template-columns: 3.25rem minmax(0, 1fr); gap: 0 1.1rem; }
.plugin h3 { font-size: 1.1875rem; }
.plugin h3 a { color: var(--fg); text-decoration: none; }
.plugin h3 a::after { content: ""; position: absolute; inset: -.6rem; border-radius: 12px; }
.plugin:hover h3 a { text-decoration: underline; text-decoration-thickness: 2px; text-decoration-color: var(--link); }
.plugin h3 a:focus-visible { outline: none; } .plugin h3 a:focus-visible::after { outline: 2px solid var(--link); }
.plugin p { margin-top: .25rem; color: var(--muted); }
.plugin .needs { font-size: .9375rem; color: var(--fg); }

.show { padding-top: clamp(4.5rem, 10vw, 8rem); }
.show h2, .install h2 { font-size: clamp(1.6rem, 1.2rem + 1.4vw, 2.25rem); letter-spacing: -.015em; }
.show h2 a { color: inherit; text-decoration: none; } .show h2 a:hover { text-decoration: underline; }
.show .shot { margin-top: 1.5rem; }

.shot { margin: 0; }
.shot img { width: 100%; height: auto; border-radius: 12px; box-shadow: 0 0 0 1px color-mix(in srgb, var(--hairline) 60%, transparent), 0 24px 60px -30px color-mix(in srgb, var(--fg) 45%, transparent); }
.shot.phone { max-width: 22rem; }
.shot figcaption { margin-top: .9rem; font-size: .9375rem; color: var(--muted); }
@media (prefers-color-scheme: dark) { .shot img { box-shadow: 0 0 0 1px var(--hairline); } }

.install { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr); gap: 1.5rem 5rem; padding-top: clamp(4.5rem, 10vw, 8rem); }
.steps { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; }

.cmd { display: flex; align-items: flex-start; background: var(--shade); border-radius: 10px; }
.cmd pre { flex: 1; min-width: 0; margin: 0; padding: .95rem 1.1rem; overflow-x: auto; font: 400 .9375rem/1.6 var(--font-mono); }
.cmd button { flex: none; min-height: 2.75rem; margin: .35rem; padding: 0 .9rem; border: 0; border-radius: 7px; background: transparent; color: var(--link); font: 600 .9375rem var(--font-sans); cursor: pointer; }
.cmd button:hover { background: var(--paper); }

/* A plugin's page, and the design page */
.back { padding-top: 1rem; font-size: .9375rem; }
.head { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 1.25rem 1.75rem; align-items: center; padding-block: 1.75rem 2.25rem; }
.head h1 { font-size: clamp(2rem, 1.3rem + 2.6vw, 3rem); letter-spacing: -.02em; line-height: 1.1; }
.head .line { grid-column: 1 / -1; max-width: 34em; font-size: 1.1875rem; color: var(--muted); }
.facts { display: grid; gap: .35rem; max-width: 46rem; margin: 2.25rem 0 0; }
.facts div { display: grid; grid-template-columns: 7.5rem minmax(0, 1fr); }
.facts dt { color: var(--muted); } .facts dd { margin: 0; }
.get { max-width: 46rem; margin-top: 2rem; }

.prose { max-width: calc(var(--col-wide) + 2 * var(--gutter)); margin-inline: auto; padding: clamp(2.5rem, 7vw, 4.5rem) var(--gutter) 0; overflow-wrap: break-word; }
.prose > * { max-width: var(--col-prose); } .prose > :is(.table-wrap, .diagram-wrap) { max-width: 54rem; }
.prose > * + * { margin-top: 1rem; }
.prose h2 { margin-top: 3rem; font-size: 1.625rem; letter-spacing: -.01em; }
.prose h3 { margin-top: 2.25rem; font-size: 1.1875rem; }
.prose > :first-child { margin-top: 0; }
.prose ul, .prose ol { padding-left: 1.35rem; } .prose li + li { margin-top: .4rem; } .prose li > ul { margin-top: .4rem; }
.prose li::marker { color: var(--link); }
.prose blockquote { margin-inline: 0; padding-left: 1.25rem; color: var(--muted); }
code { padding: .12em .35em; border-radius: 5px; background: var(--shade); font: .9em var(--font-mono); }
.prose pre { padding: .95rem 1.1rem; overflow-x: auto; border-radius: 10px; background: var(--shade); font: .9375rem/1.6 var(--font-mono); }
pre code { padding: 0; background: none; font-size: 1em; }
.table-wrap { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 1rem; line-height: 1.45; }
th, td { padding: .6rem 1.25rem .6rem 0; border-bottom: 1px solid var(--hairline); text-align: left; vertical-align: top; } th { font-weight: 600; }
.prose details summary { cursor: pointer; font-size: 1.1875rem; font-weight: 600; padding-block: .5rem; }
.prose details { margin-top: 3rem; } .prose details > * + * { margin-top: 1rem; } .prose details h2 { margin-top: 1.75rem; font-size: 1.0625rem; } .prose details h3 { margin-top: 1rem; font-size: 1rem; }

.diagram-wrap {
  margin-inline: 0; overflow-x: auto;
  --pele-bg: var(--paper); --pele-fg: var(--fg); --pele-fg-on-light: ${CATALOG_COLOURS.light.fg}; --pele-fg-on-dark: ${CATALOG_COLOURS.dark.fg};
  --pele-muted: var(--muted); --pele-line: var(--muted); --pele-surface: var(--raised); --pele-surface-alt: var(--shade); --pele-border: var(--hairline);
  --pele-accent: var(--link); --pele-critical: var(--solid); --pele-error: var(--solid); --pele-series-1: var(--link); --pele-series-2: var(--solid); --pele-series-3: var(--fg);
  --pele-font: var(--font-sans); --pele-font-mono: var(--font-mono); --pele-radius: 8px; --pele-title-weight: 600; --pele-heading-weight: 600; --pele-bold-weight: 600;
}
.diagram-wrap > svg.pele { width: 100%; max-width: none; height: auto; min-width: var(--diagram-min); }

.specimen { display: grid; grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr)); gap: 2.25rem 1.5rem; }
.specimen figure { margin: 0; } .specimen div { display: flex; align-items: flex-end; gap: .9rem; } .specimen figcaption { margin-top: .6rem; font-size: .9375rem; }

.site-footer { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 1rem 4rem; margin-top: clamp(5rem, 11vw, 9rem); padding-block: 2.5rem 3.5rem; font-size: .9375rem; color: var(--muted); }
.site-footer p + p { margin-top: .5rem; } .site-footer nav { display: flex; gap: 1.5rem; }

@media (max-width: 52rem) {
  .hero { gap: 2rem; } .hero .mark { width: 9rem; }
  .groups { gap: 3rem 2.5rem; } .install { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 44rem) {
  .hero { grid-template-columns: minmax(0, 1fr); } .hero { gap: 1.5rem; padding-top: .75rem; } .hero .mark { display: none; } .hero p { font-size: 1.125rem; }
  .groups, .site-footer { grid-template-columns: minmax(0, 1fr); } .plugin { gap: 0 .9rem; }
  .shot { max-width: 24rem; margin-inline: auto; } .shot.whole { max-width: none; }
  .topbar nav { gap: 1.25rem; } .topbar .extra { display: none; } .facts div { grid-template-columns: 6rem minmax(0, 1fr); } .cmd pre { white-space: pre-wrap; overflow-wrap: anywhere; }
}
`;
