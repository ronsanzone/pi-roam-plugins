# Notes on Roam Themes

For whoever changes the plugin.

## How a look is made

`skins.module.css` holds every rule, each starting at the look's name on `<html>` (`data-ronsanzone-themes-skin`), which
`skins.ts` sets and the head script puts there before the first paint. Two kinds of rule:

- **Sizes and shapes by token**: Elanor's radius and size tokens set anew, on the page or on one part.
- **Rules on Pi's own parts**, found by the attributes Pi's plugins mark them with (`data-coding-*`, `data-pane-*`,
  `data-transcript-*`, `data-composer-*`), never by a generated class name. Some reach a part Pi marks with nothing by
  its place: a message's bubble (`article[data-transcript-user] > div:first-child`), the sidebar row's line
  (`[data-coding-item] > div`) and a tab's button (`[data-pane-tab] > button`).

If Pi renames an attribute or moves one of those children, that rule stops matching and the part shows as Pi draws it.
Nothing else breaks, and no test here catches it: the tests have no real Pi page. After a Pi Roam update, look at the
looks once. In Yohaku, see that times still hide and show, that a wave stands where you came back, and that a session with
an open question has its ring. Pi takes no `data:` image from a plugin's rules, so the wave is made of gradients.

### Yohaku

The marks need more than rules: `yohaku.tsx` gives Pi's rows attributes (`data-themes-*`) while the look is on, and takes
them back with it. `pauses.ts` is the rule for a pause.
To rename the look, change `YOHAKU` in `messages.ts`. Its id in `skins.ts` stays: people's choices are kept by it.

What stands between two messages hangs on the upper one. Older rows load above the row a person is reading, and Safari
keeps that row in place only while its own box doesn't change; else it throws them to the conversation's start.

## What it doesn't color

- **Terminal colors.** A terminal takes the theme's background and text, but Pi works out its 16 colors, cursor and
  selection itself, and offers plugins no way to give them. Pi's `pi.terminals` would need to read them from tokens or a
  registry.
- **HTML widgets**, which run apart from the page, and Pi's logos.

## Where the colors come from

### The pairs

The owner chose their colors, side by side in the theme studio. They stand in `themes/pairs.ts`, the newest season first.

- **Yuki-akari**, for January and February: the light that snow gives off at night. Its inks are charcoal, peacock and a
  blue-purple.
- **Yama-budo**, for fall: wild mountain grape, and Pilot's plum-purple Iroshizuku ink of that name. Gold for what you
  press, plum for links. The dark side is OldJobobo's Waffle Cat with plum links and selection, the light side plum ink on
  pale paper.

To rename a pair, change its `name` there. The ids stay: people's choices are kept by them.

### Waffle Cat

The palette is [Waffle Cat](https://github.com/OldJobobo/waffle-cat) by John Stuart Brown (OldJobobo), under the MIT
license; its text is in `THIRD-PARTY.md`. The colors of the interface around it are this plugin's choice among the owner's
own Zed, pi and theme picker files, which differ:

| Role | The files say | Used here |
| --- | --- | --- |
| Raised surfaces | Zed `#422f26`; pi `#4c3426`; the picker's Neovim theme `#362d30` | `#362d30`: Pi draws its top bar and menus in one color, and the browns are too loud across every page |
| Sidebar | Zed: the page's own; Neovim `dark_bg` `#1f181c` | `#1f181c`, so the sidebar is a layer of its own |
| Information | Zed `#c87d2a`, the accent; its `hint` `#9eb8b2` | `#9eb8b2`, so information isn't mistaken for a warning |
| Links | Zed the accent; pi `#9eb8b2` | the accent |
| Hairlines | Zed `#a58c82`; pi the accent | `#4a3d3f`, between Zed's and the background: theirs outline a few panes, Pi's are everywhere |
| Text on the cursor | none | the background |

## How a theme becomes Pi's colors

`tokens.ts` maps a theme to Pi's `--semantic-color-*` tokens, which `page-colors.ts` sets on `<html>`. The page and
terminals use the theme's own background, the sidebar and menus its sidebar and raised colors. Hover, pressed and
tinted fills are derived. A head script puts the last look on the page before its first paint.

Text reaches 4.5:1 on every background Pi draws it on (also hovered rows and a diff's lines), and what a control is told by
3:1. A color that misses is made lighter or darker by the least that does; the theme studio shows each, and
`scripts/contrast-report.ts` writes them all to a file. Hairlines are held to 1.25:1.
In a theme all in greys, a draft say, the status colors get a muted hue to tell a failure from a success.

The sidebar's own background is the one thing not done by tokens: Pi has a single token for both, so one CSS rule finds the
sidebar by the coding app's `data-coding-sidebar` and `data-coding-drawer-kept`. If Pi renames them, the sidebar takes the
page's background.
