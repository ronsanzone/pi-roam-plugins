# Changelog

## [0.3.0]

### Changed

- Automations is an app of its own: open it from its tile on Home, the button below Search in the sidebar, or the command menu (Open Automations). It no longer sits among your chats.
- What an automation does and its runs stand side by side where there is room.
- Long commands and code wrap.

## [0.2.2]

### Changed

- An automation that runs has Pi's own mark for work, so it differs from a failed one by more than color.

## [0.2.1]

### Changed

- The icon takes the colors of your theme, light and dark.
- The README is shorter.
- Needs Pi Roam 1.12 or newer.

## [0.2.0]

### Added

- An Automations page in the sidebar: everything that runs by itself, its next run, what each run did, and Run now, Pause, Edit, Delete and Fix in session.
- Automations can run a command or code without a model. Code has the agent's tools, remembers things from run to run, and asks an agent only when there is something to do.
- A prompt can go to a new agent each time, on a model you choose, so it no longer makes your conversation longer.
- Cron expressions, intervals from 15 seconds, an end, and a time limit.
- An automation that fails five times in a row pauses itself.

### Changed

- Wake is called Automations now. Your routines and their history come along.
- A run cut off by a restart goes on where it was, and its answer is always its own, also when the session was busy with something else.

## [0.1.0]

### Added

- Routines for a session: reminders, days of the week and intervals, set up by asking its agent, with their past runs and a switch in Settings.
