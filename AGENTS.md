# 掼蛋研习社 · Guide for coding agents

这是 Apple 芯片 Mac 的源码公开版。先读 [中文说明](README.md)、[构建流程](docs/BUILD.md)和[数据边界](SECURITY.md)。界面使用简体中文。默认用离线模式、合成牌局和隔离的临时目录验证。不要读取真实牌谱、钥匙串、账号或私人配置。未经明确授权不要替换应用、发送在线讲评、开放局域网或发布到 GitHub。

## Start here

The repository root contains shared single-player code. The desktop application adds the host and multiplayer modules in `v2/`. Keep the folder name when bumping the product version. See [README.en.md](README.en.md), [build instructions](docs/BUILD.md) and [release process](CONTRIBUTING.md).

For isolated source development, run this in a POSIX shell with Node.js 24 and Python 3.11. Open the printed loopback URL in a fresh browser profile. Stop with Ctrl+C. The built-in strategy works without downloading the neural model.

```sh
HOME="$(mktemp -d)" GD_PORT=0 node v2/server.js
```

## Find the right layer

| Area | Entry points | What to preserve |
| --- | --- | --- |
| Rules and simulation | `cards.js`, `table.js`, `player.js`, `drill.js` | Card IDs 0–107 identify physical copies. Keep declared wildcards separate from printed rank. Validate selection against legal moves, including pass, tribute, return and next lead. |
| Desktop interface | `index.html`, `app.js`, `style.css`, `art.js`, `v2/client.js` | The server injects scripts in order. Browser modules share `globalThis.GD`. Keep keyboard navigation, Chinese labels and narrow layouts. |
| Training and review | `coach.js`, `compare.js`, `report.js`, `v2/opening-plans.js`, `v2/decision-lessons.js`, `v2/public-clues.js`, `v2/tutorial.js` | Keep the decision-time view distinct from later evidence. Actual grouping C can use the completed record. Separate replay-only knowledge from advice. |
| Counters and skill profile | `v2/counter.js`, `v2/profile.js`, `v2/abilities.js`, `v2/ability-view.js` | Use only information available up to the cursor. Preserve denominators, missing samples, separate practice and game windows. |
| LAN | `v2/server.js`, `v2/rooms.js`, `v2/game.js`, `v2/board.js`, `v2/lobby.js` | Keep host routes on loopback. Hide opponents' cards in live views. Test disconnect, AI substitution and duplicate actions. |
| Records | `share.js`, `server.py`, `v2/archive.js`, `v2/deep-store.js` | Use original seat and deal IDs on disk. Round-trip old share codes and preserve revisions, deletion safeguards and sidecar separation. |
| Inference | `v2/ai.js` → `friends_core.py` → `server.py` → `model/adapter.py`, `v2/strategy.js` | Each seat sees its own hand and public information. Preserve raw model scores separately from overrides. Scores are not win probabilities. |
| Optional commentary | `provider.js`, `v2/deepseek.js`, `v2/native-review.js`, `v2/openai-review.js`, `v2/APIKey.m`, `server.py` | Mock external services. Preserve explicit sends, provider isolation and fixed host endpoints. Never log secrets or provider payloads. |
| Mac packaging | `v2/launcher.m`, `launcher/Info.plist`, `scripts/build-mac.sh`, `v2/package_mac.py` | Update `package_app.py`, `package_mac.py`, `v2/release-files.txt` and the server asset list as appropriate. Check the extracted app, not just the development server. |

## Verification

Run the tests nearest the change first, then the full suite from the repository root. No npm install is required.

```sh
node --test tests/*.test.js v2/tests/*.test.js
python3.11 -B -m unittest discover -s tests -p 'test_*.py'
GD_TEST_NATIVE_HTTP=1 node --test v2/tests/native-review.test.js
```

- With a verified model and the pinned Python environment, run `python3.11 -B -m unittest model.test_adapter`. Building the app runs this test too.
- Optional UI tests use Python Playwright with its WebKit build in a disposable profile. Inspect the launch configuration before running unfamiliar browser scripts. Never launch system Google Chrome inside the Codex sandbox, including headless checks. Use `python3.11 -B v2/tests/deepseek_ui.py` to test mocked commentary without an API key.
- On a Mac, follow [BUILD](docs/BUILD.md) to validate a trusted release. The optional `v2/tests/mac_window_smoke.py` opens a temporary test application and requires GUI access.
- Stage only intended public files in the dedicated repository. Check `git rev-parse --show-toplevel` and run `python3.11 -B scripts/audit_release.py` on the index. Inspect archives separately. Never stage a parent workspace, player records, credentials, personal paths, build caches, or downloaded weights.
- Document artwork and dependencies in [ASSETS](docs/ASSETS.md) and [third-party notices](THIRD_PARTY_NOTICES.md). Retain upstream terms and modifications. Keep both READMEs in sync. Report what ran and any limits. Do not install, push, publish or use a paid service without the user's authorization.
