# Outlet

Lets programs on this machine pair with this Pi and use its models and agents.

An app pairs by a code shown in Roam's page, then opens a socket signed in as the person who allowed it. Each app and
folder gets one session in Global, the Pi's root workspace, named after the app and folder. The app can make a model call
without the agent, ask the session's agent, and offer its own tools to that agent while it is connected.

## Use

Turn the plugin on:
**Settings → This Pi → Plugins → Yours**, or `pi-roam plugin on ronsanzone.outlet`.

An app asks to pair with `POST /x/ronsanzone.outlet/pair` and `{ "app": "<name>" }`, from this machine only. Roam shows
a card at the bottom of whatever page an owner has open: **"<app> wants to use this Pi"**, its 4-digit code, **Allow**
and **Refuse**. One pair waits per app name, for five minutes. Allowing issues a device sign-in for that person, labelled
`<app> on this Mac` and listed under **Your settings → Sign-ins**; its previous sign-in for that app is ended. The app's
next poll of `GET /x/ronsanzone.outlet/pair/<id>` gets the token once.

The app connects to `ws://127.0.0.1:<port>/x/ronsanzone.outlet/socket` with `Authorization: Bearer <token>`. Its frames
are the Outlet protocol v1: `hello` (app, version, folder, tools), `complete` (one model call,
no agent), `ask` (a message to the session's agent), `stop`, `result`, `model`; and Roam answers `ready`, `delta`, `step`,
`done`, `failed` and `call`.

## How it works

- One session per person, app and folder is kept in the plugin's `sessions` table, made at the first `hello` with the
  folder as its location and the default model. If it is archived or removed, the next `hello` makes a new one. Sessions
  live in **Global** (Pi's root workspace), not in a workspace of their own.
- The app's tools are offered to that session's agents while a socket is connected. A tool call goes to the app as
  `call` and waits 20 s for its `result`; with no app connected, the agent gets an error that says so.
- `complete` runs as a Durable task in the session's worker, calls `streamSimple` without the agent, and sends every
  delta at once. With a tool, the system prompt asks for the call; a text answer in its place fails. `stop` aborts the
  task. `model` sets the session's model; `complete`'s optional `model` uses a model the worker has already loaded.
- `ask` places the text in the session as the person's message and follows the conversation's live view: text deltas,
  a `step` for each tool call, and `done` when the run ends. `stop` stops the run.

## Try it

With Pi running and this plugin on, in this repository:

```sh
node plugins/outlet/test/try.mjs <port>
```

It pairs as **Outlet try**, waits for you to allow the code in Roam, says hello, asks for one `complete` and prints what
streams.

## Limits

- Pairing is accepted only from loopback; the socket is whatever the sign-in admits.
- App tool `result` carries `ok` and `error` only, as v1 says. A tool name that is not a code-mode identifier is
  offered to the agent with other characters turned into `_`; calls still go to the app's original name.
- `ask`'s `about` is appended to the message as `About: …`, so it is part of the transcript.
- Sign-in revocation is noticed through the person's 100 most recently used sign-ins; an older revoked socket ends on
  its next reconnect.
- A `complete` with a different `model` needs that model's definition loaded in the session's worker: send `model`
  first, or choose it as the session's model. `model` may be `{ provider, model }` or `"provider/model"`.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.outlet
```
