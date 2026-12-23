"""Removal tests use a disposable archive and in-memory HTTP requests."""
from concurrent.futures import ThreadPoolExecutor
import io
import json
from pathlib import Path
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


def request(endpoint, body=None, origin="http://127.0.0.1:9132", session=server.SESSION):
    method = "GET" if body is None else "POST"
    payload = b"" if body is None else body if isinstance(body, bytes) else json.dumps(body).encode()
    headers = [f"{method} /api/{endpoint} HTTP/1.1", "Host: 127.0.0.1:9132",
               "Content-Type: application/json", f"Content-Length: {len(payload)}", "Connection: close"]
    if origin:
        headers.append("Origin: " + origin)
    if session:
        headers.append("X-Table-Session: " + session)
    source = ("\r\n".join(headers) + "\r\n\r\n").encode() + payload
    reply = bytearray()
    sock = SimpleNamespace(makefile=lambda *args: io.BytesIO(source), sendall=reply.extend)
    server.Handler(sock, ("127.0.0.1", 10000), SimpleNamespace(server_port=9132))
    head, raw = reply.split(b"\r\n\r\n", 1)
    return int(head.split()[1]), json.loads(raw)


class RemovalTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for name, value in [("ARCHIVE", self.root), ("cli_path", lambda: None),
                            ("model_available", lambda: False)]:
            override = patch.object(server, name, value)
            override.start()
            self.addCleanup(override.stop)
        self.key = "test-table"
        self.data = {"id": self.key, "revision": 3}
        self.game = {**self.data, "version": 1, "actions": [{"seat": 0, "move": None}]}
        self.record = self.root / (self.key + ".json")
        self.record.write_text(json.dumps(self.game))
        self.trash = self.root / ".trash" / self.key

    def add_sidecars(self, key):
        for name, content in [("notes", {"1": "这一步"}), ("reviews", {"steps": []})]:
            folder = self.root / name
            folder.mkdir(exist_ok=True)
            (folder / (key + ".json")).write_text(json.dumps(content))

    def test_exact_files_move_and_only_live_records_are_visible(self):
        other = "other-game"
        branch = {**self.game, "id": other, "parent": {"id": self.key, "at": 0}}
        (self.root / (other + ".json")).write_text(json.dumps(branch))
        for key in [other, self.key]:
            self.add_sidecars(key)
        original = {path: path.read_bytes() for path in self.root.rglob("*.json")}
        self.assertEqual(request("status")[1]["removed"], [])
        self.assertEqual(request("remove", self.data), (200, {"ok": True}))
        for path, content in original.items():
            if path == self.record or path.stem == self.key:
                self.assertFalse(path.exists())
                path = self.trash / path.relative_to(self.root)
            self.assertEqual(path.read_bytes(), content)
        self.assertEqual(request("records"), (200, [branch]))
        self.assertEqual(request("notes"), (200, {other: {"1": "这一步"}}))
        self.assertEqual(request("reviews"), (200, {other: {"steps": []}}))
        self.assertEqual(request("status")[1]["removed"], [self.key])
        self.assertEqual(request("remove", self.data), (200, {"ok": True}))
        self.assertEqual(request("remove", {"id": "absent-game", "revision": 2}), (200, {"ok": True}))

    def test_missing_or_wrong_session_origin_id_or_revision_rejected_before_any_move(self):
        for options in [{"session": None}, {"session": "old"}, {"origin": None},
                        {"origin": "http://localhost:9132"}]:
            self.assertEqual(request("remove", self.data, **options)[0], 403)
        invalid = [[], b"{bad", {}, {"id": self.key}, {**self.data, "all": True}]
        invalid += [{**self.data, "id": x} for x in ("../test-table", "short", True, None, 1)]
        invalid += [{**self.data, "revision": x} for x in (True, -1, 3.0, "3", None, 2**53)]
        for body in invalid:
            self.assertEqual(request("remove", body)[0], 400)
        for revision in (2, 4):
            self.assertEqual(request("remove", {**self.data, "revision": revision})[0], 409)
        self.assertEqual(json.loads(self.record.read_text()), self.game)
        self.assertFalse(self.trash.exists())

    def test_legacy_record_no_sidecars_and_late_saves(self):
        del self.game["revision"]
        self.record.write_text(json.dumps(self.game))
        self.assertEqual(request("remove", self.data)[0], 409)
        self.assertEqual(request("remove", {"id": self.key, "revision": 0}), (200, {"ok": True}))
        note = {"id": self.key, "text": "迟到的笔记", "step": 1}
        self.assertEqual(request("note", note)[0], 404)
        for revision in (0, 1, 100):
            self.assertEqual(request("record", {**self.game, "revision": revision}),
                             (200, {"ok": False, "removed": True}))
        self.assertEqual(request("records"), (200, []))
        self.assertEqual(json.loads((self.trash / self.record.name).read_text()), self.game)
        self.assertEqual(request("status")[1]["removed"], [self.key])

    def test_new_save_wins_before_revision_check(self):
        updated = {**self.game, "revision": 4}
        self.assertEqual(request("record", updated), (200, {"ok": True}))
        self.assertEqual(request("remove", self.data)[0], 409)
        self.assertEqual(request("records"), (200, [updated]))
        self.assertEqual(request("status")[1]["removed"], [])

    def test_concurrent_save_waits_for_removal_and_cannot_revive_record(self):
        started = threading.Event()
        release = threading.Event()
        replace = server.os.replace

        def hold_move(src, dst):
            if src == self.record:
                started.set()
                self.assertTrue(release.wait(timeout=3))
            replace(src, dst)

        with patch.object(server.os, "replace", side_effect=hold_move), ThreadPoolExecutor(2) as pool:
            removal = pool.submit(request, "remove", self.data)
            self.assertTrue(started.wait(timeout=3))
            save = pool.submit(request, "record", {**self.game, "revision": 4})
            release.set()
            self.assertEqual(removal.result(), (200, {"ok": True}))
            self.assertEqual(save.result(), (200, {"ok": False, "removed": True}))
        self.assertFalse(self.record.exists())

    def test_main_move_failure_restores_sidecars_and_allows_retry(self):
        self.add_sidecars(self.key)
        original = {path: path.read_bytes() for path in self.root.rglob("*.json")}
        replace = server.os.replace

        def fail_move(src, dst):
            if src == self.record:
                raise OSError("simulated interruption")
            replace(src, dst)

        with patch.object(server.os, "replace", side_effect=fail_move), self.assertRaises(OSError):
            server.remove_record(self.data)
        self.assertEqual({path: path.read_bytes() for path in self.root.rglob("*.json")}, original)
        self.assertEqual(request("status")[1]["removed"], [])
        self.assertEqual(request("remove", self.data), (200, {"ok": True}))

    def test_no_overwrite_or_moves_through_symlinks(self):
        self.trash.mkdir(parents=True)
        marker = self.trash / self.record.name
        marker.write_text("preserve")
        self.assertEqual(request("remove", self.data)[0], 409)
        self.assertEqual(marker.read_text(), "preserve")
        marker.unlink()
        (self.root / "notes").symlink_to(self.root, target_is_directory=True)
        self.assertEqual(request("remove", self.data)[0], 400)
        self.assertEqual(json.loads(self.record.read_text()), self.game)
        self.assertEqual(request("status")[1]["removed"], [])


if __name__ == "__main__":
    unittest.main()
