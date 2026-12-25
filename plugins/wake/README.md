# Wake

Wake gives a session routines: at the times you ask for, its agent is woken with an instruction, once as a reminder or again and again, also while nobody is there. Ask for one in the session's chat.

## Ask for a routine

Tell the agent in any session what you want and when:

- "Every weekday at 8, look at my calendar and unread mail and write me a short brief."
- "Remind me on Friday at 5 pm to send the invoice."
- "Check the build every 30 minutes until it passes, then stop."

It answers with when the routine runs next. A routine runs in the session it was made in, so the agent knows what you said there. To change one, tell the agent; times are in your Mac's time zone unless you name another.

## See and stop one

Open the session's **Settings** and choose the routine. It shows when it runs, the next run and the last 20 runs with how each went. **On** pauses it and keeps its history, and **Run now** runs it beside its schedule.

## When things go wrong

- **Roam was off:** a routine runs once when Roam is back, up to four hours late. Later than that the run is marked **Missed**. A reminder is always given, however late.
- **The last run is still going:** the new one is marked **Skipped**. A run without an answer after six hours is given up on.
- **A run fails or is stopped:** the history says so and why. The next one runs as usual.
- **The clocks change:** 08:00 stays 08:00.

## Limits

- The shortest interval is five minutes, and a session holds 20 routines.
- It wakes on the clock only: not yet on mail, messages or other events.
- It sends no notification of its own. A run's answer is in the session, which shows as unread.
- Each run is a full turn of the session's agent, so a routine in a long conversation costs more.
- A routine moved to another session stops running: make it again there.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.wake
```
