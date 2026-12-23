"""Opens a real tmux with the add-on's settings, acts out mouse movements, and
prints what each one put on the clipboard, as JSON. Used by clipboard.test.js."""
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
PRESS, DRAG = 0, 32


def event(kind, column, end="M"):
    return f"\x1b[<{kind};{column};1{end}".encode()


GESTURES = {
    "clean click": [event(PRESS, 3), event(PRESS, 3, "m")],
    "click with a slip of one character": [event(PRESS, 3), event(DRAG, 4), event(PRESS, 4, "m")],
    "click with a tremble inside one character": [event(PRESS, 3), event(DRAG, 3), event(PRESS, 3, "m")],
    "drag over a word": [event(PRESS, 1), event(DRAG, 3), event(DRAG, 5), event(PRESS, 5, "m")],
}


def read(fd, seconds):
    data, end = b"", time.time() + seconds
    while time.time() < end:
        if select.select([fd], [], [], 0.05)[0]:
            try:
                data += os.read(fd, 65536)
            except OSError:
                break
    return data


def clipboard_after(gesture, home):
    env = {**os.environ, "TERM": "xterm-256color", "HOME": home}
    env.pop("TMUX", None)
    socket = os.path.join(home, "s")
    pid, fd = pty.fork()
    if pid == 0:
        os.execvpe("tmux", ["tmux", "-S", socket, "-f", CONFIG, "new-session", "printf 'hello world\\n'; sleep 60"], env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 30, 100, 0, 0))
    shown, end = b"", time.time() + 10
    while b"hello world" not in shown and time.time() < end:
        shown += read(fd, 0.1)
    read(fd, 0.3)
    for step in gesture:
        os.write(fd, step)
        time.sleep(0.05)
    out = read(fd, 0.6)
    subprocess.run(["tmux", "-S", socket, "kill-server"], env=env, stderr=subprocess.DEVNULL, check=False)
    os.close(fd)
    os.waitpid(pid, 0)
    return [base64.b64decode(x).decode() for x in re.findall(rb"\x1b\]52;[^;]*;([A-Za-z0-9+/=]+)", out)]


with tempfile.TemporaryDirectory() as folder:
    print(json.dumps({name: clipboard_after(steps, folder) for name, steps in GESTURES.items()}))
