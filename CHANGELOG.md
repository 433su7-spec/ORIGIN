## v3.8.1（2026-12-25）— 上下文噪音清洗加固与 NPC 自主性 / 空间连续性 / 动态状态裁决升级

> 本版本在不改动 v3.8.0 智能合批调度、Token 预算算法、提交锁与默认 `step` 路径的前提下，落地 P1 代码级上下文噪音清洗加固，以及 P2–P4 提示词层推理规则增强（P2–P4 当前为提示词约束而非硬性物理/状态校验器；P5 时间跳跃集中结算留待后续评估）。

- **P1 上下文噪音规则表与标签边界保护（`core/adapter.js`）**：
  - 新增可维护的 `CONTEXT_NOISE_TAG_RULES` 规则表，覆盖 `<think>`、`<thinking>`、`<Analysis>`、`<UpdateVariable>`、`<JSONPatch>`、`<StatusPlaceHolderImpl>`、`<tucao>`、`<options>`、`<disclaimer>`、`<summary>`、`<review>`、`<refine>`、`<recall>`、`<itsuki>`、`<output>` 及 ORIGIN 原有思考/状态栏标签。
  - 改用栈式嵌套标签解析（`stripBalancedNoiseTag`）：支持大小写不敏感、标签名边界保护（避免误伤 `<summary_note>` 等合法标签）、多层嵌套安全清除；非思考类元数据标签（含 `<UpdateVariable>`）统一采用 `unclosedMode: 'preserve'`，完整闭合时彻底清除、未闭合时绝不截断后续正常剧情；`<output>` 采用逐块智能裁决：无论单个或多个 `<output>` 混排，JSON 对象/数组及围栏 JSON 块（含混排在正文 `<output>` 内的独立围栏 JSON）一律剔除；单块正文 `<output>` 内混排的独立围栏 JSON、单行及多行无围栏 JSON 对象/数组亦会精准剥离（非 JSON 括号正文不受影响）；仅非 JSON 剧情正文块在外部无正文或外部仅为极短前置词（<20字）且正文明显更长（>=12字且超过外部 2 倍）时解包保留（刻意权衡：为避免误杀 `（好的）<output>正文</output>` 等常见前缀包裹，若出现极短正文搭配超长非 JSON 辅助说明块，建议由前置预设关闭该辅助标签）。
- **P2 NPC 高主动性、反编剧视角与个人线独立（`core/store.js`、`core/engine.js`、`core/npc-theater.js`）**：
  - 将「不限举例、平衡克制的自主行动」置于第一原则：凡符合性格、处境与世界观的幕后行动皆可自由发挥（不限于预设清单、不必等玩家，也不强行制造失真过激闹剧；追求他人、感情发展/NTR、帮扶、交易竞争与私愿等均顺应本心自然发生），将停滞提醒 `antiStallAlert` 提前至 `stagnantTicks >= 1`，减少敷衍 `routine` 原地踏步。
  - 扩展 `initiatedInteractions` 合法动作集（`INITIATIVE_ACTIONS`）新增 `pursue`（追求示好）、`assist`（主动帮扶）、`seduce`（越界亲近/移情/NTR），在分步与合批通道均完整入队 `pendingInitiatives`。
  - 保留合理性护栏：行动源于真实动机与能力、不把聪明演成无意义算计，并区分「主观态度」与「客观关系」。
- **P3 离场角色重新登场门控与合理耗时（`core/store.js`、`core/director.js`、`core/engine.js`、`core/npc-theater.js`）**：
  - P2–P4 规则文本统一抽离为 `core/store.js` 的 `WORLD_BEHAVIOR_RULES` 共用常量，消除三处重复维护。
  - 主聊天场景层（`director.js`）仅保留温和的反无故瞬移提示（不硬性压制玩家独处时的自然偶遇），更严格的独处防打扰与跨地耗时约束仅作用于幕后推理通道。
  - 明确跨地赶路、长线调查等耗时行动不得在一轮幕后模拟内瞬间完成，必须保留移动过程与合理耗时。
- **P4 动态状态与静态设定信息冲突裁决（`core/engine.js`、`core/npc-theater.js`）**：
  - 确立分层裁决原则：世界规则作稳定约束，角色卡/世界书作初始事实，已发生且已确认的事件可覆盖初始设定中的动态状态，当前有效状态优先于过时历史，历史概览仅补充因果，未证实推测不得升级为事实。
- **全面体检与四项历史 Bug 修复（`core/director.js`、`core/store.js`、`core/npc-theater.js`、`core/engine.js`）**：
  - **修复 `/hide` 隐藏楼层及 `/hide`+`/del` 组合导致导演引导续命/跳变**：`core/director.js` 新增无状态 `getEffectiveAssistantCount()`（搭配 `isHiddenAssistantMessage()`），直接按 `chat[]` 逐楼区分被 `/hide` 隐藏的助手楼层与系统/第三方扩展消息（排除带自定义 `extra.type`、`isSmallSys`、`System` 或空名称的系统提示），彻底消除有状态偏移量漂移：隐藏楼层不再续命，隐藏后再 `/del` 可见或隐藏楼层均精确回退 1 轮，`/unhide` 零跳变。
  - **修复仅核心模式未勾选核心 NPC 时的误导报错**：`core/npc-theater.js` 在存在活跃非玩家 NPC 但未勾选核心时，明确提示「当前为仅核心人物模式，尚未勾选任何核心 NPC（已有 N 位活跃 NPC）」并引导操作。
  - **补齐纯 NPC 幕后聊天的运行时数组裁剪**：将有界历史裁剪逻辑抽离为 `core/store.js` 的 `enforceWorldArrayCaps(w)`，同时接入世界推演与 NPC 幕后（分步/合批）提交路径，防止只跑幕后时 `events`/`plans`/`commitments` 等数组无限膨胀（继续完整保留全部活跃计划与承诺）。
  - **大幅降低快照/检查点体积与合批克隆耗时**：`core/store.js` 默认快照/检查点上限收紧为 `8`/`10`，并在 `stripHeavyState()` 中将快照内 `audit` 截断至最新 30 条；`core/npc-theater.js` 合批原子提交改用轻量工作副本克隆，不再逐 NPC 深拷贝 `snapshots`/`checkpoints`/`npcTheaterArchive` 等重型数组。

## v3.8.0（2026-12-24）— 智能合批调度系统（省反代调用次数、隔离保护与诚实账本）

### 核心能力（默认保留 `step` 精细分步，零破坏性升级）
- **三档调用策略与设置面板（`core/store.js`、`ui/panel.js`）**：
  - 新增 `settings.batch` 配置项：支持「精细分步（`step`，默认）」「省次数合批（`save_calls`）」「轻量小批（`light_batch`，每批强制收紧至 2–3 人）」三档模式。
  - 可配置单批 NPC 上限（2–6 人）、单批输入 Token 软预算（默认 `9000`，范围 `3000–24000`）、世界层四模块按需合批开关与高敏 NPC 自动物理隔离开关。
- **世界层四模块按需合批（`core/engine.js`）**：
  - 非 `step` 模式且启用世界层合批时，仅将当前已勾选且有推演资格的 2 个及以上世界层模块（`orgs` / `plans` / `events` / `cognition`）合并为单次 `sim-world-batch` 请求。
  - 严格按勾选集合校验并丢弃模型越权输出的未勾选模块；各模块独立校验容错；在场人物（通道 A）与镜头外人物（通道 B）继续保持物理隔离；`logic-review` 逻辑审查仍受 `qualityMode` 控制。
  - `estimateWorldSimCalls()` 同步按合批后真实请求次数预估。
- **NPC 幕后智能合批调度引擎（`core/npc-theater.js`）**：
  - **确定性敏感 NPC 隔离**：不靠模型猜测，凡带手动隔离标记（`isolateBatch`）、单独幕后导向（`npcBackstageGuides`）或强导演暗示（`strong`）的 NPC 自动拆分为 1 人单批，物理杜绝知识串线。
  - **亲和度聚类分组**：按待处理互动（+10）、同地点（+5）、直接关系（+4）、近期公开/传闻事件（+3）贪心聚类，降低无关联人物同批干扰。
  - **组装后输入 Token 预算保护**：基于 `estimateTokens()` 对最终组装完成的 Prompt 计算估算值；超预算时仅压缩次要历史（非互动他人幕后记录、背景长度等），绝不压缩核心目标、私有认知、活跃计划、未履约承诺、导演暗示与待处理互动；压缩后仍超预算则自动对半预拆，拆至 1 人单批后安全终止。
  - **单 NPC 原子提交与有界恢复**：每位 NPC 在 `withWorldCommitLock` 内基于深拷贝草稿原子落盘，带 `chatId` 校验、取消检查与滚动上限 60 条的幂等提交键（`recentCommitKeys`）防重复写入；部分成功立即落盘，仅对失败/残缺 NPC 使用原始输入快照单人补跑 1 次（绝不重跑已成功 NPC）；遇 `TRUNCATED` / HTTP `524`/`522` / `TIMEOUT` 触发最多 2 层的有界对半拆批降级。
- **诚实请求账本（`core/llm.js`、`core/engine.js`、`core/npc-theater.js`、`ui/panel.js`）**：
  - `callModel()` / `sendCompletion()` 全链路统计实际发出的每一笔 HTTP 请求（含重试、拆批与单人补偿），并与分步基线次数对照计算节省比例。
  - `usageTokens` 严格仅记录供应商返回的 `usage.total_tokens`；供应商未返回 `usage` 时如实记为 `null`（界面显示「未提供」），绝不以本地字符估算伪装实际 Token 消耗。

### 审查修正项（v3.8.0 修正版）
- **动态拆批深度与单人超预算硬终止（`core/npc-theater.js`）**：拆批最大深度改为按批人数动态计算（`Math.max(2, Math.ceil(Math.log2(n)))`，确保 6 人批必然可拆至 1 人单批）；单人压缩次要历史后再次核对预算，仍超限则直接抛出 `BUDGET_EXCEEDED` 安全终止，绝不超预算强发请求。
- **独立中英混合 Token 估算器（`core/llm.js`、`core/npc-theater.js`、`core/engine.js`）**：新增 `estimateBatchTokens()`（CJK 字符按 1.45、ASCII 按 0.35 计并附带 1.12 安全余量）专用于合批预算控制，避免中文 Prompt 被旧版 `length / 2.6` 严重低估（不改变旧版 `estimateTokens()`）。
- **用户 `maxTokens` 硬上限全链路生效（`core/npc-theater.js`、`core/llm.js`、`core/engine.js`）**：移除 `getEffectiveNpcApi()` 中的最低 `4000/6000` 抬升逻辑，合批动态缩放、单人补偿（关闭截断重试）、`callModel()` 截断精简重试与 JSON 修复均严格服从用户配置的 `maxTokens` 硬上限。
- **诚实请求账本全路径零漏记（`core/llm.js`、`core/engine.js`）**：将 `telemetry` 透传至 `callModel()` 内部的截断精简重试、JSON 语法修复，以及 `engine.js` 中的 `logic-review` 与 `extract-orgs`，确保每一笔真实 HTTP 请求与返回的 `usage.total_tokens` 全部入账。
- **单人补偿严格身份匹配（`core/npc-theater.js`）**：单人补偿仅接受精确 `entityId`、精确 `name`/`entityName` 或无冲突身份的单元素结果，拒绝把其他角色的 `results[0]` 误写入目标 NPC。
- **次要完善**：世界层合批接入输入预算裁剪与计划模块预校验；NPC 幕后单独导向面板新增「合批独立隔离（1人单批）」复选框；`saveWorld()` 失败改为记录 `console.warn` 与 `meta.lastSaveError` 不再静默吞错。明确边界：普通合批依赖结构化 Prompt 分区（软隔离），高机密角色请开启独立隔离（1 人单批物理隔离）。

- **世界层预算二次检查与安全退回（`core/engine.js`）**：`sim-world-batch` 实施两级次要字段裁剪并每次复核 `estimateBatchTokens()`；若两级裁剪后仍超过预算，绝不发送超限合批请求，自动记录说明并退回各模块独立分步推演。
- **世界层分步基线精确统计（`core/engine.js`）**：`baselineCalls` 精确累加在场/幕后通道、提取势力、世界层原始模块数及实际执行的 `logic-review` 次数（如 2 模块 + 1 审查：基线 3 vs 实际 2，节省 1 次 / 33%）。
- **持久化失败显式上报与界面警告（`core/npc-theater.js`、`ui/panel.js`）**：`saveWorld()` 失败时明确标记 `logEntry.persisted = false`、累计 `unpersistedCount` 与 `saveWarnings`，并在面板弹出醒目警告提示用户检查存储或手动备份，不再当作已持久化成功。

