"""Puts the installation guide in the README files and the documentation tab.

docs/installation.md is the only place to edit it. Afterwards run:
  python3 tools/guide.py          write the copies
  python3 tools/guide.py check    fail when a copy differs (runs in the tests)
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = "https://raw.githubusercontent.com/ReyvanZA/home-assistant-addons/main/docs/images/"
START = "<!-- guide: made from docs/installation.md by tools/guide.py, edit it there -->\n"
END = "<!-- end of guide -->\n"

# Where the pictures and the documentation are, seen from each file. Home
# Assistant shows the last two itself, so their pictures need a full address.
COPIES = {
    "README.md": ("docs/images/", "claude-terminal/DOCS.md"),
    "claude-terminal/README.md": (RAW, "DOCS.md"),
    "claude-terminal/DOCS.md": (RAW, ""),
}


def guide(images, docs):
    text = (ROOT / "docs/installation.md").read_text()
    # Without the title and contents at the top and the credits at the bottom
    text = text[text.index("## Before you start") : text.index("\nMore help is in the")]
    text = re.sub(r"^(#+ )", r"#\1", text, flags=re.M)
    text = text.replace("](images/", f"]({images}")
    text = text.replace("](../claude-terminal/DOCS.md", f"]({docs}")
    if "](../" in text or "]()" in text:
        sys.exit("guide: a link in docs/installation.md would break in a copy")
    return START + "\n" + text + "\n" + END


def main(check):
    for name, places in COPIES.items():
        path = ROOT / name
        old = path.read_text()
        start, end = old.index(START), old.index(END) + len(END)
        new = old[:start] + guide(*places) + old[end:]
        if check and new != old:
            sys.exit(f"guide: {name} differs from docs/installation.md; run python3 tools/guide.py")
        path.write_text(new)
    print("guide: ok")


if __name__ == "__main__":
    main(sys.argv[1:] == ["check"])
