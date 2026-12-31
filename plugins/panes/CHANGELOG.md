# Changelog

## [0.3.6]

### Fixed

- A growing pane keeps its tab's name and its left edge all the way. For a moment they were cut off or missing, in the chat and in panes with another one below.
- On the way back its icons no longer cross your name in the window's corner.

## [0.3.5]

### Fixed

- What a growing pane covers stays as it is until it is covered. Panes standing over each other vanished at once and left the ground empty, and the tabs and words of one alone jumped down a little.

## [0.3.4]

### Changed

- The zoom sets off at once, however long the changes beside it are, and is at rest sooner. It moves by itself now while the page is still busy; before, the browser first took a picture of everything. It looks as before, and a press during it still counts.

## [0.3.3]

### Fixed

- A key for a pane that can't act, the next tab with one tab for example, writes nothing. Its letter went into the message, or into the terminal.
- A key that leads to the chat puts the caret in the message box. What you typed next was lost.
- A press while a pane still moves counts, and ends the movement. It was lost.
- The chat keeps the line you read as it zooms, and as you come back from another pane's zoom. It went elsewhere, often to its end.
- A chat's old and new words no longer stand double as it zooms.
- On a phone the small bar no longer covers the last row of a menu.
- In Chrome, splits and going to another pane start sooner.

## [0.3.2]

### Fixed

- You can go on writing as a view opens or closes beside you, by an agent for example: the caret and a selection stay where they were, in the message box, a document or a terminal, and no letter is lost. Before, Pi took the focus away and the rest of the word went nowhere.

## [0.3.1]

### Fixed

- The chat stays where you read as a view opens or closes beside it, by you or by an agent, also while an answer is being written or you scroll. Pi threw it back to the oldest messages it had loaded, or to where you were when the view opened.
- Splitting the chat with the icons or keys keeps it there too. Most splits led to its end.
- In the Mac app and Safari before 27, a long message coming in no longer pushes you up while you read further up.

## [0.3.0]

### Added

- On phones the bars leave while you read: scroll up in a chat by half a screen, or down in a view. They come back at the chat's end or the view's top. They move once, after the scroll has stopped, and the words stay where they are. On the open Duo the message box does the same.
- On an iPhone, a small bar by your thumb then has the open panes and a pen, which brings the message box back.

## [0.2.0]

### Added

- On a closed iPhone Duo, each open pane has a button beside the clock. Press the shown one again, or hold any, for its name and Close. Needs Duo 0.6.

### Changed

- On other phones there is one row on top instead of two, and the message box is one line until you press it. The chat's name is in the sidebar.
- The chat's text is a little smaller on phones, 15 on 22.
- On the open Duo and a tablet, only the pane in use has the icons. A press on another brings them there.

### Removed

- The zoom button on phones: a pane has the whole screen there already. A zoom on the open Duo is still there after you close and open it.

## [0.1.0]

### Added

- First version: icons to split and zoom each pane, the same movement for Pi's own keys, and a zoom that covers the sidebar.
