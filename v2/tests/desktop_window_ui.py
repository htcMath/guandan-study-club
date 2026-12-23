"""Test the desktop bridge in isolated WebKit, with no native keys or player data."""
import json
import os
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from perspective_ui import POSITION


ROOT = Path(os.getenv("GD_TEST_RESOURCES", Path(__file__).resolve().parents[2]))
BRIDGE = """
    window.desktopExports = [];
    Object.defineProperty(window, "webkit", {value: {
        messageHandlers: {
            saveReplay: {postMessage: jsonString => window.desktopExports.push(jsonString)}
        }
    }});
"""


def check_lobby(page, url, record):
    # A host whose automatic room archive failed must also be able to save a
    # replay. The /online document has no desktop meta tag, even on loopback.
    room = {
        "code": "123456", "game": 1, "phase": "ended", "me": 0, "version": 2,
        "archiveError": True,
        "people": [dict(name=name, bot=i != 0, online=True, ready=False)
                   for i, name in enumerate(("本人", "下家", "对家", "上家"))],
        "view": {key: record[key] for key in ("level", "number", "result")},
        "packet": {"record": record, "roster": ["本人", "下家", "对家", "上家"], "code": "123456"},
    }

    def state(route):
        method = route.request.post_data_json["type"]
        if method == "ack":
            return route.fulfill(json={"ok": True})
        return route.fulfill(json=dict(host=True, model=False, interfaces=[], invite=None,
                                       room=room, pending=[], archived=1))

    page.route("**/api/v2", state)
    page.goto(url + "online")
    expect(page.locator(".ended-hall")).to_be_visible()
    assert page.evaluate("() => window.GuandanLobby.canLeave()")
    assert page.evaluate("() => window.GuandanLobby.quitWarning()") == ""
    page.locator('[data-act="download"]').click()
    page.wait_for_function("() => window.desktopExports.length > 0")
    exports = page.evaluate("window.desktopExports")
    assert len(exports) == 1 and json.loads(exports[0]) == record


def check(browser, url):
    page = browser.new_page(viewport={"width": 1340, "height": 840}, locale="zh-CN")
    page.set_default_timeout(10000)
    records, imports, notes, errors = [], [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("download", lambda _: errors.append("Unexpected browser download"))
    page.on("popup", lambda _: errors.append("Unexpected external window"))
    page.add_init_script(BRIDGE)

    def local(route):
        req = route.request
        if not req.url.startswith(url):
            errors.append("Unexpected external request")
            return route.abort()
        path = req.url[len(url):].split("?", 1)[0]
        if not path.startswith("api/"):
            return route.continue_()
        if path == "api/status":
            return route.fulfill(json=dict(app="guandan-local-v1", session="test-session",
                                           codex=False, model=False, policy=False, apiReview=False))
        if path == "api/records":
            return route.fulfill(json=records)
        if path in ("api/notes", "api/reviews", "api/deep-reviews") and req.method == "GET":
            return route.fulfill(json={})
        if path == "api/record" and req.method == "POST":
            imports.append(req.post_data_json)
            records.append(req.post_data_json)
            return route.fulfill(json={"ok": True})
        if path == "api/note" and req.method == "POST":
            notes.append(req.post_data_json)
            return route.fulfill(json={"ok": True})
        errors.append("Unexpected endpoint " + path)
        return route.abort()

    def switch(mode):
        assert page.evaluate("mode => window.GuandanDesktop.switchMode(mode)", mode) is True, mode

    def button(action):
        return page.locator(f'button[data-action="{action}"]').first

    page.route("**/*", local)
    try:
        page.goto(url)
        expect(page.locator(".board")).to_be_visible()
        record = page.evaluate(POSITION)
        records.append(record)
        page.reload()
        expect(page.locator(".board")).to_be_visible()
        page.wait_for_function("() => !!window.GuandanDesktop")
        hand = page.locator(".board .hand .card")
        expect(hand).to_have_count(27)
        titles = hand.evaluate_all("cards => cards.map(c => c.title)")
        switch("practice")
        expect(page.locator(".gp-practice")).to_be_visible()
        switch("table")
        expect(hand).to_have_count(27)
        assert hand.evaluate_all("cards => cards.map(c => c.title)") == titles
        switch("library")
        expect(button("review-" + record["id"])).to_be_visible()
        button("receive-code").click()
        expect(page.locator("#in-code")).to_be_visible()
        assert page.evaluate("() => window.GuandanDesktop.switchMode('table')") is False
        expect(page.locator("#in-code")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.locator("#in-code")).not_to_be_visible()
        switch("review/" + record["id"])
        expect(page.locator("#study-opening")).to_be_visible()
        button("section-steps").click()
        picker = page.locator("#step-picker input")
        first = picker.input_value()
        page.keyboard.press("ArrowDown")
        expect(picker).not_to_have_value(first)
        chosen = picker.input_value()
        page.evaluate("async () => {await window.GuandanDesktop.suspend()}")
        switch("resume")
        expect(picker).to_have_value(chosen)

        # Perspective changes must not rotate the original record during export.
        page.locator("#review-seat").select_option("2")
        button("download").click()
        page.wait_for_function("() => window.desktopExports.length > 0")
        exports = page.evaluate("window.desktopExports")
        assert len(exports) == 1 and isinstance(exports[0], str)
        assert json.loads(exports[0]) == record

        # Confirm the menu command reaches the file input. Suppress its picker
        # here; the next check exercises a real click-backed WebKit chooser.
        page.evaluate("""() => {
            document.addEventListener('click', e => {
                if (e.target.id === 'load-json') {
                    window.menuImport = true;
                    e.preventDefault();
                }
            }, {capture:true, once:true});
        }""")
        switch("import")
        assert page.evaluate("window.menuImport") is True
        with page.expect_file_chooser() as picker_event:
            button("import").click()
        picker_event.value.set_files({
            "name": "guandan-example.json", "mimeType": "application/json",
            "buffer": exports[0].encode("utf-8"),
        })
        expect(page.locator("#study-opening")).to_be_visible()
        assert len(imports) == 1 and imports[0]["id"] != record["id"]
        for key in ("initial", "level", "actions", "result"):
            assert imports[0][key] == record[key], key

        # Trigger quit in the very same event turn as a note edit. An ordinary
        # 400 ms debounce alone would return before the pending write is saved.
        button("section-steps").click()
        page.locator(".note-box > summary").click()
        note_step = int(picker.input_value())
        text = "测试笔记，退出前立即保存。"
        warning = page.locator("#my-note").evaluate("""async (el, text) => {
            el.focus();
            el.value = text;
            el.dispatchEvent(new Event('input', {bubbles:true}));
            return await window.GuandanDesktop.prepareQuit();
        }""", text)
        assert warning == "", warning
        assert notes == [dict(id=imports[0]["id"], step=note_step, text=text)]
        check_lobby(page, url, record)
        assert not errors, errors
        print("Desktop modes, resume, solo and room exports, import, and note flush passed")
    finally:
        page.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="guandan-window-") as home:
        env = dict(PATH=os.environ["PATH"], HOME=home, GD_PORT="0", GD_NO_AI="1")
        host = subprocess.Popen(
            [os.getenv("GD_TEST_NODE", "node"), "v2/server.js", "--app"],
            cwd=ROOT, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        try:
            url = host.stdout.readline().strip()
            assert url.startswith("http://127.0.0.1:")
            with sync_playwright() as pw:
                browser = pw.webkit.launch(headless=True)
                try:
                    check(browser, url)
                finally:
                    browser.close()
        finally:
            host.stdin.close()
            host.wait(timeout=8)
