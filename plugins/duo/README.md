# Duo

Fits Pi to an iPhone Duo, opened from its home screen icon.

iOS stands the clock, the battery and the camera in a strip at the right. From iOS 27.3 on Pi is drawn under it: the text keeps clear of the clock, and the shown chat's buttons stand below it.

## Beside the clock

- **Sidebar** shows and hides it. A dot says something in the Inbox waits for you.
- **Open beside the chat**: Files, Changes, Terminals and the rest.
- **⋯**: the chat's model, where it works, what it used, **Share…** and **Session info**.
- At the bottom your bot, while the sidebar is away.

All else is in the sidebar.

## Closed

- While only Chat is open, there are no tabs. A second view brings them.
- The message box is one line until you press it.

## Open, held sideways

- Two columns, not three. A view opened beside the chat takes the sidebar's place, and the two meet at the fold. Close the view and the sidebar is back.
- To see the sidebar meanwhile, press its button. It lies over the chat until you choose something or press beside it.
- Drag the line between chat and view to divide them yourself.

## Opening and closing

What you were reading stays at the top. Without this, Pi goes to the end of the conversation.

Nothing changes on a computer.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.duo
```
