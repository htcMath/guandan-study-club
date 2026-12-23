# 第三方组件与权利声明 / Third-party notices

本项目原创部分以 [MITNC-1.0](LICENSE) 提供。下列独立组件保留各自许可，MITNC 的附加限制仅适用于本项目有权许可的部分。完整的第三方许可及声明应随再分发版本保留。

The [MITNC-1.0 license](LICENSE) covers the original contributions in this project to the extent the contributors hold those rights. The components below keep their own licenses. Preserve applicable license texts, attribution and modification notices in redistributed copies.

| 组件 / Component | 范围与许可 / Scope and license |
| --- | --- |
| [DanKS-Train v0.1.1](https://github.com/Lloomverse/DanKS-Train/tree/e773917db2ece178b25c019fba0023edf78c3d73) | Copyright 2026 DanKS Contributors. Code under `model/DanKS/` and the separately downloaded `top10_selector_v3_online.pt` are licensed under [Apache-2.0](model/LICENSE). Preserve [NOTICE](model/NOTICE) and [V3 NOTICE](model/DanKS/NOTICE). Four training modules carry local relative-import changes. The Kingsoft logo is excluded and is not distributed. See [model details](model/README.md). |
| QRCode for JavaScript | Copyright (c) 2009 Kazuhiko Arase. See [MIT terms](v2/qr/MIT.txt). The bundled Node-compatible implementation includes earlier refactoring. Its [distribution license and attribution](v2/qr/LICENSE) also include Apache-2.0. QR Code is a registered trademark of DENSO WAVE INCORPORATED. |
| [Node.js v24.14.0](https://github.com/nodejs/node/blob/v24.14.0/LICENSE) | The Mac distribution ships the Node runtime. See [Node license and bundled third-party terms](v2/Node-v24.14.0-LICENSE.txt). |
| Python, PyTorch, NumPy, PyInstaller and dependencies | These are build or runtime dependencies. Redistribution of the Mac runtime must include its corresponding license files, copyright and attribution notices. See the distribution's `Contents/Resources/Licenses` and bundled runtime metadata. |
| [MITNC template](https://github.com/the-shop/mitnc) | MIT + NO CLAUDE License, version 1.0. Project attribution was filled in for this distribution. |

本地模型及权重使用 Apache-2.0。原始发布包里的厂商标志未纳入项目。二维码组件同时保留发行包许可和原始 MIT 声明。Mac 安装包另含运行时依赖的许可证，重新构建后请再次核对其名称、版本与授权范围。

[图像来源 / Artwork provenance](docs/ASSETS.md) covers in-app graphics and AI-generated backgrounds. System fonts are requested through CSS or macOS APIs. No font files are supplied by the application UI. References to third-party products and online services do not imply any affiliation or endorsement.
