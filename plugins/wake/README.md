# Automations

Runs prompts, shell commands or code on a schedule and lists past runs.

Commands and code run without asking first, with the permissions of the session's agent.

## Use

Ask an agent, for example "every night at 2:30, run the backup script and tell me if it fails", or press **+** in the Automations app.

| Action | Uses a model |
|---|---|
| Prompt to this session's agent | Yes |
| Prompt to a new agent each time | Yes |
| Shell command | No |
| JavaScript with the agent's tools; can keep state and start an agent | No |

Schedules: once, at an interval, on weekdays, or by cron expression, with an optional end and time limit.

**Automations** is an app of its own: a tile on Home, a button below Search in the sidebar, and **Open Automations** in the command menu. It shows each one's next run and last 20 runs, with **Run now**, **Pause**, **Edit** and **Delete**. After a failure, **Fix in session** asks the agent to look into it. While something fails, the tile says so and the button has a red mark. Only admins of Pi see the app.

## Missed and failed runs

- If Pi was off, a run starts up to four hours late, then counts as **Missed**. Reminders are always delivered.
- A run cut off by a restart continues. A code step that was cut off isn't repeated.
- If the last run is still going, the new one is **Skipped**. Runs end after six hours.
- Five failures in a row pause the automation.

## Limits

- At most every 15 seconds for code and commands, every minute for prompts. 50 per session.
- Clock only, no triggers from mail or other events.
- Each code run stores about 4 KB for good: about 3 MB a day at one every 2 minutes.
- A session with frequent runs stays in memory, about 100 MB.
- No notifications of its own.
- Moving an automation to another session stops it.

## Credits

Modeled on [opencode](https://github.com/anomalyco/opencode)'s Automations (MIT), rewritten.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.wake
```
