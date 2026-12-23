"""Synthetic regression checks for public release tooling. No network or user records."""
from contextlib import redirect_stderr
from hashlib import sha256
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts import audit_release as audit
from scripts import version


class AuditTests(unittest.TestCase):
    def test_matched_values_are_never_printed(self):
        scanner = audit.Audit()
        output = io.StringIO()
        token = "sk-" + "D" * 30
        with redirect_stderr(output):
            scanner.check("src.js", token.encode(), True)
            scanner.check("records/one.json", b"{}", True)
            scanner.check("hidden.env", ("?token=" + "e"*15).encode(), True)
        self.assertEqual(scanner.issues, 3)
        self.assertNotIn(token, output.getvalue())

    def test_runtime_review_is_scoped(self):
        name = "demo.app/Contents/MacOS/runtime"
        data = b"/" + b"Users/" + b"builder/" + b"source.c"
        key = data + b" " + b"sk-" + b"X"*36
        with patch.object(audit, "REVIEWED", {name: sha256(data).hexdigest()}), \
                redirect_stderr(io.StringIO()):
            scan = audit.Audit()
            scan.check(name, data)
            self.assertEqual((scan.reviewed, scan.issues), (1, 0))
            scan.check(name, data + b"!")
            scan.check("other", data)
            scan.check(name, data, True)
            self.assertEqual(scan.issues, 3)
            audit.REVIEWED[name] = sha256(key).hexdigest()
            scan.check(name, key)
            self.assertEqual((scan.reviewed, scan.issues), (2, 4))


class VersionTests(unittest.TestCase):
    def test_preview_write_and_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            for name in version.LABELS:
                dest = root / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes((version.ROOT / name).read_bytes())
            current = version.update(root)
            new = current.rsplit(".", 1)[0] + "." + str(int(current.split(".")[-1]) + 1)
            self.assertEqual(version.update(root, new), current)
            self.assertEqual(version.update(root), current)
            version.update(root, new, True)
            self.assertEqual(version.update(root), new)
            for bad in [current, new, "1.x.0", "019.0.0"]:
                with self.assertRaises(ValueError):
                    version.update(root, bad, True)
            self.assertEqual(version.update(root), new)
