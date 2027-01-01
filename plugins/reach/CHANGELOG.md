# Changelog

## [0.4.3]

### Fixed

- In Pi's app on an Android home screen, notifications keep coming after the next Pi Roam release, which gives the app new addresses. Open the app once after that update, and the device moves over by itself.

## [0.4.2]

### Changed

- A plainer description.

## [0.4.1]

### Changed

- The icon takes the colors of your theme, light and dark.
- The README is shorter.
- Needs Pi Roam 1.12 or newer.

## [0.4.0]

### Added

- When a text takes more than a few seconds to answer, 👀 comes back first, so you know it arrived and is being worked on.

## [0.3.0]

### Changed

- Hark gets questions a press answers, and nothing else: what a session answers afterwards comes by iMessage or a
  notification, and only a press comes back from Hark, never words. A question for a written answer goes by iMessage.
- A text is yours only if its sender is letter for letter the one you saved.
- Texting goes on by itself after Messages on the Mac was cleared.

## [0.2.1]

### Fixed

- A text that hangs, as while the Mac asks to allow control of Messages, comes as a notification instead of counting as
  sent, and the settings say why.

## [0.2.0]

### Added

- iMessage: text a session from your phone, and its answers come back as texts. It works through Messages on this Mac,
  signed in as the bot, and `imsg`.
- Hark, now named Sidetone: an agent's question comes with Approve and Deny, Yes and No, or a reply on the lock screen,
  and your answer goes back to the session that asked, with its question.
- Each way is a provider, a file of its own. One that fails is followed by the next, and notifications come last.

## [0.1.0]

### Added

- Notifications in your settings: allow a device, send it a test, and turn it off.
- Agents send you notifications, with quiet hours and a log of what they sent.