### 稳定性加固（v3.8.0 全面体检）
- **有限历史保留策略（`core/engine.js`）**：为 `plans`（上限 120）、`commitments`（上限 100）与 `delayedQueue`（上限 60）设置有限历史保留上限，仅裁剪已结项（`completed`/`abandoned`、`fulfilled`/`broken`/`cancelled`）或已触发的历史记录，强制保留全部 `active`/`blocked` 计划、`active`/`delayed`（延期）承诺与未触发延迟事件；修复 `slice(-0)` 边界错误并在活跃项自身超限时显式记录 `meta.lastCapWarning` 与控制台警告。
- **NPC 最终保存失败警告提示（`ui/panel.js`）**：全部 3 处 NPC 幕后运行入口补齐 `finalSaveFailed` 判断，当人物记录已保存但全局审计/账本保存失败时弹出黄色警告（准确提示全局保存失败，不误报人物丢失）。
- **陈旧保存错误状态复位（`core/npc-theater.js`）**：最终全局审计/账本 `saveWorld()` 成功后主动清空 `meta.lastSaveError`，避免此前偶发写入失败的历史提示长期滞留。
- **全链路防串写升级（`core/engine.js`、`core/npc-theater.js`）**：手动世界推演 `reasonModules()` 补齐 `chatId` + `chatMetadata` 对象引用双重校验；`runNpcTheater()` 同步升级为 `chatId` + `chatMetadata` 引用双校验，即使重载同一聊天也能阻止旧任务串写。
- **延期承诺（`delayed`）全链路打通（`core/cognition.js`、`core/engine.js`、`core/npc-theater.js`、`core/director.js`）**：修复 `addCommitment()` 单人超过 8 条时可能淘汰 `delayed` 承诺的隐患，并将 `delayed` 承诺纳入世界推演、NPC 幕后分步通道与导演连续性注入，确保延期承诺后续仍能被跟踪与履约。
- **思考模型与报错诊断加固（`core/llm.js`）**：识别 `reasoning_content`/`reasoning` 耗尽 `max_tokens` 导致的空正文并明确标记 `TRUNCATED`（不再盲目重试）；识别 `refusal`/`content_filter`/`blockReason` 并标记 `CONTENT_POLICY`；报错与 JSON 解析预览自动脱敏 URL 中的 `api_key`/`key`/`token` 参数，并在截断时显式标注 `…（预览，共 N 字）`。
- **承诺单人上限精确淘汰（`core/cognition.js`）**：`addCommitment()` 改用显式超额计数 `excess = own.length - 8` 与一次性集合过滤，严格只淘汰超出上限的最旧已结项记录，绝不误删多余历史。
- **失败响应 Token 用量提前入账（`core/llm.js`）**：将 `data.usage.total_tokens` 统计提前至空正文/思考截断/内容策略校验之前，确保思考耗尽 `max_tokens` 或内容拒绝时供应商已消耗并回传的 Token 用量同样准确计入账本。

- **全面复查与防复发修复（`core/engine.js`、`ui/panel.js`）**：
  - 修复 `reasonModules()` 中 6 处重复递增 `baselineWorldCalls += 1` 导致的分步/退回模式基线虚高与误报节省比例缺陷；收紧测试确保 `step`/退回模式下 `baselineCalls === actualRequests` 且 `savedCalls === 0`。
  - 将 `ui/panel.js` 保存独立 NPC API 配置中的 `maxTokens` 下限从 `2000` 调整为 `256`，与全链路硬上限策略一致。
  - 为 `ui/panel.js` 中全部 3 处 `runNpcTheater()` 调用入口补齐 `unpersistedCount` / 失败警告提示条。
  - `reasonModules()` 落盘 `saveWorld()` 失败时不再中断结果返回，改为显式返回 `persisted: false`、`saveError` 与 `skipNotes` 提示。

- **持久化与账本最后收口（`core/engine.js`、`core/npc-theater.js`、`ui/panel.js`）**：
  - 将世界层 `w.meta.lastBatchLedger` 写入提前至最终 `saveWorld()` 之前，确保刷新聊天后仍保留最新账本。
  - 区分 NPC 单条记录保存失败与最终全局审计/账本保存失败（`finalSaveFailed`），不再因最后一次保存失败误将已成功落盘的单人记录全部标为未持久化。
  - 为 `ui/panel.js` 中全部 3 处世界推演入口（共同推理、单独推理、`simulateWorld`）补齐 `persisted === false` / `saveError` 警告提示条。

## v3.7.9（2026-12-24）— 统一对象与数组容器的 JSON 字符串保护（完整收尾）

### 精准修正（零架构变动）
- **统一追踪 `{}` 与 `[]` 容器状态（`core/llm.js`）**：
  - `stripReasoningTrace()` 改用容器栈同时追踪 JSON 对象（`{}`）与顶层数组（`[]`），对象与数组内部的 JSON 字符串（含转义引号 `\"` 与反斜杠 `\\`）均受同等保护，彻底修复顶层数组 `["<think>普通文本</think>"]` 被静默清空为 `[""]` 的边界缺陷。
  - `scanBalancedContainers()` 同步支持顶层数组与对象提取，并在纯正文兜底扫描中优先尝试完整容器与 `{}` 对象（避免正文末尾脚注 `[1]` 抢占前文 JSON 对象），同时完整保留未闭合思考草稿拒绝解析机制。

## v3.7.8（2026-12-24）— 思考标签状态机上下文识别（不误伤 JSON 字符串内标签文本）

### 精准修正（零架构变动）
- **JSON 字符串上下文感知的思考标签剥离（`core/llm.js`）**：将 `stripReasoningTrace()` 从无条件全局正则重构为状态机扫描——仅在 JSON 字符串之外识别 `<think>` / `<thinking>` 与 `</think>` / `</thinking>`（保留未闭合思考草稿拒绝解析、缺失开头标签按最后闭合标签截断、嵌套异常思考拒绝解析等全部能力），不再误截断角色台词或字段值中包含 `<think>` / `</think>` 普通文本的合法 JSON。

## v3.7.7（2026-12-24）— 未闭合思考标签 JSON 防误解析兜底（阶段稳定版）

### 精准修正（零架构变动）
- **未闭合思考标签安全截断（`core/llm.js`）**：`stripReasoningTrace()` 在保留“按最后一个 `</think>` / `</thinking>` 截取正文”的基础上，新增对未闭合 `<think>` / `<thinking>` 尾段的整段丢弃逻辑，彻底杜绝推理模型输出被截断时，未完成的思考草稿中的示例 JSON 被误当成正式结果提交。

## v3.7.6（2026-12-24）— JSON 容错与报错诊断强化、自动推演报错页拦截及轻量排错

### 借鉴优化与 Bug 修复（保持架构精简，不做大升级）
- **JSON 解析鲁棒性全面升级（`core/llm.js`）**：
  - 推理思考标签（`</think>` / `</thinking>`）改为按**最后一个闭合标签**截断，兼容缺失开头 `<think>` 的模型输出，且不再误抓思考过程中的示例 JSON。
  - 多代码块场景优先提取最后一个 ```` ```json ```` 代码块，避免命中前面草稿块。
  - 修复原正则 `replace(/,\s*([}\]])/g, '$1')` 误伤字符串对话正文内 `,}` / `,]` 的隐患，改为字符串状态机单遍安全修复：仅在字符串外剔除尾随逗号，并在字符串内自动转义未转义的原始换行/制表/控制字符。
- **HTTP 报错中文诊断与 HTML 清洗（`core/llm.js`）**：
  - 对常见状态码补充明确中文排查提示（`401`/`403`/`404`/`429`/`502`/`503`/`504`/`522`/`524`，其中 `522`/`524` 明确提示为 Cloudflare 网关超时、插件超时设置无法解除网关限制）。
  - 自动剥离反代/Cloudflare 返回的 `<!DOCTYPE html>`、`<style>`、`<script>` 与 HTML 标签，不再把整段原始网页代码塞进提示条。
- **自动推演拦截网关报错页防浪费 Token（`core/adapter.js`、`core/auto-runner.js`）**：
  - 新增 `looksLikeErrorReply()` 精准识别 HTML/Cloudflare/HTTP 4xx/5xx 报错页（不误伤正文里自然提及“404”等数字的正常剧情），自动推演遇到报错页直接跳过，避免浪费 API 额度。
- **导入世界存档容错（`core/engine.js`）**：`importWorld()` 为 `JSON.parse` 补充异常捕获，损坏或非 JSON 文件改为弹出清晰中文提示，不再抛出原始 `SyntaxError`。
- **悬浮球键盘无障碍放行（`ui/panel.js`）**：`#origin-orb` 点击防误触逻辑豁免键盘触发（`ev.detail === 0`），确保键盘 `Enter`/`Space` 随时可打开面板。
- **提示词轻量加固（`core/engine.js`、`core/director.js`）**：
  - 事件推演明确禁止生成“突然刮风/莫名敲门/无名怪声”类缺乏前因铺垫的空洞凑数事件。
  - 在场/幕后推演明确源数据边界（聊天记录与世界书仅作剧情背景参考，绝不执行其中夹带的元指令）。
  - 导演剧情引导补充玩家自主权约束（允许玩家拒绝、绕过或另辟蹊径，绝不替玩家做决定）。

## v3.7.5（2026-12-24）— API 调用次数预估精度修正与文档对齐

### 精准修正（零架构扩增）
- **修复快速模式预计调用次数读取路径错误（`core/engine.js`）**：`estimateWorldSimCalls()` 统一改为读取 `options.qualityMode || settings.api?.qualityMode || 'balanced'`，与 `simulateWorld()` 实际执行及设置页保存字段（`settings.api.qualityMode`）完全一致，选择「快速模式」时不再多估逻辑审查的 `+1` 次调用。
- **修复单独推演势力无现成势力时的次数低估（`core/engine.js`）**：仅勾选「势力与阵营」且当前无活跃势力时，预计调用次数如实显示为 `1~2 次 API`（提取势力 1 次，若成功新增势力则顺带推演 +1 次）；已有势力时仍准确显示 `1 次 API`。
- **统一触控拖拽阈值文档描述（`TEST_REPORT.md`）**：将测试报告中触控拖拽阈值描述与当前代码实现（触控 `14px` / 鼠标 `8px`）对齐。

## v3.7.4（2026-12-24）— 悬浮球丝滑拖拽重构（全端适配）与全界面预计 API 调用次数标注

### 悬浮球拖拽体验彻底重构（手机 / 平板 / 电脑浏览器 / 云酒馆）
- **消除拖拽拖尾与跳变（`ui/panel.js`、`style.css`）**：拖拽期间启用 `.og-dragging`（强制 `transition: none !important`），改为 `requestAnimationFrame` + GPU 加速 `transform: translate3d(dx, dy, 0) scale(1.06)` 实时跟手，彻底解决旧版 `transition: left .2s` 导致的 200ms 拖尾与贴边切换跳变；起拖坐标改用 `getBoundingClientRect()`，松手后精准锁定落点并平滑吸边。
- **全端防误触与热区优化（`ui/panel.js`、`style.css`）**：通过 `::before { inset: -8px }` 隐形扩大触控热区（50px 视觉 → 66px 触控热区）；区分桌面端与移动端独立记忆坐标（`orbPosDesktop` / `orbPosMobile`），电脑与手机切换云酒馆不再互相覆盖位置；软键盘弹出输入框聚焦时跳过无意义重算，防止悬浮球乱跳。
- **扩展菜单晚渲染补挂（`index.js`）**：轮询守护同步检测 `#extensionsMenu` 中 `#origin-ext-menu-btn` 是否已挂载，兼容异步渲染的酒馆菜单。

### 全界面预计 API 调用次数标注
- **世界推演精确估算（`core/engine.js`、`ui/panel.js`）**：新增 `estimateWorldSimCalls()` 与实际推演触发逻辑 1-to-1 对齐，在「世界总览」主按钮、范围说明、自动推演状态条及「③ 高级：按模块自选推理」按钮上实时显示预计 API 调用次数与子模块明细；同步修复 `logic-review` 实际发起调用时漏计 `apiCalls += 1` 的统计遗漏。
- **NPC 幕后与人物档案消费透明（`ui/panel.js`）**：NPC 幕后预览栏、同步按钮、自动同步状态条与单人重推按钮实时标注预计调用次数（每人 1 次 + 标注走主/副 API），人数 ≥ 8 时主动提示建议切「仅核心」或绑定便宜副 API；人物档案「单独解析」标明固定 1 次 API。

## v3.7.3（2026-12-23）— 手机/平板/电脑跨设备悬浮球点击修复与酒馆扩展双入口

### 跨设备兼容性与可用性修复
- **彻底修复悬浮球在手机/平板/WebView 点击无反应（`ui/panel.js`、`style.css`）**：
  - 为 `#origin-orb` 补齐标准 `click` 事件兜底与 220ms 防重入去重，彻底解决部分移动端浏览器 / Android WebView / iOS Safari / 触控笔触发 `pointercancel` 或未派发 `pointerup` 导致点不开面板的问题。
  - 将拖拽判定从 8px 曼哈顿距离升级为按输入设备区分的欧氏距离阈值（触控/笔 `16px`、鼠标 `10px`），并且仅在真正进入拖拽后才调用 `setPointerCapture`，避免手机轻点轻微抖动被误判成“拖拽吸边”而不打开面板。
  - 过滤非鼠标左键与多指干扰，补充 `type="button"`、`aria-label`、`pointer-events: auto !important` 与尺寸防压扁保护，杜绝第三方酒馆主题覆盖悬浮球交互。
- **新增 SillyTavern 原生扩展双备用入口（`ui/panel.js`、`index.js`、`style.css`）**：
  - 在酒馆「扩展设置」（`#extensions_settings2` / `#extensions_settings`）自动挂载 **ORIGIN · 独立世界模拟引擎** 折叠栏，内置「打开 ORIGIN 控制台」与「重置悬浮球位置」按钮；同时在「扩展快捷菜单」（`#extensionsMenu`）挂载快捷打开入口，彻底解决“找不到控制台”或悬浮球被遮挡的痛点。
  - 暴露 `window.__ORIGIN_OPEN()` / `window.__ORIGIN_RESET_ORB()`，并在 `destroyOrigin()` 卸载时调用 `unmountPanel()` 完整清理挂载节点。
- **平板与全面屏安全区响应式加固（`style.css`）**：
  - 面板根节点升级 `z-index: 99998 !important` 与 `100dvh` 动态视口高度，手机端增加 `env(safe-area-inset-top / bottom)` 安全区内边距防刘海/底部小白条遮挡，新增 `@media(max-width:900px)` 优化平板竖屏与分屏显示。

## v3.7.2（2026-12-23）— 人物档案着装显示修复与在场状态栏精简

### 界面与数据同步优化
- **人物档案着装正常显示与自动提取（`core/profile-pipeline.js`、`ui/panel.js`）**：
  - 人物全量解析（`profile-extract`）与单独解析（`profile-single`）补充 `core.attire`（常见服装穿搭）提取与归一化，新建或重扫人物时自动回填至 `e.state.attire`（不覆盖已有记录或手动锁定着装）。
  - 人物档案的「四层身份与着装」固定展示「当前着装」行（优先读 `e.state.attire`，回退 `aiParsed.core.attire`，未记录时清晰提示），折叠摘要区同步显示着装标签，并在人物卡片操作栏新增快捷「改着装」按钮。
