# 隐私与安全 / Privacy and security

## 哪些数据会离开电脑

- **单机和练习**　打牌、记牌器、DanKS 推理、规则分析和本地复盘可离线运行。Mac 牌谱及讲评文件位于 `~/Library/Application Support/GuandanStudyClub/records/`，联机暂存目录为 `~/Library/Application Support/GuandanStudyClubLAN/inbox/`。设置、练习结果和部分报告还会使用本地网页存储。请保护好系统账户和备份。
- **分享与联机**　分享码和导出的牌谱包含四家底牌。整副结束后再与获得同意的牌友分享。邀请链接和二维码可以让他人进入联机服务。局域网使用 HTTP 明文，只在信任的网络中临时开启。不要让路由器转发该端口到公网。关闭共享会使本次邀请失效。
- **在线讲评**　选择发送后，所选服务会收到问题和相应的局面信息。整副分析可以包含当前视角手牌、进还贡与公开行动，能力诊断还可包含统计、牌例和旧讲评摘录。先检查预览和服务商的数据政策，敏感信息请勿输入问题。服务可能收费。取消等待不能保证服务端停止处理。
- **密钥**　OpenAI 原生入口使用 Mac 钥匙串，可从菜单删除。Codex 使用用户已有的本机 CLI 登录。DeepSeek 和其他兼容 API 的密钥只在本次页面中使用，退出或刷新后需重新输入。DeepSeek 在 Mac 上经本机回环服务发往固定官方地址。其他兼容服务由页面直连，需要验证域名和跨域支持。请勿在地址或模型名中粘贴密钥。局域网访客不能通过手机访问主机讲评接口。
- **公开材料**　请使用合成牌局。提交前检查分享码、房间号、邀请链接、截图、日志、录屏、实战笔记、文件路径、Git 作者姓名与邮箱。公开仓库会显示账号及提交信息。发现凭据外泄时立即在对应服务商处撤销或轮换，并检查已发布的附件和 Git 历史。

## 报告问题

若 GitHub 仓库的 Security 页面提供私密漏洞报告，请优先使用。否则通过维护者公开指定的私密渠道联系。只提供版本、系统、最小复现步骤和已脱敏的示例。请勿在公开 Issue 中附上密钥、有效邀请或未修复漏洞的利用细节。

## English

Local play, practice, DanKS inference and rule-based reviews work offline. The folders above hold records, reviews and LAN staging data. Preferences, practice scores and some reports also use local web storage. Protect your OS account and backups. Share codes and exported games can reveal all four hands. Get consent before sharing.

LAN sharing uses plain HTTP. Use a trusted network, keep invitations private, avoid public port forwarding and disable hosting afterwards. The desktop review routes belong to the loopback listener. Sending a question, review or diagnosis to an optional provider can incur charges and disclose the chosen seat's cards, public history, statistics, examples or earlier commentary. Check the preview and provider policy. Cancelling a request may not cancel processing.

The native OpenAI dialog uses macOS Keychain. Codex relies on an existing CLI login. DeepSeek and compatible API keys live in page memory for the session. On desktop, DeepSeek uses the fixed official endpoint through the local host. Other services receive requests directly from the browser. Verify the domain and never place credentials in a URL, prompt or model name.

Use private vulnerability reporting under GitHub Security where enabled or an explicitly designated private maintainer channel. Provide versions, a minimal reproduction and redacted examples. Never post live invitations, keys or sensitive exploit details in a public issue. Revoke exposed credentials immediately, then inspect releases and commit history.

## 发布检查 / Release checks

See [CONTRIBUTING](CONTRIBUTING.md) for commands. `scripts/audit_release.py` checks the Git index or specified ZIP files for common credentials, personal paths, developer identifiers and unexpected files. It also checks embedded frontend images and nested ZIPs. It cannot prove absence of secrets or replace manual review of history, images, binary contents and release attachments.

首次核对 Mac 2.4.0 时，72 个第三方运行时文件含上游构建路径或文档链接。仅当包内位置与完整文件 SHA-256 均匹配 [已核对清单](scripts/reviewed-runtime.sha256) 时，这些路径单独计数。任何其他命中仍需调查。不要在未核对来源时批量更新清单。

The initial 2.4.0 review found upstream build paths or a documentation link in 72 runtime files. Only byte-identical files at the reviewed bundle paths get separate counts for this path check. Credentials, local identity and source checks remain active. Reassess changed files against their upstream distributions before updating the hashes.
