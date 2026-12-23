# Requests and bugs

One list for everything. New requests come in here first and get a place at the start of a phase.

## Never

1. We must not break Home Assistant beyond repair. (owner, 2026-12-23)

## Bugs

Found in the audit; each has a test marked KNOWN FAULT in `tests/behavior/` unless noted.

| # | What you notice | Where it came from |
|---|---|---|
| B1 | A click in the terminal can overwrite what you copied, so the next paste is wrong. Probably why the owner's first login failed several times | Audit, original project's issue #159, and real use on 2026-12-23 |
| B2 | Claude isn't told about your Home Assistant: the summary is saved in the wrong place, lists no add-ons, and shows an error page as log. When fixing: leave the log text out, because outsiders can influence it | Audit |
| B3 | With extra packages set, a slow network delays the terminal | Audit |
| B4 | Old login files in the config folder overwrite newer ones at every start | Audit |
| B5 | Pressing Ctrl+Z pauses Claude, and typing `fg` doesn't bring it back; only a restart helps. No test yet: not reproduced | Real use, 2026-12-23 |
| B6 | Publishing an image from this repository would fail, because the account name has capitals. No test yet | Audit |
| B7 | The guides still say a ready-made image is used, and point to the original repository | Audit |

## Requests

Not sorted yet; that happens at the start of the first phase.

| # | Request | Where it came from |
|---|---|---|
| R1 | Logging in must work from a phone, without fighting the terminal over copy and paste | Real use, 2026-12-23 |
| R2 | Control the session from the Claude app | Owner used it, 2026-12-23 |
| R3 | The terminal showed an unexpected split screen. Find out what it was | Real use, 2026-12-23 |