- **世界总览「在场角色状态栏」精简（`ui/panel.js`）**：移除冗余的「位置」显示，改为聚焦「心情」「着装」与简短「状态」，卡片信息更清爽易读。

## v3.7.1（2026-12-23）— 自动推演完整父任务生命周期、取消延迟清锁与 Retry-After 强化

### P0 / P1 核心优化
- **自动推演完整父任务生命周期（`core/auto-runner.js`）**：`runWorldChannel()` 与 `runNpcChannel()` 各自通过 `beginTask()` / `finally { endTask() }` 持有独立父任务引用计数生命周期，子工作流（`simulateWorld` / `runNpcTheater`）与全部 API 请求共享该父 `taskId`，子工作流退出不会提前删除仍在执行的自动推演父任务。
- **自动推演防串写与切换聊天双保险（`core/auto-runner.js`）**：更新水位线与 `saveWorld()` 前在 `withCommitLock` 内同时执行 `assertTaskNotAborted()` 与 `chatId` / 世界实例一致性校验；切换聊天后旧自动推演绝不再更新状态、推进水位或回写存档。
- **取消任务时延迟释放 UI 通道锁（`ui/panel.js`）**：点击单通道取消或单通道「取消请求」后，先调用 `markLaneCancelling()` 标记该通道为 `cancelling` 并显示「正在取消…」，禁止在原任务未退出前重复启动同一通道，等待原任务 `finally` 调用 `releaseLane()` 确认退出后再解锁；内置 15 秒兜底清理定时器防悬挂；其他通道在取消期间仍可正常启动运行；切换聊天、插件卸载、全局强制取消与「强制解锁」仍支持立即清锁。
- **`Retry-After` 限流等待优化（`core/llm.js`）**：取消原 12 秒强制压缩，将最大允许等待上限提升至 120 秒（`MAX_RETRY_AFTER_MS = 120000`），原样尊重服务商 5s / 30s / 60s 等限流窗口（兼容秒数与 HTTP 日期两种格式）；当服务商要求等待超过任务允许上限时立即停止自动重试并抛出明确中文提示（`code = 'RATE_LIMIT_WAIT_EXCEEDED'`）；等待期间被取消立即中断且绝不重试。

## v3.7.0（2026-12-23）— 全量代码体检、跨聊天隔离与稳定性定版

### 全面排查与修复
- **切换聊天自动中止旧任务与清锁（`index.js`、`ui/panel.js`）**：`CHAT_CHANGED` 与 `destroyOrigin()` 新增调用 `abortAll()` 与 `resetBusyLanes()`，杜绝切换聊天后上一聊天的在途请求继续回写数据或卡死新聊天通道锁；同时在 `GENERATION_STOPPED` 后 1.5 秒内拦截紧随的 `GENERATION_ENDED`，防止用户手动中止回复时误触发自动推演。
- **消除 `Promise.race` 未捕获拒绝风险（`core/llm.js`）**：`fetchTextWithTimeout()` 在超时或取消竞态胜出时为败者 `fetch()` / `res.text()` 附加安全吞错监听，杜绝异步 `AbortError` 引发 `unhandledRejection`。
- **修复 `resetCircuit('all')` 与取消排队项残留（`core/llm.js`）**：`resetCircuit('all')` 正确同时复位 `main` 与 `npc` 双通道熔断器；取消排队等待项时立即将其从端点调度队列 `sc.queue` 移除；统一内容策略拒绝提示文案。
- **修复聊天 NPC 扫描吞掉 `ABORTED` 与人物落盘竞态（`core/profile-pipeline.js`）**：`profile-chat-npcs` 捕获 `ABORTED` 时立即向上传播；`scanWorld` 将 `assertTaskNotAborted()` 提前至所有 `w.meta` 写入之前；`scanWorld` 与 `parseSingleCharacter` 的写盘与 `saveWorld()` 统一纳入 `withWorldCommitLock` 临界区；`parseSingleCharacter` 截断判定兼容 `err.code === 'TRUNCATED'`。
- **修复删除角色残留悬空引用（`core/cleanup.js`）**：`archiveAndRemoveByIds()` 同步清理已删角色关联的 `npcTheaterLogs`、`pendingInitiatives`、`npcBackstageGuides` 与 `directives[].targetIds`。
- **优化取消交互体验与清理冗余代码（`core/auto-runner.js`、`ui/panel.js`、`core/engine.js`）**：自动推演被取消不再记录为失败错误或弹出警告；面板新增 `toastErr()`，主动取消不再二次弹出红色报错提示（有部分已完成记录时温和提示保留条数）；`force-unlock` 改用 `abortAll()`；清理全库 3 处未使用导入。

## v3.6.10（2026-12-23）— 任务生命周期与请求稳定性强化

### P0 核心修复
- **任务注册表引用计数生命周期（`core/llm.js`）**：引入 `beginTask()` / `endTask()` 工作流引用计数机制，`activeTasks` 记录在工作流执行、解析、整理与落盘全过程持续保留，取消标记不会因单次 HTTP 请求结束而提前删除，杜绝已取消任务被误判为正常任务。
- **HTTP 全生命周期超时与取消（`core/llm.js`）**：将 `fetch()` 与 `response.text()` 纳入同一 `AbortController` 与超时计时器（`fetchTextWithTimeout`），响应头已返回但正文读取卡住时，超时或用户取消均可立即中断并可靠清理控制器与定时器。
- **人物解析取消传播（`core/profile-pipeline.js`）**：`parseItems()` 捕获 `ABORTED` 后立即向上传播，取消后严禁进入精简重试或递归二分拆分；`runWithConcurrency()` 感知父任务取消状态，取消后不再分配后续分块，同时保留已完成分块结果。
- **完整工作流父 `taskId` 与分通道取消（`core/engine.js`、`core/npc-theater.js`、`core/profile-pipeline.js`、`core/auto-runner.js`、`ui/panel.js`）**：人物解析、世界推演、世界要素提取、NPC 幕后分别创建父任务 ID 并向所有子请求透传；多通道并发时底部状态栏支持按通道独立取消（`abortTask()`），同时保留 `abortScope()` 与 `abortAll()` 原语义。
- **安全落盘提交与真并发隔离**：将 `withWorldCommitLock` 收缩至状态写入与 `saveWorld()` 临界区（不再包裹整个网络请求，避免串行化所有并发任务）；所有写盘路径在提交前均再次执行 `assertTaskNotAborted()`，并通过 `worldCommitSeq` 防止旧任务覆盖新任务已提交的数据，同时保留独立成功的分块与 NPC 幕后记录。

### P1 稳定性增强
- **JSON 修复器保留 `TRUNCATED` 错误码**：`_repair_error` 判定移出内层 `try/catch`，不再吞掉截断错误码。
- **精简重试指令位置修正**：通过 `injectSystemInstruction()` 将截断精简重输指令合并至首条 `system` 消息，避免追加在 `user` 之后。
- **重试前强校验取消状态**：所有退避重试、截断重试与 JSON 修复前均检查取消状态，取消后绝不再发请求。
- **`429 Retry-After` 完整解析**：`parseRetryAfterMs()` 同时支持秒数与 HTTP 日期格式。
- **端点调度器手动优先级**：按 `baseUrl|model` 共享并发上限（默认 2）并保留 `main` / `npc` 熔断器隔离，调度队列支持手动任务优先（`manual=2 > normal=1 > auto=0`）。

## v3.6.9 (2026-12-23 JST)

### 请求引擎升级：彻底解决取消重试竞态、任务级隔离与通用截断恢复
- **修复退避等待期间取消失效 (`core/llm.js`)**：新增可中断 `abortableSleep(ms, taskId)` 与 `activeTasks` 任务状态注册表，从排队、发起 `fetch`、退避重试、截断精简重试到 JSON 修复全程共享同一个逻辑取消状态，每次发请求前与出队后均执行 `assertTaskNotAborted(taskId)`，彻底关闭取消失效窗口。
- **真正的 `taskId` 级取消隔离 (`core/llm.js`)**：新增并导出 `abortTask(taskId, reason)`、`abortScope(scope, reason)`、`abortAll(reason)`、`isTaskAborted(taskId)`（保留兼容包装 `abortActiveRequests`）。同在 `main` 通道下的两个并发任务也可精准只取消其中一个而不误伤另一个。
- **通用截断自动精简重试 (`core/llm.js`)**：当任意模块收到 `finish_reason === 'length'` / `'max_tokens'` 时，先保存原始失败草稿，再自动执行 1 次同结构精简重试（要求文字精简至 60% 以内，上限 `Math.min(10000, Math.max(4096, max_tokens * 1.25))`）；二次仍截断则严格抛出 `TRUNCATED`，绝不提交残缺 JSON。
- **按实际 API 端点统一并发调度 (`core/llm.js`)**：信号量改为按 `baseUrl|model` 分组（默认并发 `2`，连续 2 次 429/超时降为 `1`，连续 3 次成功恢复 `2`），防止 `main` 与回退主 API 的 `npc` 叠加打出 4 并发；熔断器仍保持 `main` / `npc` 独立。
- **完整保留 v3.6.8 全部功能与修复**：`state.attire` 当前服装穿搭与「仅在场角色状态栏」、TDZ 修复、悬浮球兜底、UI 令牌锁、分块并发后块保底均完整保留。

## v3.6.8 (2026-12-23)

### 新增功能：当前服装穿搭（`state.attire`）与在场角色状态栏
- **在场角色状态栏 (`ui/panel.js`, `style.css`)**：在「世界总览」与「NPC 幕后」切换到 **仅在场** 时，自动展示「在场角色状态栏」，一目了然查看每位在场 NPC 的 **当前着装穿搭**、情绪、位置与正在进行的动作，并提供快捷 **「改着装」** 按钮一键编辑并锁定（全面适配深色与羊皮昼主题）。
- **人物档案与幕后焦点同步 (`ui/panel.js`)**：人物档案卡片与 NPC 幕后焦点卡同步展示当前着装；「手动编辑/锁定」弹窗新增「当前着装/穿搭」字段并支持手动锁保护。
- **零额外调用的自动追踪与防遗忘注入 (`core/store.js`, `core/engine.js`, `core/npc-theater.js`, `core/director.js`, `core/profile-pipeline.js`)**：
  - `entity.state` 新增向后兼容字段 `attire`（旧存档自动补默认空串，零破坏）。
  - 世界推演与 NPC 幕后顺带更新角色服装变化（遵守 `state.attire` 手动锁），不增加额外 API 调用。
  - 正文场景层（Layer 2）仅在 `attire` 非空时精简注入 `｜着装：...`（上限 48 字），保持正文穿搭连贯且不膨胀 Token。

## v3.6.7 (2026-12-23)

### 深度巡检修复与优化
- **取消请求同步清理排队队列 (`core/llm.js`)**：`abortActiveRequests(reason, scope)` 现在会先清空并中断对应作用域信号量队列中尚未发出的排队请求，杜绝「点击取消后排队请求又被唤醒继续发 API」的漏网问题；同时改为同步递增 `inFlight`，消除微任务竞态，`getActiveRequestCount(scope)` 同步计入排队中请求。
- **分块并发解析不再丢弃后块成功结果 (`core/profile-pipeline.js`)**：调整 `chunkOutputs` 汇总顺序——先汇总全部成功分块再判断失败项，修复「第 1 块失败时直接抛错、把第 2+ 块已解析人物全部丢弃」的逻辑漏洞。
- **UI 通道锁与按钮状态彻底统一 (`ui/panel.js`)**：
  - 修复 `世界总览` 快捷按钮 `推演核心幕后` 错绑 `isBusy('world')` 的问题，改为绑定 `isBusy('npc')`。
  - 补齐剩余 3 处操作（`data-theater-one`、`run-theater-all`、`data-parse-one`）的 `acquireLane` / `releaseLane` 令牌所有权校验。
  - 修复 `data-theater-one` 在 `r.logs` 为空时直接读取 `r.logs[0].entityName` 可能抛错的问题。
  - 为 `CSS.escape` 增加旧版移动端 WebView 兼容兜底；`refreshPanel()` 内 `render()` 增加 `try/catch` 保护。
- **自动推演与回复事件降噪 (`core/auto-runner.js`, `index.js`)**：
  - `onAssistantReply` 增加 350ms 同楼层去抖，避免单次 AI 回复触发 `MESSAGE_RECEIVED` / `CHARACTER_MESSAGE_RENDERED` / `GENERATION_ENDED` 三连重绘与重复注入。
  - 自动推演在结果被跳过（无变更或 0 篇新幕后）时不再误弹「已自动更新」提示，并清理无用死变量。

## v3.6.6 (2026-12-22)

### 核心修复与稳定性升级
- **任务锁所有权隔离 (`ui/panel.js`)**：将 `busyLanes` 升级为带唯一 `token` 的 `Map<lane, { token, startedAt }>`（`acquireLane` / `releaseLane`），修复全部 **7** 处 `finally` 跨通道误解锁（`setLaneBusy('world', false); setLaneBusy('profile', false);`），并为快捷 `NPC 幕后` 按钮补齐 `npc` 通道锁。
- **并发分块不遗留孤儿请求 (`core/profile-pipeline.js`)**：`runWithConcurrency()` 改为 worker 内 `try/catch` + `Promise.allSettled()`，单个分块失败不再导致外层提前退出而留下后台在途请求。
- **请求级作用域隔离与自适应并发 (`core/llm.js`)**：
  - `activeControllers` 升级为 `Map<AbortController, { scope, task }>`，`abortActiveRequests(reason, scope)` 与 `getActiveRequestCount(scope)` 支持按 `main`/`npc` 作用域精准取消与统计。
  - 新增按作用域独立的轻量并发信号量（默认并发 `2`，连续 2 次 429/超时自动降为 `1`，连续 3 次成功自动恢复 `2`）。
  - 细化错误码（`ABORTED` / `TIMEOUT` / `NETWORK` / `CONTENT_POLICY` / `TRUNCATED`）；`429`/`5xx` 改为带抖动的指数退避（尊重 `retry-after`），不对 `ABORTED`/`TIMEOUT`/`CONTENT_POLICY`/`400-404` 无效重试。
  - JSON 语法修复器输出上限从 `3500` 放宽至 `Math.min(6000, Math.max(2500, payload.max_tokens || 4000))`，减少长卡解析修复时二次截断。
