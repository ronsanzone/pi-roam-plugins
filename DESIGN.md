# Design

## Rules for plugins

1. **Start from Pi as it is.** Use Pi's own controls and its tokens for color, type and spacing. Change something only when it does more for the person using it. Projects is the example to copy.
2. **Quiet at rest, details on demand.** Show times and secondary buttons on hover, keyboard focus or tap.
3. **Strong color in small places.** Accent and status colors go on buttons, marks and icons. Large areas stay close to the page color.
4. **One ornament, where it means something.** The wave marks passed time and appears nowhere else. No decorative strokes, no lines behind text.
5. **The user's ink marks the user.** Only their own messages have a light tint of the accent. All others are gray.
6. **Nothing calls from the top of a chat.** Mark the row of the session that waits, by shape as well as color. A page opened to see what waits may list that first.
7. **One typeface, comfortable lines.** Pi's sans everywhere, its code font for code. About 80 characters a line, more space before each question.
8. **Themes change color, looks change shape.** Every theme works with every look.
9. **Facts over copy.** Say what it does and what it needs.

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
