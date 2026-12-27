# tldraw boards

Opens `.tldraw` files beside a session. Agents can read and edit them.

Needs: a Mac with the tldraw desktop app, and Tailscale.

While a board is live, anyone on your network with its link can edit it, over plain HTTP. Quit the app or turn off its Share switch to end this. Removing the board from Pi doesn't.

## Set up

1. `brew install --cask tldraw`, and open the app once.
2. `tailscale serve --bg --https=10001 http://127.0.0.1:8537`. Any HTTPS port works.
3. Reload Pi after a minute.

## Use

**+ New → tldraw board** makes a file in `~/tldraw` or links an existing one. One board is live at a time; the others show their last picture. Changes are saved every few seconds.

| Permission | From | Allows |
| --- | --- | --- |
| Look | Viewer | Picture, shapes, status, the script's text |
| Draw | Participant | Editing and saving |
| Run code on the canvas | Editor | JavaScript in the app, and the board's script |

Scripts run in the app, including those saved in a file. Open only files you trust.

## Limits

- Written for tldraw 1.28.0. The app has no API for sharing, so an update can break it; the pane then asks for the link from **Share over network**.
- The tldraw app has to run on the Mac.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.tldraw
```
