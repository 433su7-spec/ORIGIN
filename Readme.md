# ORIGIN · 独立世界模拟引擎（v4.3.6）

面向 SillyTavern（Android 手机/平板与桌面端）的独立 ES Module 世界模拟扩展（15 个原生 ES Module）。

## 安装方式（推荐：酒馆内直接通过 Git URL 安装）

1. 打开 SillyTavern → 顶部 **扩展（Extensions）** 面板 → **安装扩展（Install extension）**。
2. 粘贴仓库地址并确认安装：
   ```
   https://github.com/433su7-spec/ORIGIN
   ```
3. 安装完成后刷新页面，即可点击界面上的 **ORIGIN 悬浮球**（或在酒馆 **扩展设置 / 扩展快捷菜单** 中点击「打开 ORIGIN 控制台」）打开独立面板。

> 如果使用手动安装，请将本仓库全部内容（确保 `manifest.json` 直接位于插件文件夹根目录）放入 `SillyTavern/public/scripts/extensions/third-party/ORIGIN/`，然后刷新页面。

## 核心能力
- **全源世界书读取与自主识别引擎（v4.3.0–v4.3.6）**：原生异步加载角色绑定外部世界书、额外绑定书、聊天绑定书与全局勾选世界书（`ctx.loadWorldInfo` + 30s 缓存 + 外部覆写内嵌去重）；自动去噪并识别主题材、副题材、排除题材（区分硬排雷与人物性格描写）、核心主线、世界硬规则、势力格局与推荐节奏；内置 6 道防消耗护栏与清晰的 `toastr.warning` 失败/短路/冷却原因提示（默认 `maxTokens: 1600`）。
- **独立「NPC 幕后」与全题材中立动量状态机（v4.0.0–v4.3.4）**：四档推进节奏（慢热日常 / 均衡推进 / 主动破局 / 高能强推，支持全局或「仅本存档覆盖」），`prep → approach → commit → resolve` 四态推进 + 双证据 `commit` 核验；维护长期目标 `masterGoal` 并实行「终态锁定、意图放行」；支持受控非核心插队回应（`allowPendingBypass` + 独立 `theaterClock` + 超时闭环）、四级建筑/校区/楼层/房间冲突保护与中英文数字归一化。
- **纯静态「人物档案」与严格隐私边界**：四层身份、世界观属性、性格矛盾、行为语言风格与经历证据；同地偶遇只透出外显状态，关系链禁止回退泄露私密 `cause`，支持暗中行为（`covert` / `knownByEntity: false`）不悄悄抬高好感。
- **三层隔离注入**：Depth 3 背景 + Depth 1 当前场景 + Depth 0 连续性与引导，严格按预算裁剪。
- **导演与暗示**：三类独立强度模板、锚定真实 AI 回复条数的倒计时与删楼自愈、最后 2 轮自动平滑淡出、实际生效验证。
- **双通道隔离自动推演与稳定性加固**：世界总览与 NPC 幕后独立开关/间隔/锁/熔断，防抖定时器跨聊天拦截、静默失败不推水位，以及移动端 / TauriTavern `Load failed` / Mixed Content 中文网络诊断提示。
- **四套主题**：曜石金 / 青瓷玉 / 极光紫 / 羊皮昼。

## 目录结构（仓库根目录直装）
- `manifest.json` — 插件清单（必须位于仓库根目录）
- `index.js` — 扩展入口与悬浮球挂载
- `style.css` — 面板与四套主题样式
- `core/` — 13 个核心逻辑模块（含 `world-premise.js`、`npc-momentum.js`、`adapter.js`、`npc-theater.js`、`cognition.js`、`llm.js` 等）
- `ui/panel.js` — 交互面板 UI
- `CHANGELOG.md` / `TEST_REPORT.md` — 更新日志与验证报告

## 使用提示
- 最低版本要求：SillyTavern `>= 1.12.0`
- ORIGIN 目前采用前端直连 API；若在 iOS / TauriTavern 上遇到跨域拦截或 `Load failed` 提示，建议先关闭 VPN 测试，或使用支持 CORS 的 API 接口/中转。
## 📄 开源协议与免责声明

- **使用授权**：本项目采用「个人非商业免费使用」协议，详见仓库根目录 [`LICENSE`](./LICENSE)。普通玩家可免费安装、更新与个人自用；**未经作者书面授权，禁止用于任何商业用途、收费/公开整合包打包分发或换皮二次发布**。
- **免责声明（AS IS）**：本插件按“原样”提供，不作任何形式的明示或默示担保。本插件会调用您自行配置的第三方 LLM API 并读取/处理本地对话与世界书数据，由此产生的 **API 费用消耗、接口异常、模型生成内容、存档变动或数据丢失风险均由使用者自行承担**，建议在重要长篇存档上定期做好备份。
