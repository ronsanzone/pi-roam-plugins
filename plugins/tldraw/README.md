# tldraw boards

Live tldraw office boards in Pi: open a .tldraw file in a pane beside a session, and let the session's agents read, draw
on and screenshot it through the tldraw office desktop app on this Mac.

## Set up

1. `brew install --cask tldraw`, open it once and accept macOS's prompt.
2. `tailscale serve --bg --https=10001 http://127.0.0.1:8537` (the app's share port; any HTTPS port will do, the plugin
   reads `tailscale serve status`). Reload Pi's page a minute later, so it may frame the address.

No tldraw server or license key is used.

## Use

**+ New → tldraw board** makes a file in `~/tldraw`, or links an existing `.tldraw` file by its path. Agents have `make`,
`read`, `screenshot`, `run`, `recipes` (tldraw's own examples, asked of the app), `read_script` and `write_script` (the
behaviour saved in a board) under `ronsanzone__tldraw__board`.

- The app must run on the Mac; one board is live at a time (the app shares one). Another shows its last picture and
  **Make live here**.
- An open live pane saves the file every few seconds after a change; an agent's `run` saves by itself.

## Rules

| Tick | From | Gives |
| --- | --- | --- |
| Look | Viewer | picture, shapes, status, recipes, the script's text |
| Draw | Participant | the live canvas, saving |
| Run code on the canvas | Editor | JavaScript in the app's editor, writing the board's script |

- Looking at a board that isn't open opens it in the app.
- While live, the board is also reachable on the local network over plain HTTP by whoever has its link (the app's own
  sharing). The link lets its holder edit. Quitting the app or its Share switch ends it; removing a board from Pi keeps
  its file and does not stop a share.
- `run` and a file's own scripts run code in the app: open only files you trust.

## What may break

The app has no API to start a share: `desktop.ts`'s `SHARE` calls the app page's own bridge (written against 1.28.0). When
an update breaks it, the pane asks for the link from the app's **Share over network** instead.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.tldraw
```