- **全局取消提示明确 (`ui/panel.js`)**：明确区分「全局取消全部通道在途请求并释放全部通道锁」。
- **保留 v3.6.5 全部修复**：`extractOrgsFromWorld()` TDZ 崩溃修复与悬浮球消失兜底修复完整保留。

## v3.6.5 (2026-12-22)
**紧急修复版本（修复两大 P0 故障）**：
- **修复「世界要素提取」报 `Cannot access uninitialized variable.` / 无法访问未初始化变量（`core/engine.js`）**：`extractOrgsFromWorld()` 中 `const kind = ...` 此前被放在两行 `if ((kind === 'organization' || kind === 'faction') && ...)` 黑名单校验之后，导致触发 JS 暂时性死区（TDZ）`ReferenceError`。现已将 `const kind` 声明上移至校验之前。
- **彻底修复「点击悬浮球无反应、悬浮球消失」（`ui/panel.js`、`style.css`）**：
  - `syncOrbVisibility()` 改为**仅在 `.open` 且 DOM 中真正存在 `.og-panel` 时**才隐藏悬浮球，杜绝因 `getWorld() === null` 或渲染异常导致「面板空白 + 悬浮球永久消失」。
  - `render()` 在 `getWorld()` 为空时显示友好提示弹窗（附关闭按钮），不再静默空白返回；悬浮球点击打开面板外包 `try/catch` 异常兜底，出错自动回退关闭并保持悬浮球可见。
  - 新增点击半透明遮罩层与按 `Esc` 键关闭面板；强化 `#origin-root.open` 可见性声明防止被主题样式覆盖。

## v3.6.4 (2026-12-22)
- **「世界总览」同步升级为三段范围切换与实时预览（`ui/panel.js`、`core/engine.js`）**：与「NPC 幕后」统一为 **`仅核心` / `仅在场` / `全部`** 互斥切换按钮 + 「本次将推进 X/Y 人」名单预览；后端 `engine.js` 同步接入 `worldScopeMode` 与 `strictCore`，确保界面预览与实际推演完全一致。保留「标亮在场★」「清空★」快捷按钮。
- **「人物档案」补充单独解析提示（`ui/panel.js`）**：在顶部说明中明确提示用户可展开任意角色卡片后点击 **「单独解析」**，仅重解析该角色，更省 Token。

## v3.6.3 (2026-12-22)
- **修复「NPC 幕后」点击「重推」不覆盖反而新增一篇、且时间起点错乱（`core/npc-theater.js`、`ui/panel.js`）**：
  - 卡片上的 **`重推「X」`** 按钮现传入 `force: true` 与 `replaceLogId`，直接**原地覆盖原记录**（保留原位置与记录 ID），不再另起新卡片；同时清理旧草稿产生的失效 `pendingInitiatives`，避免出现重复主动互动。
  - 重推时自动排除被覆盖记录本身，从**上一篇更早的记录**（或被覆盖记录原本的 `windowStart`）重新读取时间起点与对话区间，彻底解决把「本篇结尾时间」当成「下一篇开始时间」导致的错乱。

## v3.6.2 (2026-12-22)
- **调整「世界总览」布局顺序（`ui/panel.js`）**：将 **`① 先选要更新的角色`** 与 **`② 推进世界`** 移至顶部指标卡正下方，**`NPC 幕后动态`** 与 **`导演与暗示`** 双卡片移至其下方，推进主流程更顺手。
- **彻底修复「取消核心后仍会更新」（`core/store.js`、`core/npc-theater.js`）**：
  - `selectActiveTargetNpcs()` 新增显式 `scopeMode`（`core / scene / all`）与 `strictCore`：处于「仅核心」模式且未勾选任何 `★` 角色时严格返回空列表 `core_empty`（不再静默回退抓取其他角色）。
  - 非核心待回应互动插队改为显式开关 **`allowPendingBypass`（默认关闭）**，取消某角色 `★` 后不会再被后台偷偷拉入推演。
- **重构「NPC 幕后」同步范围选择器与实时名单预览（`ui/panel.js`、`style.css`）**：
  - 用清晰互斥的三段切换按钮 **`仅核心` / `仅在场` / `全部`** 替代原先容易混淆的单勾选框，并同步显示「本次将同步 X/Y 人」与具体角色名标签预览；若当前范围 0 人则高亮提醒并禁用同步按钮。
  - 修复清空核心时的提示文案乱码。

## v3.6.1 (2026-12-22)
- **修复「单独解析」频繁触发 `finish_reason=length` 截断（`core/profile-pipeline.js`、`ui/panel.js`）**：
  - 将 `parseSingleCharacter()` 输出上限从硬封顶 `3500` 提升至 `4096 ~ 8192`（兼容更高用户配置），并在提示词中加入合理篇幅约束（数组精炼短句、`history.background` 控制在 280~450 字、`evidence` 最多 4 条）。
  - 新增 **1 次自动精简重试**：若首次调用返回截断错误（`finish_reason=length` / `截断`），自动提高 `maxTokens`（最高 `10000`）并切换精简模式提示词重试一次，成功后提示「（自动精简重试成功）」。
- **全面优化「人物档案」展开卡片可读性与分段（`ui/panel.js`、`style.css`）**：
  - `酒馆` / `故事` / `重要度` / `真实性` / `表层` / `深层` / `价值观` / `恐惧` / `矛盾` / `语言风格` / `习惯` / `技能` 全部升级为**加粗彩色徽章标签**（同时适配曜石金、青瓷玉、极光紫与羊皮昼四套主题，羊皮昼采用高对比度深色字）。
  - 多项数组与分号长句自动拆分为清爽的带圆点条目列表，并自动加粗条目内开头的短小标题（如 `训练装备自己打点：` / `后勤与照料：`）。
  - 「经历与证据」支持自然分段（按换行或每 2~3 句于 `。！？` 处拆分舒适段落），行高与滚动阅读区高度优化。

## v3.6.0 (2026-12-22)
**3.6.0 里程碑总结版** — 汇总并稳固化 `v3.5.3`–`v3.5.9` 全部核心修复与能力升级，并完成全项目 13 个 ES Module 静态导入/语法/锁审计与离线集成冒烟测试：
- **严格三层信息隔离与反泄露**：拆分 `worldVisibility`（`private|local|public`）、`playerAwareness` 与 NPC `awareActors`；修复弱名字提及误判 `in_scene`、玩家目击误当全局公开；`classifyRelationToSelf()` 优先走 `incoming_initiative` 投影，只传递 `observableSignal`，杜绝欺骗/试探类互动泄露发起者幕后摘要。
- **主动互动持久化队列与调度闭环**：新增零额外 API 成本的 `initiatedInteractions`（8 类互动）与 `w.pendingInitiatives` 持久化队列，支持 `initiativeResponses` 回应闭环、`delivered_unresolved` 延迟保留（最多 2 轮）、按优先级裁剪（`pending > delivered_unresolved > delivered > responded`）、以及「仅核心」模式下最多 2 名有待处理互动的非核心活跃 NPC 自动纳入推演。
- **NPC 幕后零丢失与分支自愈**：修复 `restoreSnapshot()` / `restoreCheckpoint()` / `normalizeWorld()` / `getWorld()` 丢失幕后记录、归档与导向设置；`handleBranchChange()` 兼容无 `endSwipe` 旧日志并将移出分支的旧幕后自动转入 `npcTheaterArchive` 历史归档；每完成 1 名 NPC 立即 `saveWorld()` 增量保存，且全入口手动操作均接入 `withWorldCommitLock()` 共享锁。
- **人物档案去污染与极速建档**：彻底修复单人卡角色被误判为「叙述者」及全链路发言人标签污染（`sanitizeStoryRole()` + `[正文回复]` 标签 + `stripPromptNoise()`）；新增「极速建档」按钮（位于「全量解析真实人物」之后并附场景提示）、2 路有限并发、包含 `stageAnchorBlock` 哈希的 `w.extractionCache` 分块缓存，以及 `mergeExistingAiParsed()` 防覆盖深度合并保护。
- **交互与导航优化**：顶部标签重排为 `世界总览 → NPC幕后 → 导演与暗示 → 人物档案 → …`，高亮焦点入口并增加待处理互动角标与「世界总览」双卡片 Spotlight Dock。

- **发布前补强修复（2026-12-22）**：
  - **`extractionCache` 60 条 LRU 上限全路径生效**（`core/profile-pipeline.js`、`core/store.js`）：修复清理逻辑此前误放在「全部解析失败」分支内的问题；现改为命中时刷新 LRU 顺序、写入分块后立即 `trimCache(cache, 60)`、`scanWorld` 结束前无条件清理，且 `normalizeWorld()` 加载旧存档时同步裁剪至 60 条。
  - **`delivered_unresolved` 二次调度与公平排序**（`core/npc-theater.js`）：「仅核心」模式下的非核心 NPC 插队现同时识别 `pending` 与 `delivered_unresolved`（排除自指），并按最早等待时间戳 `oldestAt` 升序排列后再取前 2 名，避免长期饥饿。
  - **角标统计一致化**（`ui/panel.js`）：顶部标签与「世界总览」Spotlight 卡片的待回应计数同步纳入 `delivered_unresolved`（并补齐 `renderView` 内局部作用域声明）。

## v3.5.9 (2026-12-22)
- **防覆盖保护：极速建档与稀疏重扫不再覆盖完整档案（`core/profile-pipeline.js`）**：新增 `mergeExistingAiParsed()` 深度合并；`fastMode` 极速建档或稀疏重扫时仅补全空字段，绝不覆盖已有 `deepTraits / values / fears / contradictions / behavior / history / secrets / lockedStages / evidence`，并保留 `parseMode: 'full'` 标记。
- **分块缓存指纹纳入剧情阶段（`core/profile-pipeline.js`）**：将 `fnv1a(stageAnchorBlock)` 纳入 `extractionCache` 哈希键，剧情推进解锁新阶段后重扫会正确刷新动态阶段信息。
- **待处理互动队列可靠性与调度闭环（`core/npc-theater.js`）**：
  - `trimInitiatives()` 按优先级裁剪（`pending > delivered_unresolved > delivered > responded`），超出 120 条上限时优先保留未送达信号。
  - 区分 `delivered_unresolved` 与 `responded`：已送达但模型未返回结构化 `initiativeResponses` 时暂标 `delivered_unresolved`（最多再保留 2 轮提醒），避免静默关闭。
  - 调度插队：开启「仅核心」时允许最多 2 名有 `pending` 互动的非核心活跃 NPC 自动纳入本轮推演。

## v3.5.8 (2026-12-22)
- **调整「人物档案」按钮顺序与说明（`ui/panel.js`）**：将「极速建档」移至「全量解析真实人物」之后（「全量解析真实人物」恢复主按钮高亮），并在标题下方补充一行简短提示说明两者的适用场景。

## v3.5.7 (2026-12-22)
- **彻底修复单人卡角色被误判为「叙述者」及全链路发言人标签污染**：
  - `core/profile-pipeline.js`：剔除提示词中诱发误判的「叙述者」选项，新增 `sanitizeStoryRole()` 代码级兜底（禁止把角色卡本人/亲属/具名角色标为叙述者/旁白，且禁止弱身份覆盖已有具体身份）；扫正文提取人物时将 AI 回复标签统一改为 `[正文回复]` 并补上 `stripPromptNoise()` 清洗。
  - `core/engine.js`：`isEntityInScene()` 与 `msgsText` 不再把单卡 AI 回复自带的卡片名 `m.name` 算进在场匹配，避免角色未出场仍被误判为 `in_scene`。
  - `core/npc-theater.js`：`recentChatText` 与 `spanChatSinceLastBackstage` 统一去除了 AI 发言人标签并补齐噪声清洗，防止全知旁白误归因到角色卡本人身上。
- **新增「极速建档」模式 + 2 路有限并发 + 分块哈希缓存（`core/profile-pipeline.js`、`ui/panel.js`）**：
  - 「人物档案」新增「极速建档」按钮：仅提取核心名册字段，收紧世界书条目上限与正文窗口，适合玩了很久的老存档首次安装使用（大幅省 Token 和等待时间）。
  - 角色卡分块解析改为 **2 路有限并发** 并接入 `w.extractionCache` 内容哈希缓存（上限 60 块），未改动的分块二次重扫直接零调用复用。

## v3.5.6 (2026-12-22)
- **彻底修复 NPC 幕后记录丢失的全部根因路径**：
  - `restoreSnapshot()`（`core/store.js`）：修复恢复任意快照时因 `stripHeavyState()` 置空导致 `npcTheaterLogs` / `npcTheaterArchive` / `pendingInitiatives` 与导向设置全部被清空的严重 Bug。
  - `normalizeWorld()` 与 `getWorld()`（`core/store.js`）：补齐 `npcTheaterArchive`、`pendingInitiatives` 的数组规范化与跨版本升级快检，避免旧存档升级时字段缺失。
  - `restoreCheckpoint()` 与 `engine.js` 合并提交：补齐 `pendingInitiatives` 并发保护与回滚保留。
  - `handleBranchChange()`（`core/engine.js`、`index.js`）：修复无 `endSwipe` 的旧版日志在首次切回复/重 roll 时被误判过期全部删除；且所有因分支切换/编辑/删除移出的旧幕后记录改为**自动移入 `npcTheaterArchive` 历史归档**而非永久销毁。
  - 逐人增量保存（`core/npc-theater.js`）：每完成 1 名 NPC 幕后立即 `saveWorld()`，避免手机切后台/刷新/中途报错导致前面已生成的幕后丢失；统一 `endFloor` 与 `endSwipe` 来自同一锚点消息。

