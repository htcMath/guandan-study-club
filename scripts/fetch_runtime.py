"""Fetch the published DanKS checkpoint and, on request, the Node.js runtime."""
import argparse
from hashlib import sha256
import os
from pathlib import Path
import tempfile
from urllib.parse import urlsplit
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
WEIGHT = "model/top10_selector_v3_online.pt"
MODEL = (
    "https://github.com/Lloomverse/DanKS-Train/releases/download/v0.1.1/top10_selector_v3_online.pt",
    "91356edfd46ccfd54d03d5ce8bf181d3b31326d5650897a5a3d0c29e1bcedb08",
    18_151_074,
)
NODE_VERSION = "v24.14.0"
NODE_NAME = f"node-{NODE_VERSION}-darwin-arm64"
NODE = (
    f"https://nodejs.org/dist/{NODE_VERSION}/{NODE_NAME}.tar.gz",
    "a1a54f46a750d2523d628d924aab61758a51c9dad3e0238beb14141be9615dd3",
    51_058_258,
)


def verify(path, info):
    if path.is_symlink() or not path.is_file() or path.stat().st_size != info[2]:
        raise ValueError("Unexpected type or size: " + path.name)
    with path.open("rb") as f:
        digest = sha256()
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != info[1]:
        raise ValueError("Unexpected SHA-256: " + path.name)


def fetch(path, info):
    if path.parent.resolve() != path.parent:
        raise ValueError("Choose an unlinked destination directory")
    if not os.path.lexists(path):
        print("Fetching", path.name, flush=True)
        with tempfile.TemporaryDirectory(dir=path.parent) as folder:
            tmp = Path(folder) / path.name
            with urlopen(info[0], timeout=100) as body, tmp.open("xb") as out:
                if urlsplit(body.url).scheme != "https":
                    raise ValueError("Unexpected redirect")
                size = 0
                for block in iter(lambda: body.read(1024 * 1024), b""):
                    size += len(block)
                    if size > info[2]:
                        raise ValueError("Download exceeded expected size")
                    out.write(block)
            verify(tmp, info)
            os.link(tmp, path)
    verify(path, info)
    print("Verified", path.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node", type=Path, help="Node.js archive to verify or download")
    args = parser.parse_args()
    fetch(ROOT / WEIGHT, MODEL)
    if args.node:
        fetch(args.node.absolute(), NODE)
