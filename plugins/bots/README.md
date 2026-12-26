# Bots

Shows a project as a bot in the sidebar: a small π in a bowler that shows its mood, a bubble that says what it is doing, and its chats folded behind it. Projects and chats get groups of their own below.

## Make a project a bot

In the sidebar, open the project's **⋯** and choose **Show as a bot**. To turn it back, open the bot's **⋯** and choose **Show as a project**. Nothing in the project changes, and only you see it as a bot.

A press on the bot opens its main chat: the one with the bot's own name, else its first. The number at its end opens its other chats.

## What the figure says

| What it does | It means |
|---|---|
| Stands and blinks | Free |
| Walks and smokes its pipe | Working. The line under its name says in which chat |
| Smiles and lifts its hat | An answer you haven't read |
| Turns red and loses a leg | A chat stopped before it was done. It goes once you open that chat, or after a day |
| Folds up under its hat | Nothing for twelve hours |

Its hat and trousers take your theme's accent colour and change with it; its face stays coral. Each bot after the first dresses in another colour of the theme. The figure stands still if your device asks for less motion.

## The bubble

While the bot works, the bubble shows the newest sentence it wrote, in its own words. When it wrote none, it shows what it is reading or editing. Each line stays at least four seconds. When it is done, the bubble shows how its answer starts, until you read it. A press opens the chat it speaks from.

It uses no model of its own and costs nothing. For more to read, tell the bot in its instructions to say in a sentence what it does next as it works.

With several chats at work there is one bubble, for the chat that moved last.

## On a phone

The bot's head is also in the title bar: beside its name in its own chat, and at the end of the bar in every other chat, where a press opens the bot. Its bubble drops from there for eight seconds when an answer or a failure comes in. A desktop with its sidebar collapsed shows the same.

## Limits

- Only projects at the top of the sidebar can be bots, not those inside another project.
- With several bots, the title bar shows the first one.
- A bot's **⋯** has New chat, Settings and Show as a project. To rename, move or share it, show it as a project first.
- An answer counts as unread only in a chat you have opened before, as everywhere in Pi Roam.
- It replaces Pi Roam's title bar view and screen title. With another plugin that does, only one of the two shows.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.bots
```
