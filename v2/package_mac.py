"""Build the standalone Apple silicon app from public sources. See scripts/build-mac.sh."""
import argparse
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import platform
import os
import plistlib
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unicodedata
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


HERE = Path(__file__).resolve().parent
# Reuse the existing Core checks, third-party notices and public web allowlist.
# Load by path because both build scripts have the same basename.
sys.path.insert(0, str(HERE.parent))
try:
    from package_app import WEB, source
    from scripts.fetch_runtime import NODE, NODE_NAME, NODE_VERSION, verify
    spec = spec_from_file_location("offline_mac", HERE.parent / "package_mac.py")
    offline = module_from_spec(spec)
    spec.loader.exec_module(offline)
finally:
    sys.path.pop(0)

NAME = "掼蛋研习社"
VERSION = "2.4.0"
IDENTIFIER = "org.guandan.study.public"
GUIDE = "给朋友的说明.txt"
ARCHIVE = f"{NAME}-{VERSION}-Mac.zip"
# https://raw.githubusercontent.com/nodejs/node/v24.14.0/LICENSE
NODE_LICENSE = f"Node-{NODE_VERSION}-LICENSE.txt"
LICENSE_SHA256 = "4573185d56580da2b890ba34a85a409257640f1c5632eade4300137266194d18"


def release_files():
    files = {}
    names = set()
    for line in source("v2/release-files.txt").read_text(encoding="utf-8").splitlines():
        name = line.strip()
        if not name or name.startswith("#"):
            continue
        path = Path(name)
        key = unicodedata.normalize("NFC", name).casefold()
        if (path.is_absolute() or not path.parts or path.as_posix() != name or "\\" in name
                or any(p.startswith(".") or p.casefold() in {"records", "dist", "auth.json"}
                       for p in path.parts) or key in names):
            raise ValueError("Invalid or duplicate entry in release-files.txt")
        names.add(key)
        files[name] = source("v2/" + name)
    if not {"server.js", GUIDE} <= files.keys():
        raise ValueError("Missing server.js or guide in release-files.txt")
    return files


def run(*args):
    subprocess.run(args, cwd=HERE, check=True)


def add_node(contents, scratch, node_tar):
    notice = source("v2/" + NODE_LICENSE)
    if sha256(notice.read_bytes()).hexdigest() != LICENSE_SHA256:
        raise ValueError("Unexpected Node.js license file")
    shutil.copyfile(notice, contents / "Resources/Licenses" / NODE_LICENSE)
    node = contents / "MacOS/node"
    verify(node_tar, NODE)
    # Read only the signed executable. Do not extract arbitrary archive entries.
    with tarfile.open(node_tar, "r:gz") as package:
        bin_path = package.getmember(NODE_NAME + "/bin/node")
        if not bin_path.isfile() or package.extractfile(NODE_NAME + "/LICENSE").read() != notice.read_bytes():
            raise ValueError("Unexpected Node.js archive")
        with package.extractfile(bin_path) as src, node.open("xb") as dest:
            shutil.copyfileobj(src, dest)
    if subprocess.check_output(["lipo", "-archs", node], text=True).strip() != "arm64":
        raise ValueError("Expected an arm64 Node.js executable")
    node.chmod(0o755)
    run("codesign", "--force", "--sign", "-", "--timestamp=none", node)
    check_node(contents, scratch)


def check_node(contents, scratch):
    node = contents / "MacOS/node"
    run("codesign", "--verify", "--strict", node)
    # Exercise only the bundled CLI. Never inherit NODE_OPTIONS or start a server.
    env = {"HOME": str(scratch), "TMPDIR": str(scratch), "PATH": "/usr/bin:/bin"}
    version = subprocess.check_output(
        [node, "-p", "process.version + '/' + process.arch"], env=env, cwd=scratch, text=True)
    if version.strip() != NODE_VERSION + "/arm64":
        raise ValueError("Update the Node.js runtime and its matching license together")
    subprocess.run([node, "--check", contents / "Resources/v2/server.js"],
                   env=env, cwd=scratch, check=True)


def write_archive(release, archive):
    # The ZIP UTF-8 flag keeps the app and guide names intact outside Finder.
    # Keep the frozen Core's internal links as links for code-signature checks.
    with ZipFile(archive, "w", ZIP_DEFLATED) as output:
        for file in sorted(release.rglob("*")):
            name = file.relative_to(release).as_posix()
            if file.is_symlink():
                info = ZipInfo(name)
                info.create_system = 3
                info.external_attr = file.lstat().st_mode << 16
                output.writestr(info, str(file.readlink()).encode("utf-8"))
            else:
                output.write(file, name)


