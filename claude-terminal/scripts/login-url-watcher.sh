#!/bin/bash

# login-url-watcher — background loop that detects Claude Code's OAuth login
# URL and delivers it as a clickable Home Assistant persistent notification.
#
# Why: the browser terminal's "c to copy" never reliably reaches the OS
# clipboard. Claude Code emits the OSC 52 copy escape sequence twice per
# keypress; tmux's relay of both copies races the browser's async Clipboard
# API, and the write silently never completes. That's true even with tmux
# and the browser fully correctly configured — see claude-login-url.sh for
# the SSH-based fallback this reuses the same extraction logic from. Rather
# than depend on SSH being enabled, this watches for the URL automatically
# and surfaces it in the HA UI directly, with no manual steps.
#
# Runs as a background loop for the life of the container (started once from
# run.sh); cheap when idle since it only polls a local tmux pane.
#
# Finding the link is claude-login-url.sh's job.

NOTIFICATION_ID="claude_login_url"
POLL_INTERVAL=3

is_logged_in() {
    local cred="$HOME/.claude/.credentials.json"
    [ -f "$cred" ] || return 1
    local expires_at
    expires_at=$(jq -r '.claudeAiOauth.expiresAt // empty' "$cred" 2>/dev/null)
    [ -n "$expires_at" ] && [ "$expires_at" -gt "$(($(date +%s) * 1000))" ] 2>/dev/null
}

# Changes with every new login. A checksum, so the login itself stays unread.
login_stamp() {
    cksum 2>/dev/null <"$HOME/.claude/.credentials.json" || echo none
}

# Fails when Home Assistant did not accept it, e.g. because it is still
# starting (-f: an error page counts as a failure)
notify() {
    local url="$1"
    curl -sf -m 10 -X POST \
        -H "Authorization: Bearer ${SUPERVISOR_TOKEN}" \
        -H "Content-Type: application/json" \
        -d "$(jq -n --arg msg "[Click here to authorize Claude Code]($url)

If it doesn't open the right app, copy this link instead:
$url" --arg id "$NOTIFICATION_ID" \
            '{title: "Claude Code login", message: $msg, notification_id: $id}')" \
        http://supervisor/core/api/services/persistent_notification/create >/dev/null 2>&1
}

dismiss() {
    curl -s -m 10 -X POST \
        -H "Authorization: Bearer ${SUPERVISOR_TOKEN}" \
        -H "Content-Type: application/json" \
        -d "$(jq -n --arg id "$NOTIFICATION_ID" '{notification_id: $id}')" \
        http://supervisor/core/api/services/persistent_notification/dismiss >/dev/null 2>&1
}

# Clear any notification left over from a previous container before the loop
# starts publishing current ones. The login URL's state/PKCE challenge belongs
# to the specific `claude` process that produced it, and Home Assistant's
# persistent notifications outlive the add-on — so a notification surviving a
# restart points at a process that no longer exists, and authorizing against
# it fails every time with no hint that the link is simply dead.
dismiss

# Links are looked for while you are logged in too: /login, to renew a login or
# switch accounts, shows one while the old login still works. So the notification
# goes when the saved login has changed, not as soon as there is a valid one.
#
# Every link that was announced is remembered for good. One can stay on screen long
# after it has done its work, and must not be announced again once the login
# needs renewing.
announced=" "
notified=0
stamp=""

while true; do
    if tmux has-session -t claude 2>/dev/null; then
        url=$(claude-login-url --print)
        if [ "$notified" = "1" ] && [ "$(login_stamp)" != "$stamp" ] && is_logged_in; then
            dismiss
            notified=0
        fi
        if [ -n "$url" ] && [[ "$announced" != *" $url "* ]]; then
            # Taken before announcing, so that even a very quick login is noticed
            stamp=$(login_stamp)
            # Not remembered unless it arrived, so a failure is tried again
            if notify "$url"; then
                announced+="$url "
                notified=1
            fi
        fi
    fi
    sleep "$POLL_INTERVAL"
done