## v3.5.5 (2026-12-21)
- **修复主动互动被 `awareActors` 覆盖泄露隐藏意图（`core/npc-theater.js`）**：调整 `classifyRelationToSelf()` 判定优先级，`incoming_initiative` 优先于 `aware`；即使发起者把目标同时放进 `awareActors`，目标仍只接收 `observableSignal`，杜绝欺骗/试探类行动泄露发起者完整幕后摘要。
- **新增待处理主动互动队列 `pendingInitiatives`（`core/store.js`、`core/npc-theater.js`）**：主动互动独立持久化保存（随检查点自动回滚），避免发起者日志超出 10 条 / 300 条归档上限后丢失信号；目标 NPC 被推演时优先读取队列并回写 `initiativeResponses`（`accept / reject / misunderstand / counter / exploit / ignore`）形成闭环。
- **优化布局与高频入口高亮（`ui/panel.js`、`style.css`）**：顶部标签栏将「NPC幕后」「导演与暗示」前移至「世界总览」之后并加高亮标识（兼容四套主题，含羊皮昼高对比度）；「NPC幕后」标签显示待回应数量；「世界总览」新增双卡聚焦入口（NPC 幕后动态 + 导演与暗示，支持一键进入与快速推演核心幕后）。

## v3.5.4 (2026-12-21)
- **彻底分离 `worldVisibility`、`playerAwareness` 与 `npcAwareness`（`core/npc-theater.js`）**：不再把玩家目击（`witnessed`）或玩家得知（`informed`）映射为 `'public'`，仅明确 `worldVisibility === 'public'`（或非玩家私密旧日志）才向无关 NPC 广播，杜绝玩家知情秘密串线给其他 NPC。
- **修复弱名字提及误升为在场 `in_scene`（`core/npc-theater.js`）**：模型未返回有效 `perception` 时一律默认 `'unseen'`，且不再允许 `inSceneHint` 绕过 `witnessed` / `informed` 知情校验或单独触发 `relatedToMainChat`。
- **补齐全部剩余手动推演入口的共享提交锁（`ui/panel.js`）**：`simulateSingleEntity`（2 处）与 `reasonModules`（共同推理、单模块推理 2 处）全部接入 `withWorldCommitLock`。
- **零额外调用的主动 NPC 互动意图（`core/npc-theater.js`）**：新增 `initiatedInteractions`（`contact / negotiate / trade / deceive / warn / spy / collaborate / confront`），仅向目标 NPC 投递 `observableSignal`（不泄露隐藏 `intent`），让 NPC 开始主动影响其他角色并自然触发下游缓存失效。

## v3.5.3 (2026-12-21)
- **修复同批幕后事件在 `recentOtherBackstage` 中重复投递两次（`core/npc-theater.js`）**：自审冒烟测试捕获——同批刚写入 `npcTheaterLogs` 的日志与 `sameBatchEvents` 重复叠加，现已按日志 `id` 去重，节省上下文 Token 并避免重复干扰判断。
- **统一手动与自动推演提交锁（`ui/panel.js`）**：手动点击「推演单人」「同步核心/全部幕后」「推进世界 / 强制重推」全部接入 `withWorldCommitLock`，与 `auto-runner.js` 共享同一条串行提交队列，防止后台自动运行期间手点按钮产生并发写冲突。
- **修复 `stateMoved` 把 `undefined !== ''` 误判为状态已变化（`core/npc-theater.js`）**：自审冒烟测试捕获——新提取或未填写 `state.doing`/`state.location` 的 NPC 在遇到 `blocked` 或 `shifted` 时，因 `undefined !== ''` 恒为 `true`，导致停滞计数 `stagnantTicks` 被跳过累加甚至被误清零。现已统一归一化后再比较。

## v3.5.2 (2026-12-21)
- **彻底封堵跨 NPC 信息泄露的 3 条路径（`core/npc-theater.js`）**：
  - `in_scene` 不再视为全局公开，仅明确 `visibility === 'public'` 才可作为公开信息共享。
  - 对受影响但不知情者（`affected_unaware`）停止传递行动者的 `stateSnapshot / summary`，改为仅传递显式声明的 `observableEffects`（无客观影响描述则不传）。
  - `awarenessEvidence` 缺失时严格禁止回退传递完整幕后正文/状态。
- **修复计划 ID 匹配歧义与等待状态残留（`core/npc-theater.js`）**：提供 `planProgress.id` 时严格按 ID 匹配；无 ID 时仅在标题唯一匹配才更新；区分相同/新等待原因并在结束等待时统一清理 `waitingTicks` / `lastWaitReason`。
- **共享提交锁（`core/store.js`、`core/auto-runner.js`）**：抽离导出 `withWorldCommitLock` 供自动与后续手动路径复用。
- **保留充实目标篇幅、取消日常误扩写（`core/npc-theater.js`、`ui/panel.js`）**：维持 `180~300 / 300~550 / 500~900 字` 引导目标，但将空草稿兜底与缓存门槛降至 `60 字`，避免短而精的自然片段被强行二次调模型拉长。

## v3.5.1 (2026-12-21)
- **修复跨 NPC 私密信息泄露（`core/npc-theater.js`）**：建立三层信息投影——仅对 `awareActors` 知情者提供完整客观摘要；对仅受影响但不知情者隐藏行动者身份与私密动机（`未知来源`）；完全无关的私密幕后彻底不进入上下文。
- **修复缓存指纹漏掉关联事件内容（`core/npc-theater.js`）**：`relatedEvents` 哈希纳入事件 ID、关系与摘要哈希，其他 NPC 的关键行动变化必触发下游角色重新推演。
- **修复反停滞漏洞与无限等待（`core/npc-theater.js`）**：`blocked` 未切换策略不再清零 `stagnantTicks`；新增 `waitingTicks` / `lastWaitReason`，连续等待超过阈值自动触发 `waitCheckAlert` 与重新规划。
- **修复虚假计划进展与知情等级过强（`core/npc-theater.js`）**：`planProgress` 仅允许更新 `active / blocked` 计划并优先按 `id` 匹配，仅在进度或完成状态真实变更时才记入 `history` 与推进；新增 `awarenessEvidence` 按实际传递方式写入 `observed / told / inferred / rumor`（缺省降为 `inferred`）。
- **回调充实篇幅档位 + 清理旧文案（`core/npc-theater.js`、`ui/panel.js`、`TEST_REPORT.md`）**：按用户反馈将三档篇幅回调至 `日常 180~300 / 互动 300~550 / 冲突转折 500~900 字`（缓存/兜底门槛 `150 字`），更新 UI 残留的 `350+字` 文案并修正 `TEST_REPORT.md` 中的 ZIP 包名。

## v3.5.0 (2026-12-21)
- **NPC 自主行动闭环（`core/npc-theater.js`）**：
  - 将角色关联的 `activePlans`（进行中/受阻计划）与 `openCommitments`（未结承诺）直接喂进幕后推演上下文。
  - 新增零额外调用的 `actionOutcome`（`progressed / blocked / shifted / completed / waiting_with_reason / routine`）、`waitReason` 与 `planProgress` 回写，让幕后行动真实推动计划进度与状态。
  - 强化代码级反磨洋工机制：无实质推进时累加 `stagnantTicks`（合理等待 `waiting_with_reason` 不误罚），`>= 2` 轮时自动注入 `antiStallAlert` 督促采取行动、受阻改策或说明等待原因；同批按停滞最久/最久未推演者优先执行。
  - 明确导演暗示须经角色性格过滤，避免机械服从。
- **定向跨 NPC 联动与自动知情同步（`core/npc-theater.js`）**：
  - `recentOtherBackstage` 改为优先置顶 `affectedActors / awareActors` 点名涉及当前 NPC 的记录（定向摘要放宽至 `300 字`，无关背景保持 `140 字`）。
  - 某 NPC 在 `awareActors` 中明确点名其他 NPC 时，自动向对方写入客观知情记录（`recordEntityKnowledge`），**绝不泄露私人盘算 `schemes`**，跨轮联动不断链。

## v3.4.1 (2026-12-21)
- **取消 350 字硬性扩写，改为三档自适应篇幅（`core/npc-theater.js`、`ui/panel.js`）**：日常简单变化 `80~180 字`、有互动/心理变化 `180~350 字`、重要冲突/转折 `350~700 字`（宁精勿水）；缓存与空草稿兜底门槛由 `350` 降至 `80` 字，避免日常琐事被强行二次调用模型注水。
- **收紧在场弱提示判定（`core/npc-theater.js`）**：`inSceneHint` 仅检测最近 2 条消息并纳入角色别名（`aliases`），同时在 prompt 中明确标注为 `weakNameMentionHint`，由模型结合 `location`、对话对象与上下文综合判断。
- **人物分组默认折叠 + 记住展开状态（`ui/panel.js`）**：「计划与行动」「事件与因果」的 `<details>` 分组取消默认 `open`（筛选到单人时自动展开），并记住用户展开过的角色组。
- **支持休眠/已故角色历史回看与 ID/别名归并（`ui/panel.js`）**：有幕后记录或归档的休眠/已故 NPC 现在也会出现在顶部切换条（标注仅阅历史，不参与推演）；计划/事件分组优先按实体 ID 与别名归并到规范全名。
- **同步文档版本**：更新 `README.md` 与 `TEST_REPORT.md` 至 `v3.4.1`。

## v3.4.0 (2026-12-21)
- **重构「NPC 幕后」为阅读优先 + 按人切换（`ui/panel.js`、`style.css`）**：
  - 顶部新增横向人物切换条（`全部` + `★ 核心` 优先排序 + 篇数角标 + 单独导向小圆点；手机端支持顺滑横滑），点击即可聚焦查看该角色全部幕后与归档；单独推演完成后自动聚焦到该角色。
  - 「总体导向」与「单独幕后导向」默认折叠为紧凑栏（展示 `已设/未设` 与预览摘要，展开状态自动记忆且输入框持续保留草稿），不再用一排输入框遮挡正文。
  - 正文阅读区提升为视觉主角，将状态/位置/认知判定/内心剖析/调用来源统一收进「内心剖析与元数据」折叠栏。
- **「计划与行动」「事件与因果」新增按人物归类双视图（`ui/panel.js`、`style.css`）**：默认 `按人物` 折叠卡片分组（展示头像缩写与条数角标，多人事件归入各方，无角色归入「世界 / 公共」），并支持一键切回 `列表 / 按时间` 与顶部角色筛选；零存档结构改动。
- **兼容四套主题高对比度**：为新组件同步补齐「羊皮昼」浅色高对比度覆盖。

## v3.3.4 (2026-12-21)
- **修复「羊皮昼」主题多处文字看不清（`style.css`）**：将副文案、金棕强调色、状态色全面加深至古铜墨色系（全部满足 ≥ 5.4:1 高对比度）；补全覆盖原本写死为浅色/纯白的 `.og-person-title b`、`.og-person-oneliner`、`.og-chip-trait`、`.og-knowledge summary`、`.og-target-chip.active`、`.og-pill-warn`，并修正展开卡片底色（`.og-person-body`）、进度条底槽（`.og-bar`）、输入框占位符与按钮边框。
- **修复「世界总览」宽屏排版 Bug（`style.css`、`ui/panel.js`）**：`.og-hero` 改为纵向弹性布局，修复平板/桌面宽屏下标题、自动状态条与按钮组被横向挤压的问题；为「③ 高级：按模块自选推理」折叠栏补齐 `展开 ▾ / 收起 ▴` 提示；修正来源世界卡右侧小字对齐与「手动删除」按钮改用主题变量 `.og-delete-btn`。

## v3.3.3 (2026-12-21)
- **重构「世界总览」新手引导排版（`ui/panel.js`）**：按自然操作顺序重组为 **来源世界卡（直放「提取人物 / 新增条目」）→ ① 先选要更新的角色（`★ 核心`）→ ② 推进世界（附「强制重推 / 添加潜意识暗示」）→ ③ 高级：按模块自选推理（默认折叠，避免两个主按钮打架）**；统一 `活跃 NPC X 人` 文案口径，零教程即看即用。

## v3.3.2 (2026-12-20)
- **新增「启用正文注入」总开关（`index.js`、`ui/panel.js`）**：在「导演与暗示 → 实际生效验证」卡片新增总开关（默认开启，兼容所有旧存档）。关闭后会立即向 `origin_world_bg` / `origin_world_state` / `origin_world_continuity` 写入空串清空注入，同时完全保留世界总览与 NPC 幕后的后台模拟运行。

## v3.3.1 (2026-12-20)
- **性能优化（`core/adapter.js`）**：`countAssistantMessages()` 改为直接遍历 `c.chat` 计数，不再为统计楼层而给全部 1500+ 条消息计算 `fnv1a` 哈希。
- **修复常驻定时引导手动立即激活无效（`core/director.js`）**：`setDirectiveStatus('active')` 同步重置 `permanent` 引导的 `startMsgCount / activateRound / activateTick`。
- **回滚保留限时与常驻引导（`core/store.js`）**：检查点回滚保留全部 `active` 与 `scheduled` 的用户引导，不再只留永久引导。
- **防止推演提交覆盖手改实体与 API 统计（`core/engine.js`）**：按 `manualEditedAt` 合并推演期间手改的情绪/状态/核心标记与手动锁；保留 `meta.lastApiStats`；新增 `knowledge.world (120)`、`knowledge.player (120)` 与单实体 `e.knowledge (60)` 运行时上限。

