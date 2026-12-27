# Notes on the project coordinator

For whoever changes the plugin.

## Who decides what

- **The model**, by its rules (`brief.ts`): where work goes, which way of working fits, whether a result is good enough.
- **The server**: keeps goals with what done means and the next step; shows the coordinator its goals and what each idle
  worker knows at every request; wakes it once; has it look at work nothing is heard of; holds the limit of workers,
  counting every worker at work, also on a run you started; refuses to close a goal a worker still works on; makes the
  coordinator a new session if you delete its own.

Tools (`ronsanzone__projects__coordinator__<verb>`): `goal`, `start`, `tell`, `list`, `report`, `stop`, `offer`, for the
coordinator session alone, and `note`, for its workers.

## The wake-up

- Every 3 seconds the server compares each worker's run state with what it already took in (`watch.ts`). No model runs.
  It reads every answer a worker gave since the last look, so one given just before a follow-up is not lost.
- News gathers for 5 seconds. Batches are at least a minute apart; a failure or a stop breaks that gap (`rules.ts`).
- It is never sent while the coordinator is in a turn, nor after a person stopped it, until they write to it again.
- Open work always comes back to the coordinator. A goal no worker is on is brought up after 3 minutes. Any open goal, and
  any worker at work, that nothing is heard of is brought up after an hour, then after 2, 4, 8 and 16, then daily: so a
  worker that hangs, or waits for an answer in your Inbox, is noticed. A goal waiting for your answer is left alone.
- Each message is stored with its id before it is sent. After a crash the same id is sent again, and a session takes an id
  once.

## Limits

- No project memory or adopting of existing sessions yet. For schedules, use [Automations](../wake/README.md).
- The server can't see a question a worker asks you itself: the Overview shows it at once, but the coordinator learns of
  it from the worker's own words, or at the check on quiet work.
- Whether a notice goes to your phone is the coordinator's judgement: neither its rules nor the server ask for one. Say
  so in its instructions if you want them.
- A coordinator session made anew after you deleted its own has the rules as shipped: your edits went with the old one.
  A message to a worker that was sent just before a crash can arrive twice if the coordinator session was deleted in
  between.
- Only what you type into a worker is told as an answer to you; your answer to a worker's question card is not.
- An answer further back than the server can read (more than 100 transcript entries since the last look, as when the
  plugin was off), or one without words, isn't brought whole: the coordinator is told when the newest could not be read.
- Worktrees are the coordinator's judgement, by its rules: the server makes none and checks none.
- A person's Stop in the instant a batch is queued can drop that batch from the chat; the Overview still has the news.
- A crash while the coordinator session or a worker session is being made can leave one session too many.
- A project's icon is only yours: there is none everyone sees, none for a session, and no picture of your own. A project
  shown as a bot (Bots) shows its figure instead. Outside the sidebar a project keeps Pi's folder. On a phone the
  sidebar shows a project's fold arrow where a desktop shows its icon, so there the icon shows at the head of the row's
  **⋯** sheet.
