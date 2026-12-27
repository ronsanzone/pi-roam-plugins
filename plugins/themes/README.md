# Roam Themes

Gives Pi 48 color themes and four looks. The themes are the 41 of the Rex terminal app, OldJobobo's Waffle Cat, the two
greys of Threads, and two pairs for a season; you choose one for light and one for dark, or a pair for both. A look reshapes Pi itself and goes with every theme. Your choices are
saved with your account and follow you to every device.

## Use it

- **Your settings, Themes** (your name in the title bar, then Themes):
  - **Your pairs**: a light and a dark theme that go together, for a season. Press one to put on both. Rest the pointer on
    it to see the page in it first. Light and dark can still be chosen apart, below.
  - **Color scheme**: Auto, Light or Dark. This is Pi's own Theme preference, the same one as under Preferences.
  - **Look**: Original, Ledger, Threads or Yohaku; see [Looks](#looks).
  - **Tint with theme**: on, the whole interface takes the theme's colors. Off, Pi keeps its own backgrounds and text, and
    the theme colors only links, buttons, focus, status and code.
  - **Light Mode** and **Dark Mode**: a strip of themes each. Rest the pointer on a card, or move with the arrow keys, to
    see the page in that theme; press it, or Enter, to keep it. The strip of the appearance not showing changes nothing
    until that appearance shows.
- **Change Theme…** in the command menu (⌘K): type part of a name and move with the arrow keys; the page wears the
  highlighted theme. The pairs come first, and put on both sides. Enter keeps it; Escape, Back or a press outside gives your theme back. On a phone, tap to try and press
  Use to keep.
- **Switch Appearance Mode** in the command menu goes from dark to light and back.
- **Switch Look** in the command menu goes to the next look, the first after the last.

Each command takes a key of your own under Keyboard shortcuts.

## Theme studio

A theme draft is a theme in the making, with a light and a dark side. In a session, press **+**, then **New…** and
**Theme draft**, and choose the theme it starts from; or ask your agent for one. Open it beside a chat.

It opens for choosing: two large previews of your own page.

- The first is the draft, the second what you pick under **Compare with**: another draft of the session or of the places
  above it, the draft's own other side, or a theme here. The arrows beside it go through the other drafts one by one.
  **Light** and **Dark** switch both. They scroll together, and follow the chat beside them.
- **Full window** draws both at their true size, for judging small text. The Left and Right keys go through the drafts,
  and **Comment** over a preview says something about that draft as a whole. Escape goes back.

**Edit** opens the rest, and stays open on that draft until you press **Done**:

- **The colors** are on the left, a split square where Pi draws another color than the draft's somewhere. Pick one to
  change it. **What Pi draws** names each place, the color used there, and why it differs.
- **Samples** shows what a chat seldom does in the previews: buttons, statuses, pressed rows, a code change, charts.
- **Changes** lists the last 20, yours and the agents'; what an agent changes for one request is one. **Undo** puts both
  sides back as they were before a change. On an older one it says how many newer ones go with it. That can be undone too.
- **Comments** go on the color picked or on the whole draft. **Ask the agent** puts the open ones into the session's chat
  as your message; the agent changes the draft and answers each, and your previews follow.

The previews hold a still copy of the page. **Copy the page again** takes a new one, also after you change the look. The
copy stays in that browser window's memory: it isn't saved, sent or shown to anyone else who opens the draft. Terminals
and widgets are blank in it. On a phone, or with no chat beside the studio, the previews show the samples.

A draft doesn't change your own theme, and isn't in the list of themes. Editors of its place change it, Participants
comment, Viewers look.

## Looks

A look changes how Pi is shaped and leaves its colors to the theme, so any theme goes with any look.

- **Original**: Pi as it comes. Nothing of the plugin's shapes the page.
- **Ledger**: dense and quiet. Sidebar rows are 28px. The row in use and your own messages carry a rule down their side
  instead of a fill. Tabs stand on a hairline, the one in use underlined. The composer is a hairline box. Times, the
  summary of a run, tab names and the composer's footer are in the code font.
- **Threads**: the sidebar lies on the window and the session is a card raised from it, 4px in. Tabs are pills. Your own
  messages are a faint box the width of the column. Corners are rounder everywhere. With Tint with theme on, the window
  takes the theme's sidebar color; off, the page's own, a step darker. The themes Threads Dark and Threads Light are its greys, with no accent color; the look doesn't need them.
- **Yohaku**: Pi as it comes, calmer to read; see [below](#yohaku).

What Ledger and Threads reshape: the sidebar, the tabs, your messages, the summary of a run, and the composer. They add
nothing Pi doesn't draw. On a phone a look keeps Pi's own
frame and touch sizes, and reshapes the transcript and the composer only.

### Yohaku

The blank part of the page: more air, and time only where it passed. MD, Midori's paper brand, uses the word for the blank
space writing makes, "[a margin in time, not just on the surface of paper](https://md-product.com/en/pages/about)".

The sidebar, tabs, menus and settings stay Pi's. The conversation gets calmer:

- Prose ends at about 80 characters. Code, tables and pictures use the whole column, which fits 80 characters of code.
- There is more air before each question, so it stands with its answer.
- Your bubble has a breath of the theme's link color.
- **Times** show when you point at a message, or tap it on a phone, or walk through the conversation with the keyboard.
  Copy and Quote come with them; the newest answer keeps its two, and so does every answer on a phone. Nothing moves.
- **A wave** marks a pause: it stands above your words, with the time, when you write an hour or more after you last wrote.
  On a new day it runs across the page and says the date. What agents report meanwhile neither causes a mark nor hides
  one. Where nobody but agents writes, each new day has one. The conversation's start says since when.
- **A ring** in the sidebar, where the time stood, marks a session that asked you something and waits.

The marks need more than rules: `yohaku.tsx` gives Pi's rows attributes (`data-themes-*`) while the look is on, and takes
them back with it. `pauses.ts` is the rule for a pause.
To rename the look, change `YOHAKU` in `messages.ts`. Its id in `skins.ts` stays: people's choices are kept by it.

What stands between two messages hangs on the upper one. Older rows load above the row a person is reading, and Safari
keeps that row in place only while its own box doesn't change; else it throws them to the conversation's start.

### How a look is made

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

## What it doesn't color

- **Terminal colors.** A terminal takes the theme's background and text, but Pi works out its 16 colors, cursor and
  selection itself, and offers plugins no way to give them. Pi's `pi.terminals` would need to read them from tokens or a
  registry.
- **HTML widgets**, which run apart from the page, and Pi's logos.

## Where the colors come from

The 41 Rex palettes are those of the Rex terminal app, by Superlogical.

### The pairs

The owner chose their colors, side by side in the theme studio. They stand in `themes/pairs.ts`, the newest season first.

- **Yuki-akari**, for January and February: the light that snow gives off at night. Its inks are charcoal, peacock and a
  blue-purple.
- **Yama-budo**, for fall: wild mountain grape, and Pilot's plum-purple Iroshizuku ink of that name. Gold for what you
  press, plum for links. The dark side is OldJobobo's Waffle Cat with plum links and selection, the light side plum ink on
  pale paper.

To rename a pair, change its `name` there. The ids stay: people's choices are kept by them.

### Threads Dark and Threads Light

The neutrals, hairlines and status colors follow Amp's pages: near-black on near-white and back, with no accent color. The
terminal's other colors were chosen to sit with them.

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
terminals use the theme's own background, the sidebar and menus Rex's sidebar and raised surfaces. Hover, pressed and
tinted fills are derived. A head script puts the last look on the page before its first paint.

Text reaches 4.5:1 on every background Pi draws it on (also hovered rows and a diff's lines), and what a control is told by
3:1. A color that misses is made lighter or darker by the least that does; the theme studio shows each, and
`scripts/contrast-report.ts` writes them all to a file. Hairlines are held to 1.25:1.
The two Silver Point themes are all greys, so their status colors get a muted hue to tell a failure from a success.

The sidebar's own background is the one thing not done by tokens: Pi has a single token for both, so one CSS rule finds the
sidebar by the coding app's `data-coding-sidebar` and `data-coding-drawer-kept`. If Pi renames them, the sidebar takes the
page's background.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.themes
```
