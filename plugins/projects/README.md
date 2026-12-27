# Project coordinator

A session that starts worker sessions for a project's goals and is woken when one finishes, fails or stops.

## Use

In a project, choose **⋯ → New in… → Coordinator**. Tell the coordinator what you want done.

The **Overview** beside its chat lists questions for you, work in progress, suggestions and finished goals. A press on a worker opens its chat. Questions can be answered in the chat, the Overview or the Inbox.

You can write to a worker directly; the coordinator is told what it answered you. Archiving or deleting a worker frees its place. Removing the coordinator keeps its sessions.

With [Reach](../reach/README.md) on, the coordinator can send notifications to your phone.

## Project icons

**⋯ → Change icon…** gives a project one of 32 icons in one of six theme colors. Only you see it. It works without a coordinator.

## How the wake-up works

```mermaid
---
config:
  flowchart:
    curve: step
---
flowchart LR
  Chat["Coordinator"] --> W1["Worker session"]
  Chat --> W2["Worker session"]
  subgraph Server["Pi server"]
    Watch["Watches run states"]
    Batch["Gathers the news"]
  end
  W1 --> Watch
  W2 --> Watch
  Watch --> Batch
  Batch --> Wake["Wake-up"]
```

- The server checks workers every 3 seconds, without a model.
- News is gathered for 5 seconds and sent at most once a minute. Failures and stops are sent at once.
- Nothing is sent during a coordinator's turn, or after you stopped it until you write again.
- A goal without a worker is raised after 3 minutes, silent work after 1, 2, 4, 8 and 16 hours, then daily.

## Limits

- No project memory. Existing sessions can't be adopted. For schedules, use [Automations](../wake/README.md).
- The coordinator learns of a question a worker asks you only from the worker's answer or the check on silent work.
- It doesn't create or check Git worktrees itself; its instructions tell the model when to.

More in [NOTES.md](NOTES.md).

## Credits

- Pacing after [Plannotator](https://github.com/backnotprop/plannotator)'s coordinator (Apache-2.0), rewritten.
- Ideas from Mario Zechner's [Coordinator](https://github.com/badlogic/pi-roam-coordinator) (MIT), rewritten.
- Questions shown where you are, and project icons, after Claude Projects.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.projects
```
