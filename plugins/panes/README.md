# Panes

Adds icons to split and zoom a pane at the end of its tabs, and a zoom that covers the sidebar too.

## What it does

- **Icons:** split right, split down and zoom, on the pane in use and on the one whose tabs the pointer is over. They do the same as Pi's own keys, which the tooltips show. A pane narrower than 280 points keeps only zoom.
- **Splitting a pane with one tab:** choose what to open beside it. With more tabs, the shown one moves to the new half.
- **Zoom:** the pane grows over the others and the sidebar. The lit button, or the same key, leads back. A dot on it means something new opened behind.
- **⋯** with the list of tabs is there when some don't fit.

- **On a phone** the zoom hides the title, the tabs and the message box. Two buttons stay: write, and the way back. On an iPhone Duo they stand in the strip of [Duo](../duo/README.md), and a zoom stays as you fold it.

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
