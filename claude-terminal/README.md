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

**[Follow the installation guide](https://github.com/ReyvanZA/home-assistant-addons/blob/main/docs/installation.md)**, with a picture for every step: adding the repository, installing, logging in, updating and going back.

[![The app page of Claude Terminal in Home Assistant](https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/06-app-page.png)](https://github.com/ReyvanZA/home-assistant-addons/blob/main/docs/installation.md)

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
