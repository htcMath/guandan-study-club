"""The loopback adapter can be exercised without a listener or any records."""
import io
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class PolicyTests(unittest.TestCase):
    def request(self, path, body=None, origin="http://127.0.0.1:9132"):
        payload = b"" if body is None else json.dumps(body).encode()
        method = "GET" if body is None else "POST"
        headers = [f"{method} /api/{path} HTTP/1.1", "Host: 127.0.0.1:9132",
                   f"Origin: {origin}", "Content-Type: application/json",
                   f"Content-Length: {len(payload)}", "Connection: close"]
        source = ("\r\n".join(headers) + "\r\n\r\n").encode() + payload
        reply = bytearray()
        sock = SimpleNamespace(makefile=lambda *args: io.BytesIO(source), sendall=reply.extend)
        with patch.object(server, "removed_ids", return_value=[]), patch.object(server, "cli_path", return_value=None):
            server.Handler(sock, ("127.0.0.1", 10000), SimpleNamespace(server_port=9132))
        head, raw = reply.split(b"\r\n\r\n", 1)
        return int(head.split()[1]), json.loads(raw)

    def test_capability_follows_model_and_does_not_allow_other_origins(self):
        for available in (False, True):
            with patch.object(server, "model_available", return_value=available):
                status, body = self.request("status")
                self.assertEqual(status, 200)
                self.assertIs(body["model"], available)
                self.assertIs(body["policy"], available)
                self.assertEqual(self.request("policy", {}, "http://localhost:9132")[0], 403)
                if not available:
                    self.assertEqual(self.request("policy", {})[0], 404)

    @unittest.skipUnless(server.model_available(), "optional DanKS model unavailable")
    def test_policy_response_is_consistent_with_choose_and_rejects_incomplete_input(self):
        moves = [{"type": "single", "cards": [i], "rank": i + 2, "as": [i + 2]} for i in (1, 2)]
        view = dict(legal=moves, hand=[1, 2], counts=[2]*4, seat=0, owner=None,
                    target=None, level=2, history=[])
        status, body = self.request("policy", view)
        self.assertEqual(status, 200)
        self.assertEqual(set(body), {"reason", "move", "value", "choices"})
        self.assertEqual(body["reason"], "model")
        self.assertIsInstance(body["value"], float)
        self.assertEqual(self.request("choose", view), (200, {"move": body["move"]}))
        self.assertEqual(body["choices"][0]["move"], body["move"])
        self.assertEqual(body["choices"][0]["score"], 0)
        self.assertAlmostEqual(sum(x["probability"] for x in body["choices"]), 1)
        for invalid in ({}, [], {**view, "legal": [None]}, {**view, "legal": []}, {**view, "legal": moves * 1025}):
            self.assertEqual(self.request("policy", invalid)[0], 400)


if __name__ == "__main__":
    unittest.main()
