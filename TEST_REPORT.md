# ORIGIN v4.3.6 封版验证报告

- **验证时间**：2026-12-27
- **源码规模**：21 个文件 / 15 个原生 ES Module
- **ESM 语法核查**：15/15 全部通过 `node --input-type=module --check`
- **CSS 大括号平衡**：`471 / 471`（`balanced=True`）
- **Node v18 ESM Mock 自动化测试**：**257/257 全部通过**（新增 v4.3.6 用例 255–257）
- **新增用例清单（v4.3.6）**：
  - 255：有效设定 `< 80` 字触发 `heuristic_short_circuit` 时返回可读 `error` 原因；`scan-fast` 长文本保持 `error: ''`
  - 256：命中 10 分钟失败冷却时返回可读 `error` 原因
  - 257：`classifyPremiseWithLlm()` 与 `ensureWorldPremise()` 支持可选 `maxTokens` 覆盖并维持默认 `1600`
- **未执行项**：真实 SillyTavern / TauriTavern 宿主 DOM、真实在线 LLM API 与跨端样式联调尚未在本沙盒执行。
- **历史基线**：v4.3.5（254/254）、v4.3.4（251/251）、v4.3.3（239/239）、v4.3.2（231/231）