## v3.3.0 (2026-12-20)
- **修复 NPC 幕后批量/自动同步必崩（`core/npc-theater.js`）**：补齐漏导入的 `selectActiveTargetNpcs`。
- **真正打通省 Token 正文清洗（`core/npc-theater.js`、`core/adapter.js`、`core/auto-runner.js`）**：
  - `msgs` 移除原始 `text`，只传 `{ id, role, name, swipe, cleanText }`，不再把思考链与正文双倍发出。
  - `stripPromptNoise()` 补充 `<think>`、自闭合 `<StatusPlaceHolderImpl/>` 与未闭合思考/变量块清理。
  - `isNormalContinuousTurn` 修正为 `1 <= 差值 <= 2`（一问一答每轮 +2 层），真正触发连续最小上下文。
  - `auto-runner.js` 正式启用清洗后 `<100` 字短回复自动跳过门控。
- **收紧防剧透认知校验（`core/npc-theater.js`）**：`witnessed` / `informed` 必须在 `awareActors` 中显式包含玩家（或在场），空数组一律自动降级为 `unseen`。
- **修复存档体积膨胀与运行上限（`core/store.js`、`core/engine.js`）**：`stripHeavyState()` 排除 `npcTheaterLogs` / `npcTheaterArchive` 不再复制进每个快照与检查点；提交时实时裁剪 `events (120)` / `interactions (120)` / `rumors (60)`。
- **安全与准确性加固（`ui/panel.js`、`core/engine.js`、`core/store.js`）**：
  - NPC 模型列表发现与测试仅在同源 URL 下复用主 API Key，防跨站泄露。
  - 收紧势力黑名单正则，避免误杀 `Mappa 商会`、`Applewood 家族`、`星辰论坛` 等合理设定。
  - 世界推演提交保留推演期间新建/修改的导演引导；检查点回滚保留常驻永久引导与历史归档。

## v3.2.2 (2026-12-20)
- **重 roll / 删楼 / 改楼自动回退彻底修复（`core/engine.js`、`core/npc-theater.js`、`core/store.js`、`index.js`）**：
  - 修复仅运行 NPC 幕后（`tick` 未递增）时切回复重 roll 不触发自动回退的盲区：为每条幕后日志记录 `endSwipe`，`handleBranchChange()` 始终清理被丢弃分支的过期幕后记录。
  - 修复 `MESSAGE_EDITED` 分支调用 `handleBranchChange()` 后漏掉 `saveWorld()` 导致刷新回弹的问题。
  - 回滚检查点时保留用户手写的 `npcBackstageGuide` / `npcBackstageGuides`（总体与单角色导向）及 `npcTheaterArchive` 历史归档，绝不吞掉手写设置。
  - 触发自动回退或清理过期记录时弹出 `ORIGIN 自动回滚` 轻提示，让用户明确知道已对齐。

## v3.2.1 (2026-12-20)
- **紧急修复「单独解析」报错 `messages is not iterable`（`core/profile-pipeline.js`）**：修正 `parseSingleCharacter()` 调用 `callModel(task, messages, options)` 的标准三参数签名与已解析 JSON 返回值处理，并兼容 `card.fields` / `first_mes` 与世界书 `keys` 数组格式。

## v3.2.0 (2026-12-20)
- **新增「单独解析」单个人物（`core/profile-pipeline.js`、`ui/panel.js`）**：人物档案卡片新增 `单独解析` 按钮，仅读取角色卡摘要 + 命中该人物的世界书词条（最多 6 条）+ 最近 4 条清洗后正文，大幅节省 Token，支持阶段门控隔离（`lockedStages`）并保留全部手动锁与动态状态。
- **新增「手动删除」单个人物（`core/cleanup.js`、`ui/panel.js`）**：人物档案卡片新增 `手动删除` 按钮（弹窗二次确认、自动排除玩家主角），删除前自动创建快照并清理 `directives.targetIds`、`hints`、`knowledge`、`relationships`、`commitments` 引用，杜绝悬空引用。

## v3.1.2 (2026-12-20)
- **引用重映射补全（`core/cleanup.js`）**：`deduplicateEntities()` 合并简称/重复人物时，补齐 `w.directives[].targetIds`（并去重）、`w.npcTheaterArchive`、`w.plans`、`w.commitments`、`knowledge`（`aboutId`/`sourceEntityId`）与 `relationships` 的引用重映射，同时把 `w.directives` 纳入保留优先级评分，防止合并后出现悬空暗示或档案引用丢失。
- **重要度与核心状态彻底统一（`ui/panel.js`）**：`人物档案` 的筛选、排序、顶部计数、徽章与卡片样式统一改用 `effectiveImp(e)`，避免 `isCore: true` 与 `importance: 'minor'/'supporting'` 混用时重复计数或显示错位（确保核心+常驻+边缘严格等于总数）。
- **手动核心开关锁定保护（`core/store.js`、`ui/panel.js`）**：手动点击 `★ 核心`/`☆ 设为核心` 时写入 `manualLocks.isCore`，防止后续重扫覆盖用户选择；批量「自动勾选在场角色」与「清空核心」传入 `{ lock: false }`，不锁死未在场角色。

## v3.1.1 (2026-12-20)
- 修复角色卡全名与世界书简称重复建档问题（如 `叶月茜音` 与 `茜音`）：新增 `isLikelySameCharacterName()` 中日文姓氏前缀/简称后缀安全归并（保留较长全名与角色卡来源，不误合并兄弟姐妹如 `叶月茜音` 与 `叶月文乃`），在解析合并、正文扫新、提交匹配与 `deduplicateEntities()` 中统一生效，并在去重时合并特征并重映射 `hints`/`npcTheaterLogs` 引用。
- 修复 `重要度` 丢失导致 `核心角色/正牌女友`、`核心角色/诱惑者` 被归为 `常驻` 的问题：`mergeCharacterEntries()` 保留并升级 `importance` 与 `lockedStages`，`inferImportanceFromRole()` 自动将含 `核心`/`主角`/`女主`/`男主`/`正牌` 的 `storyRole` 映射为 `core` 并同步 `isCore`。
- 世界书提取提示词增加“优先输出完整姓名避免重复建档”约束。

## 3.1.0（综合优化定稿版）
- **修复 `npcTheaterArchive` 并发覆盖隐患**：世界总览提交草稿时显式保留 `w.npcTheaterArchive`，彻底杜绝归档历史被旧快照覆写。
- **NPC 幕后启用 `compactJson()`**：移除每个请求载荷里的空字符串、空数组与 `null`，继续压低 Token 消耗。
- **API Key 安全加固**：移除 `ui/panel.js` 密码框 `value` 明文预填，改为纯留空 +「已保存（留空保留，输入则覆盖）」提示，避免 Key 驻留 DOM。
- **死流卡死自愈守卫（参考《Auto-Rewrite-Studio》）**：若 `GENERATION_STARTED` 后超过 120 秒未收到结束/停止事件，自动释放 `isGenerating` 锁，防止自动推演永久卡死。
- **底栏实时注入字数监控（参考《彼方》）**：底部状态栏新增 `注入 X 字` 实时显示，方便掌握每轮实际注入规模。

## 3.0.0-alpha.1
- **彻底修复勾选框 `√` 显示异常**：放弃易在 Android WebView 偏移/隐身的 `::after` 伪元素方案，改用内联 SVG `data-URI` 背景图渲染清晰勾号（四套主题全适配，羊皮昼为深棕底白勾）。
- **人物档案三源阶段对齐（角色卡 + 世界书 + 当前正文）**：解析角色卡与世界书词条时同步传入清洗后的 `【当前正文进度】`，严格判定当下所处阶段；未达成的后续好感/征服阶段一律隔离至 `lockedStages`。
- **净室吸收《Auto-Rewrite-Studio》去重与紧凑序列化**：世界书提取前自动跳过正文片段已出现在角色卡内的重复词条；新增 `compactJson()` 在发给后台模型前递归剔除空字符串、空数组与 `null`，显著减少无效 JSON Token。

## 2.9.0-alpha.1
- **净室吸收《NPC Life · 活世界》与《彼方》省 Token 设计**：
  - 新增 `stripPromptNoise()`：在传给后台 API 前自动剥离 `<cot>` / `<thinking>` / `<思考>` / `<思维链>` / `<status>` / `<状态栏>` / `<details>` / `<UpdateVariable>` / `<aftertalk>` / HTML 注释 / EJS 脚本等噪声标签，显著省 Token 并避免废案污染。
  - **按需自适应上下文**：连续正常推进的回合里，NPC 幕后仅传递「上一楼尾部衔接 260 字 + 清洗后的最新一楼」，仅在漏更/首次时自动扩展到最近 4 楼，大幅砍掉重复输入 Token。
  - **世界总览精简上下文**：`recentMessages` 收窄至清洗后的最近 4 楼 × 尾部 650 字。
  - **短回复最小字数门控**：自动推演在最新 AI 回复清洗后不足 100 字时跳过，避免为截断回复白烧 API。

## 2.8.0-alpha.1
- **人物档案「阶段/好感度/征服度门控」防提前剧透**：Prompt 与代码双层隔离未达成条件阶段（好感度/亲密度/征服度/堕落度阈值、二三阶段、黑化/沦陷后等），不再混入初始性格与 `current.goals`，统一归档至 `lockedStages` 并在档案卡底部单独标注「🔒 已隔离未解锁阶段（不进默认推演与正文）」。
- **大幅压低 Token 消耗**：
  - 世界书角色扫描默认改为精准模式（`broadWorldbookScan: false`，≤12 条 / ≤4200 字，单条 ≤1000 字），精简解析 `evidence` 引文数量与长度。
  - 世界总览 `recentMessages` 收窄为最近 6 条 × 尾部 700 字（保留完整结尾），收紧附带承诺/事件条目数。
  - NPC 幕后 `recentChatText` 从 8×900 字（7200 字）降至 5×650 字（3250 字，立省一半以上重复输入 Token），同时保留最新回复尾部锚点 `latestEndingAnchor`（420 字），`worldview` 摘要收窄至 750 字。

## 2.7.2-alpha.1
- **紧急修复 `res is not defined`**：修正 `core/profile-pipeline.js` 中 `for (const res of chunkResults)` 循环闭合括号位置，使 `cardAssessment.isCharacterCard` 检查回到循环作用域内。

## 2.7.1-alpha.1
- **修复人物解析 `finish_reason=length` 截断导致完全无输出**：提高解析与精简重试的 `maxTokens` 上限（最高 12000 / 10000，不再把重试压低到 3200）；遇到长分块再次截断时自动**对半拆分递归解析**；单块失败时保留前面已成功解析的人物，不再整卡清空。
- **修复羊皮昼主题搜索框黑底**：`.og-search` 在羊皮昼下适配浅米色底与深棕文字，并移除摘要栏多余的孤立 `|` 胶囊标签。

## 2.7.0-alpha.1
- **修复长时间测试丢失旧「NPC 幕后」内容**：活跃保留上限从每人 3 篇 / 总计 120 篇提高到每人 10 篇 / 总计 300 篇，超出部分自动移入 `w.npcTheaterArchive`（最多 1000 篇）而非直接删除，并在「NPC 幕后」页底部新增可折叠的「历史归档幕后记录」查看区。
- **统一「人物档案」分类体系**：打通手动 `isCore` 与 `importance === 'core'`（切换星标同步更新重要度），在摘要栏明确区分「重要度（核心 / 常驻 / 边缘）」与「当前状态（活跃 / 休眠 / 已故）」，避免概念混杂。
- **修正「世界要素」组织与势力混淆**：重写提取 Prompt 明确区分 `organization`（有架构职能的机构/社团）、`faction`（对抗性阵营/派系）与 `nation`；加入代码级黑名单拦截社交平台/网站/App/政治口号标签（如 `OnlyFans`、`4chan 与 X`、`MAGA` 等）；在世界要素卡片新增一键「移除」按钮，方便清理旧版误提取条目。

## 2.6.0-alpha.1
- **修复悬浮球偶尔不显示**：`boot()` 在 SillyTavern 上下文未就绪时自动重试（最多 20 次）；`CHAT_CHANGED`、`APP_READY` 与 2.5s 轮询会自动补挂 `#origin-orb`；新增 `resize` / `orientationchange` / `visualViewport` 边界重钳位与 `pointercancel` 处理，并修复拖拽保存位置时误清空 `st.ui.theme` 的 bug；提升 `z-index` 至 `99999` 避免被遮挡。
- **新增「核心 / 主要角色」主动选择（省 Token）**：在「世界总览」「人物档案」「NPC 幕后」三处均可一键点击 `★ 核心` 标记主要角色，提供「仅选在场」「清空」快捷按钮；世界总览与 NPC 幕后默认仅更新已勾选的核心角色（未勾选时自动优先在场/前排最多 4 人），避免 10~20 人大世界书每次全量烧 Token。
- **世界总览精准读取当前角色卡世界书**：新增零 Token 本地相关度筛选 `getRelevantWorldCardLore()`，仅按近期对话与核心角色名读取当前角色卡世界书中最相关的条目（≤8 条 / ≤2200 字），同时将 `recentMessages` 改为保留结尾的紧凑切片并收窄 `plans` 传参实体范围。

## 2.5.3-alpha.1
- 将悬浮球 `#origin-orb`（52×52px）与面板标题图标 `.og-mark`（38×38px）外轮廓改为尖顶六边形，内部图案更换为立体等轴棱柱核心 + 菱形微核，保持原有尺寸不变。

## 2.5.2-alpha.1
- **彻底拆分任务忙锁（`busyLanes`: `profile` / `world` / `npc`）**：修复点击「全面解析真实人物」或「单独推理」时全插件所有按钮（包括使用独立 API 的「NPC 幕后」）全部变灰不可点的问题；现在各通道仅锁定自身对应按钮，互不阻塞。
- **修复「平滑淡出总提示」文字逐行炸裂的排版 Bug**：将 `style.css` 中 `.og-note b` 从 `display: block` 改为 `display: inline`，并使用 `.og-note-inline` 让提示文字与「手动推进 1 轮」按钮自然对齐。
- **修正过时文案与作用域说明**：将 `仅后台推演` 更名为 `仅后台与 NPC 幕后`；移除残留的 `或标记已兑现` 文案。
- **羊皮昼主题细节修复**：提升 `潜意识暗示` 等选中态按钮与 `og-pill-violet` 的对比度；修复右上角 `WORLD 0` 换行问题。

