# 视觉素材清单 / Artwork inventory

本表记录 2.4.0 公开版的来源与核对方法。项目贡献者有权许可的原创部分适用仓库根目录的 [MITNC-1.0](../LICENSE)。第三方代码和模型的许可请参阅[第三方声明](../THIRD_PARTY_NOTICES.md)。清单记录素材来源，无法保证生成图在所有地区均具有排他性的著作权。

## 素材来源

| 素材 | 对应源文件 | 说明 |
| --- | --- | --- |
| 应用标志与 Mac 图标 | [icon.svg](../icon.svg) · [Guandan.icns](../launcher/Guandan.icns) | 公开版重新绘制的扑克牌、绿底和水纹。Mac 图标由同一份矢量源文件生成。 |
| 按钮及导航图标 | [art.js](../art.js) 中的 `shapes` | 在 24 单位方格内绘制的 27 个 SVG 图形。 |
| 动物头像 | [art.js](../art.js) 中的 `faces` 和 `portrait` | 项目内绘制的狐狸、熊猫、橘猫、白兔、棕熊、水獭、小鹿与企鹅。头像框由 CSS 绘制。 |
| 青山碧水与桌布纹理 | [art.js](../art.js) 中的 `landscape` 和 [style.css](../style.css) | 用 SVG 路径、波纹、渐变和噪声滤镜生成。 |
| 江南月夜、枫桥秋色 | [style.css](../style.css) 中的 `.theme-moon` 和 `.theme-maple` | 为本项目生成的两幅 AI 插画，以内嵌 JPEG 使用，离线可用。核对记录见下。 |
| 花色、点数和文字 | [style.css](../style.css) 与 [v2](../v2/) 中的样式 | 使用字符和设备上可用的系统字体。项目界面未打包字库或请求在线字体。 |
| 走势和联机邀请 | [app.js](../app.js) · [v2/lobby.js](../v2/lobby.js) | 由牌谱和当前会话动态绘制。二维码编码组件的许可单独列在第三方声明中。 |
| 中英文 README 截图 | [牌桌](table.png) · [复盘](review.png) | 在独立的 WebKit 测试环境用合成牌局生成，未使用真实玩家的牌谱。 |

## 背景图核对记录

两张原始生成图与对应的 JPEG 尺寸均为 1774 × 887 像素。逐一核对了生成图、转换时保存的 JPEG 与样式表中的图像。生成图和 JPEG 的抽样色彩相关系数分别约为 0.999960 和 0.999952。JPEG 与样式表中 Base64 解码后的数据逐字节一致。仓库分发 JPEG，表内记录 PNG 的指纹以备来源核查。

| 主题 | 原始生成 PNG 的 SHA-256 | 内嵌 JPEG 的 SHA-256 |
| --- | --- | --- |
| 江南月夜 | `65399bb40b3a7816e8296ee50c6a43c8d14828b150186d24f621ff1ad1801da7` | `75adc1d853116897e4ea2f2bcebcc226e159d34f11ebfd39ac585a8b5218283a` |
| 枫桥秋色 | `f98a9192709b3b3bce060e9655b3a75bc79f97fe2a4f3354859306536d7e3bb2` | `9331900be4fec925c3da5616700d87558f72351a9eb189006a0fab6d257b759d` |

公开前检查了两张 JPEG 的标记段。保留的元数据包含 JFIF 分辨率、EXIF 色彩空间与图像尺寸、空 IPTC 块及其摘要。未发现作者姓名、设备、时间、位置、文件路径、注释或尾随数据。

在仓库根目录运行下列命令可复核内嵌文件指纹。

```sh
python3 - <<'PY'
from pathlib import Path
import base64, hashlib, re
css = Path("style.css").read_text(encoding="utf-8")
images = re.findall(r'\.theme-(moon|maple)\{--scene:url\("data:image/jpeg;base64,([^"]+)', css)
assert sorted(key for key, _ in images) == ["maple", "moon"]
for key, payload in images:
    image = base64.b64decode(payload, validate=True)
    print(key, len(image), hashlib.sha256(image).hexdigest())
PY
```

## 更新图标

在安装了 Apple 命令行工具与 Python 3 的 Mac 上，从仓库根目录运行下面的命令。

```sh
python3 -B launcher/build_icon.py
```

[构建脚本](../launcher/build_icon.py) 使用 AppKit 从 SVG 渲染各尺寸，封装时仅保留 PNG 的头部、sRGB、像素和结束块，并用 AppKit 回读图标。更新图标时请同步提交矢量源与生成文件。不同系统的栅格化结果可能略有差异。

如需添加其他图像，请记录创作或获取方式、适用许可和发布文件指纹，检查嵌入的元数据。截图请使用模拟牌局，避开真实牌谱、邀请链接、个人账号和密钥。

## English

The project mark, 27 interface glyphs, eight animal portraits and jade landscape are built from SVG geometry. The interface uses local system fonts. Charts and invitations are generated at runtime. See the [license](../LICENSE) for original work to the extent the contributors hold the applicable rights, and the [third-party notices](../THIRD_PARTY_NOTICES.md) for independent components.

The moon and maple scenes are AI-generated illustrations created for this project. Each embedded JPEG matches the corresponding converted file byte for byte. The SHA-256 table above records both the original PNG and the shipped JPEG. The metadata review found no personal names, device identifiers, dates, GPS coordinates or local paths. This provenance record makes no guarantee of exclusive rights to AI-generated material. Both README screenshots use synthetic deals in an isolated WebKit session.

To regenerate the Mac icon from [icon.svg](../icon.svg), run `python3 -B launcher/build_icon.py` on macOS with Apple command-line tools installed. Include the updated vector and icon together. Use synthetic records in public screenshots and check all new assets for personal metadata.