def build(tmp, core, files, node_tar):
    offline.check_core(core)
    release = tmp / "release"
    bundle = release / (NAME + ".app")
    contents = bundle / "Contents"
    resources = contents / "Resources"
    executable = contents / "MacOS/GuandanOnline"
    executable.parent.mkdir(parents=True)
    resources.mkdir()
    info = plistlib.loads(source("launcher/Info.plist").read_bytes())
    info.pop("NSDocumentsFolderUsageDescription", None)
    info.pop("LSUIElement", None)
    info.update(CFBundleIdentifier=IDENTIFIER, CFBundleName=NAME,
                CFBundleDisplayName=NAME, CFBundleExecutable=executable.name,
                CFBundleShortVersionString=VERSION, CFBundleVersion=VERSION,
                LSMinimumSystemVersion=offline.MINIMUM,
                NSAppTransportSecurity={"NSAllowsLocalNetworking": True},
                NSLocalNetworkUsageDescription="与同一局域网中的朋友连接，共同进行掼蛋对局。")
    (contents / "Info.plist").write_bytes(plistlib.dumps(info))
    shutil.copyfile(source("launcher/Guandan.icns"), resources / "Guandan.icns")
    run("clang", "-target", f"arm64-apple-macos{offline.MINIMUM}", "-fobjc-arc", "-Os",
        "-Wall", "-Wextra", "-Werror", "-framework", "Cocoa", "-framework", "Security",
        "-framework", "WebKit", "-framework", "UniformTypeIdentifiers",
        source("v2/launcher.m"), source("v2/APIKey.m"),
        "-o", executable)
    for name in WEB:
        shutil.copyfile(source(name), resources / name)
    for name, file in files.items():
        dest = resources / "v2" / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(file, dest)
    shutil.copyfile(resources / "v2" / GUIDE, release / GUIDE)
    offline.licenses(resources / "Licenses")
    add_node(contents, tmp, node_tar)
    shutil.copytree(core, resources / "Core", symlinks=True, copy_function=shutil.copy)
    run("codesign", "--force", "--sign", "-", "--timestamp=none", bundle)
    run("codesign", "--verify", "--deep", "--strict", bundle)
    archive = tmp / ARCHIVE
    write_archive(release, archive)
    unpacked = tmp / "verify"
    run("ditto", "-x", "-k", archive, unpacked)
    run("codesign", "--verify", "--deep", "--strict", unpacked / bundle.name)
    check_node(unpacked / bundle.name / "Contents", tmp)
    audit(unpacked, tmp)
    return archive


def audit(root, tmp):
    # Check the final archive for local paths, including bytes in the frozen runtime.
    block = [HERE.parent, tmp, Path(sys.prefix), Path.home()]
    if os.environ.get("GD_BUILD_HOME"):
        block.append(Path(os.environ["GD_BUILD_HOME"]))
    forbidden = [str(p).encode() for p in block if len(str(p)) > 5]
    for f in root.rglob("*"):
        if f.is_symlink():
            if f.readlink().is_absolute() or not f.resolve(strict=True).is_relative_to(root):
                raise ValueError("Unsafe archive symlink")
            continue
        if f.is_file():
            data = f.read_bytes()
            if any(part in data for part in forbidden):
                raise ValueError(f"Local path in {f.relative_to(root)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node", type=Path, required=True, help="Verified official Node.js archive")
    args = parser.parse_args()
    if sys.platform != "darwin" or platform.machine() != "arm64":
        parser.error("Build on an Apple silicon Mac")
    if sys.prefix == sys.base_prefix or sys.version_info[:2] != (3, 11):
        parser.error("Run scripts/build-mac.sh with Python 3.11")
    files = release_files()
    node_tar = args.node.resolve(strict=True)
    verify(node_tar, NODE)
    out = HERE / "dist"
    if out.is_symlink():
        raise ValueError("Refusing a linked output directory")
    out.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="public-mac-") as folder:
        tmp = Path(folder).resolve()
        core = offline.freeze(tmp)
        archive = build(tmp, core, files, node_tar)
        with tempfile.TemporaryDirectory(dir=out) as staging:
            prepared = Path(staging) / ARCHIVE
            shutil.copyfile(archive, prepared)
            final = prepared.replace(out / ARCHIVE)
        print(final.name, final.stat().st_size, sha256(final.read_bytes()).hexdigest())