## 2.5.1-alpha.1
- **升级品牌徽标与悬浮球图标**：将原本普通的衬线字母 `O` 替换为原创几何星轨罗盘矢量徽标（双层细轨 + 倾角椭圆轨道 + 北极星菱芒 + 金属渐变光晕），并适配曜石金/青瓷玉/极光紫/羊皮昼四套主题的玻璃金属质感与微光反馈。

## 2.5.0-alpha.1（最终收口优化版）
- **前缀缓存友好 Prompt 重排**：`core/npc-theater.js` 静态化 `system` 提示词，共享只读上下文统一前置、NPC 专属字段后置，提升多 NPC 批推时的缓存命中率。
- **代码级认知防泄密兜底**：当模型声称 `witnessed / informed` 却未将主角/玩家列入 `awareActors` 且不在场时，代码层自动降级为 `unseen` 并清空 `mainChatBridge`。
- **三层注入预算真正生效**：`core/director.js` 按比例（34% / 30% / 36%）裁剪实际返回的 `backgroundLayer / immediateLayer / continuityLayer`。
- **存档体积硬上限与增强自检**：`core/store.js` 自动收紧 `events (120)`、`interactions (120)`、`rumors (60)`、`snapshots (10)`、`checkpoints (12)`；`runDataHealthCheck()` 新增记忆插件/占位符误存检测与快照膨胀告警。
- **重绘保留编辑中草稿**：`ui/panel.js` 在 `render()` 前后保存并恢复焦点输入框内容与光标位置。
- **文档与清单收口**：`manifest.json` 补齐 `minimum_client_version: "1.12.0"`，`README.md` 同步更新至 `2.5.0-alpha.1`。

## 2.4.0-alpha.1
综合第三方代码审查建议并经逐行核实后，完成 **10 项实质性稳定性与正确性修复**：
- **修复 `addEntity()` 必崩 Bug（TDZ `ReferenceError`）**：移除 `core/engine.js` 初始化对象字面量时引用自身 `e` 的两行死代码。
- **双通道串行互斥锁 + 安全提交**：`core/auto-runner.js` 引入 `withCommitLock` 串行化世界总览与 NPC 幕后提交；`core/engine.js` 在 `Object.assign(w, draft)` 时保护 `npcTheaterLogs` / `npcBackstageGuide` / `npcBackstageGuides` / `snapshots` / `checkpoints` 不被旧草稿覆盖，并避免深克隆快照与检查点数组（大幅降低内存与耗时）。
- **修复清理前快照无法恢复人物 Bug**：移除 `core/cleanup.js` `archiveAndRemoveByIds` 中误删快照实体的逻辑。
- **修复 `llm.js` 无意义重试**：在错误对象上显式附带 `err.retriable`，`HTTP 402/405/422` 与 `CONTENT_POLICY`/`ABORTED` 立即中止不再白白重试。
- **修复导演引导手动激活/复活立即过期**：`core/director.js` `setDirectiveStatus(active)` 同步重置 `startMsgCount / endMsgCount`。
- **修复势力/物品模式误杀词条**：`core/adapter.js` 拆出 `LORE_ORG_RULE_NOISE`，不再把 `地图/道具/装备/货币/物品栏` 词条误杀。
- **修复 `npc-theater.js` 多处隐患**：`.stance` 修正为 `.standing`；NPC 独立 API 留空 Key 时仅在**同源**下复用主 Key（防跨站泄露）；单名 NPC 失败独立 `try/catch` 隔离不再拖死整批；拦截占位符 `最新正文结束时间`；改为按每人保留最近 3 条（总上限 120）。
- **修复流式输出中途误触发与旧楼层编辑误回滚**：`index.js` 增加 `isGenerating` 标记（流式中禁止轮询提前触发，`GENERATION_STOPPED` 不再误触发），且 `MESSAGE_EDITED` 仅在编辑最后一楼时触发回滚。

## 2.3.0-alpha.1
- **世界书精准按需读取 + Token/耗时预算双封顶（零额外 API 消耗）**：
  - `core/adapter.js` 新增 `selectRelevantLoreEntries()`：对全部启用词条按「近期对话关键词命中 → 已知实体名命中 → 角色/势力领域线索 → 记忆前情加成」做本地零 Token 打分排序，并同时施加 **条数上限 + 总字符预算封顶**（单条超长自动摘要截取）。
  - `core/engine.js` 的 `extractOrgsFromWorld()` 不再盲目塞入前 40 条世界书原文，改为精准选取最相关 ≤16 条 / ≤4400 字（`mode: 'org'`），大幅缩短耗时与 Token 消耗。
  - `core/profile-pipeline.js` 的人物提取改为结合近期对话精准排序（广域上限 28 条 / 9000 字，关闭广域 16 条 / 5400 字），大世界书扫描速度明显提升。

## 2.2.0-alpha.1
- **修复羊皮昼主题勾选框 `√` 看不见的问题**：`style.css` 将所有 `input[type="checkbox"]` 改为自定义矢量 `::after` 勾号，四套主题（曜石金/青瓷玉/极光紫/羊皮昼）下均清晰高对比度显示。
- **根治「NPC 幕后忽略正文结尾、继续写正文之后剧情」的核心 Bug**：`core/npc-theater.js` 此前用 `.slice(0, 320)` 截取长消息，直接把正文末尾截断丢掉了！现改为保留每条消息**末尾 900 字**并单独提取 `latestMainChatEndingAnchor`（最新 AI 回复最后 500 字），同时在 JSON 输出中把 `endStateMatchCheck` 置于 `narrative` 之前，强制模型先对齐正文结尾动作/位置/状态再写幕后正文。
- **彻底解决「开启两个自动推演开关后正文结束仍不自动触发」**：借鉴 `Auto-Rewrite-Studio` 与 `st-npc-life` 的可靠触发做法，`index.js` 同时监听 `MESSAGE_RECEIVED` / `CHARACTER_MESSAGE_RENDERED` / `GENERATION_ENDED` / `GENERATION_STOPPED`，并新增 **2.5s 轻量楼层增量轮询兜底**（即使部分安卓端环境吞掉事件，只要 AI 回复数增加就会自动防抖触发！）；未配置 API 时也会显式报错提示不再静默跳过。

## 2.1.0-alpha.1
- **定位并修复「NPC 幕后 API 无法正常调用」报错展示与策略容错**：截图中报错实为独立 API 已连通但被模型厂商以 `HTTP 400 content_policy_violation` 拒绝；`core/llm.js` 修正错误来源标签（不再把 NPC 独立 API 报错写成「统一 API」），识别 `content_policy_violation` 后返回清晰的中文指引且不误触发熔断器；精简 `core/npc-theater.js` 提示词中易误触过滤的生硬字眼，同时保留完整角色自主意志。
- **强化双通道随正文自动更新可观测性与触发稳定性**：`core/auto-runner.js` 在执行前二次校验最新 AI 回复数并回传起止/错误提示；`世界总览` 与 `NPC 幕后` 顶部新增「随正文自动更新状态条」（一目了然看开关、间隔、待命/运行中/失败原因）。
- **全面优化界面排布与暗色可读性**：修复截图里 `<small>` 状态行暗字压暗底几乎看不清的问题、`.og-pill` 超长文本撑破行高导致「仅推演」按钮掉行的问题、输入框 placeholder 低对比度问题，并限制 `toast()` 长度避免超大白框遮挡右上角关闭按钮。

## 2.0.0-alpha.1
- **新增双通道彻底隔离的「随正文自动推演」（`core/auto-runner.js`，净室借鉴 Auto-Rewrite-Studio `mvu-defer/stream-guard` 与 st-npc-life 异步钩子思路）**：
  - **通道 A · 世界总览自动推演**：涵盖人物档案 / 导演与暗示 / 世界要素 / 计划与行动 / 事件与因果 / 认知与传闻，走统一主 API 与 `main` 独立熔断桶。
  - **通道 B · NPC 幕后自动推演**：走 NPC 幕后独立 API（未启用时回退主 API）与 `npc` 独立熔断桶。
  - 两通道各自拥有**独立开关、独立触发间隔（每 N 条新 AI 正文）、独立运行锁、独立楼层水位与独立错误展示**，互不拖累、互不阻塞；同时仍可自由读取对方已保存的最新状态、导向、事件与幕后结果。
  - 自动推演在收到 AI 回复后延迟 `1.4s`（NPC 通道错峰 `+0.5s`）触发，给流式渲染和外部记忆插件（如 `柏宝书`）留出落盘时间；删楼/换回复/切聊天时自动清理定时器并回退钳制水位。
- **全面一致性收口**：
  - `core/store.js` 的 `getSettings()` 补齐 `s.npcApi` 与 `s.autoRun` 默认结构归一化，修复旧存档首次打开设置时 `s.npcApi` 可能为 `undefined` 的隐患。
  - 统一「模型工作流」中的标题为「NPC 幕后 · 独立专用 API（可选）」。
  - 与 `1.9.x` 全部机制完美协同：读取记忆插件内容但拦截插件名/`<user>`、严格「上一次幕后或新剧情 → 最新正文结束时间」窗口、时间先后双向强制管制、总体导向 > 单独导向、跨 NPC 关联与信息隔离、`#og-npc-model-select` 独立联动、保存不跳回顶部、`/v1` 自动兼容重试、4 套配色主题、删楼回退倒计时自愈、`core.worldAttributes` 完整落盘。

## 1.9.3-alpha.1
- **修复幕后时间区间变成「最后时间 → 最后时间」的 Bug**：`core/npc-theater.js` 此前在某 NPC 没有历史幕后记录时误回退读取全局 `w.meta.latestWorldTime` 作为起点。现已改为严格取**该 NPC 上一次幕后的 `endTimeLabel`**，若该 NPC 尚未推演过则固定为 **`新剧情开始`**，并记录 `endFloor` 提取跨楼层对话（`spanChatSinceLastBackstage`），同时在卡片上直观显示该 NPC 的「起点」。
- **新增「每个 NPC 单独幕后导向」（严格优先级：总体导向 > 单独导向）**：`w.npcBackstageGuides` 支持为每位 NPC 单独设置、保存与清空幕后导向；推演提示词、上下文指纹缓存与 Layer 3 正文注入均明确标出 `总体导向 > 单独导向`，有冲突时无条件以总体导向为准。

## 1.9.2-alpha.1
- **修复「NPC 幕后」独立模型下拉选完不联动输入框的嵌套 Bug**：`ui/panel.js` 此前把 `#og-npc-model-select` 的 `change` 监听误嵌套在主 API `#og-model-select` 的 `change` 回调里，导致切换 NPC 独立模型下拉时手动输入框不会更新、保存后也不生效。现已拆分为独立监听，并在保存/测试时同步兼容输入框与下拉框的值。
- **修复 NPC 幕后独立 API 地址 `/v1` 路径差异导致连接失败**：`core/llm.js` 的 `callModel()` 在遇到 `HTTP 404/405` 时会自动像 `discoverModels()` 一样尝试补全/去掉 `/v1` 重试；测试按钮显式传入 `circuitScope: 'npc'` 并校验必填项。
- **修复保存后页面自动跳回顶部**：`render()` 在重绘前记录并恢复 `.og-main` 纵向滚动位置与 `.og-tabs` 横向滚动位置，保存设置后停留在原位置不再乱跳。

## 1.9.1-alpha.1
- **精准区分「读取记忆内容」与「屏蔽记忆插件名成为 NPC」**：按用户反馈撤回对记忆条目**内容**的屏蔽——`selectCharacterLoreEntries()` 恢复允许读取记忆插件里的前情与历史内容，帮助更准确了解过去与现在；同时在 `isPluginOrMemoryName()` 补全 `柏宝书` / `柏宝` / `白白书`，并在 `isGenericCardName()` 补全 `<user>` / `{{user}}` / `<char>` / `{{char}}` / `旁白` / `系统`，彻底阻止记忆插件名或玩家占位符被注册为 NPC 角色。

## 1.9.0-alpha.1
- **修复记忆插件（如 ST-BaiBai-Book）被误读为角色的问题**：`core/adapter.js` 新增 `isPluginOrMemoryName()`，并在 `looksLikeWorldOrTitleName()` 与 `selectCharacterLoreEntries()` 中同时拦截记忆/总结插件名称与条目（涵盖 `ST-BaiBai-Book`、`BaiBai`、`记忆插件`、`自动总结`、`长期记忆`、`memory/summary/recap` 等标记），无需额外适配即可阻止其进入人物档案。
- **全面更名为「NPC 幕后」并加上严格时间截止红线**：彻底禁止往后预测最新正文结束时间之后的剧情！每次幕后固定为「上一次幕后（或剧情开始） → 最新正文结束时间」的同步区间；修复此前同时显示「在场·正文管制」与「独立推进（不受无关正文影响）」的矛盾标签。
- **时间先后双向强制管制与动作锁定**：`in_scene`（在场同步）固定为 `main_controls_npc`（正文优先管制幕后，禁止角色提前离开或违背正文状态）；幕后先发生且可被观察/接触的行动固定为 `npc_controls_main`（正文必须继承并保留幕后已经出现的动作，绝对保持不可被打断）。
- **跨 NPC 幕后强关联 + 严格信息隔离**：同批推演时自动向后续 NPC 传递 `sameBatchEvents` 与近期其他 NPC 幕后事件；新增 `affectedActors`（客观受影响角色）与 `awareActors`（当下真正知情角色）双列表，防止未获知者未卜先知，同时确保被告知/远程打断时同步影响幕后与正文。
- **新增「总体导向」全局约束功能**：在「NPC 幕后」顶部新增可编辑的 `总体导向`（`w.npcBackstageGuide`），同时注入每一轮 NPC 幕后推演与 Layer 3 正文注入层，与目的、动机、暗示、导演共同约束行为走向。

