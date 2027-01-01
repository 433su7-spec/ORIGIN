# ORIGIN · 独立世界模拟引擎（v4.5.20）

面向 SillyTavern（Android 手机/平板与桌面端）的独立 ES Module 世界模拟扩展（17 个原生 ES Module（含零依赖权限真相源 `core/knowledge-access.js`））。

## 安装方式（推荐：酒馆内直接通过 Git URL 安装）

1. 打开 SillyTavern → 顶部 **扩展（Extensions）** 面板 → **安装扩展（Install extension）**。
2. 粘贴仓库地址并确认安装：
   ```
   https://github.com/433su7-spec/ORIGIN
   ```
3. 安装完成后刷新页面，即可点击界面上的 **ORIGIN 悬浮球**（或在酒馆 **扩展设置 / 扩展快捷菜单** 中点击「打开 ORIGIN 控制台」）打开独立面板。

> 如果使用手动安装，请将本仓库全部内容（确保 `manifest.json` 直接位于插件文件夹根目录）放入 `SillyTavern/public/scripts/extensions/third-party/ORIGIN/`，然后刷新页面。

## 核心能力
- **全源世界书读取与自主识别引擎（v4.3.0–v4.5.18）**：原生异步加载角色绑定外部世界书、额外绑定书、聊天绑定书与全局勾选世界书（`ctx.loadWorldInfo` + 30s 缓存 + 外部覆写内嵌去重）；自动去噪并识别主题材、副题材、排除题材（区分硬排雷与人物性格描写）、核心主线、世界硬规则、势力格局与推荐节奏；内置 6 道防消耗护栏与清晰的 `toastr.warning` 失败/短路/冷却原因提示（默认 `maxTokens: 1600`）。
- **独立「NPC 幕后」与全题材中立动量状态机（v4.0.0–v4.3.4）**：四档推进节奏（慢热日常 / 均衡推进 / 主动破局 / 高能强推，支持全局或「仅本存档覆盖」），`prep → approach → commit → resolve` 四态推进 + 双证据 `commit` 核验；维护长期目标 `masterGoal` 并实行「终态锁定、意图放行」；支持受控非核心插队回应（`allowPendingBypass` + 独立 `theaterClock` + 超时闭环）、四级建筑/校区/楼层/房间冲突保护与中英文数字归一化。
- **纯静态「人物档案」与严格隐私边界**：四层身份、世界观属性、性格矛盾、行为语言风格与经历证据；同地偶遇只透出外显状态，关系链禁止回退泄露私密 `cause`，支持暗中行为（`covert` / `knownByEntity: false`）不悄悄抬高好感。
- **三层隔离注入与 Depth 0 动态预算借用**：Depth 3 背景 + Depth 1 当前场景 + Depth 0 连续性与引导，装配完前两层后把未用完的剩余字数动态借给 Depth 0（总字数上限不变、零额外 Token 浪费），保障五方联动共注互不挤占。
- **原生「三风格自主导演」与独立「潜意识暗示」架构（v4.5.0–v4.5.18）**：6 主标签按需单页渲染；自主导演单次 API 同台输出三类风格方案（💞 情感拉扯 / 🧭 局势推进 / ⚡ 反差破局），强制锚定当前底层张力天花板、诚实去重不伪装标签，并支持「关闭 / 审阅模式 / 全自动托管」对称三态开关。后台通道 C 保留「留白一等方案」，手动点击透传 `forcePropose: true` 附带温和 `blankAdvisory` 提醒而不阻断出卡；方案六态生命周期支持正文原文证据核销（无真实正文证据绝不提前撤下引导）。
- **导演层公开信息投影、双模式隐私分级与并发守卫（v4.5.18）**：`projectWorldFactsForDirector()` 对 NPC 位置/动向、主动动议、承诺、事件与 `backend_only` 指令实行默认拒绝、显式白名单投影；双轨版本计数器 `stateRev`（回滚/导入）+ `worldRev`（正常世界/NPC/人物/指令提交）协同 `chatId / floor / tailHash` 在导演提交前全量校验，降低后台模拟期间过期方案提交风险。
- **三通道隔离自动推演与严格时间单位流速引擎**：通道 A（世界态势）、通道 B（NPC 幕后）与通道 C（自主导演按需唤醒）独立开关/错峰调度/锁/熔断，支持跨聊天状态清空；自动时间流速按严格时间单位分类（分钟/片刻→`moment`、小时/一刻钟→`scene`、一天/次日→`day`、明确多日/数周→`days`）配合同楼幂等防重。
- **四套主题**：曜石金 / 青瓷玉 / 极光紫 / 羊皮昼。

## 目录结构（仓库根目录直装）
- `manifest.json` — 插件清单（必须位于仓库根目录）
- `index.js` — 扩展入口与悬浮球挂载
- `style.css` — 面板与四套主题样式
- `core/` — 14 个核心逻辑模块（含 `world-premise.js`、`npc-momentum.js`、`adapter.js`、`npc-theater.js`、`cognition.js`、`llm.js` 等）
- `ui/panel.js` — 交互面板 UI
- `CHANGELOG.md` / `TEST_REPORT.md` — 更新日志与验证报告

## 使用提示
- 最低版本要求：SillyTavern `>= 1.12.0`
- ORIGIN 目前采用前端直连 API；若在 iOS / TauriTavern 上遇到跨域拦截或 `Load failed` 提示，建议先关闭 VPN 测试，或使用支持 CORS 的 API 接口/中转。
