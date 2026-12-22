# ORIGIN v3.7.3 测试报告

测试日期：2026-12-23
基线版本：v3.7.2 → v3.7.3

---

## 一、静态检查（已执行 — 全部通过）

| 检查项 | 范围 | 结果 |
| --- | --- | --- |
| ES Module 语法校验（`node --check`） | 全部 13 个 `.js` 文件（`index.js`、`ui/panel.js`、`core/*.js`） | 通过（13/13） |
| 跨文件导入/导出完整性与无未使用导入检查 | 全部 13 个 `.js` 文件 | 通过（0 缺失、0 冗余导入） |
| CSS 括号平衡检查 | `style.css`（440 对大括号） | 通过 |
| 清单 JSON 与版本号一致性检查 | `manifest.json`（`3.7.3`）、`core/store.js`、`README.md`、`CHANGELOG.md` | 通过 |

---

## 二、Mock 自动化测试（已执行 — 26/26 通过）

运行环境：Node.js v18.20.4，直接导入真实模块 `core/store.js`、`core/llm.js`、`core/profile-pipeline.js`、`core/engine.js`、`core/npc-theater.js`、`core/cleanup.js`、`core/auto-runner.js`、`ui/panel.js`，全局监听 `unhandledRejection` 确保全程零未捕获异常，且每个用例结束后均断言 `getActiveRequestCount() === 0`。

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
| 22 | 手机/平板轻点悬浮球轻微抖动（12px）（v3.7.3） | 触控阈值放宽至 16px 欧氏距离，未超阈值不触发指针捕获且正常打开面板 | 通过 |
| 23 | 触屏 `pointercancel` 后 `click` 兜底打开（v3.7.3） | 模拟 Android WebView / iOS `pointercancel` 后标准 `click` 成功打开面板 | 通过 |
| 24 | 真实拖拽贴边并抑制尾随 `click`（v3.7.3） | 拖拽超过阈值后贴边保存坐标并抑制合成 `click`，不误开面板 | 通过 |
| 25 | 酒馆扩展设置栏与扩展菜单备用入口（v3.7.3） | `#origin-ext-settings` 与 `#origin-ext-menu-btn` 均可打开面板并重置悬浮球位置 | 通过 |
| 26 | `unmountPanel()` 完整清理 DOM（v3.7.3） | 卸载后彻底移除悬浮球、根节点与扩展备用入口，无残留节点 | 通过 |

---

## 三、真实外部 API 测试（未执行）

- **状态**：未执行（当前沙盒无真实外部 LLM API Key 及联网测试环境）。
- **建议实测项**：在真实限流 API 下复测 `429 Retry-After`（30s/60s/超上限提示）以及等待期间点击取消的即时响应。

---

## 四、真实 SillyTavern 真机环境测试（未执行）

- **状态**：未执行（需在 SillyTavern 浏览器 / 移动端 WebView 中加载扩展实测）。
- **建议实测项**：在 Android 手机、iPad/安卓平板及桌面浏览器中分别实测：① 轻点与拖拽悬浮球打开/贴边；② 酒馆「扩展设置」与「扩展快捷菜单」备用入口打开控制台及重置悬浮球位置；③ 全面屏刘海/底部小白条安全区显示；④ 单通道取消与切聊天防串写。
