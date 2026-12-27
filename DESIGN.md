# Design

## Icons

The style is Pi Mosaic & Wire by Rui Carmo, from [rcarmo/pi-roam-plugins](https://github.com/rcarmo/pi-roam-plugins) (MIT): a tile, a line drawing and square blocks. The colors are ours.

- Grid 64 × 64. Drawing inside 11 to 53, lines 1.8.
- Blocks are squares of 2.8 to 6.2, corner radius 0.8, 1 apart. Two to four colors in most icons.
- At 24 pixels and less: no tile, lines 2.2.
- No ids, gradients, masks, scripts or text.

Drawings are in `ICON_SPECS` in `scripts/generate-icons.ts`. `bun run sync:icons` writes `assets/icons/` and each plugin's `icon.svg` and `icon.tsx`; `bun run check` compares them. Pi's list of plugins can't show these icons, so `icon` in `plugin.json` names one of Pi's own.

## Colors

The site, README and link previews use the theme Yuki-akari from `plugins/themes`, light and dark. Inside Pi, icons use the theme in use.

| Block | Pi token | Share |
|---|---|---|
| `coral`, `claw` | `background-fill-data-viz-200` | 82%, 100% |
| `blue`, `cyan` | `text-link` | 90%, 72% |
| `yellow`, `violet` | `focus-ring` | 90%, 100% |
| `green` | `text-positive` | 72% |

The rest of each share is the page color. A test checks a contrast of at least 3:1 on the page and the sidebar in all themes of `plugins/themes`.

## Text

State what a plugin does, what it needs and how to install it. The first paragraph of a plugin's README is its `line` in `scripts/lib/site-copy.ts`, which the site and the root README also use. Sentence case.

## Site

`bun run build:site` writes `docs/`. A push to `main` publishes it.

- Type: Niphra Sans, and Niphra Mono for code, served from the site.
- Text up to 40rem wide, pictures up to 70rem.
- Pictures in `assets/screenshots/` show the plugins with sample data: light, dark, and a phone version. No real names, paths or conversations.
- Link previews: 1280 × 640 PNG, light and dark.
