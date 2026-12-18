# BTC Quant Desk

[打开在线工作台](https://cyashbsxj.github.io/Btc-Tranding/) · [版本记录](CHANGELOG.md) · [English](#english)

面向 OKX BTC-USDT-SWAP 的量化研究与模拟工作台。**公开发行版只做研究与模拟，不提交实盘订单，也不需要交易所密钥。**

## 2026.12.18 更新

| 入口 | 今天改了什么 |
| --- | --- |
| 首页与市场研究 | 首页保留原始 K 线、均线和成交量，补充全屏、周期入口、行情来源和更新时间、断线缓存。可关注、置顶和筛选正式策略版本，关注不会启动交易。市场新闻有首页入口；「系统设置」可核对历史 K 线覆盖与缺口。 |
| 统一界面与策略构建器 | 统一红绿蜡烛、涨跌和盈亏配色：上涨／盈利为绿，下跌／亏损为红，平仓按实际盈亏着色。图上滚轮缩放，左右栏独立滚动，页面仍可整体滚动。构建器可选近期、自选或随机片段；指标参数联动主图／副图，策略预览在图上显示真实模拟开平仓。改规则后的旧结果不冒充新结果。表单与 AND／OR／NOT 节点共用草稿，支持撤销与重做。 |
| K 线标注：上方研究图 | 独立标注项目支持行情点、时间区间、价格区间、矩形、开平仓配对及自定义类型。原标记可拖到松鼠标的位置，保留所选时间和价格；可右键修改、删除、撤销与重做。旧标注迁移时保留原草稿备份；标注不改行情、账户或正式策略。 |
| K 线标注：下方模拟回放 | 「参考点」可移动原开平仓，也可添加、删除或撤销。删除模拟开仓按「这根不应开仓」算，连带平仓不重复计数；删除模拟平仓只在保留原开仓、同一片段确实延后平仓时算改善，不放宽硬止损。只删除也能推算；找不到兼顾规则和风控的参数就不改草稿。 |
| 草稿应用与复核 | 候选先显示旧值、新值和同片段试跑对照；确认才写当前草稿并重跑相同起止区间。可切换「模拟成交／参考点」，对照显示逐笔是否变化及净盈亏、收益率和回撤。对照可折叠，可跳到「入场与止盈止损」编辑，新建空白不会继承上一份对照。 |
| 策略快照与双引擎对照 | 可冻结草稿或正式版本，固定行情、设置和版本，检查逐笔条件、成本、权益与回撤。浏览器保存实验结果；本机可用 8767 校验服务针对支持的策略比较 JS 和 Python，不支持的配置不会被换成别的策略。 |
| 样本外验证与独立账本 | 按时间切分训练、验证、测试、最终留出，支持滚动／扩张窗口与隔离根数。浏览器独立账本保存数据与代码指纹、规则版本、报告及失败原因。测试和最终留出各登记一次；失败或刷新不解锁。移动、清除浏览器存储可能导致本地证据丢失，不等于可以重用留出数据调参。 |
| 模型对照与稳健性 | 对比参数邻域、成本翻倍、合成资金费、延后一根开仓和 50% 仓位成交压力；预设种子抽取上涨／下跌／震荡／高波动开发片段，缺类就标出。最近区间与留出重叠时选连续安全开发区间，标明实际日期与预热；不拼接受保护数据，也不悄悄修改手填区间。 |
| HMM 与统一风控 | 量化模型新增四状态 HMM，展示状态概率及诊断，评估用前向概率，不把它当涨跌预测。构建器可选择同 K 线周期的 HMM 作为开仓过滤；统一风控覆盖杠杆、保证金、敞口、计划止损、成本、日亏、回撤和连亏等。入场门槛不会挡住已有持仓的退出。 |
| 模拟交易与影子运行 | 可直接选择支持的内置策略、旧自选策略或构建器版本。用已收盘信号与之后观察到的报价记独立影子日志，过时不补单；浏览器标签需保持打开。旧 Python 模拟账户可另行启用新风控或同周期 HMM，默认关闭，确认后从下一根 K 线判断新开仓；不改已有持仓或历史。 |
| 策略研究中心 | 可选本地样例、保存版本或冻结快照，按「选基准 → 生成候选 → 本地对照」验证，预算和权限可调。OpenAI 解读为可选本机桥接，只在预览并确认后发送匿名汇总，不发送账户、规则代码、原始 K 线或留出数据，也不生成或自动应用交易规则。 |

`K 线标注` 上方的研究标注按项目持久保存；下方当次未应用的拖动和删除是临时参考，**刷新前请先留存**。片段内拟合不是样本外有效性，更不是盈利承诺。

## 选择运行方式

GitHub Pages 优先读取 OKX 公开行情。直连不可用时，首页可展示带收盘时间的备用行情，并标为非实时；过期备用行情不会用于「近期」策略回放。

| 功能 | GitHub Pages | 本机工作台 |
| --- | --- | --- |
| 界面、公开行情、K 线标注、策略构建、浏览器回测／研究 | 支持；取决于浏览器网络、公开行情覆盖和本地存储 | 支持；可通过本机行情服务获取数据 |
| 影子运行 | 页面入口可见；实时报价需要本机 8766 行情服务，请使用本机版 | 支持手动启动，关闭或休眠的标签页不持续运行 |
| 旧 Python 模拟账户、JS／Python 冻结对照、可选 OpenAI 解读 | 不运行 Python 服务 | 分别使用 8766、8767、8768 |

浏览器数据按来源隔离：同一台电脑上的 `github.io` 与 `127.0.0.1` 不是同一个工作区，不共享草稿、实验或账户。公开仓库不含实际账户文件、日志、缓存、个人标注或 API 密钥。长历史区间可能缺行情或资金费，缺失不当作零。

### 本机启动

下载或克隆仓库，在根目录运行：

```sh
python -m pip install "requests>=2.32"
python btc_quant_server.py --open-browser
```

在 Windows 上也可双击 `start-paper.cmd`，它会尝试启动 8767 校验服务并打开 [本机工作台](http://127.0.0.1:8766/)。用前台命令手动启动时，可在另一个终端运行 `python -B btc_frozen_parity.py` 启动对照服务。所有服务保持本机回环监听。只看静态页面可运行 `python -m http.server 8080 --bind 127.0.0.1`，然后打开 [静态预览](http://127.0.0.1:8080/)。

可选 AI 解读：执行 `python -B btc_research_api.py` 或双击 `start-research-api.cmd`，从本机环境读取 OpenAI API 密钥或在终端隐藏输入。工作台「研究中心」先检查连接；检查只验证模型访问，真实解读需要单独 API 账单并每次确认。不要把密钥写进仓库或网页。关闭桥接不会停止模拟账户。

## 新手从哪开始

1. **策略试验**：量化策略 → 策略构建器 → 选近期／自选片段 → 运行图上策略。点开平仓复查实际指标和参数。
2. **标注改规则**：量化策略 → K 线标注 → 运行模拟回放 → 切到「参考点」 → 移动、添加或删除标记 → 「按参考点推参数」 → 确认后重跑。
3. **验证，不追着样本调**：回测中心 → 固定策略快照 → 看同成本对照和样本外表现。模拟成交无法还原真实盘口队列、强平和资金费；未建模的成本或风险以页面口径为准。

## 已知边界

- 上方 K 线标注发布的是 V2 P0，未承诺完整的后续样本研究和策略生成系统；已有的下方回放反推是另一套功能。
- Python 受限解释器和隔离 SQLite 账本是测试基础件，没有作为任意 Python 策略入口或新的多账户实时执行器部署。
- 可选 OpenAI 桥接有模拟接口验收，未替用户用真实密钥发送请求。HMM 概率、模拟盈亏、压力场景均不代表真实交易胜率。
- 公开源码排除了遗留的实盘下单入口；本次发布没有重启或改动已有本机模拟账户。

## 复现与致谢

Windows Chrome 可运行 `node tests/desk_workspace_manual_refs.cjs index.html` 和 `node tests/desk_annotation_v2_browser.cjs index.html`。Python 可用 `python -m unittest discover -s tests -p "*_test.py"` 运行离线用例。

数据与组件：[OKX](https://www.okx.com/docs-v5/en/) · [Pyodide](https://pyodide.org/) · [UI Moments](https://github.com/guanmo-ai/ui-moments) · [Fusion Pixel Font](https://github.com/TakWolf/fusion-pixel-font) · [Fluent UI](https://github.com/microsoft/fluentui) · [React](https://react.dev/)。相应许可声明保留在页面中。

## English

[Open the static workbench](https://cyashbsxj.github.io/Btc-Tranding/). This version adds shared chart controls, project-scoped candle annotations, replay-based editing with negative examples, frozen backtests, protected holdouts, robustness checks, and optional HMM entry filtering. GitHub Pages does not run the Python simulator, the local shadow quote feed, or the optional OpenAI bridge. Those run on your own machine using the commands above. Research and paper simulation only; no live-order route is included in this distribution.
