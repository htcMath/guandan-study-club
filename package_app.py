"""Files allowed in the public game frontend."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB = (
    "index.html", "icon.svg", "style.css", "cards.js", "table.js", "drill.js",
    "player.js", "coach.js", "compare.js", "share.js", "report.js", "provider.js",
    "art.js", "app.js",
)


def source(name):
    path = ROOT / name
    if path.resolve() != path or not path.is_file() or not path.is_relative_to(ROOT):
        raise ValueError("Missing or linked package source: " + str(name))
    return path
