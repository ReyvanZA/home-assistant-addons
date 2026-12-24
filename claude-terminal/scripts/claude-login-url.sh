#!/bin/bash

# claude-login-url — extract the most recent OAuth login URL from the Claude
# tmux session and save it to /config, where it can be opened via the Home
# Assistant File Editor or Samba and copied without going through the
# terminal clipboard at all.
#
# Why: the browser terminal's OSC 52 clipboard path truncates long payloads
# (~400 chars), and Claude Code's login URL is ~450+ chars — the tail (the
# `state` parameter) gets cut off, which makes authorization fail with
# "Invalid request format".
#
# Claude Code's own UI hard-wraps the URL across multiple physical lines
# (real line breaks from its own rendering, not the terminal's soft-wrap),
# so a single-line grep only ever captures the first fragment. Reassemble it
# by reading every line from the most recent "https://..." start through the
# first line that is not entirely link and concatenating them — the CLI wraps
# mid-token with no separator, so lines are joined with no space between them.
# (`claude auth login` prints "Paste code here" right below it, no blank line.)
#
# The URL is located anywhere on the line rather than anchored at column 0,
# and frames and spaces around a fragment are taken off: Claude Code may
# render the login prompt indented or inside a bordered panel, and that
# indentation (or border) would otherwise either defeat the match entirely or
# be spliced into the middle of the reassembled URL.

# With --print the link goes to stdout and nothing is saved; that is how
# login-url-watcher.sh gets it.
#
# Claude runs in the first window, and stays top left if you split that one.
# Plain "claude" would mean whichever window and half is in use, and that is
# the wrong one as soon as you open a second one to run this command.

OUT="${1:-/config/claude-login-url.txt}"

url=$(tmux capture-pane -p -J -t "claude:^.{top-left}" -S -500 2>/dev/null | awk '
    # Only an OAuth authorize link counts: Remote Control and doc links are
    # claude.ai URLs too, and a later one must not displace the login link.
    # Checked on the reassembled URL, so it holds however the path was wrapped.
    function finish() {
        if (url ~ /\/oauth\/authorize/) found = url
        url = ""; collecting = 0
    }
    # The line without frames and spaces
    function bare(text) {
        gsub(/│|┃|║|\|/, " ", text)
        gsub(/^[ \t]+|[ \t]+$/, "", text)
        return text
    }
    # The slash after the host keeps out look-alikes such as claude.ai.evil.com
    match($0, /https:\/\/(claude\.(com|ai)|console\.anthropic\.com|platform\.claude\.com)\/[A-Za-z0-9._~:\/?#@!$&()*+,;=%-]*/) {
        start = RSTART; len = RLENGTH
        finish()
        url = substr($0, start, len)
        collecting = 1
        if (bare(substr($0, start + len)) != "") finish()
        next
    }
    collecting {
        part = bare($0)
        if (part ~ /^[A-Za-z0-9._~:\/?#@!$&()*+,;=%-]+$/) url = url part
        else finish()
    }
    END { finish(); print found }
')

if [ "$OUT" = "--print" ]; then
    printf '%s\n' "$url"
    exit 0
fi

if [ -z "$url" ]; then
    echo "No login URL found in the Claude session." >&2
    echo "Start the login in Claude first (run /login), then run this command again." >&2
    exit 1
fi

printf '%s\n' "$url" > "$OUT"
chmod 600 "$OUT"

echo "Login URL saved to: $OUT"
echo "Open it with the Home Assistant File Editor (or over Samba), copy the"
echo "whole line into your browser, and authorize. Delete the file afterwards."
