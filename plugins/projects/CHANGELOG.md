# Changelog

## [0.3.1]

### Fixed

- A message to a worker of more than about 100 characters arrives, once. Before, it never did, and the coordinator heard
  of no worker any more. Messages stuck that way are sent after the update.
- A worker that can't be reached no longer keeps the others' news from the coordinator.

## [0.3.0]

### Added

- The coordinator is woken to check on open work nothing is heard of: after an hour, then ever less often, then daily.
  A worker that hangs, or waits in your Inbox, is noticed, and a goal it was reminded of once is no longer forgotten.

### Changed

- A worker's time at work counts from its current work, not from its first.

## [0.2.0]

### Added

- First release in this catalog: a coordinator session for a project, its workers, goals, suggestions and Overview.
