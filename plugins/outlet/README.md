# Outlet

Lets programs on this machine pair with this Pi and use its models and agents.

An app pairs by a code shown in Roam's page, then opens a socket signed in as the person who allowed it. Each app and
folder gets one session in Global, the Pi's root workspace, named after the app and folder. The app can make a model call
without the agent, ask the session's agent, and offer its own tools to that agent while it is connected.

## Use

Turn the plugin on:
**Settings → This Pi → Plugins → Yours**, or `pi-roam plugin on ronsanzone.outlet`.

An app asks to pair with `POST /x/ronsanzone.outlet/pair` and `{ "app": "<name>" }`, from this machine, or with
`"device": "<its name>"` from another machine of the tailnet (see below). Roam shows
a card at the bottom of whatever page an owner has open: **"<app> wants to use this Pi"**, its 4-digit code, **Allow**
and **Refuse**. One pair waits per app name, for five minutes. Allowing issues a device sign-in for that person, labelled
`<app> on this Mac` and listed under **Your settings → Sign-ins**; its previous sign-in for that app is ended. The app's
next poll of `GET /x/ronsanzone.outlet/pair/<id>` gets the token once.

The app connects to `ws://127.0.0.1:<port>/x/ronsanzone.outlet/socket` with `Authorization: Bearer <token>`. Its frames
are the Outlet protocol v1: `hello` (app, version, folder, tools), `complete` (one model call,
no agent), `ask` (a message to the session's agent), `stop`, `result`, `model`; and Roam answers `ready`, `delta`, `step`,
`done`, `failed` and `call`.

## From another device

A program on another machine reaches Pi through `tailscale serve`, at the machine's `ts.net` name, with TLS. It may ask
to pair when Tailscale says who is signed in there (`Tailscale-User-Login`, which `tailscale serve` sets itself and
Funnel never does); requests by any other outside name, or through a relay such as Radius, are refused. The card then
names the device and that login. `wss://<name>.ts.net:<port>/x/ronsanzone.outlet/socket` is the same socket.

Its `hello` carries the same `device`. The app there has a sign-in and a session of its own, beside those of the same
app and folder on Pi's machine. That session works nowhere (it has no folder): the code is on the other device, and the
app offers tools that read it.

## Protocol

`result` answers a `call` with the app's answer whole. `ok` is the answer, not a flag: a string reaches the agent as
that text; any other JSON value reaches it as compact JSON; if no `ok` is given the agent gets `done`. An `error` text
reaches the agent as the tool's error. Answers are cut at 100 KB, with a note.

A frame that cannot be used is answered with `{ "t": "failed", "id": …, "why": … }` (the id as a string, or `""`),
saying what is wrong in one sentence; numeric ids are taken and given back as strings.

`complete`'s optional `model` may be `{ provider, model }` or `"provider/model"`, and may be any model offered to the
session; the worker loads its definition for the call without changing the session's model. `ask`'s `about` is
appended to the sent message as `About: …`, so it is part of the transcript.

If a socket drops during `ask`, the run keeps going in the session and its answer stays in Roam's transcript; the new
socket keeps the same session but does not receive the old `ask` id's frames.

## How it works

- One session per person, app and folder is kept in the plugin's `sessions` table, made at the first `hello` with the
  folder as its location and the default model. If it is archived or removed, the next `hello` makes a new one. Sessions
  live in **Global** (Pi's root workspace), not in a workspace of their own.
- The app's tools are offered to that session's agents while a socket is connected. A tool call goes to the app as
  `call` and waits 20 s for its `result`; with no app connected, the agent gets an error that says so.
- `complete` runs as a Durable task in the session's worker, calls `streamSimple` without the agent, and sends every
  delta at once. With a tool, the system prompt asks for the call; a text answer in its place fails. `stop` aborts the
  task. `model` sets the session's model; `complete`'s optional `model` is loaded for that call alone.
- `ask` places the text in the session as the person's message and follows the conversation's live view: text deltas,
  a `step` for each tool call, and `done` when the run ends. `stop` stops the run. A dropped socket leaves the run going
  in the session; its answer is kept in the transcript, not replayed to a new socket.

## Try it

With Pi running and this plugin on, in this repository:

```sh
node plugins/outlet/test/try.mjs <port>
```

It pairs as **Outlet try**, waits for you to allow the code in Roam, says hello, asks for one `complete` and prints what
streams.

## Limits

- Pairing is accepted from this machine and its tailnet; the socket is whatever the sign-in admits. The device's name is
  its own word; the login is Tailscale's.
- App tool `result` carries `ok` and `error` only, as v1 says; an answer is cut at 100 KB with a note. A tool name
  that is not a code-mode identifier is offered to the agent with other characters turned into `_`; calls still go to
  the app's original name.
- Sign-in revocation is noticed through the person's 100 most recently used sign-ins; an older revoked socket ends on
  its next reconnect.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.outlet
```
