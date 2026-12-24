# Claude Terminal for Home Assistant

Claude Code in a web terminal, as a Home Assistant add-on. A fork of the [original](https://github.com/heytcass/home-assistant-addons) by Tom Cassady.

![Claude Terminal Screenshot](https://github.com/heytcass/home-assistant-addons/raw/main/claude-terminal/screenshot.png)

*Claude Terminal running in Home Assistant*

## What is Claude Terminal?

This add-on runs Anthropic's [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI in a browser-based terminal, directly from your Home Assistant dashboard. It starts in your `/config` directory, so Claude can immediately help with:

- Writing and debugging automations, scripts, and dashboards
- Fixing YAML configuration problems
- Controlling and inspecting Home Assistant via the bundled MCP server
- General coding and troubleshooting

## Features

- **Just Claude Code**: opens straight into Claude — no menus in the way
- **Stays current**: the official native Claude Code build is installed into persistent storage and auto-updated in the background
- **Session persistence**: tmux keeps your conversation alive across browser reloads and HA navigation; scrollback works, and drag-to-select copies to your clipboard
- **Persistent auth**: log in once via OAuth; credentials survive restarts and updates
- **Home Assistant MCP**: bundled [ha-mcp](https://github.com/homeassistant-ai/ha-mcp) server for natural-language control of your instance
- **HA Smart Context**: Claude automatically knows your HA version, entities, and add-ons
- **Broad file access**: `/config`, `/addon_configs`, and `/share` are mounted
- **Persistent packages**: `persist-install` keeps your extra apk/pip tools across restarts
- **Multi-architecture**: amd64 and aarch64 (built on your own Home Assistant)

## Installation

<!-- guide: made from docs/installation.md by tools/guide.py, edit it there -->

### Before you start

You need:

- **Home Assistant with apps**, so Home Assistant OS, on a 64-bit PC (amd64) or 64-bit ARM (aarch64, such as a Raspberry Pi 4 or 5). Home Assistant Container has no apps.
- **Home Assistant 2026.12.1 or later**, for the tools that let Claude control it. See **Settings** → **About**.
- **An administrator account** in Home Assistant.
- **A Claude account** with a paid subscription, or an Anthropic Console account that is billed for use.

Two things to do first:

1. **Make a backup.** Go to **Settings** → **System** → **Backups** → **Backup now** → **Manual backup**. Claude will be able to change your configuration, so you want a way back.
2. **Running Home Assistant in a virtual machine on Proxmox?** Set the processor type of the VM to `host`. Then shut the VM down completely and start it again; a reboot is not enough. With the default type, Claude can hang or crash.

> **Know what you are installing.** Claude gets administrator-level access to Home Assistant: it can read and change your configuration and control your devices. Newer versions of Claude carry out what they judge to be low-risk without asking. To be asked every time, set `claude_extra_args` to `--permission-mode manual` under [Settings](#settings) before you begin. See the [security notes](DOCS.md#security-notes).

### 1. Add the repository

1. Go to **Settings** → **Apps** and select **Install app**, at the bottom right.

   ![The Install app button](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/01-install-app.png)

2. Select the three dots at the top right, then **Repositories**.

   ![The three dots menu with Repositories](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/02-repositories.png)

3. Select **Add**, at the bottom right.

   ![The Add button](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/03-add.png)

4. Paste this address and select **Add**:

   ```
   https://github.com/ReyvanZA/home-assistant-addons
   ```

   ![The Add repository window with the address filled in](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/04-add-repository.png)

5. Go back to the app store with the arrow at the top left.

### 2. Install

1. Find **Claude Terminal for Home Assistant** in the store and select **Claude Terminal**. Not there? Reload the page.

   ![Claude Terminal in the app store](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/05-store.png)

2. Select **Install**.

Home Assistant now builds the app on your own machine, which takes a few minutes and longer on a slow one. It can look as if nothing is happening. Leave it alone until the **Start** button appears.

### 3. Start and open

1. Select **Start** and wait until it says **Running**.
2. Turn on **Show in sidebar** if you want Claude in the menu on the left. Leave **Start on boot** on.

   ![The switches, with Show in sidebar marked](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/07-controls.png)

3. Select **Open Web UI**.

   ![The app page with Open Web UI marked](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/06-app-page.png)

### 4. Log in

You do this once. Your login survives restarts and updates.

1. The first time, Claude may ask which colours you like. Choose with the arrow keys and press `Enter`.
2. Choose how to log in. With a Claude subscription, that is the first choice. Press `Enter`.

   ![The login choices in the terminal](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/09-login-method.png)

3. Claude now shows a long address. **Don't copy it from the terminal**, because it easily gets damaged. Select **Notifications** (the bell) in Home Assistant instead, and open the link in **Claude Code login**. It appears within a few seconds.
4. Log in to Claude in the page that opens and approve. You get a code. Copy it.
5. Go back to the terminal and paste the code:
   - **Computer:** `Ctrl+Shift+V`, or right-click and choose **Paste**.
   - **Phone:** the **Paste** button under the terminal. If a box opens, hold your finger down in it, paste, and choose **Insert**.

   ![Where the code goes; the address is covered in this picture](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/10-login-code.png)

6. Press `Enter`. The word **Auth** in the bar at the bottom turns green when you are logged in.
7. Claude may ask whether you trust the files in `/config`. That is your own Home Assistant configuration, so choose yes to go on.

Paste the code soon: it works once, for a short time, and only in the window that gave you the address.

### 5. Try it

Start with something that changes nothing:

```
Which of my entities are unavailable? Only look, don't change anything.
```

The first start also downloads the Home Assistant tools in the background. If Claude says it can't reach Home Assistant, wait a few minutes and restart the app.

### Settings

You don't have to change anything. The settings are on the **Configuration** tab, and [the documentation](DOCS.md#options) explains each one. Restart the app after a change.

<details>
<summary>Picture of the Configuration tab with the default settings (from version 2.7.0.1; <code>ha_mcp_version</code> is empty now)</summary>

![The Configuration tab](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/08-options.png)

</details>

Two to be careful with:

- **`dangerously_skip_permissions`**: Claude no longer asks before it does something. Leave it off.
- **The network port 7681**: anyone on your network who can reach it gets full access, without a password. Leave it empty.

### Updating

When there is a new version, the app page shows **Update available**.

1. Select **Update**.
2. Keep the option to make a backup first switched on.
3. Wait. Home Assistant builds the new version, just like the first time, and your login is kept.

Claude itself updates separately, in the background, each time the app starts.

### Going back to an earlier version

This uses the backup that was made before the update.

1. Go to **Settings** → **System** → **Backups** → **Show all backups**.
2. Select the backup from before the update.
3. Under **Select what to restore**, choose only **Claude Terminal**.
4. Select **Restore**.

This also puts back the login and conversations from that moment. Your Home Assistant configuration stays as it is, so changes that Claude made there are not undone.

### When something goes wrong

| What you see | What to do |
|---|---|
| Claude Terminal isn't in the store | Reload the page. Still missing: check the address under **Repositories** |
| Installing fails | Your machine may be short of memory or disk space. Restart Home Assistant and try again |
| No **Claude Code login** notification | Wait ten seconds. Still nothing: see [Logging in](DOCS.md#troubleshooting) |
| "Invalid request format" or an error with 400 | The address was damaged or the code is too old. Type `/login` and start again with the link in the notification |
| Pasting does nothing | You have probably scrolled up. Press `q` and paste again |
| Claude hangs, or the processor is at 100% | On Proxmox: set the processor type to `host`, see [Before you start](#before-you-start) |
| Anything else | Look at the **Log** tab of the app, or [open an issue](https://github.com/ReyvanZA/home-assistant-addons/issues) |

<!-- end of guide -->

## Configuration

Works out of the box. All options:

| Option | Default | Description |
|--------|---------|-------------|
| `auto_launch_claude` | `true` | Start Claude on terminal open; `false` gives you a shell |
| `claude_auto_update` | `true` | Keep Claude Code updated automatically |
| `dangerously_skip_permissions` | `false` | Skip Claude's confirmation prompts (see security note in [DOCS](DOCS.md)) |
| `claude_extra_args` | `""` | Extra flags for every Claude launch |
| `ha_smart_context` | `true` | Generate HA context file for Claude |
| `enable_ha_mcp` | `true` | Home Assistant MCP server integration |
| `ha_mcp_version` | `""` | ha-mcp release to run; empty means the one this version is tested with |
| `persistent_apk_packages` | `[]` | APK packages to install on startup |
| `persistent_pip_packages` | `[]` | pip packages to install on startup |

See [DOCS.md](DOCS.md) for full documentation, terminal tips (scrolling, copy/paste), and troubleshooting.

## Useful Links

- [Claude Code Documentation](https://docs.anthropic.com/en/docs/claude-code)
- [Claude Code GitHub Repository](https://github.com/anthropics/claude-code)
- [Home Assistant Apps](https://www.home-assistant.io/apps/)

## Credits

Claude Terminal was created by **Tom Cassady** ([@heytcass](https://github.com/heytcass)). The original project is [heytcass/home-assistant-addons](https://github.com/heytcass/home-assistant-addons), and most of the code here is his work.

This fork is maintained by [@ReyvanZA](https://github.com/ReyvanZA). It started from version 2.7.0 of the original. Everything changed since then is listed in the [changelog](CHANGELOG.md), under versions 2.7.0.1 and later.

Several fixes in 2.7.0.3 follow the work in other forks: [zomtec/ha-claude-terminal](https://github.com/zomtec/ha-claude-terminal), [ESJavadex/claude-code-ha](https://github.com/ESJavadex/claude-code-ha), [owine/claude-terminal-home-assistant](https://github.com/owine/claude-terminal-home-assistant) and [Eifel-Joe/claude-code-ha](https://github.com/Eifel-Joe/claude-code-ha).

From the original author: This add-on was created with the assistance of Claude Code itself! The development process, debugging, and documentation were all completed using Claude's AI capabilities - a perfect demonstration of what this add-on can help you accomplish.

## License

This project is licensed under the MIT License, the same license as the original project - see the [LICENSE](https://github.com/ReyvanZA/home-assistant-addons/blob/main/LICENSE) file.
