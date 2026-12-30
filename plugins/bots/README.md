# Bots

Shows a project in the sidebar as a figure with its status and the latest line it wrote.

To switch it on for a project, open the project's **⋯** and choose **Show as a bot**. **Show as a project** reverses it. Only you see the bot; the project doesn't change.

In the sidebar, a press on the bot opens the chat with the bot's name, or its first chat. The number beside it opens the others.

## Apps

Widgets, documents and boards that live in the project itself are the bot's apps. They stand under the bot in the
sidebar, each with an icon that comes from its name: a To-do gets a checklist. On a phone, or with the sidebar collapsed, a press on the bot opens them, with the way to its chat below.

To make something in a chat an app, open the chat's Settings, choose **Move…** in its **⋯**, then the bot's project. It keeps its data, and
every chat of the project can use it. **Move…** back to a chat reverses it.

## Status

| Figure | Status |
|---|---|
| Stands and blinks | Idle |
| Walks, smokes a pipe | Working |
| Smiles, lifts its hat | Unread answer |
| Red, one leg missing | A chat failed. Clears when you open it, or after a day |
| Folded under its hat | Idle for 12 hours |

While a chat works, a bubble shows its latest sentence, or the file it is reading or editing. With several chats at work, it shows the one that moved last. No model is used for this.

On a phone, or with the sidebar collapsed, the bot is in the title bar. With an answer or a failure it comes down to the line over the message box, says what it is for eight seconds, and stands there until you have read it. A press opens that chat. Where that line has no room, it stays in the title bar. On an iPhone Duo with [Duo](../duo/README.md) on, the bot is always beside the clock and speaks from there.

## Limits

- Only top-level projects can be bots.
- The title bar shows the first bot only.
- To rename, move or share a bot, show it as a project first.
- Conflicts with other plugins that replace Pi Roam's title bar view or screen title.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.bots
```
