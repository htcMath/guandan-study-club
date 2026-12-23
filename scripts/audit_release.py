"""Check the exact Git index or a distribution ZIP without printing matched values.

Usage: python3.11 -B scripts/audit_release.py [file.zip ...]
Intended for this project's own outputs. Independent review is still required.
"""
import argparse
import base64
import hashlib
import io
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CREDENTIALS = [
    ("API token", rb"(?:\bsk-|\bgithub_pat_|\bgh[pousr]_|\bxox[baprs]-|AIza)[A-Za-z0-9_-]{18,}"),
    ("cloud key", rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
    ("private key", rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----"),
    ("bearer", rb"(?i:bearer) [A-Za-z0-9._+=/-]{22,}"),
    ("credential literal", rb"""(?i:password|api[_-]?key|secret|authorization|auth[_-]?token)['"]?\s*[:=]\s*['"][A-Za-z0-9./_+=-]{18,}['"]"""),
    ("tokenized URL", rb"(?i:[?&](?:access_token|token|key|password|signature)=)[^&\s'\"]{9,}"),
    ("room invite", rb"/#join=[0-9a-fA-F]{24,}"),
    ("personal path", rb"(?i:/Users/|[C-Z]:\\Users\\|/private/var/folders/)[a-zA-Z0-9_-]+[/\\]"),
    ("login file", rb"""(?i:["'](?:access_token|refresh_token|id_token|openai_api_key)["']\s*:\s*["'])[^'"]{14}"""),
]
CHECKS = [(name, re.compile(p)) for name, p in CREDENTIALS]
FORBIDDEN = {
    '.git','.env','.ssh','.codex','.claude','auth.json','notes.json','records','replays',
    'inbox','credentials','cookies','secrets','screenshots','__macosx','.ds_store','.trash',
    '.npmrc','.netrc','sessions','local storage','user data','login data','keychains',
}
SENSITIVE_EXT = {'.pem','.pfx','.key','.p12','.har','.sqlite','.sqlite3','.db','.gd1','.replay','.ndjson','.jsonl','.log'}
SOURCE_ONLY = {'.zip','.dmg','.pt','.safetensors','.onnx','.pth','.json','.pyc','.whl','.app','.ipa','.apk'}
# Check the local home name dynamically so the checker itself does not
# disclose any developer identity. Only report the category and filename.
user = Path.home().name
PRIVATE = [s.encode().lower() for s in [user, str(Path.home()), os.getenv("AUDIT_PRIVATE_TEXT","")]
           if len(s)>=6 and s not in {"runner","github","shared","administrator","builduser"}]
images = re.compile(rb"data:image/[\w+.-]+;base64,([A-Za-z0-9+/=]+)")

# Only previously inspected, byte-identical runtime files may contain their
# upstream build paths. A new vendor build needs a new manual review. No
# exemptions apply to credentials, developer identity, source or filenames.
REVIEWED = {
    "掼蛋研习社.app/Contents/" + path: digest
    for digest, path in (line.split("  ", 1) for line in
                        (ROOT / "scripts/reviewed-runtime.sha256").read_text().splitlines())
}

class Audit:
    def __init__(self):
        self.count = self.total = self.issues = self.reviewed = 0
    def issue(self, name, label):
        self.issues += 1
        if self.issues<30:
            raw = name.encode("utf-8", "replace")
            if any(s in raw.lower() for s in PRIVATE) or any(rx.search(raw) for _,rx in CHECKS):
                name = "[redacted filename]"
            print("REVIEW", name, label, file=sys.stderr)
    def check(self, name, data, source=False):
        self.count += 1
        self.total += len(data)
        p = PurePosixPath(name.casefold())
        if (p.is_absolute() or '..' in p.parts or '\\' in name or
            FORBIDDEN.intersection(p.parts) or any(x.startswith(('._','.env.')) for x in p.parts)
            or p.suffix in SENSITIVE_EXT or (source and p.suffix in SOURCE_ONLY)):
            self.issue(name, "unexpected file")
        if source and len(data)>2_000_000:
            self.issue(name, "unexpected file size")
        low = data.lower()
        raw_name = name.encode("utf-8","replace")
        if any(rx.search(raw_name) for _,rx in CHECKS):
            self.issue(name,"sensitive filename")
        if any(s in low or s in name.lower().encode() or s.decode().encode('utf-16le') in low for s in PRIVATE):
            self.issue(name, "local identity")
        for label,rx in CHECKS:
            if rx.search(data):
                if (label == "personal path" and not source and name in REVIEWED
                        and hashlib.sha256(data).hexdigest() == REVIEWED[name]):
                    self.reviewed += 1
                    continue
                self.issue(name,label)
        if p.suffix in {'.css','.html','.js','.svg'}:
            for i,m in enumerate(images.finditer(data)):
                self.check(name+"#image"+str(i),base64.b64decode(m[1],validate=True))
    def index(self):
        def git(*args):
            return subprocess.check_output(["git", *args],cwd=ROOT)
        if Path(os.fsdecode(git("rev-parse","--show-toplevel").strip())).resolve()!=ROOT:
            raise SystemExit("Run only from a dedicated repository root")
        for line in git("ls-files","--stage","-z").split(b'\0'):
            if not line:
                continue
            info,name=line.split(b'\t',1)
            mode,sha,stage=info.split()
            if mode not in {b"100644",b"100755"} or stage!=b'0':
                self.issue(os.fsdecode(name),"symlink, submodule or unresolved index")
                continue
            self.check(os.fsdecode(name),git("cat-file","blob",os.fsdecode(sha)),True)
        if not self.count:
            raise SystemExit("Empty index")
    def archive(self,path,depth=0):
        if depth>3:
            raise ValueError("Unexpected nested archive")
        with zipfile.ZipFile(path) as archive:
            seen=set()
            if archive.comment and not re.fullmatch(rb'[0-9a-f]{40,64}',archive.comment):
                self.issue('ZIP','unexpected comment')
            source=depth==0 and not any('.app/Contents/' in f.filename for f in archive.infolist())
            for info in archive.infolist():
                if info.extra:
                    self.check(info.filename + "#metadata", info.extra, source)
                if info.is_dir():
                    continue
                if info.filename in seen or info.comment or info.file_size>500_000_000:
                    self.issue(info.filename,'duplicate, comment or size')
                    continue
                seen.add(info.filename)
                data=archive.read(info)
                self.check(info.filename,data,source)
                if data.startswith(b'PK\x03\x04') and zipfile.is_zipfile(io.BytesIO(data)):
                    self.archive(io.BytesIO(data),depth+1)
            if not seen:
                raise ValueError("Empty ZIP")
    def report(self,label):
        print(f"{label}: {self.count} entries, {self.total:,} bytes, "
              f"{self.reviewed} reviewed runtime files, {self.issues} findings")
        return bool(self.issues)

if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("zips",type=Path,nargs="*")
    args=cli.parse_args()
    failed=False
    if not args.zips:
        scan=Audit()
        scan.index()
        failed=scan.report("Git index")
    for archive in args.zips:
        scan=Audit()
        scan.archive(archive)
        failed|=scan.report(archive.name)
        with archive.open("rb") as f:
            print("SHA256",hashlib.file_digest(f,"sha256").hexdigest())
    sys.exit(int(failed))
