"""Exercise the HTTP handler in memory with a disposable records directory."""
from concurrent.futures import ThreadPoolExecutor
import io
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class NotesTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        archive = patch.object(server, "ARCHIVE", self.root)
        archive.start()
        self.addCleanup(archive.stop)
        self.key = "test-table"
        self.record = self.root / (self.key + ".json")
        self.record.write_text(json.dumps({
            "id": self.key, "version": 1, "actions": [{"seat": i % 4, "move": None} for i in range(12)]
        }), encoding="utf-8")
        self.notes = self.root / "notes"

    def request(self, body=None, origin="http://127.0.0.1:9132", session=server.SESSION):
        # No listener is opened, and the running application's session is untouched.
        get = body is None
        line = "GET /api/notes" if get else "POST /api/note"
        payload = b"" if get else body if isinstance(body, bytes) else json.dumps(body).encode()
        headers = [line + " HTTP/1.1", "Host: 127.0.0.1:9132", "Content-Type: application/json",
                   f"Content-Length: {len(payload)}", "Connection: close"]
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

    def note(self, step, text):
        return {"id": self.key, "step": step, "text": text}

    def test_round_trip_non_human_seats_and_delete_without_touching_other_files(self):
        self.assertEqual(self.request(origin=None, session=None), (200, {}))
        self.assertFalse(self.notes.exists())
        reviews = self.root / "reviews"
        reviews.mkdir()
        review = reviews / self.record.name
        review.write_text('{"steps": []}', encoding="utf-8")
        before = self.record.read_bytes(), review.read_bytes()
        for step, text in [(1, "初稿"), (4, "  他为什么过牌？\n♥"), (12, "尾声"), (1, "修订"), (12, "")]:
            self.assertEqual(self.request(self.note(step, text)), (200, {"ok": True}))
        entries = {"1": "修订", "4": "  他为什么过牌？\n♥"}
        self.assertEqual(self.request(), (200, {self.key: entries}))
        self.assertEqual(json.loads((self.notes / self.record.name).read_text()), entries)
        for step in [1, 4, 4]:
            self.assertEqual(self.request(self.note(step, "")), (200, {"ok": True}))
        self.assertEqual(self.request(), (200, {}))
        self.assertEqual((self.record.read_bytes(), review.read_bytes()), before)

    def test_same_origin_session_and_payload_checks(self):
        note = self.note(4, "保留")
        for options in [{"session": None}, {"session": "other"}, {"origin": None},
                        {"origin": "http://localhost:9132"}]:
            self.assertEqual(self.request(note, **options)[0], 403)
        invalid = [[], b"{bad", {}, {**note, "id": "../game"}, {**note, "id": 4},
                   self.note(1, None), self.note(1, 7), self.note(1, "字" * 2001), self.note(1, "\ud800")]
        invalid.extend(self.note(step, "x") for step in [0, -1, 13, "1", 1.5, True, None])
        for data in invalid:
            self.assertEqual(self.request(data)[0], 400)
        self.assertEqual(self.request({**note, "id": "absent-key"})[0], 404)
        self.assertFalse(self.notes.exists())
        limit = "牌" * 1999 + "🃏"
        self.assertEqual(self.request(self.note(1, limit))[0], 200)
        self.assertEqual(self.request()[1], {self.key: {"1": limit}})

    def test_ignore_orphaned_and_malformed_notes(self):
        self.notes.mkdir()
        (self.notes / self.record.name).write_text("not JSON")
        (self.notes / "orphan-1.json").write_text('{"1":"text"}')
        self.assertEqual(self.request(), (200, {}))
        (self.notes / self.record.name).write_text(json.dumps({
            "1": "有效", "01": "bad", "13": "bad", "4": 17, "5": "", "6": "a"*2001, "bad": []
        }))
        self.assertEqual(self.request(), (200, {self.key: {"1":"有效"}}))
        self.record.write_text('{"actions": "bad"}')
        self.assertEqual(self.request(), (200, {}))
        self.assertEqual(self.request(self.note(1, "x"))[0], 400)

    def test_concurrent_updates_and_failed_replace_leave_other_steps_intact(self):
        with ThreadPoolExecutor(max_workers=6) as pool:
            result = list(pool.map(lambda n: self.request(self.note(n, str(n)))[0], range(1, 13)))
        self.assertEqual(result, [200] * 12)
        expected = {self.key: {str(i): str(i) for i in range(1, 13)}}
        self.assertEqual(self.request(), (200, expected))
        with patch.object(server.os, "replace", side_effect=OSError("simulated interruption")):
            with self.assertRaises(OSError):
                server.save_note(self.note(3, "取消"))
        self.assertEqual(self.request(), (200, expected))
        self.assertEqual(list(self.notes.iterdir()), [self.notes / self.record.name])


if __name__ == "__main__":
    unittest.main()
