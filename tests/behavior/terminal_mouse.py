"""Opens a real tmux with the add-on's settings, acts out what a user does with
mouse and keyboard, and prints what came of it as JSON. Used by terminal.test.js."""
import base64
import fcntl
import json
import os
import pty
import re
import select
import struct
import subprocess
import sys
import tempfile
import termios
import time

CONFIG = sys.argv[1]
LEFT, RIGHT, ALT, DRAG = 0, 2, 8, 32
CODE = "k9hTvXq2#sR"  # letters that are commands in tmux's right-click menus

# Stands in for Claude: shows every byte it receives, as hex
PROGRAM = """#!/usr/bin/env python3
import os, tty
tty.setraw(0)
print("hello world\\r\\nsecond line", end="\\r\\n", flush=True)
while True:
    print(os.read(0, 1024).hex(), end=" ", flush=True)
"""


def mouse(kind, column, row=1, end="M"):
    return f"\x1b[<{kind};{column};{row}{end}"


def click(column, row=1):
    return [mouse(LEFT, column, row), mouse(LEFT, column, row, "m")]


def right_click(column, row, alt=0):
    # No release: the browser's own menu opens and swallows it. That is what
    # kept tmux's menu open underneath.
    return [mouse(RIGHT + alt, column, row)]


def paste(text):
    return [f"\x1b[200~{text}\x1b[201~"]


STATUS_BAR = 30
SCENES = {
    "clean click": click(3),
    "click with a slip of one character": [mouse(LEFT, 3), mouse(DRAG, 4), mouse(LEFT, 4, end="m")],
    "click with a slip to the left": [mouse(LEFT, 4), mouse(DRAG, 3), mouse(LEFT, 3, end="m")],
    "click with a tremble inside one character": [mouse(LEFT, 3), mouse(DRAG, 3), mouse(LEFT, 3, end="m")],
    "drag over a word": [mouse(LEFT, 1), mouse(DRAG, 3), mouse(DRAG, 5), mouse(LEFT, 5, end="m")],
    "drag to the left": [mouse(LEFT, 5), mouse(DRAG, 3), mouse(DRAG, 1), mouse(LEFT, 1, end="m")],
    "drag straight down": [mouse(LEFT, 1), mouse(DRAG, 1, 2), mouse(LEFT, 1, 2, "m")],
    "double-click on a word": click(3) * 2,
    "double-click on nothing": click(60, 9) * 2,
    "triple-click on a line": click(3) * 3,
    "right-click, paste": right_click(20, 9) + paste(CODE),
    "right-click, type": right_click(20, 9) + [CODE],
    "right-click with Alt, paste": right_click(20, 9, ALT) + paste(CODE),
    "right-click on the status bar, paste": right_click(20, STATUS_BAR) + paste(CODE),
    "right-click on the name in the status bar, paste": right_click(3, STATUS_BAR) + paste(CODE),
    "slipped click, paste": [mouse(LEFT, 3), mouse(DRAG, 4), mouse(LEFT, 4, end="m")] + paste(CODE),
    "double-click, paste": click(3) * 2 + ["wait"] + paste(CODE),
    "Ctrl+Z": ["\x1a"],
}


class Terminal:
    def __init__(self, folder, command):
        self.socket, self.output = os.path.join(folder, "s"), b""
        self.env = {**os.environ, "TERM": "xterm-256color", "HOME": folder, "PATH": f"{folder}:{os.environ['PATH']}"}
        self.env.pop("TMUX", None)
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.execvpe("tmux", ["tmux", "-S", self.socket, "-f", CONFIG, "new-session", "-s", "claude", command], self.env)
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", STATUS_BAR, 100, 0, 0))
        end = time.time() + 10
        while b"second line" not in self.output and time.time() < end:
            self.read(0.1)
        self.read(0.4)

    def read(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            if select.select([self.fd], [], [], 0.05)[0]:
                try:
                    self.output += os.read(self.fd, 65536)
                except OSError:  # the session is gone
                    return

    def tmux(self, *args):
        done = subprocess.run(["tmux", "-S", self.socket, *args], env=self.env, capture_output=True, text=True, check=False)
        return done.stdout

    def act(self, steps):
        for step in steps:
            if step == "wait":
                self.read(0.8)
                continue
            try:
                os.write(self.fd, step.encode())
            except OSError:
                return
            self.read(0.04)
        self.read(1.0)

    def result(self):
        copied = re.findall(rb"\x1b\]52;[^;]*;([A-Za-z0-9+/=]+)", self.output)
        screen = self.tmux("capture-pane", "-p", "-J")
        received = bytes.fromhex("".join(re.findall(r"\b(?:[0-9a-f]{2})+\b", screen.partition("second line")[2])))
        return {
            "clipboard": [base64.b64decode(text).decode() for text in copied],
            "panes": len(self.tmux("list-panes", "-s").splitlines()),
            "stuck": self.tmux("display-message", "-p", "#{pane_in_mode}").strip() != "0",
            "received": re.sub(rb"\x1b\[20[01]~", b"", received).decode(),
        }

    def close(self):
        self.tmux("kill-server")
        os.close(self.fd)
        os.waitpid(self.pid, 0)


def play(steps, command="claude --some-option"):
    with tempfile.TemporaryDirectory() as folder:
        for name in ("claude", "welcome"):
            with open(os.path.join(folder, name), "w", encoding="utf-8") as file:
                file.write(PROGRAM)
            os.chmod(os.path.join(folder, name), 0o755)
        terminal = Terminal(folder, command)
        terminal.act(steps)
        result = terminal.result()
        terminal.close()
        return result


results = {name: play(steps) for name, steps in SCENES.items()}
results["Ctrl+Z in shell mode"] = play(SCENES["Ctrl+Z"], "welcome --shell")
print(json.dumps(results))
