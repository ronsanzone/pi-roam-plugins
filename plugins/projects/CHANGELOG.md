# Changelog

## [0.7.1]

### Fixed

- A coral project icon is a little darker on light themes, so it stands out on the open project's row too.

## [0.7.0]

### Changed

- A worker at work reads the coordinator's message at its next step, instead of after its whole turn. A change of plan
  used to wait for the work it was to change.
- The rules ask for speed and judgement: something you can react to in minutes, and how much to check is the worker's call.
  Rigor comes from you, your project's instructions or a real risk.
- One yes to trying something covers its rounds, until you say otherwise.
- Coordinators that still have the rules as shipped get the new ones; rules you edited stay yours.

## [0.6.1]

### Changed

- The icon takes the colors of your theme, light and dark.
- The README is shorter.

## [0.6.0]

### Changed

- The coordinator's rules are half as long and ask for more: for something open, it asks a worker for the version you
  would be delighted by and leaves the way there open. A small fix stays a small fix, without a goal.
- What is made to be looked at, the worker improves once itself. A second worker reviews only what is hard to undo, or
  what you want reviewed.
- A worker that misses something only you can give finishes the rest first, then says what it needs.
- The rules no longer say when to send a notice to your phone. If you count on them, say so in the coordinator's
  instructions.
- Coordinators that still have the rules as shipped get the new ones; rules you edited stay yours.
- Needs Pi Roam 1.12 or newer.

## [0.5.0]

### Added

- A project can have its own icon in the sidebar, in place of the folder: open the project's **⋯**, choose
  **Change icon…**, and pick one of 32 small pictures and one of six colours of your theme. The choice is kept at once and
  is yours alone; **Use the folder** takes it away again. A project shown as a bot keeps its figure.

## [0.4.0]

### Added

- A question a worker asks you itself shows under **Needs you** in the Overview, where you can answer it, and counts in
  the line under the message box.
- Asked how things stand, the coordinator begins with whether anything needs you. Woken by reports with nothing for you
  yet, it answers "✓". Coordinators that still have the rules as shipped get the new ones; rules you edited stay yours.
- With Reach on, the coordinator sends one notice to your phone when something needs you and you didn't just write to
  it: a goal waiting for your answer, a worker waiting for one, or a failure it can't get around. Never for progress.
- A worker is told to say what is missing and stop instead of inventing it, and that what you write to it outranks the
  coordinator. The coordinator is told which answers a worker gave you directly, and not to undo what you decided there.

### Fixed

- A worker whose session you archive or delete no longer counts as at work: it frees its place under the limit and no
  longer keeps its goal open. The Overview shows it as archived or deleted. The coordinator is told once if the worker was
  at work, had a message waiting or had news it hadn't heard; a finished one goes without a word. An archived worker gets
  what was waiting for it when you restore it.
- Every answer of a worker reaches the coordinator, in order, as far back as a session lets them be read. Before, a
  worker told something while it worked lost its first answer. `report` reads several of the newest answers with `last`.
- A worker that is at work because you wrote to it counts against the limit, and gives its place back when it rests.
- A coordinator session you delete is made anew, with the rules as shipped and the model of the first, or the project's
  if that one is no longer offered. It takes over the goals, the workers and the news that waited, and asks again what
  you had not answered. Rules you had edited go with the deleted session. An archived one is left for you to restore.
- A worker whose first run fails at once shows under Needs you, not under Done.

### Changed

- The coordinator hears a worker's answer while that worker is already at work on a later message.
- Refused at the limit, the coordinator is told to keep the work as its goal's next step.

## [0.3.1]

### Fixed

- A message to a worker of more than about 100 characters arrives, once. Before, it never did, and the coordinator heard
  of no worker any more. Messages stuck that way are sent after the update.
- A worker that can't be reached no longer keeps the others' news from the coordinator.

## [0.3.0]

### Added

- The coordinator is woken to check on open work nothing is heard of: after an hour, then ever less often, then daily.
  A worker that hangs, or waits in your Inbox, is noticed, and a goal it was reminded of once is no longer forgotten.

### Changed

- A worker's time at work counts from its current work, not from its first.

## [0.2.0]

### Added

- First release in this catalog: a coordinator session for a project, its workers, goals, suggestions and Overview.
