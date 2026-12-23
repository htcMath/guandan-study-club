# Guandan Study Club · 掼蛋研习社

[简体中文](README.md) · [Mac build](docs/BUILD.md) · [Coding agent guide](AGENTS.md) · [Security and privacy](SECURITY.md) · [Changelog](CHANGELOG.md)

Practice Guandan, a four-player partnership card game, against three local AI players or with friends on the same Wi-Fi network. After a deal, rewind to a decision, change seats and compare the combinations you could have kept with the cards you actually played.

**2.4.0 source-available edition** · Apple silicon · macOS 14 or later · Chinese interface · Offline training without an account, Codex or an API key

![A synthetic deal at level 9 with the advanced card counter](docs/table.png)

## Play on a Mac

1. Open **Releases** in this repository and choose the attachment ending in `-Mac.zip`. GitHub's automatic source archives require a build. If no binary has been published, follow the [build instructions](docs/BUILD.md).
2. Check the release SHA-256, unzip the archive, move `掼蛋研习社.app` to Applications and open it. The app bundles its runtimes and the local model.
3. This distribution is ad hoc signed and has not been notarized by Apple. If macOS blocks it, verify its origin and checksum and follow [Apple's guidance](https://support.apple.com/guide/mac-help/mh40616/mac). Leave system-wide security settings enabled.

Press ⌘1 through ⌘4 for Play, Practice, LAN and Review. ⌘W hides the window, ⌘O restores it and ⌘Q quits the app and ends LAN hosting.

## Four ways to use the app

| Tab | What to try |
| --- | --- |
| 打牌 · Play | Start a ladder match or choose the level and tribute setup. Group cards, cycle through straight flushes, pause a fast AI turn or rewind. |
| 练习 · Practice | Minimize the groups needed to go out, find disjoint straight flushes, estimate hand strength and test card recall. The advanced counter shows what remains outside your hand and what each other player has played. Select a count for suits, moves and combinations. |
| 联机 · LAN | Turn on sharing on a trusted network. Friends scan the QR code on their phones. The Mac can host without taking a seat. AI fills empty seats. Keep invitations private and turn sharing off when finished. |
| 复盘 · Review | Open a saved deal and use ↑ and ↓ to browse decisions from any seat. Hide the answer with 自测遮罩, then reveal one hand at a time. Select a group in layout C to jump to the decision. |

![Opening layouts A and B alongside the actual groups in C, using synthetic cards](docs/review.png)

Layouts A and B explore different goals. C reconstructs actual plays, with unplayed cards grouped in grey. If the minimum remaining group count goes from five to six, the cost including the play itself is +2. Gaining the lead may justify that cost. DanKS rankings and position values do not measure win probability.

Open 复盘 → 能力档案 for grouping, recall, inference, tempo, partnership and endgame. The default window covers 20 eligible deals and, independently, the latest 20 exercise answers per skill. Choose 10, 50 or all instead. Exercise results show accuracy. Match statistics describe what happened given a specific opportunity. Missing samples remain unscored.

## Optional AI commentary

[DanKS-Train](model/README.md) handles local play and move ranking. Offline review, drills and the replay library work without a remote service.

| Provider | Setup | Credentials |
| --- | --- | --- |
| DeepSeek | Under 设置 → AI 文字讲评 → DeepSeek / 自选 API, select Flash or Pro, enter your own API key and click 本次使用 API. You may edit the model ID. | Page memory only. The Mac sends requests through its local service to the [official DeepSeek API](https://api-docs.deepseek.com/quick_start/pricing/). |
| Other Chat Completions services | Select 其他兼容服务. Enter an endpoint ending in `/v1` or `/v1/chat/completions`, a model and a key. Remote endpoints require HTTPS and browser CORS support. | Page memory only. The browser calls the selected host directly. Verify the domain. |
| OpenAI API | Use API 设置 in the Mac app and its native key entry dialog. | Stored in the Mac Keychain, removable from the app menu. |
| Codex | Optional when a locally installed, signed-in CLI is detected. | Uses the local account. No project credentials required. |

Sending a question, requesting deep review or confirming a diagnosis can use paid quota. Check the provider and preview the prompt first. Examples may include the selected seat's cards, public moves, your questions or excerpts from earlier analysis. DeepSeek shares the custom-provider report slot with other compatible endpoints. See [Security and privacy](SECURITY.md).

## Saved data and updates

The Mac app stores deals in `~/Library/Application Support/GuandanStudyClub/records/`. Public releases reuse this directory. To migrate from a separate edition, import a share code or JSON file. Both contain all four hands. Check with other players before sharing. Complete the current game, wait for any commentary to save and quit before replacing the app with a newer release.

## Run from source

With Node.js 24 and Python 3.11 available, run the following command in the repository root.

```sh
node v2/server.js
```

Open the printed loopback address, normally `http://127.0.0.1:18768/`. Stop with Ctrl+C. The built-in strategy works without model weights. Native menus and Keychain integration require the Mac app. See [BUILD](docs/BUILD.md) for prerequisites, dependency verification and the offline model.

```sh
bash scripts/build-mac.sh
```

A starting request for a coding assistant such as Codex

> Read AGENTS.md, README.en.md and docs/BUILD.md. Check the local prerequisites and help me run Guandan Study Club in offline mode. Validate with a temporary profile and synthetic deals. Do not read accounts, credentials or real games, and do not publish anything.

## License

Original contributions are distributed under [MITNC-1.0](LICENSE), the [MIT + NO CLAUDE license](https://github.com/the-shop/mitnc). Its exclusion clause makes this a **source-available** project outside the [OSI Open Source Definition](https://opensource.org/osd). Eligible commercial use is permitted. DanKS code and weights retain Apache-2.0. Preserve applicable terms in the [third-party notices](THIRD_PARTY_NOTICES.md) and review the [artwork inventory](docs/ASSETS.md).

[Contributing and releases](CONTRIBUTING.md) · [Detailed controls in Chinese](v2/给朋友的说明.txt)
