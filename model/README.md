# 本地掼蛋模型

本目录的 DanKS 源码与构建时下载的权重来自 [Lloomverse/DanKS-Train v0.1.1](https://github.com/Lloomverse/DanKS-Train/tree/e773917db2ece178b25c019fba0023edf78c3d73)，由 DanKS Contributors 以 Apache License 2.0 授权。参见 [LICENSE](LICENSE)、[NOTICE](NOTICE) 和 [V3 说明](DanKS/NOTICE)。Git 仓库不含权重。Mac 构建脚本会[下载并校验](../scripts/fetch_runtime.py)权重，然后将其打包进应用。详见[构建指南](../docs/BUILD.md)。

- [模型发布页](https://github.com/Lloomverse/DanKS-Train/releases/tag/v0.1.1)提供了 `top10_selector_v3_online.pt`，大小 18,151,074 字节。SHA-256 为 `91356edfd46ccfd54d03d5ce8bf181d3b31326d5650897a5a3d0c29e1bcedb08`。
- `DanKS/` 保留上游 `versions/v3/DanKS/` 中推理所用的 Python 模块。为便于本地导入，`training/` 下的 `featurizer.py`、`model.py`、`schema.py`、`type_suppression.py` 已改用相对导入。各文件首行有修改说明。
- `adapter.py` 由本项目编写。只读取当前座位的手牌、级牌、各家剩余张数、公开出牌与过牌记录、当前要压的牌及其出牌人，以及牌桌提供的合法出牌列表。其他三家手牌和发牌顺序均不参与计算。策略目前没有单独编码进还贡信息或整局比分。
- 从 10 种牌型的合法选择中，DanKS 的检索器先分析打出后的剩余牌型，最多选出 10 个候选，再用 4,525,461 参数的模型排序。跟牌时也会考虑过牌。只有一个选择时直接执行，可以一次出完时优先出完。为控制 CPU 计算量，余牌分组搜索对 9 张及以下手牌穷举，对更多手牌使用宽度 12 的束搜索。
- 本地测试环境为 Apple Silicon、Python 3.11、PyTorch 2.10 和 NumPy 1.26。首次需要模型时校验权重，并以 `weights_only=True` 在 CPU 上加载。计算不需要 API 密钥或网络。

## 模型复盘

本机 `/api/policy` 和实战 `/api/choose` 使用相同的公开观察、合法候选和检索顺序。模型复盘直接使用发布权重的两个输出，计算时无需重新分配暗牌。

- 选择偏好来自入围候选原始分的 softmax。偏好分差取当前候选原始分减最高分，首选记 0。单选时不展示概率和分差。若陪练执行「优先走完」覆盖了网络首选，复盘同时说明两者。
- 局面分取出牌前 `value_forward` 的一个标量。同一局面的多个候选共享这个分数。它估计团队收益，不能直接解读成胜率或某个动作能获得的升级数。训练细节见[技术报告](https://github.com/Lloomverse/DanKS-Train/blob/v0.1.1/docs/technical-report.zh-CN.md)和[训练代码](https://github.com/Lloomverse/DanKS-Train/blob/v0.1.1/versions/v3/DanKS/training/train_online.py)。

## 换边测试

在仓库根目录执行以下命令，需要 Node.js、已下载的权重和配置好的 Python 推理环境。

```sh
python3 -B tests/benchmark.py --pairs 60 --seed 20261222
```

每副牌都打 2，固定四家手牌和首出座位。第一盘由 DanKS 控制 0、2 座位，第二盘交换双方策略。对照组使用本地 `standard` 策略。头游一方记胜，净升级差按搭档名次记正负 1、2 或 3。测试直接调用牌桌规则，不写入牌谱。这项测试只衡量两种策略在这种单副玩法下的相对表现。

初次实测中，DanKS 组合赢了 87 副，标准策略组合赢了 33 副，DanKS 净升级差为 +152。60 组中 DanKS 两次都赢 30 组，各胜一副 27 组，两次都输 3 组。两个策略或牌桌规则的更新都可能改变结果。

如需快速检查权重加载、输入维度、实体牌与逢人配映射以及出完和过牌逻辑，可在仓库根目录执行 `python3 -B -m unittest model.test_adapter`。
