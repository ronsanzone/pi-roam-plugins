# Changelog

## [0.6.0]

### Added

- An automation can start when its address is called, by a git hook, a build or a Shortcut, and gets what was sent. Choose **When called** in the form, or ask an agent.

### Changed

- A tool that code needs and that isn't there, such as an MCP server that is away, no longer counts as a failure at once. The automation says what it waits for, and tries again at each due time for a day.
- Automations are stored in a new way. An earlier version can't read them afterwards, so to go back you need a backup from before the update.

### Fixed

- What code printed before it failed no longer stands between marks.

## [0.5.0]

### Added

- The agent of any chat can list, change, run, stop, pause and delete the automations of every session: "pause the morning brief" works wherever you say it. Hide Automations in a session to keep it out of this.
- A session's automations stand beside its chat: the number under the message box opens them, and so does **+**.

## [0.4.2]

### Fixed

- **Stop** pressed while a run is still starting keeps it from running. It said "Stopped", and the run went on.
- An agent asked to delete an automation can delete nothing but an automation of its session. Given the id of something else, such as a document, it deleted that.
- Unsaved changes in one automation's Settings no longer show up in another's, where Save would have put them.
- An automation that pauses itself, or a one-time run that fails, also says so when its session had stopped answering.
- An agent can delete an automation while it answers it, and finishes that answer.
- An automation due at the moment Pi looks for what is due could start up to 30 seconds late.
- A change that is refused leaves the name as it was.
- After a while away, the page says how many due times were missed. It always said one.
- A run that ended in time no longer counts as failed when Pi hears of it only after its time limit.
- Code that hands on a prompt that is too long, or names a thinking level there isn't, fails at once and says why. It used to hang until its time limit.

## [0.4.1]

### Fixed

- A prompt no longer fails because Pi restarted just as its agent asked for the model's key. The agent goes on where it was, and repeats nothing.

## [0.4.0]

### Added

- **Stop** ends a run under way.
- **Edit** changes everything: the name, who answers and on which model, the end and the time limit. It shows the next runs as you type, says what is wrong before you save, and keeps what you haven't saved while you look at something else.
- **New automation** has a form beside the sentence. What you make there shares one session, Automations, instead of a new session each.
- An automation whose session is archived says so, and restores the session.
- When an automation pauses itself, or a one-time run fails, its session says so. With Reach, so does your phone.
- An agent can rename, stop and delete its automations, look at one whole, and choose a model by its name.

### Changed

- A failure comes first, with the end of what it said. Answers read as in a chat, code has colors and line numbers, and what is cut says so.
- One line tells how an automation stands. Runs are one line each, with how long they took, and open in place.
- A run can be opened while it is under way.
- The list says when each one runs next and shows failures first. Completed ones are folded.
- A run is stopped after an hour unless you set another limit. It used to go on unseen after six.
- All runs of an automation share one conversation, so Pi starts faster and stores less.

### Fixed

- Code with a time limit that asked an agent counted as failed when the answer took longer than the limit.
- Skipped runs pushed real ones out of the history. They are counted now.
- A long run beside many short ones couldn't be stopped, and could start again after a restart.
- `*/30 * * * *` paused for an hour and a half when the clocks went back.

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
