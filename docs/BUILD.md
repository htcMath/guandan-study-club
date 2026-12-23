# 从源码构建 Mac 应用 / Build the Mac app

## 中文

在 Apple 芯片 Mac 上使用原生 arm64 终端。准备 macOS 14 或更新版本、Xcode 命令行工具，以及 [CPython 3.11](https://www.python.org/downloads/macos/)。如果使用其他 Python 版本作为默认解释器，可通过 `PYTHON` 指定 3.11 可执行文件。

在仓库根目录运行以下命令。首条命令会访问 PyPI、GitHub Releases 和 nodejs.org。第二条命令用临时用户目录和合成牌局验证成品，启动本地回环服务进行离线推理。

```sh
./scripts/build-mac.sh
python3.11 -B scripts/verify-mac.py v2/dist/*-Mac.zip
```

构建器会新建临时虚拟环境，核对依赖和模型文件的 SHA-256，运行模型测试，打包 Python 推理引擎和 Node，编译原生启动器，执行临时签名，再解压核验。产物只有 `v2/dist/掼蛋研习社-2.4.0-Mac.zip`。构建不会更换本机已安装的版本。目录里若有多个版本，验证时请填写具体 ZIP 路径。只对自己构建或信任的压缩包运行验证脚本，因为验证会执行包内代码。

应用自带运行时和 DanKS。用户解压后无需另装 Python、Node 或提供密钥就能开始打牌。本脚本使用 ad hoc 签名，未经过 Apple Developer ID 签名或公证。公开发布前请核实来源，并参考 [Apple 关于打开应用的说明](https://support.apple.com/zh-cn/102445)。

### 依赖与本地缓存

- `scripts/fetch_runtime.py` 校验 [DanKS-Train v0.1.1](https://github.com/Lloomverse/DanKS-Train/releases/tag/v0.1.1) 和 [Node 24.14.0 的 macOS arm64 压缩包](https://nodejs.org/dist/v24.14.0/SHASUMS256.txt)。已有 `model/top10_selector_v3_online.pt` 时先验证文件。校验失败会停止，请手动确认来源后再替换。
- `requirements-mac.txt` 仅锁定 macOS arm64、CPython 3.11 所需的 wheel。使用其他架构或 Python 小版本会导致找不到可用文件。离线构建时，可把已核验的模型放到上述路径，在同类机器上预先下载构建依赖，再指定两个环境变量。

```sh
python3.11 -m pip download --only-binary=:all: --require-hashes -r requirements-mac.txt -d "$HOME/Downloads/guandan-wheels"
GD_WHEELHOUSE="$HOME/Downloads/guandan-wheels" \
GD_NODE_TAR="$HOME/Downloads/node-v24.14.0-darwin-arm64.tar.gz" \
./scripts/build-mac.sh
```

- 源码调试可另外安装 Node 24。在本项目的 Python 3.11 虚拟环境中执行 `python3 -m pip install --only-binary=:all: --require-hashes -r requirements-mac.txt`，再执行 `python3 -B scripts/fetch_runtime.py` 和 `node v2/server.js`。打开终端打印的回环地址。浏览器调试不包含原生菜单和钥匙串。调试时可用临时 HOME 和 GD_PORT=0 隔离本机资料和端口。
- GitHub Actions 的 `Build and verify macOS app` 只允许手动运行，产物用于检查。确认授权、发布包内容、签名和校验值后再手动创建 Release。构建脚本会核验固定输入，系统工具链、Python 补丁版本、签名和 ZIP 时间戳仍会影响输出摘要。

## English

Use an Apple silicon Mac with macOS 14 or newer, Xcode Command Line Tools and native arm64 CPython 3.11. Set `PYTHON` to the interpreter path if necessary. Run the two commands at the top of this document from the repository root. A local Node install is optional for building. The build fetches hash-checked wheels from PyPI, the DanKS checkpoint from GitHub Releases and the official arm64 Node archive. It builds a new engine in a disposable virtual environment, compiles the AppKit launcher, signs the bundle ad hoc, and verifies the extracted ZIP. The output is under `v2/dist/`. It does not install the application.

Run `scripts/verify-mac.py` only on trusted local builds. It executes the packaged engine in a temporary profile and checks a synthetic hand through the loopback interface. Select one ZIP explicitly if several versions exist. Players can use the resulting app offline without Python, Node or API credentials. Distribution builds use ad hoc signing. Developer ID signing and notarization remain separate release steps. See [Apple's app security guidance](https://support.apple.com/102445).

For an offline rebuild, prefetch the wheels using the command above, place the verified model in `model/top10_selector_v3_online.pt` and supply `GD_WHEELHOUSE` and `GD_NODE_TAR`. For development, install Node 24 and the locked wheels in a Python 3.11 virtual environment, fetch the model with `python3 -B scripts/fetch_runtime.py`, then run `node v2/server.js`. Open the printed local address. Use a disposable home directory and `GD_PORT=0` for isolated tests.

The manual workflow builds a review artifact with read-only repository permissions. A maintainer reviews licenses, contents, signatures and checksums before publishing a release. Matching dependencies do not guarantee identical ZIP hashes across host toolchains, interpreter builds and timestamps.
