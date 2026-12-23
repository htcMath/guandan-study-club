"""Loopback table. Only a separately confirmed Codex request needs internet."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import traceback
from urllib.parse import urlsplit
from urllib.request import urlopen
import webbrowser

ROOT = Path(__file__).resolve().parent
ARCHIVE = Path.home() / "Library" / "Application Support" / "GuandanStudyClub" / "records"
PUBLIC = {"index.html", "style.css", "art.js", "cards.js", "table.js", "drill.js", "player.js", "app.js", "icon.svg"}
PUBLIC.update({"coach.js", "compare.js", "share.js", "report.js", "provider.js"})
MIME = {".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml"}
IDENT = re.compile(r"[a-z0-9-]{6,48}")
MODEL_LOCK = threading.Lock()
SAVE_LOCK = threading.Lock()
CODEX_LOCK = threading.Lock()
CODEX_TIMEOUT = 285
CODEX_ANSWER_LIMIT = 60_000
SESSION = secrets.token_urlsafe(32)


def cli_path():
    binary = shutil.which("codex")
    if binary:
        return binary
    for path in ("/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
                 "/Applications/Codex.app/Contents/Resources/codex"):
        if os.access(path, os.X_OK):
            return path
    return None


def _codex_error(stderr):
    # CLI diagnostics can contain account details, paths or the prompt.
    # Return only fixed messages. Specific service errors take priority over
    # generic connection/retry messages from the same invocation.
    detail = re.sub(r"[\s_-]+", " ", (stderr or "").casefold())
    if re.search(r"\b429\b|too many requests|rate limit|usage limit|quota|out of credits|额度|限流", detail):
        return "Codex 额度不足或请求过于频繁，请查看账户用量或稍后重试。"
    if re.search(r"\b401\b|unauthorized|authentication|not logged in|\blogin\b|log in|sign in|"
                 r"invalid api key|refresh token|token (has )?expired|登录", detail):
        return "Codex 登录验证失败，请在本机重新登录 Codex 后重试。"
    if re.search(r"unexpected argument|unknown (argument|option|flag|feature)|unrecognized (argument|option)|"
                 r"invalid (argument|value|option)|unsupported (argument|option|flag)|参数无效|未知参数", detail):
        return "本机 Codex CLI 可能不支持当前参数，请更新 Codex 后重试。"
    if re.search(r"network|timed out|timeout|connection|connect to|disconnected|sending request|"
                 r"\bdns\b|\btls\b|网络|连接失败|超时", detail):
        return "Codex 网络连接失败，请检查网络或代理设置后重试。"
    return "Codex 未能完成讲评，请稍后重试，或复制问题到聊天窗口。"


def consult(prompt):
    """Run only the explicit, previewed question, with no workspace context."""
    executable = cli_path()
    if not executable:
        return {"error": "本机未找到 Codex CLI，可复制问题到聊天窗口。"}
    if not isinstance(prompt, str) or not 10 <= len(prompt) <= 24000:
        return {"error": "问题长度超出范围，请复制后手动提问。"}
    if not CODEX_LOCK.acquire(blocking=False):
        return {"error": "上一条问题还在处理中，请稍后再试。"}
    try:
        args = [executable, "-a", "never", "exec", "--sandbox", "read-only",
                "--ephemeral", "--skip-git-repo-check", "--ignore-user-config",
                "--no-subagents", "--disable", "shell_tool", "-c", 'web_search="disabled"', "-"]
        # No shell or interpolated arguments, no access to any record through the working directory.
        env = {k: os.environ[k] for k in ("HOME", "PATH", "USER", "LANG", "TMPDIR", "CODEX_HOME",
                                         "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "SYSTEMROOT")
               if k in os.environ}
        with tempfile.TemporaryDirectory(prefix="gd-question-") as tmp:
            result = subprocess.run(args, cwd=tmp, env=env, input=prompt,
                                    capture_output=True, timeout=CODEX_TIMEOUT, encoding="utf-8", errors="replace")
        if result.returncode:
            return {"error": _codex_error(result.stderr)}
        answer = result.stdout.strip()
        if not answer:
            return {"error": "Codex 未返回讲评内容，请稍后重试。"}
        if len(answer) > CODEX_ANSWER_LIMIT:
            return {"error": f"Codex 回答超过 {CODEX_ANSWER_LIMIT} 个字符，请缩短讲评或改为逐手复盘。"}
        return {"answer": answer}
    except subprocess.TimeoutExpired:
        return {"error": f"等待 Codex 回答超过 {CODEX_TIMEOUT} 秒，已超时。请稍后重试或改为逐手复盘。"}
    except OSError:
        return {"error": "本机 Codex CLI 无法启动，请检查安装后重试。"}
    finally:
        CODEX_LOCK.release()


def model_available():
    return ((getattr(sys, "frozen", False) or (ROOT / "model" / "adapter.py").is_file()) and
            (ROOT / "model" / "top10_selector_v3_online.pt").is_file() and
            all(importlib.util.find_spec(m) for m in ("torch", "numpy")))


def saved_reviews():
    """Optional local notes. Keep them separate from game files and exports."""
    out = {}
    for file in (ARCHIVE / "reviews").glob("*.json"):
        if IDENT.fullmatch(file.stem) and (ARCHIVE / file.name).is_file():
            try:
                if file.stat().st_size > 100000:
                    continue
                note = json.loads(file.read_text(encoding="utf-8"))
                if isinstance(note, dict) and isinstance(note.get("steps"), list):
                    json.dumps(note, allow_nan=False)
                    out[file.stem] = note
            except (OSError, ValueError, RecursionError):
                continue
    return out


def action_count(key):
    path = ARCHIVE / (key + ".json")
    if not path.is_file() or path.is_symlink():
        raise FileNotFoundError("Missing record")
    record = json.loads(path.read_text(encoding="utf-8"))
    if (not isinstance(record, dict) or record.get("id", key) != key
            or not isinstance(record.get("actions"), list)):
        raise ValueError("Invalid record")
    return len(record["actions"])


def valid_text(text):
    return (isinstance(text, str) and len(text) <= 2000
            and not re.search(r"[\ud800-\udfff]", text))


def note_entries(path, count):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Invalid note file")
    entries = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(entries, dict):
        raise ValueError("Invalid notes")
    return {k: text for k, text in entries.items()
            if re.fullmatch(r"[1-9][0-9]*", k) and len(k) <= len(str(count))
            and int(k) <= count and text and valid_text(text)}


def saved_notes():
    """Personal annotations use one-based action numbers, including passes."""
    folder = ARCHIVE / "notes"
    out = {}
    if not folder.is_dir() or folder.is_symlink():
        return out
    for path in folder.glob("*.json"):
        if not IDENT.fullmatch(path.stem):
            continue
        try:
            entries = note_entries(path, action_count(path.stem))
            if entries:
                out[path.stem] = entries
        except (OSError, ValueError, RecursionError):
            continue
    return out


def save_note(data):
    if not isinstance(data, dict):
        raise ValueError("Expected a note")
    key, step, text = data.get("id"), data.get("step"), data.get("text")
    if (not isinstance(key, str) or not IDENT.fullmatch(key)
            or type(step) is not int or step < 1 or not valid_text(text)):
        raise ValueError("Invalid note")
    # Serialize the full read-modify-write cycle across simultaneous edits.
    with SAVE_LOCK:
        count = action_count(key)
        if step > count:
            raise ValueError("Unknown step")
        folder = ARCHIVE / "notes"
        path = folder / (key + ".json")
        if folder.is_symlink() or path.is_symlink():
            raise ValueError("Invalid note path")
        entries = note_entries(path, count) if path.exists() else {}
        if text:
            entries[str(step)] = text
        elif entries.pop(str(step), None) is None:
            return
        folder.mkdir(exist_ok=True)
        temp = tempfile.NamedTemporaryFile(mode="w", dir=folder, encoding="utf-8", delete=False)
        try:
            with temp:
                json.dump(entries, temp, ensure_ascii=False, indent=2)
            os.replace(temp.name, path)
        finally:
            Path(temp.name).unlink(missing_ok=True)


class RecordConflict(Exception):
    """The requested revision is no longer the active record."""


def removed_ids():
    trash = ARCHIVE / ".trash"
    if trash.is_symlink() or not trash.is_dir():
        return []
    keys = []
    for folder in trash.iterdir():
        if not IDENT.fullmatch(folder.name) or folder.is_symlink() or not folder.is_dir():
            continue
        marker = folder / (folder.name + ".json")
        if not marker.is_symlink() and marker.is_file():
            keys.append(folder.name)
    return sorted(keys)


def remove_record(data):
    if not isinstance(data, dict) or set(data) != {"id", "revision"}:
        raise ValueError("Expected an ID and revision")
    key, revision = data["id"], data["revision"]
    if (not isinstance(key, str) or not IDENT.fullmatch(key)
            or type(revision) is not int or not 0 <= revision <= 2**53 - 1):
        raise ValueError("Invalid ID or revision")
    # A save that arrived first changes the revision. A save that arrives
    # later sees the archived main file and cannot recreate the record.
    with SAVE_LOCK:
        path = ARCHIVE / (key + ".json")
        if ARCHIVE.is_symlink() or path.is_symlink():
            raise ValueError("Invalid record path")
        if not path.exists():
            return
        if not path.is_file():
            raise ValueError("Invalid record path")
        record = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(record, dict) or record.get("id") != key:
            raise ValueError("Invalid record")
        current = record.get("revision", 0)
        if type(current) is not int or current != revision:
            raise RecordConflict

        trash = ARCHIVE / ".trash"
        folder = trash / key
        if trash.is_symlink() or folder.is_symlink():
            raise ValueError("Invalid trash path")
        # Preserve the original relative paths, including all sidecars.
        # Move the main file last: its presence is the deletion marker.
        moves = []
        for name in ("notes", "reviews", "deep"):
            src = ARCHIVE / name / path.name
            if src.parent.is_symlink() or src.is_symlink():
                raise ValueError("Invalid sidecar path")
            if src.exists():
                if not src.is_file():
                    raise ValueError("Invalid sidecar path")
                moves.append((src, folder / name / path.name))
        moves.append((path, folder / path.name))
        for _, dst in moves:
            if dst.parent.is_symlink() or dst.is_symlink() or dst.exists():
                raise RecordConflict
            dst.parent.mkdir(parents=True, exist_ok=True)
        moved = []
        try:
            for src, dst in moves:
                os.replace(src, dst)
                moved.append((src, dst))
        except OSError:
            for src, dst in reversed(moved):
                os.replace(dst, src)
            raise


def persist(data):
    key = data.get("id", "")
    if not IDENT.fullmatch(key) or data.get("version") != 1 or not isinstance(data.get("actions"), list):
        raise ValueError("Invalid record")
    with SAVE_LOCK:
        ARCHIVE.mkdir(exist_ok=True)
        path = ARCHIVE / (key + ".json")
        if (ARCHIVE / ".trash" / key / path.name).is_file():
            return False
        if path.exists():
            old = json.loads(path.read_text(encoding="utf-8"))
            if old.get("revision", 0) >= data.get("revision", 0):
                return True
        with tempfile.NamedTemporaryFile(mode="w", dir=ARCHIVE, encoding="utf-8", delete=False) as out:
            json.dump(data, out, ensure_ascii=False, indent=2)
        os.replace(out.name, path)
        return True


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_data(self, data, status=200, mime="application/json"):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; img-src 'self' data:")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def local(self, write=False):
        host = self.headers.get("Host")
        if host not in [f"{s}:{self.server.server_port}" for s in ("localhost", "127.0.0.1")]:
            return False
        origin = self.headers.get("Origin")
        if origin and origin != "http://" + host:
            return False
        return not write or self.headers.get_content_type() == "application/json"

    def do_GET(self):
        if not self.local():
            return self.send_data({}, 403)
        path = urlsplit(self.path).path[1:] or "index.html"
        if path == "api/status":
            available = model_available()
            return self.send_data({"app": "guandan-local-v1", "model": available, "policy": available,
                                   "codex": bool(cli_path()), "session": SESSION, "removed": removed_ids()})
        if path == "api/reviews":
            return self.send_data(saved_reviews())
        if path == "api/notes":
            return self.send_data(saved_notes())
        if path == "api/records":
            out = []
            for file in ARCHIVE.glob("*.json"):
                if IDENT.fullmatch(file.stem):
                    try:
                        obj = json.loads(file.read_text(encoding="utf-8"))
                        if obj.get("version") == 1:
                            out.append(obj)
                    except (OSError, ValueError, AttributeError):
                        continue
            return self.send_data(out)
        if path in PUBLIC:
            file = ROOT / path
            if file.is_file():
                return self.send_data(file.read_bytes(), mime=MIME[file.suffix])
        self.send_data({}, 404)

    def do_POST(self):
        if not self.local(True):
            return self.send_data({}, 403)
        if self.path in ("/api/note", "/api/remove") and (
                self.headers.get("Origin") != "http://" + self.headers["Host"]
                or self.headers.get("X-Table-Session") != SESSION):
            return self.send_data({}, 403)
        try:
            size = int(self.headers.get("Content-Length", "-1"))
            if size < 1 or size > 2_000_000:
                return self.send_data({}, 413)
            try:
                data = json.loads(self.rfile.read(size))
            except (ValueError, RecursionError):
                return self.send_data({"error": "Invalid JSON"}, 400)
            if self.path == "/api/remove":
                try:
                    remove_record(data)
                except RecordConflict:
                    return self.send_data({"error": "Record changed"}, 409)
                except (ValueError, RecursionError):
                    return self.send_data({"error": "Invalid record or revision"}, 400)
                return self.send_data({"ok": True})
            if self.path == "/api/note":
                try:
                    save_note(data)
                except FileNotFoundError:
                    return self.send_data({"error": "Record not found"}, 404)
                except (ValueError, RecursionError):
                    return self.send_data({"error": "Invalid note or step"}, 400)
                return self.send_data({"ok": True})
            if self.path == "/api/ask":
                if (self.headers.get("Origin") != "http://" + self.headers["Host"]
                        or self.headers.get("X-Table-Session") != SESSION
                        or not isinstance(data, dict) or data.get("confirmed") is not True):
                    return self.send_data({}, 403)
                return self.send_data(consult(data.get("prompt")))
            if self.path == "/api/record":
                if not persist(data):
                    return self.send_data({"ok": False, "removed": True})
                return self.send_data({"ok": True})
            if self.path in ("/api/choose", "/api/policy") and model_available():
                with MODEL_LOCK:
                    from model.adapter import choose, policy
                    try:
                        result = policy(data) if self.path == "/api/policy" else {"move": choose(data)}
                    except (KeyError, IndexError, TypeError, ValueError):
                        return self.send_data({"error": "Invalid decision view"}, 400)
                return self.send_data(result)
            return self.send_data({}, 404)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception:
            traceback.print_exc()
            return self.send_data({"error": "operation failed"}, 500)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--open", action="store_true")
    p.add_argument("--test-dir", type=Path)
    args = p.parse_args()
    global ARCHIVE
    if args.test_dir is not None:
        ARCHIVE = args.test_dir
    address = "127.0.0.1"
    url = f"http://{address}:{args.port}/"
    try:
        server = ThreadingHTTPServer((address, args.port), Handler)
    except OSError:
        if args.open:
            try:
                with urlopen(url + "api/status", timeout=1) as res:
                    if json.load(res).get("app") == "guandan-local-v1":
                        webbrowser.open(url)
                        return
            except Exception:
                pass
        raise
    print(f"掼蛋研习社  {url}\n牌谱保存在 {ARCHIVE}\n按 Control+C 停止服务。", flush=True)
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
