# Project coordinator

A project gets one long-lived coordinator session. You give it outcomes; it starts worker sessions, is woken when they
finish, fail or stop, and keeps choosing the next move until each outcome is done or needs you.

## Use

In a project: **⋯**, **New in…**, **Coordinator**. It makes a session named Coordinator, with its rules as instructions
(yours to edit). Beside its chat, the **Overview** shows what needs you, what moves, what it suggests and what is done; the
line under the message box says it in a few words and opens it. A press on a worker opens its chat beside the
coordinator's. A question for you is Pi Roam's own Question: answer it in the chat, the Overview or the Inbox.

The coordinator itself is configuration: it shows in the project's Settings, not among its sessions. Removing it keeps its
sessions, but nothing wakes the coordinator any more.

## Who decides what

- **The model**, by its rules (`brief.ts`): where work goes, which way of working fits, whether a result is good enough.
- **The server**: keeps goals with what done means and the next step; shows the coordinator its goals and what each idle
  worker knows at every request; wakes it once; reminds it once of a goal nothing moves on; holds the limit of workers;
  refuses to close a goal a worker still works on.

Tools (`ronsanzone__projects__coordinator__<verb>`): `goal`, `start`, `tell`, `list`, `report`, `stop`, `offer`, for the
coordinator session alone, and `note`, for its workers.

## How the wake-up works

```mermaid
---
config:
  flowchart:
    curve: step
---
flowchart LR
  You["You"] --> Chat["Coordinator session"]
  Chat --> W1["Worker session"]
  Chat --> W2["Worker session"]
  subgraph Server["Pi server"]
    Watch["Watches run states"]
    Batch["Gathers the news"]
  end
  W1 --> Watch
  W2 --> Watch
  Watch --> Batch
  Batch --> Wake["Wakes the coordinator"]
```

- Every 3 seconds the server compares each worker's run state with what it already took in (`watch.ts`). No model runs.
- News gathers for 5 seconds. Batches are at least a minute apart; a failure or a stop breaks that gap (`rules.ts`).
- It is never sent while the coordinator is in a turn, nor after a person stopped it, until they write to it again.
- Each message is stored with its id before it is sent. After a crash the same id is sent again, and a session takes an id
  once.

The pacing follows [Plannotator](https://github.com/backnotprop/plannotator)'s coordinator (Apache-2.0), written anew.

## Limits

- No project memory, adopting of existing sessions, or schedules yet.
- Worktrees are the coordinator's judgement, by its rules: the server makes none and checks none.
- A worker that hangs, or waits on a request in your Inbox without ending its turn, is not reported.
- A person's Stop in the instant a batch is queued can drop that batch from the chat; the Overview still has the news.
- A crash while the coordinator session or a worker session is being made can leave one session too many.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.projects
```
