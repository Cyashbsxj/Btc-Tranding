# BTC Quant Desk

[打开在线工作台](https://cyashbsxj.github.io/Btc-Tranding/) · [更新记录](CHANGELOG.md) · [English guide](#english-guide)

BTC Quant Desk 是一款面向 **OKX BTC-USDT-SWAP 永续合约**的浏览器量化研究工具。你可以用公开行情观察市场，比较短线、长线和进阶策略，创建自选策略，对照历史回测和纸面成交。

**仅供研究与纸面模拟。** 无需交易所 API 密钥，不会向交易所发送订单。页面中的持仓、杠杆对照和盈亏均为模拟结果。

## 2026.12.16：新版工作台

- 导航移到顶部，窄屏自动换行；刷新仍回到当前页面。点击「策略」后可进入「空白策略」。
- 空白策略把标注图、指标与规则、模拟回放分开。宽屏左右面板独立滚动，标注图和回放图可分别选区间、用滚轮缩放。
- 手动点 K 线的价格位置标记开多、开空和平仓，可跨多个片段取样。荧光标注默认只显示交易动作和编号，悬停显示价格和时间；密集区优先保留定位点。
- 可用标注生成宽松的候选规则，再手动调整；建议只是历史样本线索，不是自动发现或验证了有效策略。首次点「运行策略」后，手动改「入场与风控」会重算原区间；仅标注、清除结果或换区间不会自动开始新一轮。
- 「我的策略」支持保存、另存、改名和删除。内置规则可转自选，修改指标与入场风控；自由组合和模板可以切换。

详情见[完整更新记录](CHANGELOG.md)。

## 第一次使用

1. 打开[工作台](https://cyashbsxj.github.io/Btc-Tranding/)，在右上角的地球菜单选择简体中文或 English。浏览器会记住语言偏好。
2. 在「首页」核对行情更新时间，选择 K 线周期。用加减按钮调整可见范围，点击「适配」恢复视图。
3. 进入「策略」阅读入场、止损、止盈和退出规则。在「回测」选择历史区间，填写初始权益、手续费、滑点与每笔风险，再点击「运行回测」。
4. 查看净收益、最大回撤、胜率和成交次数。打开「逐笔交易」检查入场价、出场价、费用与退出原因。比较策略时，保持周期、区间和成本假设一致。
5. 回到首页的纸面模拟区，确认策略、周期和开仓限制后启动。查看「最新决策」和「下次评估」，再到「持仓与成交」核对结果。

> 收盘信号和模拟成交是两个时间点。例如，15 分钟策略在 12:00 收盘后发出信号，按下一根 K 线开盘价模拟入场，通常要等该根 K 线在 12:15 收盘后才能看到成交回报。每日最低开仓目标只作提醒，不会强制开仓。

## 策略库

| 策略 | 观察条件 |
| --- | --- |
| 顺势假突破收回 | 趋势方向、区间极值收回和成交量，多空分别复核 |
| 自适应双状态 | 在趋势与震荡之间切换，根据已平仓模拟交易调整过滤条件 |
| 双状态固定参数 | 用固定门槛比较回踩和均值回归 |
| 趋势回踩 | EMA 趋势、回踩收复、ADX 与成交量确认 |
| 区间均值回归 | 弱趋势下的布林带偏离和 RSI 极值 |
| 唐奇安突破 | 20 根 K 线区间突破与量能确认 |
| EMA 交叉动量 | EMA20 与 EMA50 交叉，配合趋势和成交量过滤 |

策略页显示各策略的具体规则。若同一根 K 线同时触及止盈和止损，结果取决于所选的成交顺序假设。单根 K 线无法还原逐笔价格路径。

## 历史回放与回测怎么选

- **策略回放**适合核对某笔交易为什么开仓、平仓，以及止盈止损、逐笔保证金和杠杆。手动区间、近期与随机片段用于比较不同市场，不代表样本外验证。
- **回测**适合在同一套成本、仓位和区间设置下比较回报、回撤、夏普比率和逐笔成交。使用「当前策略回放」可带入策略规则与周期；选「与策略回放相同」还会使用回放区间。自选策略的浏览器回放不计资金费，结果会注明。
- **最低开仓保证金**是单笔目标下限，不是把所有小单先过滤掉；仍受可用权益、仓位档位、杠杆和单笔上限约束。不满足时会统计跳过。仓位档位按可用权益计算。
- 网页端根据 OKX 公开历史接口读取数据。无完整 K 线或资金费时，不会把缺失资金费当作零，也不会用较短区间冒充所选区间。公开版没有本机资金费归档，长区间可能无法运行；优先缩短区间或使用明确不计资金费的自选回放。

## 图表导出和快捷操作

- 在「概念分析 → 主题强度对比 → 导出格式」中同时勾选 **PNG、SVG、PDF**，再点击对应的下载按钮。绿色代表上涨，红色代表下跌。主题涨跌幅按成分永续合约的 24 小时涨跌幅等权计算。
- 点击滚轮数字可直接输入，长按加减按钮可加速。方向键调整一步，Page Up / Page Down 调整十步，Home / End 到达上下限。
- 导出菜单支持键盘和触控。用方向键移动、空格切换选项、Esc 关闭。界面会遵循系统的减少动态效果设置。

## 数据、刷新与保存

| 内容 | 数据来源或更新方式 |
| --- | --- |
| 价格、K 线、资金费率与持仓量 | OKX 公开接口。前台行情约每 5 秒、K 线约每 15 秒刷新 |
| 主题与成分 | 约每 60 秒刷新 |
| 新闻与事件 | PANews、CoinDesk、Cointelegraph、Decrypt，部分经 RSS2JSON 获取。约每 5 分钟刷新，标题保留原文 |
| 纸面模拟 | 按所选周期的已收盘 K 线评估。网页恢复可见或网络重连时尝试补算 |

**GitHub Pages 提供静态网页。** 仓库不包含本机服务、纸面账户记录、API 密钥或下单接口。 策略计算在浏览器中执行。关闭页面、设备休眠或标签页被系统挂起时，模拟无法持续运行。重新打开会根据已保存的起点和可用历史行情重算。历史缺失时需等待同步，补算不能重现真实撮合。

模拟配置、会话起点、回测偏好和语言选择存放在当前浏览器的本地存储中。请使用同一浏览器、同一用户配置和相同的网址路径。更换设备、切换到本地网址、清除网站数据或退出隐私窗口都可能导致原记录不可见。**重置模拟或开启新一轮前请先留存需要的结果。**

## 本地运行

下载仓库并解压，在包含 `index.html` 的目录打开终端。使用 Python 3 启动静态服务。

```sh
python -m http.server 8080 --bind 127.0.0.1
```

打开 [http://127.0.0.1:8080/](http://127.0.0.1:8080/)。macOS 或 Linux 可将 `python` 替换为 `python3`。按 Ctrl+C 停止。网页已打包，无需安装 npm 依赖。行情、新闻与首次加载 Pyodide 计算环境需要联网。

## 常见问题

- **行情显示过期或 Failed to fetch**　检查当前网络能否访问 OKX，核对设备时间。恢复网络后切回页面，等待补齐最新收盘数据。无需重置模拟。
- **回测加载时间较长**　首次运行需从 jsDelivr 加载 Pyodide，并分页读取历史数据。可先选较短区间，查看回测状态栏中的用时或错误。
- **行情正常但没有开仓**　查看最新决策中尚未满足的条件，并检查每日开仓上限。观望是有效的策略判断。
- **没看到新版**　用 Ctrl+F5 强制刷新。清除网站存储会影响模拟记录。

## English guide

[Launch BTC Quant Desk](https://cyashbsxj.github.io/Btc-Tranding/) and select **English** from the globe menu. The dashboard uses public OKX BTC-USDT-SWAP data. It requires no exchange credentials and places no live orders.

1. **Home** — Check the feed timestamp and candle interval.
2. **Strategies → Blank strategy** — Annotate trades, review or edit suggested rules, and click **Run strategy**. Manual entry and risk changes then refresh the same simulation window. Use consistent history and cost assumptions for comparisons.
3. **Backtest** — Set equity, fees, slippage and risk. Review drawdown, trade count and individual fills alongside net returns.
4. **Paper trading** — Start a session and check the latest decision. Signals are evaluated at candle close. Simulated entries use the next open and appear after that candle closes.
5. **Themes** — Select PNG, SVG and PDF together under **Export formats**, then use the individual download buttons.

GitHub Pages hosts a static app. Computation pauses when the browser closes or suspends the page. Return to the same browser profile and URL to replay available closed candles. Clearing site storage may erase session settings. Public funding and candle availability limit long backtests; missing funding is not treated as zero. To run locally, serve this directory with `python -m http.server 8080 --bind 127.0.0.1` and open [localhost](http://127.0.0.1:8080/).

## 技术与致谢 / Credits

- [OKX API](https://www.okx.com/docs-v5/en/) · [Pyodide](https://pyodide.org/) · [RSS2JSON](https://rss2json.com/)
- [UI Moments](https://github.com/guanmo-ai/ui-moments/tree/a82d4693aa965034e676f0abf3bd4fcbdac8243c) — 滚轮步进器与多选菜单示例
- [Microsoft Fluent UI](https://github.com/microsoft/fluentui) · [React](https://react.dev/) · [Fusion Pixel Font](https://github.com/TakWolf/fusion-pixel-font)

第三方组件与字体的版权和许可声明保留在 `index.html` 中。

历史回测和纸面模拟无法完整反映交易延迟、流动性、滑点或强平过程。历史收益不保证未来表现。  
Backtests and paper fills cannot fully reproduce execution or liquidation. Past results do not guarantee future performance.
