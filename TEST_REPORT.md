# ORIGIN v3.8.1 测试报告

测试日期：2026-12-25
基线版本：v3.8.0 → v3.8.1

---

## 一、静态检查（已执行 — 全部通过）

| 检查项 | 范围 | 结果 |
| --- | --- | --- |
| ES Module 语法校验（`node --check`） | 全部 13 个 `.js` 文件（`index.js`、`ui/panel.js`、`core/*.js`） | 通过（13/13） |
| 跨文件导入/导出完整性与无未使用导入检查 | 全部 13 个 `.js` 文件 | 通过（0 缺失、0 冗余导入） |
| CSS 括号平衡检查 | `style.css`（453 对大括号） | 通过 |
| 清单 JSON 与版本号一致性检查 | `manifest.json`（`3.8.1`）、`core/store.js`、`README.md`、`CHANGELOG.md` | 通过 |

---

## 二、Mock 自动化测试（已执行 — 87/87 通过）

运行环境：Node.js v18.20.4，直接导入真实模块 `core/store.js`、`core/adapter.js`、`core/llm.js`、`core/profile-pipeline.js`、`core/engine.js`、`core/npc-theater.js`、`core/cleanup.js`、`core/auto-runner.js`、`ui/panel.js`，全局监听 `unhandledRejection` 确保全程零未捕获异常，且每个用例结束后均断言 `getActiveRequestCount() === 0`。

