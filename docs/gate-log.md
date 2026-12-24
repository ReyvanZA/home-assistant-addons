# Gate log

What the checks and reviewers caught, and what got past them.

| Date | Caught by | What |
|---|---|---|
| 2026-12-24 | `make check` | Two new ShellCheck warnings in the bug fixes |
| 2026-12-24 | Reviewer | The fix for B3 glued the last package from the settings to the first saved one. The tests missed it, because the stand-in for bashio added a line end that the real one leaves out. The stand-in now behaves like the real one, and uses busybox where that is installed |
| 2026-12-24 | Reviewer | B19, B20 and B21, which were older |
| 2026-12-24 | Reviewer, round 2 | Packages with a web address or condition were cut up and a namesake installed; a `home-assistant` entry made by the user could be removed; a healthy package list could be set aside. All fixed before release |
