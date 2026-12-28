# Panes

Adds icons to split and zoom a pane at the end of its tabs, and a zoom that covers the sidebar too.

## What it does

- **Icons:** split right, split down and zoom, on the pane in use and on the one whose tabs the pointer is over. They do the same as Pi's own keys, which the tooltips show. A pane narrower than 280 points keeps only zoom.
- **Splitting a pane with one tab:** choose what to open beside it. With more tabs, the shown one moves to the new half.
- **Zoom:** the pane grows over the others and the sidebar. The lit button, or the same key, leads back. A dot on it means something new opened behind.
- **⋯** with the list of tabs is there when some don't fit.

On a phone a pane has the screen to itself, so there is no zoom:

- **One row on top** has the way to the sidebar, the tabs, **+** and **⋯**. The chat's name is in the sidebar. The message box is one line until you press it, and the chat's text is a little smaller.
- **iPhone Duo, closed,** with [Duo](../duo/README.md) on: no row. Each open pane has a button beside the clock, up to five. Press the shown one again, or hold any, for its name and **Close**.

While you read, the bars leave: half a screen up from a chat's end, or down in a view. They come back at the chat's end or the view's top. An iPhone then has a small bar with the open panes and a pen to write. On the closed Duo, press the chat's own button for the message box; on the open one only the box leaves. With words in it, the box stays.

With "Reduce motion" on, nothing moves.

## Limits

- Zoom belongs to a session. It ends when you open something in another pane.
- A session has one Terminals pane, so a split can't open a second one.
- An update of Pi can break the icons. Turn the plugin off until it is updated.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.panes
```
