# Roam Themes

Color themes Yuki-akari, Yama-budo and Waffle Cat, layout styles and a theme editor.

| Theme | Light | Dark |
|---|---|---|
| Yuki-akari (default) | Yes | Yes |
| Yama-budo | Yes | Yes |
| Waffle Cat | No | Yes |

## Use

In your settings, under **Themes**:

- **Pairs:** a light and a dark theme together.
- **Paper:** the page of the light theme: its own, Cotton, Natural, Ivory, Cream, Linen or Rose. Text and accent colors
  stay. Each theme remembers its paper.
- **Color scheme:** Auto, Light or Dark.
- **Look:** the layout style.
- **Text width:** how wide a conversation runs on a desktop screen: Narrow, Default, Wide or Full.
- **Tint with theme:** off, only links, buttons, focus, status and code take the theme's colors.
- **Light Mode**, **Dark Mode:** one theme for each. Hover to preview, press to keep.

The command menu has **Change Theme…**, **Change Paper…**, **Switch Appearance Mode**, **Switch Look** and **Switch Text Width**. Choices are saved with your account.

## Looks

- **Original:** Pi unchanged.
- **Ledger:** 28px sidebar rows, underlined tabs, and lines instead of fills.
- **Threads:** the session as a raised card, pill tabs, rounder corners.
- **Yohaku:** only the conversation changes.
  - Prose stops sooner than code and tables, with more space before each question.
  - Times, **Copy** and **Quote** show when you point at a message or tap it.
  - A wave with the time marks a pause of an hour or more, with the date on a new day.
  - A ring in the sidebar marks a session that waits for your answer.

On a phone, a look changes only the transcript and the composer.

## Theme studio

In a session, choose **+ → New… → Theme draft**, or ask an agent for one. A draft has a light and a dark side, previewed on your own page beside another draft or theme.

- **Edit** opens the colors, samples, the last 20 changes with undo, and comments.
- **Ask the agent** sends the open comments to the chat.
- A draft isn't added to the list of themes.

## Limits

- Terminal colors other than background and text, HTML widgets and Pi's logos don't change.
- After a Pi Roam update, a look can miss parts whose markup changed.

## Sources

- Waffle Cat, and the dark side of Yama-budo: [OldJobobo/waffle-cat](https://github.com/OldJobobo/waffle-cat) by John Stuart Brown (MIT). See `THIRD-PARTY.md`.
- Yuki-akari, and the light side of Yama-budo: made for this plugin.

How looks and color tokens work is in [NOTES.md](NOTES.md).

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.themes
```
