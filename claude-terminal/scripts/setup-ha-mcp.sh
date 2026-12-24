#!/usr/bin/with-contenv bashio
# Setup ha-mcp (Home Assistant MCP Server) for Claude Code
# This script configures Claude Code to use ha-mcp for Home Assistant integration
# Repository: https://github.com/homeassistant-ai/ha-mcp

set -e

# The release this add-on is tested with; used unless you choose another one
HA_MCP_TESTED="9.5.0"

# The release to run
ha_mcp_version() {
    local version
    version=$(bashio::config 'ha_mcp_version' '') || version=""
    case "$version" in
        # 7.11.0 was filled in by default up to 2.7.0.2, and Home Assistant keeps
        # it once you have saved any setting. To really stay there, enter 7.11.
        "" | null | 7.11.0) version="$HA_MCP_TESTED" ;;
    esac
    printf '%s' "$version"
}

# The Python it needs: 3.14 from 9.3.0 on (and for "latest"), 3.13 before
ha_mcp_python() {
    if [[ "$1" =~ ^([0-9]+)(\.([0-9]+))? ]] &&
        ((10#${BASH_REMATCH[1]} * 1000 + 10#${BASH_REMATCH[3]:-0} < 9003)); then
        printf '3.13'
    else
        printf '3.14'
    fi
}

# Says "ours", "yours" or nothing for the home-assistant entry in a scope.
# Only this add-on's own entries go through the Supervisor; one that you made
# yourself has the address of your Home Assistant and must be left alone.
ha_mcp_entry() {
    jq -r --arg scope "$1" --arg dir "$PWD" '
        (if $scope == "user" then . else .projects[$dir] end) | .mcpServers["home-assistant"] // empty
        | if .env.HOMEASSISTANT_URL == "http://supervisor/core" then "ours" else "yours" end
    ' "$HOME/.claude.json" 2>/dev/null || true
}

# "local" is where versions up to 2.7.0.1 put it: tied to /config, so the
# tools were missing as soon as working_directory pointed elsewhere. It would
# also win over the "user" entry, which works in every folder.
remove_ha_mcp() {
    local scope
    for scope in local user; do
        if [ "$(ha_mcp_entry "$scope")" = "ours" ]; then
            timeout 30 claude mcp remove --scope "$scope" home-assistant >/dev/null 2>&1 || true
        fi
    done
}

# Check if ha-mcp setup should be enabled
configure_ha_mcp_server() {
    local enable_ha_mcp
    enable_ha_mcp=$(bashio::config 'enable_ha_mcp' 'true') || enable_ha_mcp=""

    # Not "off": Home Assistant did not say. Then what is there stays.
    if [ -z "$enable_ha_mcp" ]; then
        bashio::log.warning "Could not read the settings - leaving the Home Assistant tools as they are"
        return 0
    fi
    if [ "$enable_ha_mcp" != "true" ]; then
        bashio::log.info "ha-mcp integration is disabled in configuration"
        remove_ha_mcp
        return 0
    fi

    bashio::log.info "Setting up ha-mcp (Home Assistant MCP Server)..."

    # Check for supervisor token (required for HA API access)
    if [ -z "${SUPERVISOR_TOKEN:-}" ]; then
        bashio::log.warning "SUPERVISOR_TOKEN not available - ha-mcp setup skipped"
        return 0
    fi

    # Check if uv/uvx is available
    if ! command -v uvx &>/dev/null; then
        bashio::log.warning "uvx not found - ha-mcp setup skipped"
        return 0
    fi

    local version python
    version=$(ha_mcp_version)
    python=$(ha_mcp_python "$version")

    # Remove existing ha-mcp configuration if present (to ensure clean state).
    # The claude calls below run on the boot path, so they must never block
    # startup: a claude binary that wedges (e.g. spinning at 100% CPU on a VM
    # whose virtual CPU masks AVX, #126) would otherwise hang the add-on at
    # "Setting up ha-mcp" forever. These are local config edits — 30s is ample.
    remove_ha_mcp
    if [ "$(ha_mcp_entry user)" = "yours" ]; then
        bashio::log.info "Claude already has a home-assistant entry of your own; leaving it as it is"
        return 0
    fi

    # uv uses the image's own Python when that is the right version, and
    # otherwise downloads one once (kept under /data via XDG_DATA_HOME).
    # --index-strategy unsafe-best-match: the HA wheels index doesn't carry
    # every version, so let uv consider all indexes (#77/#79)
    #
    # HOMEASSISTANT_TOKEN is stored as the literal string ${SUPERVISOR_TOKEN}
    # — single quotes on purpose, so this shell does not expand it. Claude
    # Code expands ${VAR} from its own environment when it launches the MCP
    # server, which keeps the Supervisor token out of the on-disk MCP config
    # under /data (and therefore out of Home Assistant backups). run.sh
    # already runs under with-contenv, so SUPERVISOR_TOKEN is in the
    # environment ttyd, tmux, and claude inherit; tmux.conf also lists it in
    # update-environment so re-attached sessions keep it.
    #
    # HA_MCP_DISABLE_SETTINGS_UI: ha-mcp would otherwise leave a small web page
    # running in the background, on an address you cannot reach from outside
    # this container.
    # shellcheck disable=SC2016  # literal ${SUPERVISOR_TOKEN} is the point
    if timeout 30 claude mcp add --scope user home-assistant \
        --env "HOMEASSISTANT_URL=http://supervisor/core" \
        --env 'HOMEASSISTANT_TOKEN=${SUPERVISOR_TOKEN}' \
        --env "HA_MCP_DISABLE_SETTINGS_UI=1" \
        -- uvx --python "$python" --index-strategy unsafe-best-match "ha-mcp@${version}"; then
        bashio::log.info "ha-mcp ${version} configured for Claude Code"

        # Pre-warm the uv environment in the background (managed Python
        # download + dependency resolution) so the first MCP connection
        # doesn't hit the client startup timeout
        (uvx --python "$python" --index-strategy unsafe-best-match \
            --from "ha-mcp@${version}" python -c "" >/dev/null 2>&1 || true) &
        bashio::log.info "Pre-warming ha-mcp environment in background"
    else
        bashio::log.warning "Failed to configure ha-mcp - continuing without MCP integration"
        bashio::log.warning "You can manually run: claude mcp add --scope user home-assistant --env HOMEASSISTANT_URL=http://supervisor/core --env 'HOMEASSISTANT_TOKEN=\${SUPERVISOR_TOKEN}' -- uvx --python ${python} --index-strategy unsafe-best-match ha-mcp@${version}"
    fi
}

# Run setup if executed directly
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
    configure_ha_mcp_server
fi
