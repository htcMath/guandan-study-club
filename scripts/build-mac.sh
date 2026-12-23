#!/bin/bash
# Build only the release ZIP. This never installs, opens or uploads the app.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "$(uname -s)" != Darwin || "$(uname -m)" != arm64 ]]; then
  echo "Use an arm64 shell on an Apple silicon Mac." >&2
  exit 2
fi
xcrun --find clang >/dev/null
PYTHON="${PYTHON:-python3.11}"
"$PYTHON" -I -c 'import platform,sys
if platform.machine() != "arm64" or sys.version_info[:2] != (3,11):
    sys.exit("Set PYTHON to the arm64 CPython 3.11 executable.")'
work="$(mktemp -d /private/tmp/guandan-build.XXXXXXXX)"
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/home"
export GD_BUILD_HOME="$HOME" HOME="$work/home" TMPDIR="$work"
unset PYTHONPATH PYTHONHOME NODE_OPTIONS NODE_PATH
node_tar="${GD_NODE_TAR:-$work/node.tar.gz}"
"$PYTHON" -I -B scripts/fetch_runtime.py --node "$node_tar"
"$PYTHON" -I -m venv "$work/venv"
python="$work/venv/bin/python"
install=(--only-binary=:all: --require-hashes --no-cache-dir)
if [[ -n "${GD_WHEELHOUSE:-}" ]]; then
  install+=(--no-index --find-links "$GD_WHEELHOUSE")
fi
"$python" -I -m pip --isolated --disable-pip-version-check install "${install[@]}" -r requirements-mac.txt
"$python" -I -m pip --isolated --disable-pip-version-check check
"$python" -B -m unittest model.test_adapter
"$python" -I -B v2/package_mac.py --node "$node_tar"
