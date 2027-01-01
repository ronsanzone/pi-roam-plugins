# Automations

Runs prompts, shell commands or code on a schedule and lists past runs.

Commands and code run without asking first, with the permissions of the session's agent.

## Use

Ask an agent, for example "every night at 2:30, run the backup script and tell me if it fails". Or press **+** in the Automations app: say it there, or fill in a form. What you make there goes into one session named Automations, or another you choose.

| Action | Uses a model |
|---|---|
| Prompt to this session's agent | Yes |
| Prompt to a new agent each time | Yes |
| Shell command | No |
| JavaScript with the agent's tools; can keep state and start an agent | No |

Schedules: once, at an interval, on weekdays, or by cron expression, with an optional end and time limit.

Or when it is called: the automation gets a secret address, and a git hook, a build or a Shortcut starts it with `curl -d "main" <address>`. What is sent goes to the automation: code reads `event.data`, a command `$AUTOMATION_EVENT`, and an agent gets it below its prompt, marked as data from outside.

**Automations** is an app of its own: a tile on Home, a button below Search in the sidebar, and **Open Automations** in the command menu. It shows each one's next run and last 20 runs. You can run, stop, pause, edit and delete them there. After a failure, **Fix in session** asks the agent to look into it. While something fails, the tile says so and the button has a red mark. Only admins of Pi see the app.

A session that has automations shows how many under its message box. That opens them beside the chat.

The agent of any chat can manage the automations of every session, for example "pause the morning brief". Subagents and automations can't. To keep a session out of it, hide **Automations** in that session's Settings: its agent then reaches no others, and no others reach its automations.

## Missed and failed runs

- If Pi was off, a run starts up to four hours late; later than that, it counts as missed. Reminders are always delivered.
- A prompt or code cut off by a restart continues; a step that was cut off isn't repeated. A command is stopped, counts as failed and isn't run again.
- A due time that comes while the last run is still going is skipped and counted.
- A run is stopped after an hour, or the time limit you set. A prompt to the session's agent isn't. What a command printed by then is kept; what code printed isn't.
- Each call of an address is one run. At most 20 wait; more are refused. They start 15 seconds apart, a minute where an agent is started. While the automation is paused, calls are refused.
- If a tool that code needs isn't there, such as an MCP server that is away, the run doesn't count as failed for a day. It tries again at each due time.
- Five failures in a row pause the automation. The session says so, and your phone too if you use Reach. The same goes for a one-time run that fails.

## Limits

- At most every 15 seconds for code and commands, every minute for prompts. 50 per session.
- It has no triggers of its own for mail or other events: what happens elsewhere has to call the address, with at most 16 KB.
- Whoever knows an address can start that automation. **New address** makes the old one useless.
- Each code run stores about 4 KB for good: about 3 MB a day at one every 2 minutes.
- A session with frequent runs stays in memory, about 100 MB.
- All runs of an automation share one conversation, and **Open run** goes to an agent's run in it, and to the whole conversation for commands and code.
- An automation in an archived session waits until you restore the session.
- Moving an automation to another session stops it.

## Credits

Modeled on [opencode](https://github.com/anomalyco/opencode)'s Automations (MIT), rewritten.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.wake
```
