# Changelog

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
