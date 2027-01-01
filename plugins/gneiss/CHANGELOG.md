# Changelog

## [0.6.0]

### Added

- **Read this first.** A short list of what to read, with a reason for each, there as soon as the map opens and without a model. Without a tour the reasons come from the changed lines, such as "Deletes things" with the function that does. With a tour it goes by the tour, and what you keep of the findings and what the change reaches comes before both. The reasons say where care is due, not where the faults are.
- Each opens as its files alone. **All read** ticks it and opens the next. **Not covered** always says what the list leaves out.
- There is one answer to what comes next: the list, **Next** at the bottom and the end of the tour agree, and what changed since you read it comes first.

### Changed

- Less on a phone. The map page has three links where it had up to six: the tour, **Fresh eyes**, and **More** for what you need once in a while, such as the flows and **Find**. The map begins higher.
- **Fresh eyes** is one way in to the findings and the blast radius. The list of notes and the page of a round no longer repeat it.
- On a phone and beside a chat, what a part is about takes one line, and **More** shows the rest with its question.
- What fresh eyes cost is a range, and says that a change that reaches far can cost more.

### Fixed

- Turning a phone no longer closes the list of notes or forgets that you chose **Approved**.

## [0.5.0]

### Added

- **Blast radius.** See what a change does to the people and programs around it. An agent that did not write it follows each changed line to who meets it, and says when, what happened before and what happens now, with the code on the way. Another agent checks it. Each effect is proven in the code, likely, or not to be told from here.
- **Uses that did not change.** Before you press anything, Gneiss lists the places that use what changed on lines the change did not touch. When a list lost one entry, you see who uses that entry, not everybody who uses the list.
- **Stays the same** names what you might fear the change does and it does not. **Not searched** says where an effect would be missing.
- From an effect you go to the lines that cause it, and from those lines back. One you did not mean becomes a note of your round; one you meant needs nothing. When the code goes on, **Read what is new** says which are still so.
- Findings and blast radius start together, at one price. The readers share what they are sent, so together they cost less than one after the other.

### Changed

- Findings say how many files were read, and that none found is not all clear. A reading that broke off says so too.

## [0.4.0]

### Added

- **Have it read by fresh eyes.** Agents that did not write the change look for what goes wrong in it. Two models read side by side, as each finds faults the other misses, and a third agent tries to refute what they found. Before you start, the map says what is sent, to which models, and about how long and how much it takes.
- **Findings, one at a time.** Each has the lines, how it happens and the fix, the heaviest first. **Keep as note** puts it in your round, and you can edit it there. **Not a problem** sets it aside for good. Nothing you have not kept is ever sent.
- They show as they come, marked "Not checked yet" until the check is through. Close the page or lose the connection: they read on, also when Pi restarts. **Stop** keeps what was found.
- **Read what is new.** When the code goes on, a reader looks at the new edits alone and says of each finding whether it is fixed or still there.
- **What was not read** is always said: files with no room, tests, what git ignores, and what the readers say they left out. A very large change is shared by several readers, and you can have the rest read after.

### Changed

- What a model drew a map for now counts in the session's cost.

### Fixed

- A file where your version was kept over main's unfolds with the right old side.
- An answer to a note no longer ends "is writing it again" while a tour is still being written.

## [0.3.0]

### Added

- **Finish.** Notes now wait until you are done. Then all go as one message to the agent that made the change: changes requested, or approved. Approved only ends the review; it lets no agent merge or push. Notes from before this version stay, and go along only if you add them.
- **The next round.** The agent says what became of each note, and git is asked whether that is so. "Fixed" where nothing changed is marked, edits no note asked for stand apart, and the map opens on only the new edits. You settle the notes.
- **An agent can ask for your review** when you tell it to. A card in the chat opens the map.
- **Documents as you read them.** Markdown opens rendered, with the words that changed marked, or only those that are new since you read it. Select words to write about them; on a phone a tap takes the paragraph, item, row or line, and a second tap all up to there. When the sentence is rewritten, the note says so and shows what it was. **Source** is a tap away.
- **Ask now** sends one note as a question, and nothing is changed for it.
- Notes follow their lines as the code changes. One whose lines are gone shows what they were.
- On a phone, tap a line's number and then another to write about all between.
- If the agent stops without a word, or a review may not have arrived, the map says so and has the button for it.
- **Make it again** for an explainer of earlier code.

### Changed

- **Notes** and **Finish** are at the bottom, in reach of a thumb.
- What you type is kept when you reload or leave, until it is added.
- During a tour the map also says when the code changed. A concern whose code changed since says that it may be settled.

### Fixed

- Trouble with one file no longer keeps a review from opening.
- Commits read newest first count as read in full.
- A new repository with only a file too large to show names it.
- **Show** without a connection leaves the review and your words as they are.

## [0.2.0]

### Added

- **Changed since you read it.** A file or part is unread, read, or changed since you read it. What changed opens as only the new edits, and **All code** is one tap away. A rebase that brings only the main branch's edits leaves your marks alone.
- **Everything, one commit, or only uncommitted work.** Choose it beside the branch's name. Notes and read marks are shared between them: commits read one by one add up.
- When the code changes while you read, a bar says so. Nothing moves until you press **Show**.
- A file that is too large or can't be read is named, where it was left out without a word.

### Changed

- An open note can be as large as the whole pane. On a phone or tablet one with something to read opens that way. The newest answer starts at the top, and the field for your words takes one line until you use it.
- What you wrote and haven't sent stays when you close a note or turn the phone, and so does your place in it.
- On a low screen the map's header takes one line or two.
- The map opens on the whole branch with its uncommitted work. One uncommitted edit no longer hides the commits.
- A tour or an explainer stays when its code changes. The stops concerned say "code moved on".
- Folding a file no longer marks it as read.
- How far you are and what to read next stand at the bottom, also while you read.
- Your notes and read marks come along. A file whose mark can't be matched with today's code shows as changed, never as read.

### Fixed

- Tours and explainers of a pull request tell the agent where its code is.
- File names with quotes show as they are.

## [0.1.0]

### Added

- First version: a Map tab beside a chat, with the change in layers that explain it, the flows through it, and each
  part's contracts and code.
- Notes on a part, a link, a function or lines, which the session's agent answers where they stand.
- Tours and explainers, written by the session's agent.
