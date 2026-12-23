"""Build the local inference engine and collect redistributable notices."""
from importlib import metadata
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

from package_app import source
from scripts.fetch_runtime import MODEL, WEIGHT, verify


MINIMUM = "14.0"
PYTHON_FILES = [
    "friends_core.py", "server.py", "model/adapter.py", "model/__init__.py",
    "model/DanKS/__init__.py",
    *("model/DanKS/retrieval/" + module + ".py" for module in (
        "__init__", "action_generator", "candidate_coverage", "card_memory", "cards",
        "context", "models", "native_actor_core", "native_cover", "partitioner", "pressure",
        "ranker", "rules", "scoring", "tempo")),
    *("model/DanKS/training/" + module + ".py" for module in (
        "__init__", "featurizer", "model", "schema", "type_suppression")),
]


def freeze(tmp):
    # Never let a freezer inspect unrelated source trees, exports or local settings.
    src = tmp / "src"
    for name in PYTHON_FILES + [WEIGHT]:
        target = src / name
        target.parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(source(name), target)
    verify(src / WEIGHT, MODEL)
    excluded = ("tkinter", "pytest", "IPython", "matplotlib", "scipy")
    subprocess.run([
        sys.executable, "-I", "-B", "-m", "PyInstaller", "--onedir", "--target-arch",
        "arm64", "--log-level", "WARN", "--name", "GuandanCore", "--specpath", tmp,
        "--workpath", tmp / "work", "--distpath", tmp / "dist",
        "--add-data", f"{src / WEIGHT}:model",
        *(arg for mod in excluded for arg in ("--exclude-module", mod)), "friends_core.py",
    ], env={**os.environ, "PYINSTALLER_CONFIG_DIR": str(tmp / "cache")},
        cwd=src, check=True)
    core = tmp / "dist/GuandanCore"
    check_core(core)
    return core


def licenses(folder):
    folder.mkdir()
    for name in ("LICENSE", "THIRD_PARTY_NOTICES.md", "model/LICENSE", "model/NOTICE",
                 "model/DanKS/NOTICE", "v2/qr/LICENSE", "v2/qr/MIT.txt"):
        shutil.copyfile(source(name), folder / name.replace("/", "-"))
    lib = Path(sys.base_prefix) / "lib" / f"python{sys.version_info.major}.{sys.version_info.minor}"
    for file in (lib / "LICENSE.txt", Path(sys.base_prefix) / "LICENSE.txt",
                 Path(sys.base_prefix) / "LICENSE"):
        if file.is_file():
            shutil.copyfile(file, folder / "Python-LICENSE.txt")
            break
    else:
        raise ValueError("Python license not found. Use an official CPython 3.11 installation.")
    for spec in source("requirements-mac.txt").read_text().splitlines():
        if not spec or spec.startswith("#"):
            continue
        name, version = spec.split()[0].split("==")
        package = metadata.distribution(name)
        if package.version != version:
            raise ValueError(f"Rebuild with {name}=={version}")
        notices = [x for x in package.files if re.match(r"LICENSE|COPYING|NOTICE", x.name, re.I)]
        if not notices:
            raise ValueError(f"Missing notices for {name}")
        for index, x in enumerate(notices):
            shutil.copyfile(x.locate(), folder / f"{name}-{version}-{index}-{x.name}")


def check_core(core):
    if set(p.name for p in core.iterdir()) != {"GuandanCore", "_internal"}:
        raise ValueError("Unexpected core output")
    for file in core.rglob("*"):
        if file.is_symlink() and (file.readlink().is_absolute() or
                                  not file.resolve(strict=True).is_relative_to(core)):
            raise ValueError("Unexpected external link")
        if file.name in {"records", ".codex", ".git", ".env", ".DS_Store", "auth.json"}:
            raise ValueError("Unexpected private data")
    verify(core / "_internal" / WEIGHT, MODEL)
