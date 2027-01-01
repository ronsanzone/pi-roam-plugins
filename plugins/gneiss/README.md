# Gneiss

Shows a large code change as a map: its layers, the flows through it, and the code behind each part.

Needs: Node 22 or newer and git on the session's machine. Pull requests also need the GitHub command `gh`, signed in.

Gneiss is a rock you know by its layers. It is said "nice".

![Gneiss: big code changes, as a map you can read. Numbered steps from taking an order to sending a pickup code, each with its parts and changed functions](https://raw.githubusercontent.com/ronsanzone/pi-roam-plugins/main/assets/screenshots/gneiss-launch.webp)

## Use

Open **+ → Map** beside a session's chat. It shows all of the branch in the session's folder, committed or not. Beside the branch's name you choose one commit or only the uncommitted work. Press `/` for another commit, `a..b` or a pull request's address.

- **The map.** The first one is made of folders and calls, without a model. **Have a model draw the real one** asks the session's model once for layers, parts, links and flows. New, changed and gone come from git; a link that no call in the code shows is dotted.
- **Read this first.** A short list of what to read, each with a reason and a tick. What changed since you read it comes first, then files with something you kept of the findings or an effect, then the files of the tour. Without a tour it is the files whose changed lines do something that wants care, such as deleting things or converting stored data, and it names the function. That is read from the code, without a model, and is no word on where the faults are: in trials the order found no more of them than beginning with the largest file. One opens as its files alone; **All read** ticks it and opens the next. **Not covered** holds all the rest. **Next** at the bottom and the last page of the tour go by the same list.
- **The code.** A part opens its contracts, before and after, and its diffs. A function on a card opens at its lines.
- **Documents.** Markdown opens as you read it, with the changed words marked. Select words, or tap a paragraph, to write about them. Nothing in a document runs or is loaded: HTML shows as written, a picture as its name, and a link shows its address before you open it. **Source** shows the diff.
- **What is read.** Tick a file when you are done with it. When it changes later, it says so and opens as only the new edits. A rebase that brings nothing but the main branch's edits changes no mark. When the code changes while you read, the page waits until you press **Show**.
- **Flows.** Walk one step by step with the arrow keys.
- **Notes.** Point at a part, a link, a step, a function or lines; on a phone tap a line's number, and another to take all between. Notes wait until you press **Finish**, and follow their lines when the code changes. **Ask now** sends one as a question at once, and the agent changes nothing for it.
- **Finish.** Choose **Changes requested** or **Approved**, and all your notes go as one message to the conversation the review belongs to: the one that asked for it, or else the one you opened it from. Approved ends the review and permits nothing: no merge, no push.
- **The next round.** When the agent says it is ready, the map shows what became of each note and only the code that is new to you. What it says is checked against git: a note called fixed where nothing changed is marked, and edits no note asked for stand apart. Only you settle a note.
- **Fresh eyes.** **Fresh eyes** sends the change, once you press **Start**, to two models that did not write it, chosen from those of the session. They look for faults, and a third agent tries to refute each. You keep a finding, which makes it a note of your round, or say it is not a problem. When the code goes on, **Read what is new** says what is fixed and what is still there. They miss things, and the map says what they did not read: finding none is no proof. The check errs too, so what it refused stays in the list with its reason.
- **Blast radius.** Beside the findings: what the change reaches, and what people or other programs notice. The places that use what changed, on lines that did not, are listed without a model: by name and import, leaving out method calls, as no one can tell from the code alone whose `x.list()` is. Start it with the findings or alone, and one agent follows each changed line to who meets it: when, before, now, and the code on the way. Each effect is **Proven in the code**, **Likely** or **Can't tell from here**, and says "not checked yet" until another agent has tried to refute it. An effect you meant needs nothing; one you did not becomes a note. **Stays the same** and **Not searched** stand beside them. In the code, a line that causes an effect has its name below it.
- **Asking you for a review.** Tell an agent to ask for a review when it is done. A card in the chat then opens the map. Without being told, none asks.
- **More** holds what you need once in a while: making an explainer, drawing the map or writing the tour again, and on a phone also the flows and **Find**.
- **Tours and explainers.** The session's agent reads the repository and writes a tour for someone new to it, or a short animated explainer.

Functions and calls are read from TypeScript, JavaScript, Python, Go, Rust and Java. Files in other languages are on the map without them. Calls are found by name, not by running the code.

## What goes where

- Nothing calls a model until you press a button. Drawing a map sends up to 300,000 characters of the change to the session's model, new files that git does not ignore included. A question, a finished round, a tour or an explainer goes to the session's agent as your message, with what comes from the change marked as quoted.
- Fresh eyes, for findings and for the blast radius, get the change and what they open of the repository, from git alone. They run nothing, change nothing and can open nothing outside the repository, whatever the code tells them. Files that git ignores, `.env` files and the usual key files are never sent; a secret in any other file goes along, as do new files that git does not ignore. The map says which models it goes to, how much and between what it may cost before you press **Start**, and that a large change can cost more; the cost counts in the session's. A model that no conversation of the session uses gets an empty one of its own, in the archive, named "Reader".
- Maps, tours and what was read from the code are in `~/.cache/gneiss` on the session's machine. What can be read again goes after a week unused; clones of pull requests' repositories stay.
- The text of files you marked as read, and uncommitted work as it was looked at, is in `~/.local/share/gneiss` on that machine: it shows what changed since. 90 days after you last opened a review, its text goes the next time Gneiss tidies up: once a week, when you open any review. The marks stay. Your repository is only read.
- Notes, findings, effects, rounds and read marks are in Pi's database, one set per branch. What you type and have not added is kept in your browser. A pull request from a branch of the same repository shares the branch's. Everyone who may use the machine shares them.

## Limits

- New files over 10 MB are named and not shown.
- A branch in a shallow clone needs the commit it began at: fetch more when the page says so.
- Pictures and drawn diagrams in a document are not drawn. One over 2 MB is shown as source only.
- Another branch is another review, with its own notes.
- Fresh eyes see the change and git's files, not installed packages, and run no test. They can't know how many people an effect concerns, what is in the stored data, or what programs elsewhere do.
- Only tried on a Mac so far.

## Work on it

Pi's own build can't make the page, its worker and the engine, so `dist/`, `engine-version.ts` and `THIRD-PARTY.md` are in git, written by `bun run build` in this folder. Run it after a change in `src/`, `view.tsx` or `sheets.ts`. A test fails when they are out of date.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.gneiss
```
