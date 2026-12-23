# 贡献与发版 / Contributing and releases

## 中文

平时可以随时向 `main` 合并经过测试的修改。准备好给玩家使用的版本后，再用独立标签创建 [GitHub Release](https://docs.github.com/zh/repositories/releasing-projects-on-github/about-releases)。小修复可从 2.4.0 升到 2.4.1，新增一批功能可升到 2.5.0。旧标签和旧附件留作回退。当前应用需要手动下载更新。

1. 先读 [AGENTS.md](AGENTS.md)。在专用仓库新建分支，使用合成牌局重现问题。附上修改动机、复现方法、测试结果和已知限制。界面有变化时提交无个人资料的截图，更新中英文 README。
2. 原创贡献沿用 [MITNC-1.0](LICENSE)。第三方文件保留原许可，标明来源和修改。引入新素材前更新[素材清单](docs/ASSETS.md)或[第三方声明](THIRD_PARTY_NOTICES.md)。涉及安全风险时见[私密报告说明](SECURITY.md)。
3. 准备新版本时，同步版本号并补充 [CHANGELOG](CHANGELOG.md)。以下以未来的 2.4.1 为例，第一条命令仅预览改动。无参数可检查当前版本。

```sh
python3.11 -B scripts/version.py 2.4.1
python3.11 -B scripts/version.py 2.4.1 --write
git diff
```

### 发布前

从独立仓库根目录运行。用 `git rev-parse --show-toplevel` 确认位置，逐项暂存。核对提交作者与邮箱。以下命令检查版本、暂存区、离线功能与桌面版。原生接口测试使用本机回环和模拟服务。构建会下载固定版本依赖，详见 [BUILD](docs/BUILD.md)。

```sh
git status --short
git diff --cached --stat
python3.11 -B scripts/version.py
python3.11 -B scripts/audit_release.py
GD_TEST_NATIVE_HTTP=1 node --test tests/*.test.js v2/tests/*.test.js
python3.11 -B -m unittest discover -s tests -p 'test_*.py'
bash scripts/build-mac.sh
```

检查提交内容、历史、许可证、截图和生成物。提交后确认工作区干净。请只在可信的本机构建产物上运行验证脚本。把下面的版本值改为实际版本，确认对应的标签尚未被使用。

```sh
version=2.4.0
mac="掼蛋研习社-$version-Mac.zip"
src="guandan-study-club-$version-source.zip"
python3.11 -B scripts/verify-mac.py "v2/dist/$mac"
git archive --format=zip --prefix="guandan-study-club-$version/" -o "v2/dist/$src" HEAD
python3.11 -B scripts/audit_release.py "v2/dist/$mac" "v2/dist/$src"
(cd v2/dist && shasum -a 256 "$mac" "$src" > SHA256SUMS && shasum -a 256 -c SHA256SUMS)
```

- 扫描发现可疑项时先查清来源，必要时撤销密钥并重新打包。源码压缩包从已审查的提交导出。请勿直接压缩工作目录，或把 `.git`、牌谱、运行时、密钥和模型权重提交到 Git。
- 发布时，确认 GitHub 上的目标仓库、公开范围和提交。在 Releases 页面选择相应提交的标签，如 `v2.4.0`，附上 Mac ZIP、上述源码 ZIP 和 `SHA256SUMS`。建议先创建草稿再检查一遍。GitHub 自动生成的源码归档与这里手动生成的 ZIP 可能有不同的校验值。
- 仓库的手动 Actions 流程只生成供维护者检查的构建产物。如果改用该产物，请重新检查成品并据此生成校验文件。说明适用系统、临时签名状态和更新方法，最后再公开发布。用户安装方法见 [README](README.md)。

## English

Commit tested changes regularly. Use a new tag for each player-facing release, leaving prior downloads available. Players update manually. Review the [agent guide](AGENTS.md), use synthetic examples, document tests and limitations, and update both READMEs. Respect [MITNC-1.0](LICENSE) on original contributions and retain third-party licenses and notices. Report sensitive issues [privately](SECURITY.md).

The first command block previews and applies a future patch bump. Update the changelog separately. The second block checks the exact Git index and runs local tests and the [Mac build](docs/BUILD.md). Inspect staged changes, commit identity, prior history, artwork and notices. Commit only the reviewed source. From a clean tree run the third block with the correct version. It executes a trusted local app, exports the committed source, checks both archives and generates checksums. Resolve every finding before publishing.

Confirm the destination, visibility and commit, then prepare a draft GitHub Release from a new version tag. Attach the tested Mac ZIP, custom source ZIP and matching checksums. GitHub's automatic source downloads may differ in bytes. The optional manual Actions workflow prepares a build artifact. If using it, recheck that exact build and regenerate checksums before publishing. Document system requirements, signing status, migration and manual updates.