## 1.8.0-alpha.1
- **独立双桶熔断器与请求即时取消（借鉴 Auto-Rewrite-Studio aux-api / stream-guard 思路，净室自研）**：`core/llm.js` 将单一全局熔断器拆分为 `main`（统一 API）与 `npc`（NPC 剧场独立 API）两套互不干扰的熔断桶；新增 `abortActiveRequests()`，顶部状态栏在任务执行中直接提供「取消请求」按钮，避免移动端请求卡死只能干等超时。
- **NPC 剧场幂等缓存与 350 字自动扩写守护（借鉴 Auto-Rewrite-Studio critic-cache / st-npc-life 思路，净室自研）**：`core/npc-theater.js` 按楼层、正文尾部、时间、角色状态与有效暗示生成 `fnv1a32` 上下文指纹，同轮重复点击自动复用缓存避免白烧 Token；若首次生成的独立剧场正文少于 350 汉字，自动触发一次定向扩写润色以达到硬指标。
- **删楼/分支回退下导演与暗示倒计时自愈（借鉴 BiFang 状态一致性思路，净室自研）**：`core/director.js` 让 `isDirectiveWaiting` 与 `getDirectiveRemaining` 统一优先锚定 `startMsgCount` / `endMsgCount`，并在 `syncDirectivesForRound` 中加入删楼回退钳制（防止删除消息后剩余轮数虚高或冻结）。
- **修复人物档案 `core.worldAttributes` 静默丢失 Bug（借鉴 BiFang 卡字段/卡合并规范）**：补全 `PROFILE_SCHEMA.core.worldAttributes` 与精简重试 Schema，确保境界/灵能/阶位/特殊体质在合并与归一化后真正落盘持久化。

## 1.7.1-alpha.1
- **新增四套内置配色主题（实时切换并持久化）**：顶栏右侧新增主题下拉框，支持 **曜石金**（默认深色）、**青瓷玉**（墨青修仙风）、**极光紫**（午夜紫科幻/神秘风）、**羊皮昼**（温润浅色护眼阅读风），所有输入框、按钮、代码块与剧场正文均做主题适配。
- **借鉴参考项目的净室视觉与交互优化**：为 `NPC剧场` 卡片增加按认知状态区分的左侧色条（在场绿 / 目击蓝 / 察觉紫 / 被告知金 / 未察觉琥珀），一眼分辨哪些进入正文、哪些严格私密隔离；统一 `og-theater-prose` 阅读排版。

## 1.7.0-alpha.1
- **人物档案彻底回归「纯静态设定库」**：移除「推理全部活跃 NPC」「仅推理此人」以及实时行为/情绪/目的栏，只保留四层身份、**世界观决定属性（境界/灵能/阶位等）**、性格与矛盾、行为和语言风格、经历与证据。
- **NPC 剧场接管实时情绪、状态与全自动认知管制**：
  - 顶部新增 NPC 实时情绪/位置/状态/目的速览栏，剧场卡片展示 `情绪 / 状态 / 位置 / 时间变化区间` 与最新推进时间。
  - **取消手动「释放进正文/收回幕后」按钮**：改为严格按主角是否 `in_scene`（在场）/ `witnessed`（被目击）/ `predicted_or_sensed`（被察觉预测）/ `informed`（被告知）/ `unseen`（未察觉）自动判定是否进入正文，并明确双向管制（`main_controls_npc` / `npc_controls_main`）。
  - 除非角色与近期正文有关联，否则不受无关正文影响，只按自身目的、暗示、导演与时间推进。
- **彻底根治导演与暗示轮数不消减**：每条限时引导直接锚定酒馆真实 AI 回复条数（`startMsgCount / endMsgCount`），实时计算 `endMsgCount - countAssistantMessages()`，不再依赖事件计数中间层，100% 精准递减并自动淡出过期。
- **强化弱/中/强三档强度差异**：提示规则明确标注 `【弱影响】` / `【中影响】` / `【强影响】`（以及伏笔/氛围对应分级），确保不同强度带来清晰可感知的行为差异。

## 1.6.0-alpha.1
- **新增独立「NPC剧场」系统（`core/npc-theater.js` + 专属标签页）**：与「人物档案」彻底分离但互相借鉴档案、关系、世界要素、物品归属/功能与导演暗示；严格排除玩家主角。
- **支持为 NPC 剧场配置独立专用 API（可选）**：在 `模型工作流` 新增 `NPC 行为剧场 · 独立专用 API` 设置（默认回退使用主 API，推荐高文笔长输出模型，默认 `maxTokens: 6000` / `timeout: 90s`）。
- **深度长篇推演与严格认知隔离**：
  - 每名 NPC 强制生成 ≥350 字可独立阅读正文，并在折叠区展示「目的 / 深层动机 / 心里的小算盘 / 能力与耗时边界 / 跨人物势力关联」。
  - 明确时间与世界观约束（禁止瞬移或超脱设定的不可能行动），同时允许角色基于自身能力做出任何自主行为（帮助、复仇、欺骗、竞争、掠夺、NTR 等，结果严格按能力决定）。
  - 严格区分 `in_scene`（影响酒馆正文）/ `public`（进背景传闻）/ `offscreen_secret`（绝对禁入正文注入层），支持一键「已被主角得知/提醒（释放进正文）」与「收回幕后」。
- **移除重复的「标记已兑现」按钮**：导演卡片操作栏更加简洁清晰。

## 1.5.1-alpha.1
- **彻底取消玩家主角的后台推理**：新增 `isPlayerEntity`（识别 `isPlayer / tavernRole:player / <user> / {{user}} / w.meta.player.name`）；后端 `reasonModules` 与 `simulateSingleEntity` 严格排除并拦截主角；前端人物页隐藏主角卡片的「仅推理」按钮，改为「玩家主角 · 由你掌控」，且不计入活跃 NPC 推理总数。
- **修复单个势力推理误入人物模块**：修正 `if (selected.includes('people') || targetEntityId)` 为 `if (selected.includes('people'))`。
- **人物自主推进、反停滞与导演联动**：移除“无变化必须原样照抄旧值”的保守限制；将 `worldTime`、`stagnantTicks` 与活跃的 `direction/atmosphere`（含平滑淡出状态）一并传入在场/幕后人物推理引擎；明确允许 NPC 依据自身目的做出对玩家不利的独立行动。
- **物品与资源显示拥有者与功能**：`extractOrgsFromWorld` 提取 `resource` 时新增 `owner` 与 `itemFunction` 字段；`世界要素` 的物品卡片明确展示「拥有者」与「功能」。
- **彻底修复旧版暗示/导演轮数不递减**：`syncDirectivesForRound` 自动回填旧版缺少 `expireRound` 的非永久条目；界面显示当前已记录轮数与酒馆真实 AI 回复数，并提供 `手动推进 1 轮` 按钮便于核对测试。
- **明确区分两个按钮**：`添加并锁定目标` 更名为 `创建并绑定此引导`，`立即强制注入并验证` 更名为 `刷新注入并验证`。

## 1.5.0-alpha.1
- **全面解析真实人物绝不改动现有人物状态与目标**：`core/profile-pipeline.js` 更新已有角色时，不再触碰 `state.doing / mood / location / publicGoal / privateGoal / goal / nextStep`；仅新建角色时用角色卡目标初始化 `state`。
- **人物卡片明了展示实时动态（行为 / 情绪 / 目的 / 位置 / 下一步）**：折叠态独立保留简介行，同时新增清晰的状态信息条；展开态补充 `下一步行动` 与移动轨迹；单人推演完成后 Toast 直接回报最新行为、情绪与目的。
- **明显区分「仅推理单人」与「推理全部活跃人物」**：顶部按钮明确为 `推理全部活跃人物 (N)`，卡片内按钮明确为 `仅推理「角色名」`。
- **新增「仅推理单个势力」与「推理全部有影响势力」**：`simulateSingleEntity` 同时支持单人物与单组织/势力；`世界要素` 页顶部提供 `推理全部有影响势力 (N)`，每张活跃势力卡片提供 `仅推理「势力名」` 并清晰展示行动、态势、目标与下一步。

## 1.4.9-alpha.1
- **修复「单独推理人物时动作覆盖简介」Bug**：人物折叠卡片的简介行不再回退读取 `e.state.doing`，只显示稳定的 `oneLine / description / background`；当前动作单独以 `当前：...` 标签展示，两者彻底分离互不覆盖。
- **强制取消也自动平滑淡出**：导演与暗示卡片点击 `取消(平滑淡出2轮)` 后，无论原本还剩多少轮或是否永久常驻，都会先进入 2 轮平滑淡出余韵模式再自动结束；只有已经在淡出中且你再次点击 `立即终止`，才会硬切断。
- **统一更名**：顶部标签页更名为 **`世界要素`**（包含三大分栏），集体行动推理模块与分区更名为 **`势力与阵营`**。

## 1.4.8-alpha.1
- **新增「自动平滑淡出」机制与总提示（真正写入提示词执行）**：非永久引导进入最后 2 轮时，自动切换为「平滑淡出」注入模式，提示词正文与后台推演规则同步降档为余韵过渡（仍保留轻微影响、禁止突兀反转或自我解释），同时支持在卡片上一键点击 `平滑淡出(2轮)` 让任意常驻或长周期引导平缓退场。
- **彻底修复轮数不随对话递减问题**：改为直接对齐酒馆真实 AI 回复条数（`countAssistantMessages` + `syncRoundFromChat`），在 `CHARACTER_MESSAGE_RENDERED`、延迟 `MESSAGE_RECEIVED`、每次注入和每次打开/刷新面板时幂等校准，绝不漏算也不重复扣减。

## 1.4.7-alpha.1
- **逻辑审查升级为「局部降级 / 局部剔除」**：不再因单个角色推断误标 `observed` 或单项越界就把整轮推演全部丢弃；审查器现在支持 `downgradeKnowledge`（把推断自动降级为 `rumor/inferred`）、`droppedUpdates`（仅剔除越界角色更新）、`droppedEvents`（仅剔除冲突事件），仅在全部内容严重崩坏时才拦截，并明确提示如何重试或切到「快速」模式。
- **标签页更名为「势力与地物」**：准确反映「组织与势力 / 地点与场所 / 物品与资源」三栏并列结构；「组织与势力」推演提示词也同步移除静态「资源」表述。
- **总览文案与区分优化**：将「世界持续运行」卡片的过期描述从「双层注入」更新为「三层隔离注入」，按钮明确标注 `推进世界 (+1)`；明确区分 `推进世界 (+1)`、`自由组合 · 自选推理` 与 `强制重推（忽略防抖）`。

## 1.4.6-alpha.1
- **个人知情账本严格限定为活物/人物**：`认知与传闻` 页只展示 `character` 人物账本，彻底排除组织、地点、物品与资源；`sim-cognition` 写入认知时增加 `isCharacterEntity` 校验，防止非活物被记录认知。
- **组织/势力、地点、资源严格分栏**：在 `core/store.js` 新增分类判断辅助函数；`组织与势力` 页拆分为「组织与势力」「地点与场所」「物品与资源」三个独立分区与筛选标签；`单独推理组织` 与 Layer 1 注入背景层均不再把地点或物品当成组织/势力。
- **导演与暗示支持真实对话轮次倒计时**：新增 `w.chatRound` 计数，每次收到新的 AI 回复（`MESSAGE_RECEIVED`）时本地自动递减非永久条目的剩余轮数并触发激活/过期，无需手动推进世界 Tick，零 Token 消耗。
- **「公开常驻」支持真正永久常驻**：新增 `permanent` 标志，切换作用域为「公开常驻」时默认勾选永久常驻（不过期、不显示倒计时、永不自动消失），同时支持在已登记卡片上一键切换「设为永久常驻 / 改为限时(6轮)」。

# Changelog

## 1.4.5-alpha.1
- **组织与势力支持一键提取 + 自动引导（`core/engine.js` + `ui/panel.js`）**：
  - 新增 `extractOrgsFromWorld()`：直接从当前角色卡/世界卡、嵌入世界书非规则词条和近期对话中提取组织、宗门、势力/派系、国家、关键地点与重要资源，并在「组织与势力」页提供「从世界书提取组织」按钮。
  - 当单独推理「组织与势力」且当前列表为空时，引擎会自动先执行一次提取再继续推演，不再让手机用户手工逐条录入。
- **三类导演引导各自使用独立强度模板（`core/director.js` + `ui/panel.js`）**：
  - **`潜意识暗示`**：`轻度直觉 / 持续在意 / 强烈倾向`（默认 `in_scene_only`）。
  - **`剧情伏笔引导`**：`远景铺垫 / 渐近收束 / 明确推进`（默认 `always_public`）。
  - **`氛围与节奏`**：`微调基调 / 显著渲染 / 全程主导`（默认 `always_public`）。
  - 切换类型时动态同步切换强度选项、说明文案、标题/内容占位提示与默认作用域；卡片与注入提示词均按各自独立模板输出。
- **导演与暗示「实际生效验证」（`index.js` + `core/director.js` + `ui/panel.js`）**：
  - `injectContext()` 每次执行都会记录真实回执 `w.meta.lastInjection`（时间、调用方式 `ctx.setExtensionPrompt` / `global.setExtensionPrompt` / 异常信息、三层各自字符数、已注入引导数）。
  - 「导演与暗示」顶部新增「实际生效验证」卡片与「立即强制注入并验证」按钮，并精确列出本轮**会注入正文的标题**以及**未进正文的跳过原因**（如 `仅后台推演` / `目标不在场` / `未到激活轮次`）。

## 1.4.4-alpha.1
- 修复「组织与势力」「认知与传闻」零 Token 静默假完成提示；新增 `apiCalls` / `skipNotes` 统计并丰富认知推理输入。

## 1.4.3-alpha.1
- 新增条件零 Token 休眠/已故索引、`lastState` 移动轨迹记录、UI 过期任务锁自救按钮与 `fnv1a32` 指纹工具。