| 编号 | 测试场景 | 验证点 | 结果 |
| --- | --- | --- | --- |
| 1 | 响应头已返回、正文仍在读取时取消 | `res.text()` 挂起时 `abortTask()` 立即抛出 `ABORTED` 并释放控制器 | 通过 |
| 2 | 响应正文读取超过超时时间 | 响应头返回后正文卡死，超时计时器在 8s 下限触发中断并释放资源 | 通过 |
| 3 | 人物解析在第一块运行期间取消 | 取消后抛出 `ABORTED`，未进入精简重试、二分拆分或写入状态 | 通过 |
| 4 | 人物解析在精简重试期间取消 | 触发 `profile-compact` 后取消，未进入二分拆分，总请求数严格为 2 | 通过 |
| 5 | 人物解析取消后不再分配下一分块 | 多分块长卡在第 2 块取消后，第 3+ 分块从未启动 | 通过 |
| 6 | 三通道并发运行，只取消其中一个 | 人物解析、世界推演、NPC 幕后并发时仅取消世界推演，其余两通道均成功 | 通过 |
| 7 | JSON 修复器返回 `_repair_error` 保留 `TRUNCATED` | 抛出错误保留 `err.code === 'TRUNCATED'` | 通过 |
| 8 | 已取消任务不提交写入 | 落盘前取消拦截，`tick` 与实体状态均未被篡改 | 通过 |
| 9 | 单任务失败不影响其他任务 | 主通道 HTTP 500 时 NPC 幕后正常完成，且 `npc` 熔断器计数保持为 0 | 通过 |
| 10 | P1 校验与资源释放 | `Retry-After` 解析、截断重试合并入首条 `system`、手动优先级高于自动任务 | 通过 |
| 11 | `resetCircuit('all')` 双通道复位 | 主通道与 NPC 通道均记录失败后，`resetCircuit('all')` 同时归零 | 通过 |
| 12 | 删除实体清理悬空引用 | 同步清除 `npcTheaterLogs`、`pendingInitiatives`、`npcBackstageGuides`、`directives[].targetIds` | 通过 |
| 13 | 竞态取消零 `unhandledRejection` | 延迟拒绝的 `fetch`/`res.text()` 在取消后不产生未捕获 Promise 拒绝 | 通过 |
| 14 | 自动世界推演运行中切换聊天（v3.7.1） | 切换 `chatId` + `abortAll()` 后旧自动推演干净退出，不推进水位或写入存档 | 通过 |
| 15 | 自动 NPC 幕后运行中切换聊天（v3.7.1） | 切换 `chatId` + `abortAll()` 后旧自动 NPC 幕后干净退出，不推进水位或写入存档 | 通过 |
| 16 | 子工作流完成、父工作流尚未提交时切换聊天（v3.7.1） | 子工作流退出后父 `auto-runner` 任务仍受引用计数保护，拦截取消并不提交水位 | 通过 |
| 17 | 取消任务延迟释放 UI 锁（v3.7.1） | `cancelling` 期间禁止同通道重复启动、其他通道可正常工作，原任务 `finally` 后解锁 | 通过 |
| 18 | `Retry-After` 5s/30s/60s、超上限停止与取消中断（v3.7.1） | 原样保留 5s/30s/60s（不压缩至 12s）、180s 立即抛出 `RATE_LIMIT_WAIT_EXCEEDED`、等待中取消立停 | 通过 |
| 19 | 已成功结果不因后续取消而丢失（v3.7.1） | 第 1 名 NPC 幕后落盘后在第 2 名取消，返回 `partialCount = 1` 且第 1 条记录完整保留 | 通过 |
| 20 | 人物解析自动提取着装并回填（v3.7.2） | 提取 `core.attire` 自动回填 `state.attire`，且绝不覆盖已手动锁定的着装 | 通过 |
| 21 | 世界总览在场状态栏展示精简（v3.7.2） | 展示「心情」「着装」（带 `core.attire` 回退）与简短「状态」，不渲染「位置」 | 通过 |
| 22 | 手机/平板轻点悬浮球轻微抖动（12px）（v3.7.3） | 触控阈值设为 14px 欧氏距离（鼠标 8px），未超阈值不触发指针捕获且正常打开面板 | 通过 |
| 23 | 触屏 `pointercancel` 后 `click` 兜底打开（v3.7.3） | 模拟 Android WebView / iOS `pointercancel` 后标准 `click` 成功打开面板 | 通过 |
| 24 | 真实拖拽贴边并抑制尾随 `click`（v3.7.3） | 拖拽超过阈值后贴边保存坐标并抑制合成 `click`，不误开面板 | 通过 |
| 25 | 酒馆扩展设置栏与扩展菜单备用入口（v3.7.3） | `#origin-ext-settings` 与 `#origin-ext-menu-btn` 均可打开面板并重置悬浮球位置 | 通过 |
| 26 | `unmountPanel()` 完整清理 DOM（v3.7.3） | 卸载后彻底移除悬浮球、根节点与扩展备用入口，无残留节点 | 通过 |
| 27 | 悬浮球 GPU `translate3d` 拖拽与桌面/移动端独立坐标（v3.7.4） | 拖拽中启用 `.og-dragging` 与 `translate3d` 零拖尾，松手清空并分端保存 `orbPosMobile`/`orbPosDesktop` | 通过 |
| 28 | `estimateWorldSimCalls()` 预计调用次数计算（v3.7.5） | 验证 `settings.api.qualityMode` 读取路径、快速模式不计审查，以及无现成势力单推「势力与阵营」准确显示 `1~2 次 API` | 通过 |
| 29 | 手机软键盘聚焦防悬浮球乱跳（v3.7.4） | `TEXTAREA` 聚焦触发 `resize` 时跳过无意义坐标重算，悬浮球不跳动 | 通过 |
| 30 | `parseJsonRobust` 残缺思考标签、多代码块与字符串安全修复（v3.7.6） | 按最后 `</think>` 截断、优先取最后 ```` ```json ````、不破坏字符串内 `,}` 且自动转义原始换行 | 通过 |
| 31 | HTTP 524 Cloudflare HTML 报错清洗与中文提示（v3.7.6） | 自动剥离 HTML/style 标签并附带 Cloudflare 网关超时提示，保留 `HTTP 524` | 通过 |
| 32 | `auto-runner` 拦截 Cloudflare/HTTP 报错页（v3.7.6） | 识别 HTML 502 / 纯文本 524 报错页并跳过自动推演，且不误伤提及 404 的正常剧情 | 通过 |
| 33 | `importWorld` 损坏/非 JSON 文件友好报错（v3.7.6） | 捕获 `JSON.parse` 异常并抛出清晰中文提示，不泄露原始 `SyntaxError` | 通过 |
| 34 | 悬浮球键盘激活（`ev.detail === 0`）放行（v3.7.6） | 拖拽后拦截紧随的指针点击（`detail=1`），但放行键盘触发（`detail=0`）打开面板 | 通过 |
| 35 | 未闭合 `<think>` / `<thinking>` 含完整 JSON 草稿拒绝解析（v3.7.7） | 思考标签未闭合时整段丢弃，拒绝把内部草稿 JSON 当成正式结果提交 | 通过 |
| 36 | 闭合思考标签后正式 JSON 正常解析（含尾随未闭合思考兜底）（v3.7.7） | 正常闭合 `</think>` 后的正式 JSON 准确提取，尾随残缺思考块不影响正式输出 | 通过 |
| 37 | JSON 字符串内部包含 `<think>` / `</think>` 普通文本不误删（v3.7.8） | 台词/字段值含 `<think>` 或成对 `<think>...</think>` 时完整保留，正常解析不被截断 | 通过 |
| 38 | 真实思考区块 + 合法 JSON 内含 `<think>` + 嵌套未闭合思考综合边界（v3.7.8） | 正确剥离外部思考标签并保留 JSON 内标签文本；嵌套未闭合思考仍严格拒绝解析 | 通过 |
| 39 | 顶层数组包含 `<think>` 普通文本及转义引号/反斜杠（v3.7.9） | `["<think>这只是普通文本"]` 与含 `\"`、`\\` 的数组元素完整保留，不被截断 | 通过 |
| 40 | 顶层数组包含完整 `<think>...</think>` 普通文本（v3.7.9） | `["<think>这只是普通文本</think>"]` 原样返回，绝不静默篡改为 `[""]` | 通过 |
| 41 | 外部真实思考区块后接内含标签文本的合法顶层数组（v3.7.9） | 剥离外部 `<think>...</think>` 思考草稿，准确提取并完整保留后续数组内标签文本 | 通过 |
| 42 | 对象后尾随 `[1]` 脚注与未闭合思考内含数组草稿边界（v3.7.9） | 正文尾随 `[1]` 不抢占前文 JSON 对象；未闭合 `<think>` 内的数组草稿仍严格拒绝解析 | 通过 |
| 43 | 默认 `step` 模式回归校验（v3.8.0） | 世界推演（`orgs`+`events`）与 4 名 NPC 幕后均保持原逐个/分步调用次数，零回归 | 通过 |
| 44 | 世界层四模块按需合批与越权输出丢弃（v3.8.0） | `orgs`+`events` 合并为 1 次 `sim-world-batch`；未勾选模块越权生成的 `newPlans`/`propagations` 严格丢弃；预估与账本一致 | 通过 |
| 45 | 敏感 NPC 确定性隔离与亲和度聚类（v3.8.0） | 单独幕后导向与 `strong` 强导演暗示 NPC 强制拆为 1 人单批；有待处理互动/同地点/直接关系的 NPC 聚类至同批 | 通过 |
| 46 | 组装后 Token 预算压缩次要历史并自动拆批（v3.8.0） | 低预算触发次要历史压缩与自动预拆，核心目标与私有认知完整保留，1 人单批超限安全终止 | 通过 |
| 47 | 部分成功原子落盘、单人原快照补跑与幂等键去重（v3.8.0） | 4 人批 3 成 1 缺时先落盘 3 人，仅对失败 1 人补跑 1 次（不重跑已成功 NPC）；`recentCommitKeys` 滚动上限 60 生效 | 通过 |
| 48 | `TRUNCATED`/HTTP `524` 有界对半拆批降级（v3.8.0） | 4 人批遇 Cloudflare 524 自动降级为 `2+2` 成功完成，账本如实计入 3 次真实 HTTP 请求 | 通过 |
| 49 | 合批中途取消/切聊天防串写（v3.8.0） | 第 1 批（2 人）完成后在第 2 批取消，保留前 2 条记录且不启动或写入后续批次 | 通过 |
| 50 | 诚实账本 `usage` 缺失语义（v3.8.0） | 供应商未返回 `usage` 时 `usageTokens` 严格为 `null`（绝不以本地估算伪装真实 Token），节省比例按实际请求准确核算 | 通过 |
| 51 | 6 人超预算动态拆至单人与单人超限安全终止（v3.8.0 修正） | 6 人批按动态深度拆至 1 人，单人压缩次要历史后仍超预算直接安全终止且不发 HTTP 请求 | 通过 |
| 52 | 中英混合估算器 `estimateBatchTokens()` 中文防低估（v3.8.0 修正） | 中文文本估算显著高于旧版 `/2.6` 粗估，并保留旧版 `estimateTokens()` 行为不变 | 通过 |
| 53 | 用户 `maxTokens` 硬上限全链路校验（v3.8.0 修正） | `getEffectiveNpcApi()`、合批缩放、截断精简重试与 JSON 修复均严格不超过用户自设 `maxTokens` | 通过 |
| 54 | 诚实账本零漏记校验（v3.8.0 修正） | 世界层合批 + JSON 语法修复 + `logic-review` 共 3 笔真实 HTTP 请求与 950 Token 全部准确入账 | 通过 |
| 55 | 单人补偿严格身份校验防串写（v3.8.0 修正） | 模型返回其他角色 `results[0]` 时严格拒收，绝不把错误角色正文写入目标 NPC | 通过 |
| 56 | 世界层合批两级裁剪后二次预算检查与自动退回（v3.8.0 终修） | 裁剪后仍超预算时绝不发送 `sim-world-batch`，自动退回 3 个独立模块分步推演并记录原因 | 通过 |
| 57 | 世界层分步基线计入实际执行的 `logic-review`（v3.8.0 终修） | 2 个世界模块 + 1 次逻辑审查准确核算 `baselineCalls=3`、`actualRequests=2`、`savedCalls=1`（33%） | 通过 |
| 58 | `saveWorld()` 持久化失败显式上报与状态区分（v3.8.0 终修） | 存储抛错时准确返回 `persistedCount=0`、`unpersistedCount=4`、`saveWarnings` 与 `persisted=false` | 通过 |
| 59 | 防复发：分步/退回模式基线绝不重复计数（v3.8.0 复查） | `worldLayerBatch=false` 独立执行 `orgs+plans+events` 严格核算 `baselineCalls=3`、`actualRequests=3`、`savedCalls=0` | 通过 |
| 60 | 防复发：混合运行账本精确核算（v3.8.0 复查） | 人物通道 + 世界层 2 模块合批 + `logic-review` 准确核算 `savedCalls=1` | 通过 |
| 61 | 防复发：`parseJsonRobust` 复合边界回归（v3.8.0 复查） | 同时覆盖对象/数组内 `<think>`、转义引号、原始换行、尾随逗号、尾随 `[1]` 与嵌套未闭合思考拒绝 | 通过 |
| 62 | 防复发：`reasonModules()` 存档失败显式上报（v3.8.0 复查） | 存储抛错时返回 `persisted=false`、`saveError` 并记录 `meta.lastSaveError` | 通过 |
| 63 | 世界层 `lastBatchLedger` 写入顺序（v3.8.0 收口） | `saveWorld()` 执行时 `w.meta.lastBatchLedger` 已就绪且包含正确 `baselineCalls`/`actualRequests`/`savedPct` | 通过 |
| 64 | NPC 最终全局保存失败不误报单人未持久化（v3.8.0 收口） | 前 4 次单人保存成功、仅第 5 次全局审计/账本保存失败时，准确返回 `persistedCount=4`、`unpersistedCount=0`、`finalSaveFailed=true` | 通过 |
| 65 | 有限历史保留策略（`plans`/`commitments`/`delayedQueue`）（v3.8.0 加固） | 仅裁剪已结项/已触发历史记录，全部活跃/阻塞计划、活跃承诺与未触发延迟事件保留 | 通过 |
| 66 | 延期承诺保留、`slice(-0)` 边界修复与活跃超限警告（v3.8.0 终检） | `delayed` 承诺完整保留；`open.length >= 120` 时 `keepClosed=0` 不触发 `slice(-0)` 保留全部历史，且记录 `meta.lastCapWarning` | 通过 |
| 67 | 手动世界推演重载同聊天防串写（v3.8.0 四仓体检） | 推演途中 `chatMetadata` 对象引用被替换（同 `chatId` 重载）时立即抛出 `ABORTED` 且不修改旧世界状态 | 通过 |
| 68 | 延期承诺单人上限保护与推演入参打通（v3.8.0 四仓体检） | 单人超过 8 条承诺时 `delayed` 承诺不被淘汰，且 `plans-commitments` 推理入参完整包含 `delayed` 承诺 | 通过 |
| 69 | 思考模型耗尽 `max_tokens` 与内容策略拒绝识别（v3.8.0 四仓体检） | `reasoning_content` 占满长度空正文报 `TRUNCATED`、`refusal`/`content_filter` 报 `CONTENT_POLICY`，均 0 盲目重试 | 通过 |
| 70 | 报错预览脱敏与截断字数显式标注（v3.8.0 四仓体检） | URL 中 `api_key`/`token` 参数脱敏为 `***`，超长报错预览附带 `…（预览，共 N 字）` | 通过 |
| 71 | 承诺单人上限精确淘汰超额条数（v3.8.0 终版） | 1 活跃 + 8 已完成承诺共 9 条时仅删除最旧 1 条（保留 8 条、7 条最新已完成历史），不误删多余记录 | 通过 |
| 72 | 思考截断/内容拒绝响应的 Token 用量提前入账（v3.8.0 终版） | 空正文触发 `TRUNCATED` 或 `CONTENT_POLICY` 抛错前，供应商返回的 `usage.total_tokens` 仍准确累加至 `telemetry` | 通过 |
| 73 | 上下文噪音规则表全覆盖与大小写精准清洗（v3.8.1） | `CONTEXT_NOISE_TAG_RULES` 覆盖全部 15 类 Scarlet 标签，大小写不敏感完整清洗且保留正常剧情 | 通过 |
| 74 | 嵌套标签、边界保护与未闭合非思考标签防吞正文（v3.8.1） | 嵌套 `<Analysis>` 干净清除，`<summary_note>`/`<options_list>` 不误删，未闭合 `<tucao>`/`<summary>` 不吞后续正文 | 通过 |
| 75 | `<output>` 条件解包与并存剔除（v3.8.1） | `<output>` 为唯一正文载体时智能解包保留剧情，与正常正文并存时作为噪音剔除 | 通过 |
| 76 | `engine` 与 `director` 提示词规则注入校验（v3.8.1） | 在场/离场通道及场景层完整包含反编剧视角、主观态度与客观关系分离、反瞬移/合理耗时及动态冲突裁决 | 通过 |
| 77 | `npc-theater` 分步与合批双通道规则注入校验（v3.8.1） | `step` 单人与 `save_calls` 合批通道均完整注入个人线独立、合理耗时与动态冲突裁决且零回归 | 通过 |
| 78 | `<output>` 智能解包全边界与未闭合 `<UpdateVariable>` 防截断（v3.8.1 修正） | `（好的）<output>长正文</output>` 智能解包保正文，`x<output>元数据</output>` 与 `（好的）<output>JSON</output>` 正常剔除；未闭合 `<UpdateVariable>` 不截断正文 | 通过 |
| 79 | NPC 幕后主动性增强与新互动类型入队（v3.8.1） | `INITIATIVE_ACTIONS` 支持 `pursue`/`assist`/`seduce`，分步与合批通道提示词均强化主动幕后行动并完整写入 `pendingInitiatives` | 通过 |
| 80 | 独占 JSON/围栏 JSON 的 `<output>` 剔除与方括号/多段正文解包（v3.8.1 终修） | `<output>{"x":1}</output>` 与围栏 JSON 彻底剔除，`[傍晚·茶馆]` 开头与多段 `<output>` 正文正常解包不误杀 | 通过 |
| 81 | 多 `<output>` 混排 JSON 与正文逐块裁决及内嵌围栏 JSON 清洗（v3.8.1 定版） | `<output>{"x":1}</output>` 与剧情 `<output>` 混排时仅剔除 JSON 保留剧情；单块内嵌围栏 JSON 与短前置词混排均准确清洗 | 通过 |
| 82 | `/hide` 隐藏楼层不给导演引导续命（v3.8.1 全面修复） | 隐藏 3 条助手楼层后剩余 3 轮保持 3 轮（不再变 6 轮），下轮回复正常递减至 2 轮，`/unhide` 不跳变且 `/del` 正常复位 | 通过 |
| 83 | 仅核心模式未勾选核心 NPC 的清晰引导报错（v3.8.1 全面修复） | 存在活跃 NPC 但未勾选核心时明确提示「仅核心人物模式，尚未勾选任何核心 NPC」及活跃人数，不再误报无活跃 NPC | 通过 |
| 84 | 纯 NPC 幕后聊天的运行时数组上限裁剪（v3.8.1 全面修复） | 仅执行 NPC 幕后提交也能触发 `enforceWorldArrayCaps`，准确裁剪超限 `events`/`plans` 并完整保留全部活跃计划 | 通过 |
| 85 | 快照/检查点瘦身与合批原子提交零克隆重型数组（v3.8.1 全面修复） | 默认上限收紧为 `8`/`10`、快照内 `audit` 截断至 30 条，且合批提交保持 `snapshots`/`checkpoints` 原引用不深拷贝 | 通过 |
| 86 | `/hide` 后再 `/del` 组合计数与单 `<output>` 混排普通 JSON 清洗（v3.8.1 终结版） | 隐藏 3 层后再 `/del` 可见层与隐藏层均精确退 1 轮（不再丢隐藏计数跳变），忽略 `/sys` 旁白；单 `<output>` 混排独立普通 JSON 行与正文时精准剥离 JSON 保留剧情 | 通过 |
| 87 | 单 `<output>` 内多行无围栏 JSON 剥离与第三方扩展系统消息隔离（v3.8.1 候选冻结） | 单 `<output>` 混排多行无围栏 JSON 对象/数组（含字符串内花括号）精准剥离且保留非 JSON 括号正文；第三方扩展自定义 `extra.type`/`isSmallSys`/无名系统消息不被误计为隐藏助手楼层 | 通过 |

---

## 三、真实外部 API 测试（未执行）

- **状态**：未执行（当前沙盒无真实外部 LLM API Key 及联网测试环境）。
- **建议实测项**：在真实限流 API 下复测 `429 Retry-After`（30s/60s/超上限提示）以及等待期间点击取消的即时响应。

---

## 四、真实 SillyTavern 真机环境测试（未执行）

- **状态**：未执行（需在 SillyTavern 浏览器 / 移动端 WebView 中加载扩展实测）。
- **建议实测项**：在 Android 手机、iPad/安卓平板及桌面浏览器中分别实测：① 轻点与拖拽悬浮球打开/贴边；② 酒馆「扩展设置」与「扩展快捷菜单」备用入口打开控制台及重置悬浮球位置；③ 全面屏刘海/底部小白条安全区显示；④ 单通道取消与切聊天防串写。
