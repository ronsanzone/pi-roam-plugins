# Automations

Automations do things on their own at the times you choose: ask an agent, run a command or run code, once or again and again, also while nobody is there. The Automations page in the sidebar shows them all.

## Ask for one

Tell the agent in any session what you want and when:

- "Every weekday at 8, look at my calendar and unread mail and write me a short brief."
- "Remind me on Friday at 5 pm to send the invoice."
- "Watch the checks of PR 12. When one fails, find out why."
- "Every night at 2:30, run the backup script and tell me if it fails."

It answers with when it runs next. You can also start from **+** on the Automations page.

## What one can do

| It | Uses a model | Good for |
|---|---|---|
| Asks this session's agent | Yes | Work that needs what was said there. Every run makes the conversation longer |
| Asks a new agent each time | Yes, one you choose if you like | A brief or a nightly check: it knows only the instruction |
| Runs a command | No | A script you already have |
| Runs code | No | Looking often and cheaply: it has the agent's tools, remembers what it saw, and asks an agent only when there is something to do |

It runs once, at an interval, on days of the week, or by a cron expression. It can have an end and a time limit.

## The Automations page

It lists what is active, paused and completed. Choose one to see what it does, what it remembers, its next run and its last 20 runs; **Open run** shows everything a run did. **Run now**, **Pause**, **Edit** and **Delete** do what they say. After a failure, **Fix in session** has the agent look into it. The page's row in the sidebar has a red dot while something fails.

## When things go wrong

- **Roam was off:** it runs once when Roam is back, up to four hours late. Later than that the run is marked **Missed**. A reminder is always given, however late.
- **Roam stops in the middle of a run:** the run goes on where it was. A step of code that was cut off is not repeated; the code hears that it may be half done.
- **The last run is still going:** the new one is marked **Skipped**. A run is given up on after six hours.
- **Five runs fail in a row:** it pauses itself and says so.
- **The clocks change:** 08:00 stays 08:00.

## Limits

- Code and commands run every 15 seconds at most, prompts every minute. A session holds 50 automations.
- It starts by the clock only, not yet by mail or other events. Code can look for them.
- Commands and code run without asking you first, with everything the session's agent may do.
- Each run of code keeps about 4 KB in its session for good: every 2 minutes makes about 3 MB a day, every 15 seconds over 20 MB.
- A session with an automation that runs often stays awake, which takes about 100 MB of memory.
- It sends no notification of its own.
- One moved to another session stops running: make it again there.

## Credits

What an automation can be, and much of the page, follows [opencode](https://github.com/anomalyco/opencode)'s Automations (MIT), written anew for Pi Roam.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.wake
```
