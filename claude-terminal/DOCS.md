# Claude Terminal

Claude Code in a web terminal, as a Home Assistant add-on.

## About

This add-on runs Anthropic's [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI in a browser-based terminal (ttyd + tmux) with your Home Assistant configuration mounted. Open it from the sidebar, log in once, and ask Claude to write automations, debug YAML, or manage your setup.

## Installation

**[Follow the installation guide](https://github.com/ReyvanZA/home-assistant-addons/blob/main/docs/installation.md)**, with a picture for every step: adding the repository, installing, logging in, updating and going back.

[![The app page of Claude Terminal in Home Assistant](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/06-app-page.png)](https://github.com/ReyvanZA/home-assistant-addons/blob/main/docs/installation.md)

Your login is stored under `/data` and survives restarts and updates, so you log in once.

## Options

| Option | Default | Description |
|--------|---------|-------------|
| `auto_launch_claude` | `true` | Start Claude immediately when the terminal opens. Set to `false` to get a shell instead (run `claude` yourself). |
| `claude_auto_update` | `true` | Keep Claude Code current: installs the official native build into `/data` and updates it in the background on each startup. |
| `working_directory` | `""` | Directory the terminal session starts in (default `/config`), e.g. `/config/ai_repo`. Claude asks its one-time folder-trust question on first use of a new directory. A non-existent path falls back to `/config` with a warning. |
| `claude_code_oauth_token` | `""` | Long-lived token from `claude setup-token`, for non-interactive authentication — useful when the OAuth browser flow is impractical. Note: token auth cannot establish [Remote Control](https://code.claude.com/docs/en/remote-control) sessions; use the normal login for that. Stored in the add-on configuration (masked in the UI, but included in HA backups like all add-on options). |
| `dangerously_skip_permissions` | `false` | Launch Claude with `--dangerously-skip-permissions` (no confirmation prompts). **Read the security note below.** |
| `enable_remote_control` | `false` | Launch Claude with `--remote-control`, so the same session also appears as "Home Assistant" in the Claude mobile app and at [claude.ai/code](https://claude.ai/code), where you can drive it from another device. The terminal keeps working as usual. Requires a normal claude.ai login (Pro/Max/Team/Enterprise) — not `claude_code_oauth_token` or an API key. Claude asks a one-time "Enable Remote Control?" question per directory. No effect in shell mode. |
| `claude_extra_args` | `""` | Extra flags appended to every Claude launch, e.g. `--model claude-sonnet-5`. Parsed like a shell command line, so quoting works: `--append-system-prompt 'be terse'` arrives as one argument. |
| `ha_smart_context` | `true` | Tell Claude about your setup: version, add-ons, number of entities, and how to work safely. Saved as `~/.claude/rules/home-assistant.md`, which Claude reads at the start of each session; your own `~/.claude/CLAUDE.md` is left alone. |
| `enable_ha_mcp` | `true` | Register the [ha-mcp](https://github.com/homeassistant-ai/ha-mcp) MCP server so Claude can control Home Assistant directly. |
| `ha_mcp_version` | `""` | ha-mcp release to run. Empty means the one this version is tested with, now 9.5.0. That one needs Home Assistant 2026.12.1 or later; with an older Home Assistant, enter `7.11` or, better, update Home Assistant. A saved `7.11.0`, the old default, counts as empty. |
| `persistent_apk_packages` | `[]` | APK packages reinstalled in the background on every startup, so they appear a little later than the terminal. If a tool of your own in Claude (an MCP server or hook) needs one, reconnect it once after a start. |
| `persistent_pip_packages` | `[]` | Python packages, likewise. |

## Usage

With default settings, Claude launches automatically inside a tmux session named `claude`. Navigating away in Home Assistant and coming back reattaches to the same session — your conversation survives.

Useful commands (in shell mode, or after exiting Claude):

```bash
claude          # start Claude Code
claude -c       # continue the most recent conversation
claude -r       # pick a past conversation to resume
claude-doctor   # diagnose network, auth, and environment issues
claude-login-url   # save the OAuth login URL to /config (see Troubleshooting)
persist-install apk htop   # install packages that survive restarts
ha-context      # refresh the Home Assistant context file
```

### Terminal tips

- **Scrolling**: use the mouse wheel — tmux copy-mode opens automatically. Press `q` to jump back to the bottom.
- **Copying**: drag to select, double-click for a word, triple-click for a line. The selection is copied to your clipboard when you let go, and a small "Copied to clipboard" message appears in the corner. A click, a double-click on empty space, or a drag over just one or two characters copies nothing, so that clicking never costs you what you copied before. This works for Claude Code's own copy actions too (such as "press c to copy").
- **If the browser blocks it** (the message says so instead; most likely over plain-HTTP Home Assistant, where browsers restrict clipboard access): hold **Shift** while you drag (**Option** on macOS). That bypasses tmux and uses the browser terminal's own selection, which is copied as soon as you release (a ✂ flashes). Wrapped lines are copied with line breaks, so rejoin long ones (like URLs) by hand.
- **Your own tmux settings**: put them in `~/.tmux.local.conf` (`/data/home/.tmux.local.conf`). `~/.tmux.conf` is rewritten from the add-on on every start, and it sources `~/.tmux.local.conf` last, so your settings win and survive restarts.
- **Pasting**: use `Ctrl+Shift+V`, or right-click and choose Paste. If you have scrolled up, press `q` first: text pasted while scrolling is lost.
- **On a phone or tablet** there is a row of keys under the terminal: Esc, Tab, the arrows and **Paste**. If the browser or the Home Assistant app does not let the page read your clipboard, Paste opens a box: hold your finger down in it, paste, and choose **Insert**.
- **Ctrl+Z** does nothing while Claude was started by the add-on, because there is no shell to come back from. In shell mode it works as usual.
- **New line without sending**: `Shift+Enter` inserts a line break in Claude's prompt (the terminal sends `\` + Enter for it, which Claude Code treats as a newline). `/terminal-setup` isn't needed and can't configure this browser terminal.

### File access

The terminal starts in `/config` (your Home Assistant configuration). Also mounted:

- `/addon_configs` — configuration directories of your other add-ons
- `/share` — the shared folder

## Home Assistant MCP Integration

The bundled [ha-mcp](https://github.com/homeassistant-ai/ha-mcp) server connects Claude to Home Assistant through the Supervisor API — no token setup needed. Claude can query states, control devices, and manage automations, scripts, and dashboards in natural language.

ha-mcp is downloaded with [uv](https://github.com/astral-sh/uv) into `/data` on first use, in the background, so that the first connection is fast. It uses the Python in the add-on when that is the version it needs (3.14 for ha-mcp 9.3 and later), and otherwise downloads one, which is kept across restarts.

Disable it with `enable_ha_mcp: false` if you don't want Claude to have this access.

## Security notes

**This add-on gives Claude a lot of power by design**: it runs as root in its container, has read/write access to `/config`, `/addon_configs`, and `/share`, and (with MCP enabled) can control devices and modify automations.

**`dangerously_skip_permissions` removes the last human checkpoint.** With it enabled, a misunderstanding — or a prompt injection in any file or web page Claude reads — can modify your HA configuration or actuate devices without asking you first. Leave it off unless you understand and accept that trade-off. A warning banner is printed in the add-on log whenever it is active.

**Administrators only, from Supervisor 2026.11.0 on.** `panel_admin: true` hides the sidebar entry from other users, and since that version the Supervisor also refuses to open the page for them (Settings → About shows yours). With an older Supervisor, treat every account as trusted: any signed-in user who knows the address gets a root shell in this container.

**The terminal answers only to Home Assistant's ingress proxy.** All add-ons share one internal Docker network, so the terminal process itself (ttyd, which has no login of its own) listens on loopback only, and a small nginx in front of it accepts connections from the Supervisor's ingress address (`172.30.32.2`) and refuses everything else. Other add-ons on your system can't open a shell here.

**Publishing port 7681 exposes an unauthenticated root shell.** The port is closed by default and ingress does not need it. If you map it to your host anyway, the add-on opens the terminal to every client (and logs a warning at startup): anyone who can reach that port on your network, and any other add-on, gets the same shell with no Home Assistant account involved at all. Leave it unset unless the port is firewalled off and you accept that.

## Troubleshooting

- **Logging in**: use the link in the **"Claude Code login"** Home Assistant notification rather than copying the URL out of the terminal. The URL is long enough that the terminal wraps it, and both link detection and copying across the wrap can corrupt it — a damaged `state` or `code_challenge` gets you "Invalid request format" or `OAuth error: Request failed with status code 400`. The notification dismisses itself once you're logged in. If it never appears, open a second tmux window (`Ctrl+B`, then `c`), run `claude-login-url`, and copy the URL from `/config/claude-login-url.txt` via the File Editor add-on or Samba (switch back with `Ctrl+B`, then `l`; delete the file afterwards).
- **Login still fails with a 400**: the code you paste back is single-use and short-lived, and only works in the same `claude` process that printed the URL — so paste it promptly, and start over with a fresh `/login` if the add-on restarted in between. When you paste, Claude masks the code and shows its last few characters; that's normal, and no particular length is expected. If the browser flow keeps failing, skip it: run `claude setup-token` on any machine with a browser, put the token in the `claude_code_oauth_token` option, and restart the add-on (no Remote Control with token auth).
- **Claude exits immediately or behaves oddly**: restart the add-on so the background auto-updater can fetch the latest Claude Code; check the add-on log for update messages.
- **Claude works without asking first**: newer Claude Code versions can start in auto mode, which approves what it considers low-risk by itself. To be asked every time, set `claude_extra_args` to `--permission-mode manual`.
- **Diagnostics**: run `claude-doctor` in the terminal for connectivity, memory, and environment checks.
- **Authentication problems**: run `/logout` inside Claude, then `/login` again.
- **Old backups too large?** Versions before 2.3.0 accumulated an npm cache in the add-on's data directory (up to several GB). 2.3.0 removes it automatically on first boot — take a fresh backup after upgrading. Caches and the self-updating Claude Code binary are also left out of backups; after a restore the add-on runs its bundled Claude Code and reinstalls the current one in the background.

## Credits

This add-on was created with the assistance of Claude Code itself! The development process, debugging, and documentation were all completed using Claude's AI capabilities - a perfect demonstration of what this add-on can help you accomplish.
