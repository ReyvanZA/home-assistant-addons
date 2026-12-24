# Claude Terminal for Home Assistant

This is a fork of [heytcass/home-assistant-addons](https://github.com/heytcass/home-assistant-addons) by Tom Cassady. Home Assistant builds this version itself from the code here, so installing and updating take a few minutes and need more memory than a ready-made image would.

This repository contains a custom add-on that integrates Anthropic's Claude Code CLI with Home Assistant.

## Installation

**[Installation guide with pictures](docs/installation.md)**: every step, from adding the repository to logging in.

In short:

1. Go to **Settings** → **Apps** and select **Install app**
2. In the top-right corner, select the three dots menu, and select **Repositories**
3. Add the URL: `https://github.com/ReyvanZA/home-assistant-addons`
4. Select **Add**, then install and start **Claude Terminal** from the store

## Add-ons

### Claude Terminal

A web-based terminal interface with Claude Code CLI pre-installed. This add-on provides a terminal environment directly in your Home Assistant dashboard, allowing you to use Claude's powerful AI capabilities for coding, automation, and configuration tasks.

What this fork changes, compared with version 2.7.0 of the original:
- Pasting after a right-click no longer splits the screen or ends the session, and clicking no longer overwrites your clipboard
- Claude is told about your Home Assistant setup, and has the Home Assistant tools in every folder
- Extra packages no longer delay or block the start
- Home Assistant builds the add-on from the code in this repository

The full list is in the [changelog](claude-terminal/CHANGELOG.md).

Features:
- Web terminal access through your Home Assistant UI
- Pre-installed Claude Code CLI that launches automatically
- Direct access to your Home Assistant config directory
- No configuration needed (uses OAuth)
- Access to Claude's complete capabilities including:
  - Code generation and explanation
  - Debugging assistance
  - Home Assistant automation help
  - Learning resources

[Documentation](claude-terminal/DOCS.md) · [Development guide](DEVELOPMENT.md)

## Community Tools

Tools built by the community to enhance Claude Terminal:

- **[ha-ws-client-go](https://github.com/schoolboyqueue/home-assistant-blueprints/tree/main/scripts/ha-ws-client-go)** by [@schoolboyqueue](https://github.com/schoolboyqueue) - Lightweight Go CLI for Home Assistant WebSocket API. Gives Claude direct access to entity states, service calls, automation traces, and real-time monitoring. Single binary, no dependencies.

- **[Claude Home Assistant Plugins](https://github.com/ESJavadex/claude-homeassistant-plugins)** by [@ESJavadex](https://github.com/ESJavadex) - A collection of Claude Code skills/plugins for Home Assistant, including YAML validation, pre-save hooks, and Lovelace dashboard validation.

- **[Claude Terminal Pro](https://github.com/ESJavadex/claude-code-ha)** by [@ESJavadex](https://github.com/ESJavadex) - A fork with additional features including image paste support, persistent package management, and auto-install configuration.

## Support

If you have any questions or issues with this version, please create an issue in this repository, not in the original one.

## Credits

Claude Terminal was created by **Tom Cassady** ([@heytcass](https://github.com/heytcass)). The original project is [heytcass/home-assistant-addons](https://github.com/heytcass/home-assistant-addons), and most of the code here is his work.

This fork is maintained by [@ReyvanZA](https://github.com/ReyvanZA). It started from version 2.7.0 of the original. Everything changed since then is listed in the [changelog](claude-terminal/CHANGELOG.md), under versions 2.7.0.1 and later.

From the original author: This add-on was created with the assistance of Claude Code itself! The development process, debugging, and documentation were all completed using Claude's AI capabilities.

## License

This repository is licensed under the MIT License, the same license as the original project - see the [LICENSE](LICENSE) file, which is kept as the original author wrote it.
