"""Check release versions. Preview a bump with 'version.py X.Y.Z', add --write to apply."""
import argparse
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
# Only current product labels belong here. Keep historical releases and
# independently versioned models, archives, licenses and dependencies intact.
LABELS = {
    "README.md": 1, "README.en.md": 1, "docs/BUILD.md": 1,
    "launcher/Info.plist": 2, "tests/group_ui.py": 1,
    "v2/package_mac.py": 1, "v2/server.js": 2, "v2/client.js": 1,
    "v2/lobby.js": 1, "v2/给朋友的说明.txt": 1,
    "v2/tests/mac_window_smoke.m": 1, "v2/tests/mac_window_smoke.py": 2,
    "v2/tests/review22_ui.py": 1,
}
NUMBER = r"(?:0|[1-9][0-9]*)"
VERSION = rf"{NUMBER}\.{NUMBER}\.{NUMBER}"


def update(root, new=None, write=False):
    if write and not new:
        raise ValueError("Provide the new version before --write")
    data = {}
    for name in LABELS:
        file = root / name
        if not file.is_file() or file.resolve() != file:
            raise ValueError(f"Missing or linked file: {name}")
        data[name] = file.read_text(encoding="utf-8")
    match = re.search(rf'^VERSION = "({VERSION})"$', data["v2/package_mac.py"], re.M)
    if not match:
        raise ValueError("Missing product version")
    old = match[1]
    if new and (not re.fullmatch(VERSION, new) or
                tuple(map(int, new.split("."))) <= tuple(map(int, old.split(".")))):
        raise ValueError(f"Choose a version X.Y.Z greater than {old}")
    label = re.compile(rf"(?<![0-9]){re.escape(old)}(?![0-9])")
    for name, count in LABELS.items():
        if len(label.findall(data[name])) != count:
            raise ValueError(f"Review current version labels in {name}")
    if new and write:
        for name, content in data.items():
            (root / name).write_text(label.sub(new, content), encoding="utf-8")
    return old


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", nargs="?")
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    try:
        current = update(ROOT, args.version, args.write)
    except ValueError as err:
        parser.error(str(err))
    print(f"Checked {len(LABELS)} files for {current}")
    if args.version:
        print("Updated" if args.write else "Preview only", current, "→", args.version)
        print(*LABELS, sep="\n")
