"""Lightweight encoding and conflict-marker check for tracked Markdown."""
import re
import subprocess
from pathlib import Path

files = subprocess.check_output(["git", "ls-files", "-z", "--", "README.md", "PROGRESS.md", "docs/"])
count = 0
for name in files.decode("utf-8").split("\x00"):
    if not name.endswith(".md"):
        continue
    path = Path(name)
    content = path.read_text(encoding="utf-8")
    if "\x00" in content or re.search(r"^(?:<<<<<<< |>>>>>>> )", content, re.MULTILINE):
        raise SystemExit(f"Invalid Markdown: {name}")
    count += 1
print(f"Checked {count} tracked Markdown files")
