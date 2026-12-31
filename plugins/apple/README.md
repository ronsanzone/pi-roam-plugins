# Apple

Shows this Mac's Reminders in a project and lets its agents add, change and tick them off.

Needs: Pi running on a Mac that has your reminders, and Apple's command line tools.

Reminders is all it does so far. It uses Apple's own interface, so a change syncs through iCloud and rings on your phone like one you made there.

## Set up

1. In a project's **+ New**, choose **Reminders**. For a [bot](../bots/README.md), take the bot's project: Reminders shows under the bot.
2. Open it at the Mac's screen, press **Ask on the Mac**, then **Allow** in the question from "Apple for Pi".

macOS asks once. To take it back, turn "Apple for Pi" off in System Settings › Privacy & Security › Reminders.

## Use

Every list is on one page, what is due first on top of it. A press on the box ticks a reminder off. It stays in place for a few seconds, then under **Done today**, where another press opens it again. The field at the bottom adds one, with a list, a day and a time.

A reminder with a time rings at that time. One with only a day follows the phone's setting for all-day reminders.

In a chat of the project, ask: "remind me to call the dentist Friday at 3", "what's on my work list?", "tick that off".

| Permission | From | Allows |
| --- | --- | --- |
| Read | Viewer | Every list and reminder |
| Add, change and tick off | Participant | What it says, also for the project's agents |
| Ask for access | Editor | The question on the Mac's screen |

Everyone who may read the project sees your reminders.

## Limits

- Nothing here deletes a reminder. Do that in Apple's app.
- Apple gives other programs no tags, sections, subtasks, flags or pictures: a subtask shows as a reminder of its own.
- Times are the Mac's local time.
- The helper program is built on your Mac the first time, in `~/Library/Application Support/Apple for Pi`. Any program that runs as you can start it, and so read your reminders.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.apple
```
