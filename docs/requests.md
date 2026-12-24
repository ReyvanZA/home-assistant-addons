# Requests and bugs

One list for everything. New requests come in here first and get a place at the start of a phase.

## Never

1. We must not break Home Assistant beyond repair. (owner, 2026-12-23)

## Bugs

All fixed in 2.7.0.2. The tests that guard them carry the same numbers.

| # | What you noticed | Guarded by |
|---|---|---|
| B1 | A click in the terminal could overwrite what you copied (upstream #159) | `terminal`, `browser` |
| B2 | Claude wasn't told about your Home Assistant | `scripts`, `startup` |
| B3 | A slow network delayed the terminal when extra packages were set | `startup` |
| B4 | Old login files overwrote newer ones at every start | `startup` |
| B5 | Ctrl+Z paused Claude for good | `terminal` |
| B6 | Publishing an image failed for an account name with capitals | no test; release 2.7.0.2 was published this way |
| B7 | The guides described a ready-made image and the original repository | not tested |
| B8 | An old login link could be announced again after hours | `scripts` |
| B9 | The Home Assistant tools were missing when Claude started outside `/config` | `startup` |
| B10 | A quote in a package name, or a damaged package list, stopped the add-on from starting | `startup` |
| B11 | One wrong package name blocked all the others | `startup` |
| B12 | The login link wasn't found while a second window was open | `scripts` |
| B13 | The login link was never announced if Home Assistant was still starting | `scripts` |
| B14 | Removing a package claimed success when nothing was removed | `scripts` |
| B15 | The status bar showed "not logged in" when using a login token | `scripts` |
| B16 | The self-test reported success when Claude could not be reached | `scripts` |
| B17 | Pasting after a right-click split the screen or ended the session. This broke the owner's logins on 2026-12-23 | `terminal`, `browser` |
| B18 | A double-click locked the terminal: everything typed or pasted was lost | `terminal`, `browser` |
| B19 | Claude's own updates never installed when there was no saved copy yet | `startup` |
| B20 | Switching off the summary or the Home Assistant tools left them in place | `startup` |
| B21 | A login link on a look-alike address was accepted | `scripts` |

B19 to B21 were found by the independent reviewer on 2026-12-24, together with a mistake in the fix for B3 that glued two package names together.

Known and open:

- Text pasted while you have scrolled up is lost, because tmux is reading keys as scroll commands at that moment. Press `q` first. Mentioned in the guide.
- Home Assistant calls `build.yaml` deprecated. It still works; moving it needs a test on a real system.

## Requests

Not sorted yet; that happens at the start of the first phase.

| # | Request | Where it came from |
|---|---|---|
| R1 | Logging in must work from a phone, without fighting the terminal over copy and paste. B17 removes the cause that was found; not yet tried on a phone | Real use, 2026-12-23 |
| R2 | Control the session from the Claude app | Owner used it, 2026-12-23 |
| R3 | The terminal showed an unexpected split screen. Found: B17 | Real use, 2026-12-23 |
| R4 | A better installation guide, with pictures. Made: `docs/installation.md` | Asked 2026-12-24 |
