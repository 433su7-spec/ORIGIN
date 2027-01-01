## v4.5.20
- **世界层实体投影不再误伤普通角色与幕后 NPC（`core/knowledge-access.js`）**：`projectEntitiesForWorldModule` 不再因为角色卡/世界书提取的普通角色缺少显式 `visibility: 'public'` 而剥离 `doing`/`location`/`publicGoal`，也不再因为角色跑过私密 `npcTheaterLogs` 就把整个人踢出 `activeEntities`；仍严格拦截显式 `private`/`owner`/`offscreen_secret` 实体与状态、越界 `local` 状态以及 `unseen` NPC，且 `privateGoal` 与私密认知永不透传。
- **打通「计划 → 推进 → 因果事件」台账链路并补全幕后通道 Schema（`core/engine.js`）**：`sim-plans`、`sim-events` 与 `sim-world-batch` 作为世界台账引擎可读取非隐藏活跃角色的未结计划（含 `private` 计划）并保留各自 `visibility` 写回，同时不向玩家或认知模块泄露私密信息；为 `sim-offscreen-people` 补齐完整 JSON Schema；在 `openPlans` 为空且角色有明确目标/行动时引导建立 1–2 项有前因依据的初始计划与因果事件。
- **NPC 幕后自动沉淀轻量计划与事件（`core/npc-theater.js`）**：当 `planProgress` 未命中现有计划或 0 计划起步且存在明确行动推进时，自动创建继承 `worldVisibility` 的 `active` 计划；存在清晰状态推进或跨 NPC 互动结果时，即使未显式填写 `worldEvent` 也会沉淀轻量事件（私密幕后严格标记 `visibility: 'private'` 与 `narrativeLevel: 'db_only'`）。
- **回归测试同步升级（`tests/`）**：更新 `knowledge-access.test.mjs` 与 `world-batch-isolation.test.mjs` 中的过严断言，新增 `tests/v4520-world-liveness.test.mjs` 验证 0 计划起步到世界台账持续推进与私密隔离不泄露。

## v4.5.19（2027-01-01 · 实机反馈五项体验精准修复版）

- **人物档案即时着装提取与覆写（`core/profile-pipeline.js`）**：提取提示词拆分 `core.attire`（设定常服）与 `current.attire`（当前正文即时穿着）；重新提取或单人解析写回时，只要 `state.attire` 未被手动锁定，优先用非空 `current.attire` 直接更新 `e.state.attire`，仅当 `current.attire` 为空且原值为空时才用 `core.attire` 兜底。
- **世界书独立 NTR 识别与防误提（`core/world-premise.js`、`core/adapter.js`、`core/npc-momentum.js`、`ui/panel.js`）**：新增独立 `ntrMode`（`none | element | core | forbidden`）与总览「世界主轴」卡片的 **NTR 设定** 下拉锁定项；世界书摘要拼装优先保底保留含 NTR/排雷声明的条目（不被 2400 字上限截断）；移除 `ntr_drama` 词库中易误伤纯爱/剧情向的泛词（修罗场、第三者、抢走等）。
- **自主导演保尾读取最新正文 + 硬禁纯微动作水剧情（`core/auto-director.js`）**：最新 2 轮正文提升至单条 1100 字并采用「开头 200 字 + 结尾保尾」截断，显式标注「当前最新正文结尾，下一步必须紧接此处推进」；提示词明确禁止将微表情、叹气、端茶等细小动作当作方案核心，要求紧接正文结尾给出实质推进节点。
- **自主导演强制自主择优（`core/auto-director.js`、`core/store.js`、`ui/panel.js`）**：顶层新增 `recommendedStyle` 与 `selectionReason`，先出三方案再自主横向评比，`applyAutoDirectorResult` 自动托管按 `recommendedStyle` 采纳，前端同步高亮「🎯 导演自主首推」与择优理由。
- **顶栏排班顺序优化（`ui/panel.js`）**：顶栏标签顺序调整为「总览 → 世界档案 → NPC幕后 → 自主导演 → 潜意识暗示 → 设置」。
- **新增专项测试（`tests/v4519-live-fixes.test.mjs`）**：5/5 覆盖上述 5 项实机修复，随包套件总计 **8/8（38/38）** 全部通过。

## v4.5.18（2026-12-31 · 减法收口、传播环路阻断与基线保护版）

### 三项核心收口（最小修改半径：仅 `knowledge-access.js` / `cognition.js` / `engine.js`）
- **事件公开授权减法收口（`core/knowledge-access.js`）**：删除 `resolveModelEventVisibility()` 中基于 2 词重叠将模型提案提权为 `public` 的三条文本猜测分支，仅保留「调用方程序显式授权 `programAuthorizedVisibility`」与「公开组织在其自身已验证活跃 `public` 计划上的结构化推进（显式关联 `planId` 且无隐藏参与方）」两类无歧义通道；同步拦截已取消/证伪父事件。
- **传播循环 ID 优先拦截 + 引擎池补全（`core/knowledge-access.js`、`core/cognition.js`、`core/engine.js`）**：`recordEntityKnowledge()` 与 `transferKnowledge()` 双轨兼容 `transmissionPathIds`（稳定实体 ID）与 `transmissionPath`（显示名）；`engine.js` 的 `bShareableKnow` / `shareableKnowledge` 补传 `holderId`、`scopeLocation`、`transmissionPathIds`（`bRecentInt` / `recentInteractions` 保留 `visibility`）；`verifyPropagationSource()` 按「自我持有拦截 → ID 优先环路拦截 → 旧档无 ID 时精确名称元素回退」彻底阻断 A → B → A 环路，同时完整保留 A → B → C 多跳与 `scopeLocation` 继承。
- **玩家知情验证收紧与语义防过严（`core/knowledge-access.js`）**：`verifyPlayerVisibleSource()` 非正文路径仅接受已核验的 `public` 事件/互动/知识（阻断未目击全局 `rumor` 自动入库）；正文目击通道采用「`evidenceQuote` 原句锚定（≥6 字且非纯实体/地点名）+ 无引用时剔除实体/地点名后严格 ≥2 实质词元」双轨机制。
- **局部状态范围修复（`core/knowledge-access.js`）**：`projectEntitiesForWorldModule()` 补齐 `stateVisibility === 'local'` 地点范围校验，公开实体携带局部状态且未命中 `scopeLocations` 时不泄露 `doing`/`location`/`publicGoal`。
- **正负配对基线测试（`tests/baseline-invariants.test.mjs`）**：新增 5 组正负配对基线测试（全部断言真实数据落盘），`node tests/run-all.mjs` 统一执行全部 **7 套测试、32 项用例**。

## v4.5.17（2026-12-31 · 因果授权校验与多跳认知传播闭环）

### 因果授权与安全收口
- **[P1-1 / P1-2 / P1-3] 事件公开授权增加真实因果关联验证（`core/knowledge-access.js`）**：`resolveModelEventVisibility()` 彻底删除基于 `cause` 文本字符串包含的公开授权；`parentEventId` 指向公开父事件时须通过内容词元因果重叠校验（无关事件借用公开父事件 ID 一律降为 `private`）；公开势力参与事件须匹配其已核验的公开目标、公开计划或公开事件依据，杜绝模型随意挂载公开势力提权。
- **[P1-4] 传闻事件须有可追溯传播来源（`core/knowledge-access.js`）**：删除仅凭「>= 2 名公开 NPC 参与」即放行 `rumor` 的规则，要求 `rumor` 事件必须能追溯至已有公开/传闻事件、公开/传闻互动或可共享知识的真实内容关联。
- **[P1-5 & 功能修复] 认知传播链程序核验与多跳保活（`core/knowledge-access.js`、`core/cognition.js`、`core/engine.js`）**：新增 `verifyPropagationSource()` 并接入 `sim-world-batch` 与 `sim-cognition` 的 `propagations` 写回。无来源的凭空秘密被拦截，无法写入 NPC 认知；而经核验来自公开事件、公开互动或可共享知识的合法传闻由程序显式授予 `visibility: 'rumor'` 并维护 `transmissionPath`，彻底解决 v4.5.16 传闻一轮即断链的问题，支持 NPC A → B → C 多跳自然传播。
- **[P1-6] 玩家已知事实写入核验（`core/knowledge-access.js`、`core/engine.js`）**：新增 `verifyPlayerVisibleSource()` 接入 `playerVisible` 写回，须有已核验公开/传闻渠道或近期可见对话目击依据，杜绝模型将未核验秘密直接注入玩家知识库。
- **[P2-1] 公开计划因果关联收紧（`core/knowledge-access.js`）**：`resolveModelPlanVisibility()` 移除 `publicBasisTitle` 纯标题匹配，对精确 `publicEventId` 同时校验计划内容与公开事件的因果重叠及所有者关联（宏观无参与者事件亦须为明确公开实体且内容相关）。
- **[P2-2] 实体缺失 `visibility` 状态投影收口（`core/knowledge-access.js`）**：`projectEntitiesForWorldModule()` 对缺少 `visibility` 且无公开依据（`stateVisibility`/`npcTheaterLogs`）的实体保留身份信息，同时隐藏未核验的后台 `doing`/`location`/`publicGoal`，防止隐秘状态外泄。

## v4.5.16（2026-12-31 · 写侧权限最终收口与模型提案程序裁决）

### 安全与权限闭环
- **[P1-1] 收口模型知识的 `rumor` / `participants` / `local` 写入授权**：`normalizeKnowledgeVisibility()` 与 `recordEntityKnowledge()` 全面要求程序显式授权标志（`allowPublic`/`allowRumor`/`allowParticipants`/`allowLocal`/`trustedProgram`），人物通道模型输出的知识一律 fail-closed 降为 `owner`；`transferKnowledge()` 仅对程序已核验的可传播知识（`public`/`rumor`）保留可见性与 `scopeLocation`，保障正常 NPC 消息传播不被阻断。
- **[P1-2] 删除模型可控的 `verifiedPublicBasis` 提权入口**：`resolveModelPlanVisibility()` 移除 `planProposal.verifiedPublicBasis === true` 分支，改为仅信任调用方独立参数 `programAuthorizedPublic` 或与计划所属 NPC 真实关联的已核验公开事件（`publicEventId`/`publicBasisTitle`），杜绝模型 JSON 自行声明核验。
- **[P1-3] 事件与延迟事件可见性程序裁决**：在 `core/knowledge-access.js` 新增 `resolveModelEventVisibility()`，接入 `core/engine.js` 的 `applyEventProposals()` 与 `processDelayedQueue()`。模型可提出事件建议可见性，但最终 `public`/`rumor` 须有程序核验依据（公开父事件、明确公开势力/角色及其公开依据、或合理传播前提）；无依据一律 fail-closed 为 `private` 且 `narrativeLevel` 禁升 `inject`（绝不写入玩家已知事实）；延迟事件入队时锁定 `authorizedVisibility`，触发时严格继承，不再重信原始模型字段。
- **[P2-1] 强制迁移所有旧 `model-inference` 互动为 `private`**：`migrateLegacyVisibility()` 对 `source === 'model-inference'` 的历史互动记录无论原 `visibility` 是否为 `public`，一律强制归为 `private`（零数据删除）。
- **[P2-2] 兼容旧版 `offscreen_secret` 幕后日志**：`projectEntitiesForWorldModule()` 与 `core/auto-director.js` 将 `offscreen_secret` 纳入拒绝集合，无 `worldVisibility` 的旧隐秘日志安全降级隐藏，且后续新增公开日志可自然恢复可见性（不删除旧日志）。
- **[P2-3] 对抗测试覆盖扩展**：随包 `tests/run-all.mjs` 扩充至 **6 组套件、25 项对抗用例**（覆盖 `rumor` 自提、`verifiedPublicBasis` 伪造、未核验公开/延迟事件、旧 `public` `model-inference` 强迁及 `offscreen_secret` 兼容）。

## v4.5.15（2026-12-31 · 信息授权闭环与模型载荷安全修复）

### 安全与隔离修复
- **[P1-1] 模型推断交互记录 fail-closed**：`core/engine.js` 中 `model-inference` 交互写回默认标为 `visibility: 'private'`；`bRecentInt` 与 `recentInteractions` 缺失/非法可见性改为 fail-closed（`'private'`）；`migrateLegacyVisibility()` 同步迁移旧存档 `w.interactions[]`（`model-inference` → `'private'`，其余未标注旧交互 → `'participants'`，永不默认 `'public'`，零删除）。
- **[P1-2] 阻断模型自我提权为公开知识**：移除 `normalizeKnowledgeVisibility()` 中基于 `source` 文本关键词（如“公开报道/世界公告”）自动赋予 `'public'` 的正则；默认要求程序显式授权 `allowPublic: true` 方可落盘 `'public'`；`recordEntityKnowledge()` 禁止在未显式授权 `allowPublicUpgrade: true` 时将已有 `participants`/`local`/`rumor` 知识静默升级为 `'public'`。
- **[P1-3] 世界层统一实体投影**：在 `core/knowledge-access.js` 新增 `projectEntitiesForWorldModule()`，统一接入 `sim-world-batch`（`plans`/`events`/`cognition`）、`sim-plans`、`sim-events`、`sim-cognition` 全部世界层通道，彻底拦截 `private`/`owner`/`unseen`/`participants` 及未命中作用域的 `local` NPC。
- **[P1-4] 带范围谣言（scoped rumor）fail-closed**：`canShareKnowledge()` 与 `filterEventsForContext()` 均严格校验证书/事件上的 `scopeLocation`，未提供匹配作用域时绝不放行进入全局共享池；同步统一 `engine.js` 全部世界层事件筛选入口。
- **[P2-1] 仅发言人 NPC 公开目标门控**：`core/auto-director.js` 中 `entry.publicGoal` 与 `location`/`doing` 统一受 `hasVerifiedPublicState` 门控。
- **[P2-2] 模型新建公开计划程序校验**：在 `core/knowledge-access.js` 新增 `resolveModelPlanVisibility()`，模型在 `sim-world-batch`、`sim-plans` 及人物通道中自行声明的 `visibility: 'public'` 须有已核验的公开事件依据，否则 fail-closed 降级为 `'private'`。
- **[P2-3] 测试基建与文档修正**：新增跨平台一键测试入口 `tests/run-all.mjs`（6 组套件、22 项对抗用例全通过）；修正 `README.md` 中 `core/` 核心模块计数（15 个模块）；补齐 `engine.js` 实体 `provenance` 判空保护。

## v4.5.14 — 跨轮核销状态机与跨室局部承诺热修封版

- **[P1] `requiredOutcomes` 跨轮滚动窗口核销修复（`core/auto-director.js`）**：`verifyEvidenceForProposal` 优先核验尚未完成的 `prop.remainingOutcomes` 子集，彻底解决多阶段方案早期对话滚出最近 4 条窗口后反复回退、永久卡死在 `active` 的问题；`applyAutoDirectorResult` 同步对 `fulfilledOutcomes` 做跨轮去重累加，最终 `fulfilled` 时归档完整成果列表。
- **[P2] 跨房间合批 `local` 承诺不丢失 + 严格模式按地点分组（`core/knowledge-access.js`）**：默认合批模式下未进入 `sharedTop` 的 `local` 承诺按权限挂载至对应实体的 `ownCommitmentsByEntityId`（持有者/同地实体不丢承诺、不加请求数）；严格隔离模式下将子集 `local` 承诺纳入 Layer 2 授权组签名，实现同地点物理聚类拆组。
- **[P2] `simRev` 公开边界收口（`core/auto-runner.js`）**：`startNpcStates` 仅快照 `visibility === 'public'` 的活跃计划，移除对内部 `personalArc.currentPursuit` 的强淘汰判断，杜绝无关私密幕后变化误杀公开导演方案。
- **[P3] 全局认知通道互动白名单（`core/engine.js`）**：`sim-world-batch` 的 `bRecentInt` 与独立 `sim-cognition` 的 `recentInteractions` 统一改为 `['public', 'rumor'].includes(resolveVisibility(ix.visibility, 'public'))`，同步拦截 `participants` 与 `local` 级私下互动。

## v4.5.13 — 信息权限架构封口、默认合批与严格隔离分离、跨模块端到端回归闭环

### 1. 底层纯函数权限真相源（`core/knowledge-access.js`，零反向依赖）
- 新建零业务依赖纯函数模块 `core/knowledge-access.js`，作为全项目唯一地点解析、可见性枚举与信息授权真相源（`core/cognition.js` 保留 re-export 向后兼容）：
  - `parseLocationStructure` / `isSameScopeLocation`：四级地点比对，空/未知/未明确/无/暂无一律 fail-closed。
  - `resolveVisibility`：统一规范化 `owner | private | participants | local | public | rumor`，非法/损坏值一律降级为 `owner`/`private`。
  - `canEntityKnow` / `canEntitySeeCommitment` / `canEntitySeePlan` / `canShareKnowledge`：严格区分 `certainty`（可信度）与 `visibility`（授权范围），`rumor` 不等同于 `public`，`owner` 严禁进入公共共享池。
  - `filterCommitmentsForEntities` / `filterPlansForEntities`：统一承诺与计划投影，彻底阻断私人计划混入 `bOpenPlans` / `sim-plans` 共享上下文。
  - `partitionBatchByAuthGroup`：唯一权限分组函数，同时供 `core/engine.js` 实际执行与 `estimateWorldSimCalls()` 调用预估，保证预估次数与实际请求次数 100% 一致。
  - `migrateLegacyVisibility`：供 `core/store.js:normalizeWorld()` 统一调用，老存档缺失 `visibility` 的知识迁为 `owner`、计划迁为 `private`、模拟承诺迁为 `participants`、手动承诺迁为 `public`、待响应动议迁为 `participants`，零删数据、零扩权。

### 2. 合批与隔离双模式策略（默认不退化 + 严格模式物理拆单）
- 默认合批模式（`tokenSaving.strictIsolation = false`）：`private` 承诺与显式高密秘密计划物理拆单；`participants` 承诺按权限分组物理隔离并挂至各自 `entity.ownCommitments`（顶层 `activeCommitments` 仅放共享 `public` 与全员同地 `local`）；常规 `privateGoal` 与迁移后的普通 `owner` 知识留在各自实体对象内，不触发全员拆单。
- 严格隔离模式（`tokenSaving.strictIsolation = true`）：携带 `privateGoal` / `privateDesire` / `owner` 知识的 NPC 按持有者物理拆单为独立请求。

### 3. 全模型入口接入与导演核销 / `simRev` 硬前提校验
- 全通道接入 `core/knowledge-access.js`：`core/engine.js`（在场/离场、`bShareableKnow`、`bOpenPlans`、`sim-plans`、`recentInteractions`、`estimateWorldSimCalls`）、`core/npc-theater.js`（修复 `buildNpcRosterSnapshot` 对 `private`/`unseen` 实体 `publicGoal` 泄露，统一复用 `canEntitySeePlan`/`canEntitySeeCommitment`/`canEntityKnow`）、`core/auto-director.js`、`core/director.js`、`core/store.js`。
- **导演方案 `requiredOutcomes` 完整核销**：支持显式 `requiredOutcomes` 列表（不再写死目标数），逐项校验最近公开正文或公开事件证据，仅部分完成时保留方案并持久化 `fulfilledOutcomes` / `remainingOutcomes`。
- **`simRev` 零 Token 硬前提校验**：仅在涉及 NPC 死亡/归档/转 `private`/`unseen`、离开原场景、关联计划变为 `completed`/`abandoned`、关键关系敌对决裂、或新公开事件高度重合（`>= 0.55`）时淘汰方案；普通 `doing` 推进与常规计划进度微调不再误淘汰方案。

### 4. 随包端到端回归测试套件（`tests/`，不注册进 `manifest.json`）
- 随包交付 6 组独立可运行测试：`tests/knowledge-access.test.mjs`、`tests/commitment-isolation.test.mjs`、`tests/world-batch-isolation.test.mjs`、`tests/director-integrity.test.mjs`、`tests/legacy-migration.test.mjs`、`tests/static-integrity.test.mjs`（含 17 模块 ESM 语法、跨文件符号对齐与 DFS 零循环依赖检测）。

## v4.5.12 — 知识边界与核销完整性收口（授权分组物理隔离、知识 visibility 权限体系、双向状态指纹与三层级时间判定）

- **[P1-1 · 授权分组物理隔离] 新增 `partitionEntitiesByAuthGroups()` 取代实体子字段 `ownCommitments` 混批 (`core/cognition.js`, `core/engine.js`)**：
  - 在场与离场通道统一按授权关系聚类分组：仅部分 NPC 参与的 `participants` 承诺自动把合法参与者聚成独立授权小组（如 `[林夕, 周明]` 共享私约，非参与者 `王强` 留在普通合批物理不可见）；无冲突 NPC 维持合批省 Token。
  - `estimateWorldSimCalls` 同步复用同一分组器，预估与实发请求 100% 对齐。
- **[P1-2 · NPC 知识权限体系] 全链路落地知识 `visibility`（`owner | public | rumor`）与老存档 fail-closed 迁移 (`core/cognition.js`, `core/store.js`, `core/engine.js`)**：
  - `recordEntityKnowledge()`、`transferKnowledge()` 与 `validateChannelUpdates()` 全面写入并校验 `visibility`（默认 `owner`，传闻为 `rumor`，仅显式公开来源为 `public`）；`normalizeWorld()` 对老存档无 `visibility` 的知识安全回填为 `owner`/`rumor`。
  - `compactEntityView()` 切换为 `isKnowledgePubliclyShareable(k)` 默认拒绝未知/`owner` 知识；`hasEntityPrivateSecrets()` 覆盖全部非公开知识。
  - 认知传播入参补齐 `visibility`、`sourceEntityId` 与 `transmissionPath`，防凭空跨角色广播。
- **[P1-3 · 双模式策略透明化] 明确区分「节省请求模式（默认）」与「严格单人私密推演模式（一键开启）」 (`ui/panel.js`, `README.md`)**。
- **[P2-1 · 双向 `simRev` 状态指纹] 补齐 `doing`、空→非空目标变化、从无计划到新增活跃计划及进度/`nextStep` 变动检测 (`core/auto-runner.js`)**。
- **[P2-2 · 三层级中文时间判定] 拦截主语插入未来结构（「三天后他会离开 / 三天后他们将结婚 / 两周后她要回来」），同时精准放行「三天后才发现真相 / 三天后才收到消息 / 三天后才知道他离开了」 (`core/director.js`)**。
- **[P2-3 · 三目标全量核销] `verifyEvidenceForProposal()` 检查全部提取出的核心结果组（最多 3 组），3 选 2 不再提前核销 (`core/auto-director.js`)**。
- **[P2-4 · 直接发言者 `doing` 边界] `isSpeakerOnly` 无公开/在场证据时不再透出后台 `doing` (`core/auto-director.js`)**。
- **回归与对抗验证**：16/16 ESM 语法通过、Gate 1 全仓跨模块扫描 0 错、`style.css` 490/490 括号闭合、**405/405** 测试全绿（含 v4.5.12 新增 11 项对抗用例 Tests 395–405）。

## v4.5.11 — 全通道信息隔离收口（世界层/计划合批共享投影、多人上下文私密目标物理隔离、未来时间防误判、simRev 状态指纹与多结果核销）

- **[P1-1 · 全通道承诺投影] `sim-world-batch`、`sim-plans` 与 `estimateWorldSimCalls` 统一开启 `sharedOnly` (`core/engine.js`)**：
  - 多实体共享请求统一传 `{ sharedOnly: targets.length > 1, allowPrivate: targets.length <= 1 }`，彻底阻止 `participants` 承诺与非全员同地的 `local` 承诺混入世界层合批与计划推理的共同上下文。
- **[P1-2 · 私人目标与欲望物理隔离] 多人共享请求关闭 `includeSecrets` 并对敏感 NPC 按需单人拆分 (`core/engine.js`)**：
  - 在场人物合批与离场人物合批中，当人数 `> 1` 且角色携带 `privateGoal`、`privateDesire`、私有 `knowledge`（`visibility === 'private'`）或 `private` 承诺时，仅对该敏感 NPC 拆分单人隔离请求（`in_scene_private_isolated` / `offscreen_private_isolated`），其余普通 NPC 维持合批且强制 `includeSecrets: false`。
  - 多组织合批（`sim-world-batch` / `sim-orgs`）同步对 `orgs.length > 1` 传 `includeSecrets: false`，避免跨实体泄露私人目标。
- **[P1-3 · 时间推断] 拦截未来时间参照误判 (`core/director.js`)**：
  - 新增 `FUTURE_AFTER_REF_RE` 并收紧 `DAYS_JUMP_RE` 中 `X天后` 的句首叙事跳转条件；准确拦截「我们三天后再见 / 三天后再联系 / 三天后就是她的生日 / 我想三天后离开 / 三天后见面吧」，同时保留「三天过去了 / 三天后，林夕终于回来了 / 她答应后过了三天 / 等了三天终于见面」等真实流逝。
- **[P2-1 · 并发状态指纹] `simRev` 轻量状态指纹扩展 (`core/auto-runner.js`)**：
  - 通道 C 快照新增 `publicGoal`、`doing`、`personalArc.coreGoal`、`personalArc.currentPursuit` 与活跃计划签名；仅当涉及方案的 NPC 核心目标或行动方向发生实质转变时，零 Token 淘汰旧方案，不误杀无关 NPC 更新。
- **[P2-2 · 直接发言者边界] 区分物理在场与直接发言者 (`core/auto-director.js`)**：
  - `isDirectSpeaker` 仅确认对话发言身份，不再将其未验证的幕后地点写入 `currentSceneLocs` 或解锁离场 `local` 动议。
- **[P2-3 · 多结果联合核销] 防止部分完成提前核销整条方案 (`core/auto-director.js`)**：
  - 新增 `extractClauseSpecificGroups()` 对多目标/多节拍方案（如「找到密信并确认交易对象」）拆分独立结果组，要求证据覆盖全部核心结果组才允许核销。
- **文档与测试收口**：修正 `TEST_REPORT.md` 顶部覆盖范围表述与 `README.md` 并发守卫措辞；全量回归 + 10 项 v4.5.11 新增对抗用例（Tests 385–394）**394/394 全绿**。

## v4.5.10 — 长地址四级地点隔离、多 NPC 合批私密承诺物理隔离、中文持续/长期时间与 simRev 语义过期校验封版

- **[P1 · 地点隔离] 废除 24 字符截断式地点授权，全链路统一接入 `isSameScopeLocation()` (`core/cognition.js` / `core/auto-director.js`)**：
  - `projectWorldFactsForDirector` 与 `filterCommitmentsForEntities` 权限判定阶段严禁对地点做 `clean(loc, 24)` / `clean(loc, 20)` 截断，统一传入完整原始地点调用四级结构比对 `isSameScopeLocation(locA, locB)`；展示截断 `clean(loc, 32)` 仅保留在最终拼接 Prompt 文本时使用。
  - `parseLocationStructure()` 补齐 `'未明确'` 与 `'暂无'` 为无效地点（返回 `null`），防止空/未明确地点误判同地。
- **[P1 · 合批隐私] 多 NPC 合批「分层挂载 + `private` 物理隔离」 (`core/engine.js` / `core/cognition.js` / `core/director.js`)**：
  - `filterCommitmentsForEntities()` 新增 `allowPrivate`、`allowParticipants`、`sharedOnly` 分层投影开关；多实体 `sharedOnly` 模式下，顶层共享池仅放全体共享的 `public` 与共同在场 `local` 承诺。
  - `inScene.length > 1` 时，仅对携带活跃/延期 `private`（或未知可见性 fail-closed）承诺的单个 NPC 拆分独立单人隔离调用（`in_scene_private_isolated`），其余普通在场 NPC 照常合批省 Token：顶层 `activeCommitments` 仅放共享 `public`/共同 `local`，各 NPC 专属 `participants` 承诺直接挂载至各自实体视图的 `ownCommitments` 字段。
  - `sim-world-batch`、`sim-plans` 与 `estimateWorldSimCalls` 同步在多实体场景下关闭 `allowPrivate`，`core/director.js` 正文连续层同步收紧为严格白名单 `PUBLIC_COMM_VIS.has(c.visibility)`。
- **[P1 · 时间推断] 补全中文持续时间、长期跨度与「答应后过了三天」语境 (`core/director.js`)**：
  - `DAYS_JUMP_RE` 新增持续动词分支（`等了 / 等待了 / 熬过(了) / 撑过(了) / 连续 / 一连`）与长期跨度单位（`半年 / 大半年 / X年`）。
  - 拆分 `FUTURE_INTENT_VERB_RE` 与 `COMPLETED_ACTION_THEN_ELAPSED_RE`：拦截「答应三天后见面 / 准备三天后离开」等未发生未来计划，精准放行「她答应后过了三天」等已发生动作后的真实时间流逝。
- **[P2 · 并发一致性] `simRev` 零 Token 双段重筛（世界状态有效性校验 + 去重） (`core/auto-runner.js` / `core/auto-director.js`)**：
  - 通道 C 启动时快照 `startNpcStates` 与 `startEventIds`；若飞行期间 `liveSimRev !== startSimRev`，先纯本地校验 `involvedNpcs` 是否失活/转私密/用 `!isSameScopeLocation` 离开原场景，以及飞行期间新增公开事件是否与方案 `title/hook` 重合（`charOverlapRatio >= 0.55`），通过后再跑 `dedupAndSanitizeProposals`，0 额外 LLM Token。
- **[P2 · 核销防误杀] 方案兑现证据升级为「防泛动词 + 物件级锚点校验」 (`core/auto-director.js`)**：
  - 剥离 `GENERIC_ACTION_VERBS`（找到/发现/看到/来到/离开/交给/告诉等泛动词）提取 `specificAnchors`；当 `specificAnchors.size > 0` 时必须命中至少 1 个实质物件/专有锚点，彻底防止「林夕找到了一封普通信」误核销「林夕找到密信」；NPC 名称剥离升级为大小写不敏感正则替换。
- **回归验证与门禁**：16/16 ESM 语法校验、Gate 1 全仓静态符号对齐扫描（0 错）、`style.css` 490/490 括号闭合、**384/384** 回归与对抗测试全绿（含 v4.5.10 新增 10 项对抗用例 Tests 375–384）。

## v4.5.9 — 稳定封版收口（全通道承诺投影、前置跨时语序、原子版本锁与四条防回归门禁）

- **[P0 · 热修] 补齐 `ui/panel.js` 缺失的 `bumpWorldRev` 导入**：修复手动新增承诺时可能触发的 `ReferenceError`，并同步在手动修改承诺状态（`updateCommitmentStatus`）与移除实体后递增 `worldRev`。
- **[P1 · 隐私核心] 承诺 `visibility` 全通道单一真相源投影 (`core/cognition.js` / `core/engine.js` / `core/store.js`)**：
  - 新增 `filterCommitmentsForEntities(w, targetEntities, { viewerLocs })` 统一执行四级权限隔离（`public` / `participants` / `local` / `private`，未知值 fail-closed 按 `private` 处理）。
  - `engine.js` 承诺输出 Schema 与 `validateChannelUpdates` 正式加入 `visibility` 字段，缺省回退严格收紧为 `'participants'`（不再默认 `'public'`）；4 处推演输入通道全部切换至 `filterCommitmentsForEntities(...)`。
  - `store.js:normalizeWorld()` 为老存档缺失 `visibility` 的既有承诺与 `pendingInitiatives` 补齐安全迁移（手动承诺→`public`，其余→`participants`）。
- **[P1 · 时间推断] 中文前置数词跨时与精细化回忆词过滤 (`core/director.js`)**：
  - `DAYS_JUMP_RE` 补充前置数词分支（「三天过去了」「十几天过去了」「两周过去了」「半个月过去了」「三天转眼就过去了」全判 `days`）。
  - 将 `NON_ELAPSED_CONTEXT_RE` 拆分为强阻断词与弱回忆词（`记得`/`想起`/`回忆` 仅紧接过去参照词时屏蔽），不再误杀「她记得过了三天」。
- **[P2 · 并发原子性与核销防误杀] (`core/profile-pipeline.js` / `core/auto-director.js` / `core/auto-runner.js`)**：
  - `profile-pipeline.js` 的 `bumpWorldRev(w)` 前移进第一次数据提交 `withWorldCommitLock` 事务内，消除锁间隙。
  - `auto-runner.js` 在 `liveSimRev !== startSimRev` 时对候选方案执行零 Token `dedupAndSanitizeProposals` 重筛：剔除撞车项、保留有效项，仅全军覆没时优雅跳过。
  - `auto-director.js` 拆开 `npcAnchors` 与 `actionAnchors`，存在实质动作/物件锚点时强制命中至少 1 个 `actionAnchor`，杜绝仅提 NPC 名字（如「林夕今天说了话」）误核销具体方案。
- **[工程门禁] 固化 4 条防回归门禁与独立可复跑 `test_v459.mjs`（374/374 全部通过）**：内置 16 模块全量未声明跨模块调用静态扫描与 v4.5.0 老存档迁移实测。

## v4.5.8 — 信息隔离双向闭环、双轨并发保护与中文跨时收口

- **[P1] 隐私隔离与可见性链路双向闭环 (`core/auto-director.js` / `npc-theater.js` / `cognition.js` / `engine.js` / `ui/panel.js`)**：
  - 彻底分离「聊天提及名字」与「真正在场」：`projectWorldFactsForDirector` 移除 `mentionedInChat` 写入 `inSceneIds`/`currentSceneLocs`，`verifiedInSceneIds` 仅接受真实在场证据（`in_scene`/`witnessed` 非私密日志或与玩家实体同处明确地点），不在场 `local` NPC 即使被提及也不再泄密。
  - 补齐上游 `visibility` 写入：`npc-theater.js` 批量/单人 `pendingInitiatives.push` 补写 `visibility: ix.visibility || 'participants'`；`cognition.js:addCommitment` 新增 `visibility` 字段（默认 `'participants'`，`engine.js` 公开场景与 UI 手动承诺显式传 `'public'`）；本地代码级承诺去重覆盖全量活跃承诺（不进 LLM Prompt）。
- **[P1] `worldRev` / `simRev` 双轨并发保护 (`core/store.js` / `engine.js` / `npc-theater.js` / `profile-pipeline.js` / `director.js` / `cleanup.js` / `auto-runner.js`)**：
  - 保留 `worldRev` 专司用户/结构性变更（手动改删合并人物、档案管线实质提交、手动指令/避雷/提案变更），新增 `simRev`（`bumpSimRev(w)`）专司后台自动推演提交（通道 A/B、生命周期同步），彻底消除同轮通道 A/B 落盘误杀通道 C 的问题；通道 C 自动触发时若同聊天 A/B 正在运行，短等至多 8s 以读取最新世界状态。
  - 补齐 `profile-pipeline.js` 实质提交时的 `bumpWorldRev(w)`，并将 `director.js` 与 `cleanup.js` 的 `bumpWorldRev(w)` 统一后置至参数校验与实际变更之后。
- **[P1] 中文多日跨度识别与分句语境过滤 (`core/director.js`)**：
  - `DAYS_JUMP_RE` 扩充中文复合数词（`十几天`/`十多天`/`十余天`/`两三天`/`三五天`/`数十天`/`二十天` 等），`NON_ELAPSED_CONTEXT_RE` 改为按分句局部判定，修复「她准备离开，不知不觉过了三天」被前半句误屏蔽问题。
- **[P2] 证据化核销相关性校验、弱模型中性风格兜底与 UI 异步一致性 (`core/auto-director.js` / `store.js` / `auto-runner.js` / `ui/panel.js`)**：
  - `fulfilledProposals` 拦截泛化口语短句（如「我知道了」），要求摘录原文命中目标方案实体/关键词锚点；未知/空 `style` 诚实落 `general`（`🎬 综合构思`）而不冒充三大核心风格；三态模式切换统一 `await saveSettings()` 并在切回启用态时清空陈旧 `lastSkipReason`；全量回归扩展至 `test_v458.mjs`（366/366 通过）。

## v4.5.7（稳定性与信息隔离安全收口：P0 时间单位修正 + 导演统一信息投影 + worldRev 并发守卫）

- **[P0] 自动时间流速严格时间单位分类（`core/director.js`）**：
  - 修正 `DAYS_JUMP_RE` 中裸匹配 `不知不觉过了|就这样过了` 导致把「不知不觉过了几分钟 / 就这样过了片刻 / 不知不觉过了半小时 / 就这样过了一刻钟」误判为 `days` 进而误推双轨时钟的严重缺陷。
  - 新增 `SCENE_ELAPSED_RE` 与 `MOMENT_ELAPSED_RE`，严格按时间单位分类：分钟/片刻→`moment`，小时/一刻钟/半日→`scene`，一天/次日→`day`，仅在明确出现天/日/周/月数量词时触发 `days`。
- **[P1] 自主导演统一公开信息投影 `projectWorldFactsForDirector()`（`core/auto-director.js`）**：
  - 建立默认拒绝（default-deny）的公开事实投影层，彻底收口 4 处隔离边界：
    1. **NPC 位置与状态隔离**：`unseen / private` 角色彻底隐藏位置、正在做与公开目标；无幕后日志且未在公开对话出场、未标 `public` 的离场 NPC 默认不暴露私密位置与状态。
    2. **主动动议可见性隔离**：`pendingInitiatives` 进导演 Prompt 必须同时满足 `observableSignal` 非空且 `visibility === 'public'`（或 `local` 且当事人在场），拒绝 `participants / private / unseen` 及未标可见性的动议（代码级去重仍覆盖全量动议）。
    3. **全局承诺严格白名单**：导演公开上下文仅接收 `visibility === 'public'` 的全局承诺，排除 `local` 与 `participants`。
    4. **排除 `backend_only` 标题泄露**：`activeDirectiveTitles` 与 `manualDirectives` 均显式排除 `scope === 'backend_only'`。
- **[P1] `worldRev` 语义提交版本计数器与五维并发校验（`core/store.js` + `core/engine.js` + `core/npc-theater.js` + `core/cleanup.js` + `core/director.js` + `core/auto-runner.js`）**：
  - 保留 `stateRev` 专司快照恢复/检查点回滚/导入，新增可选字段 `w.meta.worldRev` 与 `bumpWorldRev(w)`，覆盖世界推演、NPC 幕后提交、手动编辑人物、人物合并/删除/去重、以及非 `auto_director` 指令/导演状态修改。
  - `runDirectorChannel` 请求前同步捕获 `chatId / floor / tailHash / stateRev / worldRev`，提交前全量校验，世界已变更时丢弃过时方案并记录 `lastSkipReason = '检测到世界/人物或指令状态已更新，已丢弃过期方案'`。
- **[P2] 4 项可靠性与体验打磨**：
  - **方案兑现原文证据核销（`core/auto-director.js`）**：要求模型返回 `fulfilledProposals: [{ id, evidence }]` 并校验 `evidence`（≥4 字）真实存在于近期可见对话正文中，且仅对 `adopted / active` 方案生效；无证据或虚假核销绝不提前退役引导。
  - **诚实风格校验、禁止伪装标签（`core/auto-director.js`）**：移除 `dedupAndSanitizeProposals` 中把重复风格强行改标成其他风格的逻辑；同风格重复或跨风格高度同质（相似度 ≥0.55）直接过滤，宁可少给一张也不伪装风格。
  - **三态模式开关对称恢复通道 C（`ui/panel.js`）**：从 `关闭` 切回 `审阅模式` 或 `全自动托管`（或开启全自动托管）时，同步恢复 `s.autoRun.directorEnabled = true` 并保存设置。
  - **文档与测试报告同步（`README.md` / `TEST_REPORT.md`）**：补齐三通道、三风格导演、三态开关与信息投影架构说明，并在测试报告中逐条列明 `test_v457.mjs` 新增测试用例（331–352）。

- **[QA 全面质检加固]** 补齐 7 项边界与并发缺陷：`1天`/`1天后` 严格归 `day` 及无前缀经过时长分级；封堵对话提及 `private`/`unseen` NPC 时通过 `inSceneIds`/`currentSceneLocs` 的间接泄漏；`syncAutoDirectorLifecycle` 补齐别名索引；`runDirectorChannel` 前置 API/熔断检查；`mergeEntityInto`/`removeEntityById` 加提交锁并清理悬空 `pendingInitiatives`/`npcBackstageGuides`；回滚保持 `worldRev` 单调递增并补全其余语义写入点；设置页重新开启 `#og-auto-director` 自动恢复 `ad.mode = 'review'`。

## v4.5.6（三风格导演 × 底层强度锚定 + 3 项安全 P1 + 五方预算借用 + 三态模式开关）

- **核心体验升级（单次 API 稳出三风格导演卡）**：
  - `core/auto-director.js` 升级为三位风格导演同台提案协议：`character_intimate`（💞 情感拉扯）、`plot_momentum`（🧭 局势推进）、`twist_contrast`（⚡ 反差破局），每张卡强制锚定当前底层强度档位（`日常铺垫 / 暗流升温 / 冲突高潮 / 余波收束`），严守烈度天花板且仍只消耗 1 次 API 调用。
  - 修复「构思新方案 / 仍然构思一版 / 打回重编」手动触发时被温存期留白截胡的死循环：手动调用均透传 `forcePropose: true`，稳定输出 3 张不同风格卡片；若适合继续温存，仅在顶部展示 `blankAdvisory` 温和轻提示而不阻断出卡。后台通道 C 自动唤醒保持 `forcePropose: false` 保留留白一等方案。
- **3 项安全隔离与防串线 P1 修复**：
  - **[P1-1] `nextStep` 隐私隔离**：`buildAutoDirectorContext` 不再读取 `e.state.nextStep`，改为只读 `e.state.publicGoal` / `doing`，且仅当该角色最新幕后记录（`npcTheaterLogs[0]`）非 `unseen` / `private` 时才带出公开动向。
  - **[P1-2] 严格白名单与可观察信号隔离**：公开承诺改用严格白名单 `['public', 'local', 'participants']`；注入给导演的 `pendingInitiatives` 仅读取 `observableSignal`（无公开信号的不暴露给 Prompt，但保留在代码级去重中）。
  - **[P1-3] 世界版本号 `stateRev` 防回滚串线**：`w.meta.stateRev` 在 `restoreSnapshot` / `restoreCheckpoint` / `importWorld` 时单调自增；`runDirectorChannel` 提交前校验 `liveW.meta.stateRev === startRev`，不一致时丢弃过期方案并写入 `lastSkipReason = '检测到存档回滚，已丢弃过期方案'`。
- **五方正文联动与 UI 打磨**：
  - `adoptProposal()` 自动匹配 `involvedNpcs`（含外文别名）绑定 `directive.targetIds` / `targetNames`，NPC 幕后可感知与自己相关的已采纳导演方案，人物合并时同步重映射。
  - `core/director.js` 的 `buildInjectedPromptPreview()` 在装配完 Depth 3 与 Depth 1 后，将两层未用完的剩余字数动态借给 Depth 0 引导层（总字数上限不变，零额外 Token 浪费），避免五方齐开时互相挤掉。
  - `ui/panel.js` 将自主导演模式升级为 `关闭 / 审阅模式 / 全自动托管` 三态开关（再次点击已选模式也可切回关闭，切到关闭同步停用通道 C 自动运行），并在下方新增常驻三态说明注释；每张方案卡展示风格徽章与强度锚点。
  - 修正 `README.md` 模块数量说明（`core/` 13 → 14 个核心逻辑模块）。

## v4.5.5 — 快照满槽零副作用修复 + 切聊状态隔离收口

- **[P2] `core/cleanup.js`**：`runManualDeduplicateEntities()` 在调用 `snapshot()` 前浅拷贝备份 `w.snapshots`，当 `removed === 0` 时整组还原，彻底避免快照满槽（5 条）时点击「合并重复人物」空操作误顶掉最老一条历史快照。
- **[P3] `core/auto-runner.js` + `index.js`**：`clearAutoRunTimers()` 同步清空 `state.director.lastSkipReason / lastSkipAt`，并在 `CHAT_CHANGED` 切聊时以 `{ resetStatus: true }` 一并重置三通道的瞬时报错与静默状态，杜绝跨聊天串显。

## v4.5.4 — 老存档一键零 Token 去重入口 + 自主导演静默原因可见性

- **老存档一键零 Token 去重（`core/cleanup.js` + `core/engine.js` + `ui/panel.js`）**：
  - 在「世界档案 → 人物档案」顶部操作栏新增「合并重复人物」按钮，调用新增的 `runManualDeduplicateEntities()`（带 `withWorldCommitLock` 并发锁、合并前自动保存回滚快照、无重复时不污染快照列表、合并后自动刷新正文注入并在 Toast 列出具体合并对 `A→B`），老存档从 v4.3.6/v4.4.x 升级后可一键清理历史拆碎人名。
- **自主导演通道 C 静默原因透明展示（`core/auto-runner.js` + `ui/panel.js`）**：
  - `state.director` 与 `getAutoRunStatus().director` 新增 `lastSkipReason / lastSkipAt`，在因「高潮留白期」「玩家 OOC 优先退让」「冷静期」「开场白留白」或「飞行中分支漂移」自动跳过时实时记录，并在下次成功运行后自动清零；自主导演页副标题同步展示 `上次静默：…`，方便确认通道 C 处于正常监听而非卡住。

## v4.5.3 — 注入层别名在场对齐 + 合并全引用 1:1 迁移 + 欧陆变音词边界收口（v4.5 稳定版）

- **[P1-1] 正文注入层别名在场对齐（`core/director.js`）**：
  - `buildInjectedPromptPreview` 接入 `matchEntityInText(e, hay)`，修复外文名合并后角色以简称/别名出场时 `in_scene_only` 潜意识暗示被误判离场跳过的问题，同时杜绝 `"Greenwich"` 误命中 `Green`；事件相关度加权（`scoreEventRel`）同步兼容别名。
- **[P1-2] 合并引用 1:1 完整迁移（`core/cleanup.js`）**：
  - `remapEntityReferences` 补齐 `w.rumors`（`ownerId / owner`）、`w.events` / `w.interactions` / `w.delayedQueue`（`participantIds / participants` 去重替换）、`w.plans`（`owner` 字符串同步更新）以及实体内部 `relationships` / `commitments` / `knowledge` 的纯名字引用，与 `archiveAndRemoveByIds` 实现 1:1 对称，合并人物不再误删旧名挂靠的事件、交互、延迟队列或传闻；合并时同步补全缺失着装。
- **[P2] 边界加固（`core/cleanup.js` + `core/store.js`）**：
  - `deduplicateEntities` 候选集显式排除 `isPlayerEntity(e, w)`，杜绝玩家主角与同名 NPC 发生自动合并。
  - `PURE_LATIN_NAME_RE` 与词边界正则升级为 Unicode `\p{Script=Latin}` 属性匹配，完整覆盖法/德/西语等带变音符人名（`Céline`、`François`、`Éléna`、`Müller`），并补充 `ß/æ/œ/ø/ł` 拉丁连字归一化。

## v4.5.2 — 自主导演 5 项功能缺陷收口 + 外文人名防拆碎 + 精准「仅在场」判定 + NDE 导演防漂移加固

- **自主导演与通道 C 全部 5 项实锤 Bug 修复（2 P0 + 3 P1）+ `index.js` 隐藏缺陷修复**：
  - **[P0-1]** `core/auto-runner.js`：补齐 `scheduleAutoRunAfterReply` 入口守卫对 `directorEnabled` 的判断，并接入通道 C 错峰自动调度计时器（`delayMs + 1100ms`）；`evaluateDirectorWakeup` 仅统计未过期打回记录、支持玩家显式 OOC 自动退让与回滚楼层防负数死锁；`runDirectorChannel` 新增飞行中分支/楼层漂移守卫（借鉴 NDE 防回退污染）。
  - **[P0-2]** `core/auto-director.js`：修正跨系统去重与 P3 上下文读取字段，改为读取真实 `pendingInitiatives` 字段（`fromName / targetName / action / observableSignal`）与 `commitments` 状态（`active / delayed` + `owner`）；修复 `pushSection` 换行保留（`cleanMultiline`）；升级相似度为二元词组 Dice 相似度（降低中文单字误撞）。
  - **[P1-1]** `core/auto-director.js` + `ui/panel.js`：新增 `retireLinkedDirective()`（仅作用于 `source === 'auto_director'`，绝不误伤玩家手动引导），覆盖 LLM 核销、手动「已演完」「忽略」及离场超时 4 条路径，彻底消除僵尸引导持续注入；「已演完 / 忽略」按钮立即触发强制重注入。
  - **[P1-2]** `core/auto-director.js` + `core/auto-runner.js`：新增 `getActiveRejected(ad, currentFloor)`，严格按 `(curFloor - r.floor) <= r.ttl` 衰减过期打回记录并在写回时清理，不再永久拉黑或无限唤醒。
  - **[P1-3 + index.js]** `index.js` 修复 `syncAutoDirectorLifecycle` 误传未定义 `msgs` 导致的静默 `ReferenceError`（改为 `visibleMsgs`）；`core/auto-director.js` 内部统一先过滤隐藏楼层计算 `curFloor`，并用 `matchEntityInText`（含别名与外文词边界）判定角色在场；`core/adapter.js` 新增统一 `isHiddenRow()` 覆盖 `is_system / hidden / is_hidden / extra.*`。
- **外文人名防拆碎与手动合并（`core/store.js` + `core/cleanup.js` + `core/profile-pipeline.js` + `ui/panel.js`）**：
  - 升级 `isLikelySameCharacterName(nameA, nameB, aliasesA, aliasesB)`：支持别名交叉匹配、NFD 变音符剥离、欧陆贵族介词/头衔停用词（`de/du/von/van/lord/sir/...`）归一化与多词集合等价匹配（如 `Gaspard de Valois ↔ Gaspard Valois`）。
  - 新增 `extractLatinTokens()` 与 `deduplicateEntities` 第二轮「唯一单词归属」自动归并（如 `Gaspard` 唯一归入 `Gaspard de Valois`，存在同名歧义如 `John Smith` / `John Doe` 时拒绝误并），合并时自动保留旧名入 `aliases` 并重映射全库引用。
  - 新增 `mergeEntityInto(sourceId, targetId)`（合并前自动快照）及人物卡「合并到…」按钮、手动编辑弹窗「别名/简称」锁定输入框。
- **「仅在场」精准分层判定与 P2 体验打磨**：
  - 新增 `matchEntityInText(entity, text)`（外文名区分大小写 + 字母边界，避免 `"green eyes"` 误命中 `Green`），重构 `selectActiveTargetNpcs` 的 `scene` 模式为「最新 2 楼优先 + 前 4 楼次级 + 远程提及词（听说/提到/想起/寄信给等）降权」。
  - 导演页重新折叠「实际生效验证与淡出状态」；「打回重编」补齐失败/留白/成功 Toast 反馈；保存自动推演设置 Toast 同步显示自主导演开关状态。

## v4.5.1 — v4.5.0 四项审查缺陷收口 + 原生自主导演引擎上线（Phase 2）

- **v4.5.0 审查缺陷全清（1 P0 + 3 P1 + 2 P3）**：
  - **[P0]** `ui/panel.js` 全局 `[data-tab]` 点击监听改为调用 `navigateTo(b.dataset.tab)`，修复点击子标签或空状态「配置 API」后二级导航栏消失的问题。
  - **[P1]** `core/director.js`：`DAYS_JUMP_RE` 中 `转眼/一晃` 必须后接明确数量词（不再误判「转眼间拔剑」「一晃眼消失」）。
  - **[P1]** `core/director.js`：`NON_ELAPSED_CONTEXT_RE` 移除单字 `等`，替换为精确将来条件短语，不再误杀「次日清晨在门口等他」「几天后众人齐聚」。
  - **[P1]** `core/director.js`：显式 OOC 跳时（Priority 1）补齐同楼层指纹幂等降级守卫。
  - **[P3]** 合并导演页重复调试折叠框，页脚计数改为 `引导 · 暗示` 独立展示，暗示页跳转按钮文案同步为「前往自主导演」。
- **阶段二：原生自主导演引擎（`core/auto-director.js` + 第 3 独立通道）**：
  - **严格白名单 + P0→P5 Token 预算上下文装配**（默认 1800 / 硬上限 3200），严禁读取 `unseen` 事件、`privateGoal` 或 NPC 私有认知，导演私密 `vault` 绝不外泄到正文或 NPC 幕后。
  - **6 态方案生命周期**：`ready → adopted → active → fulfilled / expired / rejected`（注入仅升格 `active`，`fulfilled` 仅在真实正文核验或手动点击时置位），附跨系统去重、废案过滤与反白熊清洗。
  - **字段级分治回滚**：`restoreSnapshot` / `restoreCheckpoint` 保留 live `mode` 与 `rejected`，回滚 `vault`，按目标楼层清理未来 `proposals` 并钳制 `lastRunFloor`。
  - **第 3 物理隔离自动通道**：`core/auto-runner.js` 新增 `state.director`、`evaluateDirectorWakeup()` 与 `runDirectorChannel()`，失败不推冷却、切聊天自动丢弃、与 `world`/`npc` 互不阻塞。

## v4.5.0 — UI 架构瘦身（12→6 主标签）与安全自动时间流速

- **自动时间流速引擎（零 Token）**：`core/director.js` 新增 4 级优先级 `inferTimeScaleFromChat(visibleMsgs, prevTimeMeta)`（玩家显式跳时 OOC 最高权 → 将来时/计划/回忆语境排错 → 高置信度跨日/多日转场 + 同楼指纹幂等降级 → 原地短对话 `moment` / 模糊保守 `scene`）。`core/store.js` 新增 `timeMeta`（随快照/检查点自然回滚）；`core/engine.js` 在 `reasonModules()` 顶部单一入口锁定 `resolvedTimeScale` 并仅在成功提交后更新 `lastJumpFloor / lastJumpSig`。
- **UI 12 → 6 主标签与按需单页渲染**：顶栏收编为 **总览 / 自主导演 / NPC幕后 / 潜意识暗示 / 世界档案 / 设置**，新增 `navigateTo()` 兼容全部旧跳转链接；`世界档案`（5 子页）与 `设置`（3 子页）均按需单页渲染。
- **总览页与导演/暗示页瘦身**：空存档展示单张开局引导卡；正常态以单行三支柱摘要条替代 2+1 焦点卡，移除手动 `#og-ov-timescale` 下拉与重复入口，折叠世界主轴与高级推演；导演页预留 v4.5.1 自主导演方案区并将手动张力/镜头/预览收入 `<details>`；清理死绑定 `[data-dtarget]` 并在 `add-hint`/`add-directive` 后立即刷新注入预览。
- **100% 兼容 v4.4.7 存档**：保留 `w.meta.timeScale`、`w.directives` 与全部底层核心逻辑不变。

## v4.4.7 — 「因果导演」与「潜意识暗示」正式拆分并列强调

- **三大核心一级入口并列（`ui/panel.js` + `style.css`）**：将原「导演与暗示」标签页拆分为两个独立强调的一级标签页——**「因果导演」**（紫点标识，`d.type !== 'hint'` 计数）与**「潜意识暗示」**（金点标识，`d.type === 'hint'` 计数），与**「NPC 幕后」**（翠绿点标识）三足鼎立。
- **世界总览三卡并列（`ui/panel.js` + `style.css`）**：概览页聚焦区升级为 3 列卡片（`NPC 幕后动态` / `因果导演` / `潜意识暗示`），各自拥有独立边框强调色、实时状态角标与直达按钮；平板/移动端自动 2 列 / 1 列折行防挤压。
- **独立草稿防串改（零新 Bug 设计）**：拆分 `dirDraft`（默认 `direction`）与 `hintDraft`（固定 `hint`），独立表单提交动作 `add-directive` / `add-hint` 与独立历史切换 `hintShowHistory`，防止切换标签页时草稿互相覆盖；「人物档案 → 给Ta加潜意识暗示」改为直跳独立 `hints` 标签页并预选目标角色。
- **100% 向前兼容**：零修改 `core/director.js`、`core/world-premise.js`、`core/engine.js`、`core/cognition.js` 与 `w.directives` 存档结构，旧存档无需迁移。

## v4.4.6 — 存在性否定排雷短语补全（最终稳定版）

- **P2 修复（存在性否定排雷补全）**：`core/world-premise.js` 的 `NEGATION_PREFIX_RE` 补充 `不会出现 / 不会有 / 不会存在 / 不会包含 / 不会含有 / 不会带有 / 不会加入 / 不会引入 / 不会涉及 / 不会发生 / 不会产生 / 不可能出现 / 不可能有 / 不可能发生 / 不存在 / 并无 / 毫无` 等存在性否定短语，彻底修复「剧情中不会出现NTR」「绝对不会有出轨」落入正向分支的问题，同时零影响 Step 2 对「笨拙不会恋爱」「绝不会背叛同伴」等人物性格描写的保护。
- **零架构扰动**：除 `core/world-premise.js` 1 行正则补全与版本号同步外，其余全部模块保持原样。

## v4.4.5 — 世界书启发式分类三层正交管线与精细语义收口

- **三层正交前置管线（P1 修复）**：`core/world-premise.js` 将前缀判定拆分为独立顺序三步：① `POSITIVE_IDIOM_OR_DOUBLE_NEG_RE`（豁免「不禁 / 情不自禁 / 无法避免的 / 不可避免的 / 不乏」，彻底消除成语与双重否定误伤）；② `BEHAVIOR_TRAIT_NEG_RE` 提前至排雷正则之前独立生效，修复原死代码分支，且对 `ntr_drama` 命中忠诚/行为否定（「从未出轨」「从不出轨」「绝不会背叛恋人」）直接跳过记 0 分，不排雷也不加正向分；③ `NEGATION_PREFIX_RE` 补齐「不想写 / 不想看 / 不想走 / 不写 / 别写 / 千万别 / 切莫」等作者排雷表达。
- **普通背叛与情感 NTR 分离（P1 修复）**：将泛用词「背叛」移出 `ntr_drama` 强词并归入 `revenge_scheme`，`ntr_drama` 仅保留情感关系限定词（「情感背叛 / 背叛恋人 / 背叛伴侣」等），消除「背叛国家 / 朋友背叛展开复仇」误判。
- **专属 NTR 词与过往创伤背景分离（P2 修复）**：将 NTR 词拆为 `CORE_NTR_TERMS`（专属词命中 ≥1 次压制纯爱）与 `BROAD_NTR_TERMS`（需非过往创伤语境下命中 ≥2 次才压制纯爱），新增「前任 / 曾被 / 曾经的 + 出轨/情感背叛 + 创伤/伤害」背景保护，彻底避免「前任出轨后纯爱重逢」或「不想写 NTR，但角色遭遇出轨创伤」误杀。
- **零架构扰动**：除 `core/world-premise.js` 与版本/文档同步外，NPC 自主性、导演、关系链、合批与存档模块保持原样。

## v4.4.4 — 世界书否定题材与 NTR/纯爱冲突识别精准修复

- **P0 修复（中文否定题材识别补全）**：`core/world-premise.js` 将否定前缀扫描窗口由 8 字扩至 16 字，并扩展 `NEGATION_PREFIX_RE` 覆盖「明确禁止出现 / 不希望出现 / 不要有任何 / 拒绝任何形式的 / 不允许存在 / 杜绝一切 / 避免出现」等带语法连接词的常见中文排雷句式，避免将明确排除题材误判为正向主类型。
- **P0 修复（NTR 世界书被误判为纯爱）**：补齐 `ntr_drama` 常见中文 ACGN 关键词（`黄毛 / 苦主 / 恶堕 / 戴绿帽 / 挖墙脚 / 偷腥 / 红杏出墙 / 背德 / 不伦 / netorare / cuckold` 等），将「从未」纳入人物性格描写豁免以防「从未背叛」反向封禁 `ntr_drama`，并新增显式正向 NTR 与 `pure_romance` 的互斥消歧规则（同时同步写入 LLM 分类提示词），彻底解决 NTR 世界书因铺垫「情侣/青梅竹马/同居」而被误判为纯爱的问题。
- **P1 修复（文档版本同步）**：`README.md` 标题与核心能力清单同步至 `v4.4.4`。
- **零架构扰动**：不改动 NPC 自主性、信息隔离、关系链、合批推演、双通道自动运行与检查点机制。

## v4.4.3 — 轻节拍收束护栏与最终上线封版

- **UI 收口（P3）**：`ui/panel.js` 轻节拍按钮渲染条件收窄为仅当存在 `active` 或 `pending` 节拍时显示「推进下一拍 / 恢复节拍」与「抽身延后」，全部节拍收束进入平滑淡出期后自动隐藏，彻底消除空增 `deferCount` 的可能。
- **状态机防御加固**：`core/director.js` 的 `advanceDirectiveBeat()` 新增 `curIdx < 0` 终态早退护栏，防止对已全部收束的轻节拍执行 `defer`、`resume` 或 `jump` 时出现空增计数或反向重新激活已完结节拍的边界缺陷。
- **事件处理一致化**：`ui/panel.js` 中 `data-dirbeat` 与 `data-dirdefer` 均补充 `if (!res.updated) return;` 保护，避免无变更时误弹提示。
- **全量验证**：15/15 ESM 语法检查通过、CSS 471/471 括号平衡、284/284 项 Node ESM 回归测试零失败。

## v4.4.2 — 边界问题全量收口与第三阶段轻节拍完整控制

- **[P2 修复] 世界推演 OOC 抢占限域对齐**：`core/engine.js` 的 `sim-world-batch` 与分步 `sim-events` 同步收窄为仅扫描最近 2 条中最后 1 条 `role === 'user'` 玩家消息，与 `index.js`、`ui/panel.js` 保持 100% 同口径，彻底消除历史 OOC 粘滞。
- **[P3 修复] 清空避雷锚点回滚不再复活**：`core/store.js` 的 `restoreSnapshot()` 与 `restoreCheckpoint()` 改为无条件写回 `keepAvoidanceAnchors`，手动清空全部避雷锚点后再回滚不会复活旧锚点。
- **[P3 修复] 删玩家错字楼层不再误记 AI 避雷片段**：`index.js` 在 `MESSAGE_DELETED` 时校验缓存的 `lastAssistantReplyText` 是否仍健在末楼，若未删 AI 回复则跳过本次 delete 避雷记录。
- **[架构收口] `inferClockKind` 单一真相源（SSOT）**：收口到 `core/store.js` 统一导出，供 `core/cognition.js` 与 `core/director.js` 共享，零重复正则、零循环依赖。
- **[第三阶段完结] 轻节拍交互闭环与概览变动条**：概览页「推进世界」下方新增 `w.meta.lastTickDiff` 实时变动条；导演卡片支持轻节拍进度徽章、点击未来节拍向前跳拍（`jumped_to`）与一键「抽身延后」（连延 2 次自动暂停回归自由生态）。

## v4.4.1 — 全量缺陷收口与第二阶段深度强化（因果精准度与双类时钟）

- **[P1 修复] 并发提交不再撤回避雷锚点 TTL 衰减**：`core/engine.js` 改用按 `id` 增量并集（仅合入本次推演启动后新产生的 live 锚点），彻底杜绝过期锚点原地复活。
- **[P1 修复] 检查点回滚保护避雷计数与锁定导演档位并落盘**：`core/store.js` 的 `restoreCheckpoint()` 保留 `avoidanceTracker / avoidanceAnchors / timeScale` 与 `userLocked` 的 `directorState`；`handleBranchChange()` 在分支信号变化时自动持久化。
- **[P1 修复] 删楼（`MESSAGE_DELETED`）不再误把幸存玩家发言写入避雷锚点**：`index.js` 在删楼前缓存最近一条 AI 回复文本，`handleBranchChange('delete')` 严禁读取幸存末楼玩家文本，并按被删楼层（`targetFloor + 1`）准确记录。
- **[P2 修复] OOC/导演抢占检测精准限域与防误触发**：`buildInjectedPromptPreview` 新增 `lastUserText`（`index.js` 与 `ui/panel.js` 仅提取最近 1 条 `role === 'user'` 玩家消息），中文触发词（导演/小纸条/系统指示/幕后）要求括号或 `<<<...>>>` 包裹，彻底杜绝 AI 正文台词误触发与 4 轮粘滞。
- **[P2 修复] UI 交互修复**：修复「恢复节拍」按钮弹窗误报「已推进到下一节拍」的时序问题；补齐 `#og-dir-cond` 与 `#og-dir-beats` 的 `input` 监听及草稿重置字段，切换选项重绘不再丢草稿。
- **[第二阶段优化] 4 档时间流速真实步长 + 双类时钟全链路对齐**：新增 `getClockStep(clockKind, timeScale)`（`objective_deadline`：片刻 0 / 场景 1 / 一天 2 / 多日 4；`event_pressure`：1 / 1 / 2 / 3），接入 `processDelayedQueue()` 与 `addCommitment()` 自动打标。
- **[第二阶段优化] 反白熊吞尾标点 + 世界层合批与分步事件全量对齐**：`WHITE_BEAR_SPOILER_RE` 吞掉紧随标点杜绝孤立句号；`sim-world-batch` 与分步 `sim-events` 同步补入 `worldPremise`（含 `excludedGenres`）、`globalDirectives`、`directorState` 与 `avoidanceAnchors`，并记录轻量 `w.meta.lastTickDiff`。

## v4.4.0 — 原生因果导演引擎与时间流速深度升级

- **因果导演与 NPC 幕后、潜意识暗示同级强化**：在三层注入（Layer 3）、世界层合批推演（`sim-world-batch`）、NPC 幕后引擎与 UI 总览/导演中枢全面提升为一级核心模块。
- **反白熊效应防剧透防火墙**：重写 `core/director.js` 场景层原有否定式剧透禁令为正向镜头描述，并在三层注入出口接入 `sanitizePublicInjection()` 自动剥离反向剧透句与后台术语。
- **四态智能让戏路由 + 情绪区分防疲劳 + OOC 抢占退让**：新增 `w.meta.directorState`（`tension / tensionMood / stageMode / decelerateLens / beatNote / userLocked`），区分连续高冲突疲劳与亲密/余波沉浸让戏，检测到玩家 `<<<...>>>` 或 `OOC/导演/小纸条` 指令立即退让。
- **零成本局部避雷锚点**：直接挂载在 `handleBranchChange()` 上，同楼连刷重 Roll ≥3 次或删楼/改楼自动记入 `w.meta.avoidanceAnchors`（±10 楼范围、TTL 6 轮、上限 8 条），同时支持手动添加/移除。
- **双类时钟 + 4 档时间流速**：新增 `moment / scene / day / days` 4 档 `timeScale`；区分 `objective_deadline`（客观期限，片刻对话内冻结不扣减）与 `event_pressure`（事件压力，随互动与推演自然推进）。
- **导演指令条件触发与 2–4 拍轻节拍**：`addDirective()` 向前兼容扩展 `triggerCondition`、`beats`（向前跳拍、连续 2 轮抽身自动暂停回归自由生态）与落地自动衔接 2 轮平滑淡出。
- **世界推演因果三态约束**：在 `sim-world-batch` 明确区分 `confirmed_move` / `subjective_belief` / `open_opening`，杜绝越权代决，并 100% 向前兼容 `v4.3.6` 存档。

## v4.3.6 (2026-12-27) · 轻量体验收口

### 优化（`core/world-premise.js`）
- **短文本短路可读原因**：有效设定不足 80 字触发 `heuristic_short_circuit` 时，返回 `error: '有效设定仅 X 字（不足 80 字），已跳过 LLM'`，避免面板只显示 `（规则兜底）` 误导为接口静默失败（`scan-fast` 主动快速路径仍保持 `error: ''`）。
- **冷却保护可读原因**：命中 10 分钟失败冷却（`cooldown_fallback_heuristic` / `skipped_cooldown`）时同步返回可读提示 `'此前识别失败，冷却保护中（可稍后重试）'`。
- **可选 `maxTokens` 透传钩子**：默认维持 `PREMISE_LLM_MAX_TOKENS = 1600`（不增加普通对话模型开销），同时在 `classifyPremiseWithLlm()` 与 `ensureWorldPremise()` 上预留可选 `maxTokens` 参数，方便未来推理模型按需上调。

## v4.3.5 (2026-12-27) · 世界主轴截断修复与失败原因透传

### 修复与优化
- **[P1] `core/world-premise.js`**：将 `PREMISE_LLM_MAX_TOKENS` 由 `700` 提升至 `1600`，避免中文长世界书在末尾 `evidence` 处触发 `finish_reason=length` 截断导致整条识别结果被丢弃并静默降级为规则兜底。
- **[P2] `core/world-premise.js`**：在 `classifyPremiseWithLlm()` 提示词中明确条数与单条字数上限（`coreConflictOrTheme` / `protagonistDynamic` 各 <= 50 字、`worldRules` / `factionsOrPowerMap` 各 <= 4 条且 <= 30 字、`evidence` <= 2 条且 <= 25 字），显著降低输出膨胀与二次截断概率。
- **[P2] `core/world-premise.js` / `ui/panel.js`**：`ensureWorldPremise()` 捕获 LLM 异常信息并通过返回值 `error` 字段透传（不改动 `world.meta.worldPremise` 存档结构）；面板在降级为「规则兜底」时使用 `toastr.warning`（避免误用不存在的 `warn`）直接展示简短失败原因。

## v4.3.4 (2026-12-27) · 精准边界维护版

### 修复与边界加固（只动 5 个源码模块，零数据结构变更）
- **[P1-1] 版本文档同步**：补齐 `CHANGELOG.md` 的 v4.3.3 完整记录与本节 v4.3.4 记录；`TEST_REPORT.md` 同步至 v4.3.4 并明确列出已执行与未执行验证项；`manifest.json` 与 `core/store.js` 的 `VERSION` 同步升至 `'4.3.4'`。
- **[P1-2] `core/world-premise.js`**：在 `classifyPremiseHeuristic()` 的否定窗口中区分「人物性格/行为否定（如 `傲娇从不表白`、`笨拙不会恋爱`）」与「题材排雷否定（如 `无NTR`、`非纯爱主线`、`拒绝虐恋`）」，避免角色性格描写误拉黑主题材；补齐 6 类否定回归用例。
- **[P2-1] `core/npc-momentum.js`**：零外部依赖（避免与 `store.js`/`cognition.js` 循环引用）新增 `extractLocationHierarchy()` 与 `hasHardZoneConflict()`；保持 `parseLocationZone()` 的 `{ zone, subLocation, raw }` 结构不变，同时在 `isSameLocationZone()` 中拦截校区/楼栋冲突（如 `东校区 vs 西校区`、`A栋 vs B栋`），并在 `computeSpatialOpportunity()` 中将楼层/房间/子地点冲突（如 `二楼走廊 vs 五楼天台`、`外门广场 vs 禁地密室`）降级为 `'reachable'`。
- **[P2-2] `core/cognition.js`**：`projectRelationChainsForNpc()` 在 `target` 与第三方 `observer` 视角取消 `observableSignal` 为空时回退暴露发起者 `cause`；`updateRelationshipStanding()` 新增可选参数 `{ covert = false, knownByEntity = true }`（默认兼容旧调用），避免暗中/无感知行为 silently 提升受助者好感/信任。
- **[P2-3] `core/auto-runner.js`**：`scheduleAutoRunAfterReply()` 入队时捕获 `scheduledChatId`，防止切换聊天后旧防抖定时器误触发新聊天；`runWorldChannel()` 与 `runNpcChannel()` 在返回 `aborted` / `failed` / 零成功且含错误列表时不推进水位，防止限流/超时后永久漏跑。


### 封版对抗测试补丁（v4.3.4 原地收口 · B1–B3, O1）
- **[B1 · P2] `core/world-premise.js`**：从 `isBehaviorTraitNeg` 中移除 `|绝不`，确保「绝不修仙 / 绝不NTR」等硬排雷表述正常拉黑对应题材，不再反向加分。
- **[B2 · P2] `core/npc-momentum.js`**：`buildCoLocatedActors()` 与 `findCoLocatedRelayPair()` 同步接入 `hasHardZoneConflict()`，杜绝不同校区/楼栋角色混入同地名单或微接力对。
- **[B3 · P3] `core/npc-momentum.js`**：新增 `normCnNum()` 与 `normSubLoc()`，统一归一化中文与阿拉伯数字的楼栋/楼层/子地点（如 `1号楼 vs 一号楼`、`二楼走廊 vs 2楼走廊`）。
- **[O1 · P3] `core/engine.js` / `core/npc-theater.js`**：3 处 `updateRelationshipStanding()` 调用透传 `{ covert: Boolean(rs?.covert), knownByEntity: rs?.knownByEntity !== false }`，让暗中行为保护在真实推演中直接生效。

## v4.3.3 (2026-12-27) · 世界书读取与网络诊断热修

### 修复与优化
- **[P0] `core/adapter.js` / `core/world-premise.js` / `core/npc-theater.js`**：新增全源外部世界书异步加载器 `loadActiveWorldbookEntries()`（覆盖角色主绑定 `extensions.world`、额外绑定 `extra_books`、聊天绑定 `ctx.chatMetadata.world_info`、全局勾选 `selected_world_info`，经酒馆原生 `ctx.loadWorldInfo()` 加载，带 30s TTL 缓存、单书异常隔离与外部优先覆写去重）及同步缓存读取 `getCachedExternalWorldbookEntries()`；`card` 为空时自动定位当前主卡。
- **[P1] `core/adapter.js` / `core/npc-theater.js`**：抽出统一 `isLoreEntryEnabled(e)`，完整覆盖 `disable !== true && disabled !== true && enabled !== false`，统一应用到 `extractProfile()`、`selectRelevantLoreEntries()`、`selectPremiseLoreEntries()` 与 `extractWorldviewSummary()`。
- **[P1] `core/adapter.js`**：`extractProfile()` 补回 `constant: Boolean(e?.constant)`；`collectPremiseSources()` 同时兼容字符串与数组 `tags`，并将角色卡文本上限收紧至 1000、世界书预算下限提高至 1000；同权重同常驻下优先保留 120–600 字的完整设定条目。
- **[P2] `core/adapter.js`**：`PREMISE_TITLE_BLACKLIST_RE` 为英文短词补充 `\b` 词边界，并将 `style`/`script` 收窄为独立标题或复合噪声（如 `CSS Style`、`UI Script`），避免误杀 `Ancient Script & Magic Style` 等英文设定标题。
- **[网络诊断] `core/llm.js`**：增强 `fetchTextWithTimeout()` 对 `TypeError: Load failed`、`Failed to fetch`、`NetworkError` 及 Mixed Content 的中文原因提示，保留直连 `fetch()`、`code = 'NETWORK'`、`originalMessage` 与 `cause` 不变。

## v4.3.2 (2026-12-27) · 封版热修

### 修复（仅 2 处精确边界 Bug）
- **[P1] `core/world-premise.js`**：将 `NEGATION_PREFIX_RE` 锚定至 `prefix` 末尾（`$`），允许否定词与目标关键词之间最多隔 0–2 个修饰/引号/空白字符，彻底消除同句排雷表达误拉黑紧随真实题材词的问题（如「纯爱无NTR的校园恋爱」仅排除 `ntr_drama` 并保留 `pure_romance`；「她从不怀疑这段恋爱，也不后悔修仙」`excludedGenres` 为 `[]`）。
- **[P3] `core/npc-theater.js`**：`runNpcTheater()` 入口的 O2 兜底识别改为传入浅拷贝 `draftWorld`，避免原地修改活对象 `w` 导致 `withWorldCommitLock()` 内 `!liveW.meta?.worldPremise?.primaryGenre` 恒为 `false`、`await saveWorld()` 成为死代码。

## v4.3.1 (2026-12-27)

### 热修：世界书自主题材识别引擎封版修复（B1–B5, R1–R2, O1–O2 + TDZ 顺带修复）
- **[B1 · P1]** `core/adapter.js` 的 `selectPremiseLoreEntries()` 兼容 `e.name || e.title || e.comment || keysArr.join('/')`（同时支持 `e.keys` 与 `e.key`），并将 `系统提示词 / 系统指令 / system prompt` 纳入 `PREMISE_TITLE_BLACKLIST_RE`，确保内嵌世界书的标题黑名单过滤与高权重排序完全生效。
- **[B2 · P1]** `core/world-premise.js` 对纯 ASCII 字母/数字关键词强制启用词边界 `\b...\b`，并将 `pure_romance.strong` 中的独立代词 `'he'` 替换为 `'happy ending'` / `'甜宠he'` / `'纯爱he'`，消除英文/双语卡（如 `the` / `intro` / `entry` / `control`）高置信误判为 `pure_romance + ntr_drama` 的问题。
- **[B3 · P1]** `core/profile-pipeline.js` 移除 `!w.meta?.worldPremise?.primaryGenre` 的升级阻断，改为每次扫描通过 `premiseChecked` 对主卡执行一次，交由 `ensureWorldPremise()` 自身 6 道护栏统一处理 `heuristic → llm` 升级、缓存命中、哈希漂移标脏与冷却。
- **[B4 · P2]** `core/world-premise.js` 在否定窗口判断前按句内分隔符（`[。！？!?\n；;，,]`）截断，避免跨句否定词（如「不要害怕。修仙界…」）把真实主题材误拉黑进 `excludedGenres`。
- **[B5 · P2]** `ui/panel.js` 点击「重新识别世界书」时将耗时的 LLM 网络请求移至 `withWorldCommitLock()` 锁外（在浅拷贝 `draftWorld` 上执行），仅在落盘写入时加锁；若已勾选 `userLocked` 则先弹确认提示并在更新后保留锁定状态。
- **[R1 · P2]** `ui/panel.js` 世界主轴卡片新增 `primaryGenre` 下拉选择框（配套 `#origin-root .og-premise-field select` 样式），手动保存时同步写入并自动清除 `excludedGenres` / `subGenres` 冲突项。
- **[R2 · P3]** `core/world-premise.js` 在 `heuristic_short_circuit` 与 LLM 失败兜底分支补齐 `sourceHash`。
- **[O1 · P3]** `ui/panel.js` 「重新识别世界书」按钮新增运行态禁用与 `识别中…` 文案，防止连点。
- **[O2 + TDZ · P3]** `core/npc-theater.js` 将 `wfTaskId` 声明上移至 `ensureWorldPremise()` 调用前（顺带修复此前 `wfTaskId` 处于 TDZ 被 `catch` 吞掉的隐患），并在启发式兜底产出新主轴时于锁内轻量持久化。


### 全面自检补充修复（v4.3.1 封版复核）
- **[自检-1 · P1]** `core/profile-pipeline.js` 的 `batch.worldPremise` 提交合并补齐 `...prevWp`，彻底避免覆盖清空 `primaryGenre` / `subGenres` / `excludedGenres` / `recommendedPacing` / `confidence` / `evidence` / `detectedBy` / `sourceHash` / `protagonistDynamic`；同时将 `premiseContext` 哈希纳入 `parseSingleCard` 的 `cacheKey`。
- **[自检-2 · P2]** `core/adapter.js` 的 `collectPremiseSources()` 兼容 SillyTavern 原生 Object-map 世界书词条格式（`{ "0": {...}, "1": {...} }`），不再静默丢弃非数组形态的全局世界书条目。
- **[自检-3 · P2]** `core/world-premise.js` 扩展否定前缀成语/正向搭配豁免（`无数/无上/无可/不断/不停/忍不住/禁不住/不仅/不知/不自觉` 等），避免正向剧情文本误触发否定惩罚。
- **[自检-4 · P2]** `core/world-premise.js` 在 `ensureWorldPremise()` 中保护 `detectedBy === 'manual'` 的手动编辑结果，即使用户未勾选 `userLocked` 也不会被自动扫描静默覆盖（仅显式点击「重新识别世界书」时刷新）。

## v4.3.0 (2026-12-26)

### 新增：世界书自主题材识别引擎（`core/world-premise.js`）
- 扩展 `normalizeWorldPremise()` 向下兼容 schema：`primaryGenre`、`subGenres`、`excludedGenres`、`genreTone`、`coreConflictOrTheme`、`protagonistDynamic`、`worldRules`、`factionsOrPowerMap`、`recommendedPacing`、`confidence`、`evidence`、`detectedBy`、`sourceHash`、`userLocked`、`updatedAt`。
- `core/adapter.js` 新增三层输入清洗与加权采样（`stripPremiseNoise` / `selectPremiseLoreEntries` / `collectPremiseSources`）：
  - 统一过滤 `enabled !== false && !disabled`；
  - 标题黑名单拦截状态栏 / MVU / CSS / HTML / 正则 / 破限 / 写作规范 / 记忆插件；
  - 剥离 `<style>`、`<script>`、`<details>`、代码块、HTML 标签、JSON/YAML 变量行与 `{{...}}` 宏，丢弃有效字符 `< 25` 或符号占比 `> 45%` 的噪声条目；
  - 按世界观总纲/规则（`3.0`）> 常驻/开场（`2.0`）> 一般设定（`1.0`）> 单人小传/外貌长文（`0.4`）加权采样。
- **Layer 1 零 Token 规则分类器（`classifyPremiseHeuristic`）**：内置否定窗口反转（如“纯爱无NTR”“拒绝绿帽”触发 `-6` 惩罚并写入 `excludedGenres`，同时规避“无厘头/无敌/无双”等成语误判）、主副题材 top1/top2 分离、置信度评估与建议节奏映射。
- **Layer 2 受控轻量 LLM 识别（`classifyPremiseWithLlm`）**：硬限输入 `<= 2400` 字符、`maxTokens: 700`、`temperature: 0.15`，强制枚举与 `excludedGenres` 白名单校验，并要求 `evidence` 原文短摘录（`<= 3` 条）。
- **6 道防消耗护栏（`ensureWorldPremise`）**：Token 上下限、FNV-1a `sourceHash` 缓存命中跳过、哈希漂移仅标 `worldPremiseStale` 不静默重跑 LLM、`< 80` 有效字符或 `scan-fast` 短路至 Layer 1、同聊天 `inFlightPremiseByChat` Promise 并发去重、失败后 10 分钟冷却（`premiseFailCooldownUntil`）及 `userLocked` 强保护。
- 已接入 `core/profile-pipeline.js`（建档前预识别并注入精简主轴，去重分块冗余 `worldPremise` 输出）与 `core/npc-theater.js`（缺失且未锁定时软触发规则识别，`extractWorldviewSummary()` 优先透出 `primaryGenre` / `subGenres` / `excludedGenres` / `protagonistDynamic`）。

### 修复：v4.2.1 遗留 Bug 清单（B1–B4, R1）
- **[B1 · P1]** `ui/panel.js` 勾选「仅本存档」时改为先读取 `getEffectivePacing(w, getSettings())` 再写入 `override = isOn`，彻底避免老存档残留值反向覆盖全局节奏。
- **[B2 · P1]** `core/npc-theater.js` 抽取统一 `finalizeBatchNpcOutput()`，合批全部 3 条路径强制按 `maybeRunEscalationRetry` → `evaluateNarrativeQuality` → `polishNpcNarrativeOnce` → `commitSingleNpcAtomically` 顺序执行，消除浪费润色 API 与过期质检分。
- **[B3 · P2]** `core/store.js` 的 `mergeLiveNpcFields()` 补齐 `lMomAt > dMomAt` 同 tick 保护与 `liveWorld.settings.theater` 合并保留；`ui/panel.js` 相关写回统一包裹 `withWorldCommitLock()`。
- **[B4 · P2]** `core/npc-theater.js` 兜底世界书过滤统一为 `e && e.enabled !== false && !e.disabled`。
- **[R1 · P2]** `style.css` 全部 v4.2.0/v4.3.0 样式选择器统一补齐 `#origin-root ` 前缀，防止污染宿主全局样式。

### UI 升级（`ui/panel.js`）
- 「世界主轴」卡片新增主题材/副题材徽章、识别来源与置信度徽章、世界书变动提醒徽章、`factionsOrPowerMap` 输入框、「重新识别世界书」按钮，以及「建议节奏：XX（一键应用）」按钮。
- 人物 `masterGoal` 编辑由 3 次 `window.prompt()` 改造为卡片内可折叠内联表单。

### 架构说明
- 本版未对 `core/npc-theater.js` 做物理文件拆分为 `npc-context.js` / `npc-commit.js`，避免在无实机 SillyTavern DOM 回归环境下引入未验证的模块循环依赖或回归风险。

## v4.2.0（2026-12-27）
Phase 3 UI 控制面正式落地，同时收口 v4.1.1 审计的全部剩余项（B1、B2、R1）：
- **[O1 · Phase 3 UI 控制面]**（`ui/panel.js`、`style.css`）：
  - **NPC 幕后**：新增**推进节奏**下拉框（慢热日常 / 均衡推进 / 主动破局 / 高能强推）与**仅本存档覆盖**（`override`）复选框，直接读写全局或单存档节奏；
  - **世界总览**：新增**世界主轴（worldPremise）**编辑卡片（题材基调、核心主线/冲突、世界硬规则）与**锁定防覆盖**（`userLocked`）开关；
  - **人物档案**：卡片头部新增 `prepStreak` 铺垫轮数徽章，展开区顶部新增 **`masterGoal` 总目标 + 进度条 + 关联对象 + 一键编辑**按钮。
- **[B1 · P2] `maybeRunEscalationRetry()` 合并去重 `awareActors`**（`core/npc-theater.js`）：改为合并 `rawOut.awareActors` 与 `retryOut.awareActors` 并去重，仅当 `rawOut.perception === 'unseen'` 时过滤玩家名/主角代称，防止重写为当面行动时抹掉新增知情 NPC。
- **[B2 · P2] 统一 `isInitiativeActiveAt()` 只读 TTL 判定**（`core/npc-momentum.js`、`core/npc-theater.js`、`ui/panel.js`）：抽出纯函数并复用到 `pendingExtras`、合批/分步 `selfPendingInits`、`buildUnansweredInitiatives` 与 UI 预览，消除核心 NPC 多收一轮过期互动及发起人滞后 1 轮的问题。
- **[R1 · P2] 合批模式接入单点 `maybeRunEscalationRetry()`**（`core/npc-theater.js`）：合批逐人提交前（3 处调用点）同步接入单 NPC 升级补救重写，行为与分步模式完全对齐。

---

## v4.1.1（2026-12-27）
针对 v4.1.0 源码审计（B1–B4、R2）的定向热修补丁：
- **[B1 · P1] 修正 `findCoLocatedRelayPair()` 关系链真实字段名**（`core/npc-momentum.js`）：改读 `cognition.js` 真实落盘字段 `initiatorId / initiatorName / targetId / targetName`（兼顾 `fromId / toId` 回退），并按关系链实际发起方定序。
- **[B2 · P1] `maybeRunEscalationRetry()` 熔断隔离与状态变更识别**（`core/npc-theater.js`）：补传 `circuitScope: scope` 防止副 API 与主 API 熔断串台；`hasStructuralChange` 同步纳入 `stateUpdate.location` 与 `stateUpdate.doing` 真实变更，避免多余重写。
- **[B3 · P1] 延迟就地过期改写至提交锁**（`core/npc-theater.js`）：入口 `pendingExtras` 选人阶段改为只读 TTL 过滤（不修改原数组），真正的 `expireStaleInitiatives()` 仅在确认有新非缓存提交（`generated.length - skippedCached > 0`）后随 `theaterRunSeq` 一同落盘。
- **[B4 · P2] 分步模式同区不同房间脱敏对齐合批**（`core/npc-theater.js`）：分步 `classifyRelationToSelf` 区分 `'local'` 与 `'local_zone'`，对同区不同房间输出 `[同区传闻] ${clean(stateSnapshot, 100)}` 且置 `perception: 'unseen'`。
- **[R2 · P2] 锁定 `maybeRunEscalationRetry()` 关键锚点字段**（`core/npc-theater.js`）：提示词与返回值合并阶段锁定 `perception`、`awareActors` 与 `endTimeLabel`。

---

## v4.1.0（2026-12-27）
合并修复 v4.0.2 审计项（B1–B4、R1–R2）并完成 **Phase 2 收尾（O1）**：
- **[B1 · P1] 修正插队冷却差一错误**（`core/npc-theater.js`）：`bypassCooldownUntilTick` 写入由 `theaterClock + 1` 改为 `theaterClock + 2`，确保插队角色严格跳过下一轮（Run 1 插队 → Run 2 冷却拦截 → Run 3 恢复）。
- **[B2 · P1] 统一运行时与 UI 预览时钟**（`core/npc-momentum.js`、`core/npc-theater.js`、`ui/panel.js`）：导出并复用 `getNextTheaterClock(w)`，彻底消除 UI 预览名单/估次与实际运行时的 1 拍偏差。
- **[B3 · P2] 合批 `fingerprint` 对齐分步**（`core/npc-theater.js`）：补齐 `pacing`、`masterGoalSummary`、`masterGoalProgress`、`prepStreak`、`consecutiveWaitTicks`、`expiredInits`。
- **[B4 · P2] 精确记录 `ultraCompact` 截断后的过期送达列表**（`core/npc-theater.js`）：`buildBatchPromptMessages` 写入 `sp.actuallyDeliveredExpiredIds`，合批提交严格按实际下发集合标记 `initiatorNotified = true`。
- **[R1 · P2] 延迟持久化 `theaterRunSeq`**（`core/npc-theater.js`）：移除 `beginTask` 前的提前写入，仅在至少产生 1 次非缓存新提交时推进 `liveW.meta.theaterRunSeq`。
- **[R2 · P2] 老存档 `pacing` 继承保护**（`core/store.js`、`core/npc-momentum.js`、`core/npc-theater.js`）：存档 `settings.theater` 增加 `override: false` 默认值；`getEffectivePacing()` 仅在 `override === true` 时使用单存档值，确保 v4.0.0/v4.0.1 旧存档不再遮蔽全局节奏设置。
- **[O1 · Phase 2 收尾] 二级地点传播 + 同地强关联对微接力排序 + 单点 `escalationRetry`**（`core/npc-momentum.js`、`core/npc-theater.js`）：
  - `isSameLocationZone()` 接入局部事件可见性判定，打通「教学楼」与「教学楼二楼走廊」的同区传闻传播；
  - `findCoLocatedRelayPair()` 在合批模式下每轮最多识别 1 对同地强关联角色并将发起方排在接收方之前（仅透传 `observableSignal`）；
  - 新增 `maybeRunEscalationRetry()` 接入分步路径（独立于 `quality.polish`，超阈值仍被降级为 `prep` 或停留在 `waiting_with_reason` 时最多自动补救重写 1 次，走 `callModel` 诚实记账）。

---

## v4.0.2（2026-12-27）
针对 v4.0.1 源码复核（B1–B6、R1–R3）的热修补丁，实现 Phase 1 彻底闭环：
- **[B1 · P0] `mergeCharacterEntries()` 保留并合并 `aliases` 与 `masterGoal`**（`core/profile-pipeline.js`）：修复全量建档在归一化前丢失模型提取的 `aliases` 与 `masterGoal`（含 `targetRefs`、`category`）的问题。
- **[B2 · P1] 解除存档默认 `pacing` 对全局设置的遮蔽**（`core/store.js`）：`normalizeWorld()` 默认 `settings.theater.pacing` 改为 `''`（继承全局 `getSettings().theater.pacing`）。
- **[B3 · P1] 引入独立 `theaterClock`（`w.meta.theaterRunSeq`）**（`core/store.js`、`core/npc-theater.js`）：仅运行 NPC 幕后而不开世界推演时，互动过期与插队冷却仍按单调递增时钟正常推进，不再出现永不过期或永久封禁。
- **[B4 · P1] `expireStaleInitiatives()` 前移至选人前**（`core/npc-theater.js`、`ui/panel.js`）：先清理过期互动再筛选 `pendingExtras` 与 UI 插队预览，避免白白拉起已过期角色消耗 API。
- **[B5 · P1] `unanswered_initiative` 压缩保留与精确通知标记**（`core/npc-theater.js`）：`ultraCompact` 与 `compressSecondary` 同步保留 `unanswered_initiative`；合批与分步提交仅对实际下发的 `initiativeId` 标记 `initiatorNotified = true`。
- **[B6 · P2] `worldPremise` 跨分块增量合并**（`core/profile-pipeline.js`）：多块长卡不再整块覆盖 `extractedWorldPremise`，改为字段级去重并集与非空摘要保留。
- **[R1 · P2] 分步 `fingerprint` 纳入动量与节奏字段**（`core/npc-theater.js`）：纳入 `pacing`、`masterGoalSummary`、`masterGoalProgress`、`prepStreak`、`consecutiveWaitTicks`。
- **[R2 · P2] 同步世界书二轨提取 `wbSys`**（`core/profile-pipeline.js`）：同步「终态锁定、意图放行（v4.0）」措辞并补齐 `aliases` 与 `masterGoal`。
- **[R3 · P2] 独立 `momentumUpdatedAt` 并发保护**（`core/store.js`、`core/npc-theater.js`）：`mergeLiveNpcFields()` 按独立 `momentumUpdatedAt` 保留纯动量/冷却更新，不再受限于 `hasNewerCommit` 或 `masterGoal.updatedTick`；同时单调合并 `meta.theaterRunSeq`。

---

## v4.0.1（2026-12-27）
针对 v4.0.0 全量源码审计（B1–B8、R1/R2/R4）的定向根治与一致性修复：
- **[B1 · P0] 分步/合批双轨提示词与 Schema 彻底对齐**：抽取共享函数 `buildMomentumPromptContext(ent, worldRef)`，分步与合批统一注入 `masterGoal`、`prepStreak`、`consecutiveWaitTicks`、`waitingTicks`、`opportunity`、`coLocatedActors`、`escalationAlert`（含老存档从 `personalArc.coreGoal / state.publicGoal / state.goal` 惰性回填）；合批（完整/精简）与分步 JSON 输出 Schema 均补齐 `stepKind`、`masterGoalProgressDelta`、`masterGoalStage`；移除分步规则 6 残留旧版刹车措辞并同步为全题材中立规则。
- **[B2 · P0] 补齐 `worldPremise`、`masterGoal` 与 `aliases` 建档写入源**：在 `core/profile-pipeline.js` 完整提取 Schema 中新增顶层 `worldPremise` 及逐角色 `masterGoal`、`aliases`，聚合后落盘（严格尊重 `userLocked === true` 不覆盖用户锁定）。
- **[B3 · P1] `mergeLiveNpcFields()` 补齐 v4.0 动量与总目标并发保护**：重叠提交时同步保留 `liveWorld` 的 `masterGoal` 与全部动量/等待/冷却计数（`prepStreak`、`approachStreak`、`resolveStreak`、`consecutiveWaitTicks`、`sameReasonWaitTicks`、`waitingTicks`、`lastWaitReason`、`stagnantTicks`、`lastStepKind`、`bypassCooldownUntilTick`）。
- **[B4 · P1] 统一 `allowPendingBypass` 默认值与 UI/运行时判定**：`core/store.js` 显式补齐 `tokenSaving.allowPendingBypass: 'smart'` 默认值并导出共享函数 `isPendingBypassEnabled()`；`core/npc-theater.js` 与 `ui/panel.js` 统一调用，UI 预览同时对齐 `bypassCooldownUntilTick` 与 `cascadeDepth < 1`。
- **[B5 · P1] 激活 `cascadeDepth` 与 `bypassCooldownUntilTick` 写入**：插队角色发起的新互动写入 `cascadeDepth: 1`（常规为 `0`），提交成功后写入 `bypassCooldownUntilTick = tick + 1`，防止连续插队级联循环。
- **[B6 · P1] 打通 `expired_ignored` 闭环反馈**：`trimInitiatives` 保护未通知的 `expired_ignored` 条目（优先级 `1.5`）；分步与合批均通过 `buildUnansweredInitiatives()` 以 `relation: 'unanswered_initiative'` 回注发起人，并在发起人完成推演后标记 `initiatorNotified = true`。
- **[B7 · P2] 修正 `dramatic` 档位 0 轮文案**：`prep === 0` 且 `maxPrepStreak === 0` 时改为输出「高能强推模式：请直接推进实质行动」。
- **[B8 · P2] 修正 `computeSpatialOpportunity()` 混合目标判定**：当同时存在死亡/休眠目标与存活远端目标时，优先返回 `'reachable'` 而非误判 `'blocked'`。
- **[R1 · P1] 收紧双证据核验**：将 `masterGoalProgressDelta` 从独立 `structuralGrounded` 条件中移除，杜绝纯心理描写靠自报总目标增量绕过假 `commit` 降级。
- **[R2 · P2] 同步 `waitingTicks` 语义**：改为 `Math.max(sameReasonWaitTicks, consecutiveWaitTicks)`，并在分步 `worldTime` 中暴露 `consecutiveWaitTicks`。
- **[R4 · P3] 清理死代码与全局默认路径**：移除合批/分步提交中未使用的 `clearWaitState`；在 `getSettings()` 全局默认中补齐 `theater: { pacing: 'balanced' }`。

---

## v4.0.0 — 全题材中立推进状态机、世界主轴与幕后关联网络升级

### 核心架构升级（解耦「方向层」与「节奏层」）
1. **新增纯函数节奏状态机模块 `core/npc-momentum.js`（分步与合批 100% 共用，彻底消除双轨漂移）**
   - 四档节奏：`slow_burn`（慢热日常）/ `balanced`（均衡默认）/ `proactive`（主动破局）/ `dramatic`（高能强推）。
   - 四态推进：`prep` / `approach` / `commit` / `resolve`，配合 `prepStreak`、`approachStreak`、`resolveStreak` 与强制升级指令（`buildEscalationHint`）。
   - **双证据 `commit` 核验（`verifyCommitEvidence`）**：绝不轻信模型自报 `stepKind: "commit"`，对纯心理活动/未来计划/无结构化落地的假 `commit` 自动降级为 `prep`，防止绕过升级令。
   - **封堵 `waitReason` 换词无限等待漏洞**：拆分 `consecutiveWaitTicks`（只要等待即无条件 +1）与 `sameReasonWaitTicks`。
2. **世界主轴 `w.meta.worldPremise` + 动态总目标 `entity.masterGoal` + 修正 `lockedStages` 边界（`core/store.js`、`core/profile-pipeline.js`、`core/npc-theater.js`）**
   - `extractWorldviewSummary()` 优先读取 `w.meta.worldPremise`，回退时合并读取 `description`、`scenario`、`systemPrompt` 与常驻 `worldbook.entries`。
   - `entity.masterGoal` 作为轻量动态状态**绝不进入 `STATIC_ENTITY_PROFILE_KEYS`**，快照回滚时精确还原旧进度，杜绝时空串味。
   - `mergeLiveNpcFields()` 与合批 `preservedHeavy` 双通道均保护 `liveW.meta.worldPremise`（尤其 `userLocked: true`）。
   - `WORLD_BEHAVIOR_RULES.autonomy` 重写为全题材中立忠于人设与 `masterGoal` 的推进规则，去除一刀切踩刹车。
   - `lockedStages` 改为「终态锁定、初始欲望/动念/前序行动放行」。
3. **打通幕后 NPC 关联网络与防失控护栏（`core/npc-theater.js`、`core/npc-momentum.js`）**
   - `allowPendingBypass` 默认升级为 `'smart'`：核心向非核心发出定向互动时允许受控临时拉起（硬限 `<= 2` 人、`cascadeDepth < 1` 防二级级联死循环、冷却保护）。
   - `expireStaleInitiatives()` 自动将超过 `ttlTicks` 的未回应互动置为 `expired_ignored` 反馈给发起方，消除悬空死链。
   - `parseLocationZone()` 二级地点归一化 + `computeSpatialOpportunity()`（`ready` / `reachable` / `blocked`）引导异地先 `approach` 防瞬移。
   - `buildCoLocatedActors()` 同地偶遇催化剂严格只暴露外部可见状态（`visibleMood` / `apparentActivity` / `location`），绝不泄露 `hiddenMotive` / `privateGoal`。

### 验收结果
- 14/14 JS 模块通过 `node --input-type=module --check`（0 报错），CSS 453 对大括号配平。
- Node ESM 自动化 Mock 测试：**177/177** 全部通过（新增 172–177 项覆盖五类题材 `prep→approach→commit`、假标 `commit` 拦截、换词 `waitReason` 封堵、`masterGoal` 回滚防串味、`worldPremise` 并发锁保护、受控 `allowPendingBypass`、`expired_ignored` 超时闭环、以及 `coLocatedActors` 零私密泄露）。
- 真实外部 LLM API 联调与 SillyTavern 实机运行尚未执行，本版可直接上机实测。

## v3.9.0 — 实机稳定里程碑版：文学长文单句台词豁免与 v3.8.x 全链路收口

### 本次更新（`core/npc-theater.js`）
- **长文单句台词防误杀（`isRichLiteraryProse`）**：在 `evaluateNarrativeQuality()` 中，将偶发 1 词豁免升级为统一的 `isRichLiteraryProse` 保护（严格同时要求 `charCount >= 220`、`selfRepeatRatio < 0.25`、`emptyTalkMatches.length <= 1`、`dialogueMatches.length <= 1` 且具备决策或 `>=2` 因果信号），使偏意识流/古风文学长文仅含 1 句正常台词时不再误触发 `isEmptyTalkDominant` 清零；短文凑字数、双句以上空洞对话、嘴炮放狠话与重复水文仍 100% 拦截。
- **版本号正式定版为 `3.9.0`**（同步更新 `manifest.json`、`core/store.js`、发布包与文档）。

### 验收结果
- 13/13 JS 模块通过 `node --input-type=module --check` 与 ESLint `no-undef` / `no-unreachable`（0 报错），CSS 453 对大括号配平。
- Node ESM 自动化 Mock 测试：**171/171** 全部通过（新增测试 171 覆盖长文含 1 句正常台词不触发 `isEmptyTalkDominant`，而 2 句以上空洞对话与短文虚假推进仍严格拦截）。

## v3.8.15 — 实机质检误杀修复：扩充文学化动作/转折词表与单字闲聊防误判

### 实机反馈修复（`core/npc-theater.js`）
1. **扩充文学化/现代/竞技场景的动作、决策与转折结果词表**：在 `CONCRETE_ACTION_RE`、`DECISION_SIGNAL_RE`、`CHANGE_OUTCOME_RE` 中补齐常见高张力叙事词（如 `摸清/勾选/换房/出战/接下/洞悉/转折/揭晓/翻出/定格/沸腾/直撞` 等，严格排除“伸手/放下”等纯日常手势，防止放水空洞日常）。
2. **修复单个偶发词触发全篇 `0/10` 误杀**：当长段非重复正文（`>=220` 字、无对话凑字数、低重复且含决策/因果信号）仅偶发出现 1 个如「寒暄」的修饰词时，不再误判为 `isEmptyTalkDominant` 并清零五维分；真正的空洞闲聊、嘴炮放狠话、重复凑字与虚假推进仍 100% 拦截。

### 验收结果
- 13/13 JS 模块通过 `node --input-type=module --check` 与 ESLint `no-undef` / `no-unreachable`（0 报错），CSS 453 对大括号配平。
- Node ESM 自动化 Mock 测试：**170/170** 全部通过（新增测试 170 使用实机长泽雅美 683 字正文样本回归，评分从误杀 `0/10` 恢复为高分通过，同时全部红队空洞/虚假推进拦截用例零回退）。

## v3.8.14 — 真实存档快照瘦身闭环、`_profileMirror` 并发保护与 `Day3` 正则修复

### P1 修复与额外加固
1. **真实实体 `profile` 与 `identity` 完整纳入快照瘦身与无损回滚（`core/store.js`）**
   - 将 `'profile'` 与 `'identity'` 加入 `STATIC_ENTITY_PROFILE_KEYS`（保留原有顶层字段名兼容旧存档/手工实体），使 `profile-pipeline.js` 创建的真实角色卡实体（含 `aiParsed`、`rawExcerpt` 等体积大头）真正从快照和检查点中剥离。
   - **关键回滚顺序加固**：将 `restoreSnapshot()` 与 `restoreCheckpoint()` 中的 `rehydrateEntityProfiles()` 前移至 `normalizeWorld()` **之前**执行，彻底避免 `normalizeWorld()` 先把被剥离的 `e.profile`/`e.identity` 填成空对象 `{}`/默认结构导致回滚复原静默失效；并在 `captureProfileMirror()` 中防止空 `{}` 覆盖已缓存的完整人设对象。
2. **`cloneWorldForDraft()` 剥离 `_profileMirror` 且双通道提交全量保护镜像（`core/store.js`、`core/npc-theater.js`）**
   - `cloneWorldForDraft(w)` 浅拷贝 `w.meta` 并删除 `_profileMirror`，每次推演/合批不再重复深拷贝整份人设镜像。
   - `mergeLiveNpcFields()` 合并保留 `liveWorld.meta._profileMirror`，避免世界推演提交锁覆盖并发快照新建的镜像；同时在 `core/npc-theater.js` 的 `commitSingleNpcAtomically()` 中将 `liveW.meta._profileMirror` 纳入 `preservedHeavy` 并在写回 `liveW` 前原样还原，杜绝合批提交清空镜像。

### P2 修复
3. **`normalizeTimeLabelToAnchor()` 兼容无空格 `Day3`（`core/store.js`）**
   - 将 `/\bDay\b/i` 修正为 `/\bDay\s*\d/i`，使 `Day3 晚上 + 次日清晨` 正确归一化为 `Day 4 06:00` 而不再回退成中文 `第4天 06:00`。

### 验收结果
- 13/13 JS 模块通过 `node --input-type=module --check` 与 ESLint `no-undef` / `no-unreachable`（0 报错），CSS 453 对大括号配平。
- Node ESM 自动化 Mock 测试：**169/169** 全部通过（新增 168–169 项覆盖真实 `e.profile`/`e.identity` 快照与检查点剥离及删实体无损回滚、`cloneWorldForDraft` 剥离 `_profileMirror`、`mergeLiveNpcFields` 与合批 `runNpcTheater` 镜像保留、`Day3 晚上` 归一化）。
- 真实外部 LLM API 联调与 SillyTavern 实机运行尚未执行，本版可直接上机实测。

## v3.8.13 — 快照瘦身与轻量草稿克隆、诚实 API 计次、混用时间归一化

### 三大架构级优化与修复
1. **快照/检查点瘦身与轻量草稿克隆（`core/store.js`、`core/engine.js`、`core/npc-theater.js`）**
   - 新增共享 `cloneWorldForDraft(w)`：在深拷贝推演草稿前浅置空 `snapshots` / `checkpoints` / `audit` / `workflowRuns` / `rejectedDrafts` / `swipeCache` / `extractionCache` / `npcTheaterArchive`，消除 90%+ 无效深拷贝，显著降低 `clone(w)` 峰值耗时。
   - `stripHeavyState(w)` 剥离实体静态人设长文本（`personality`/`behavior`/`background`/`appearance`/`bio`/`description` 等），配合单份去重 `w.meta._profileMirror` 在 `restoreSnapshot()` / `restoreCheckpoint()` 回滚时按 `id` 无损复原（含已删除实体）。
   - 默认上限收紧为 `maxSnapshots: 5`、`maxCheckpoints: 6`（仍支持按设置覆盖）。
2. **`lastApiStats.calls` 100% 诚实计次与并发保护（`core/llm.js`、`core/engine.js`）**
   - 将计数下沉至 `sendCompletion()` 实际发起 `fetch()` 的入口：每次 HTTP 请求立即累加 `calls`（并细分 `retries` / `repairs`），覆盖 429/5xx 重试、`response_format`/`max_completion_tokens` 兼容回退、JSON 语法修复与失败请求；移除 `callModel()` 外层重复加数。
   - `engine.js` 提交锁内无条件保留实时 `liveApiStats`，彻底避免并发草稿旧副本覆盖。
3. **混用 `第N天` 与 `第二天`/`次日` 单调性及绝对锚点归一化（`core/store.js`、`core/npc-theater.js`）**
   - `parseFlexibleTimeMs()` 在 `Day N` / `第N天` 基准下，若遇到中文口语 `^第二天` 且天数 `<= refDayNum`（如 `第3天 晚上 → 第二天清晨`），自动按相对 `+1 天` 解析为 `第4天 06:00`（不再倒退到第 2 天），同时保留显式 `第2天` 的倒退拦截。
   - 新增 `normalizeTimeLabelToAnchor()` 并在 `finalizeTrustedWindow()` 落盘时自动将相对词（`次日清晨`、`第二天清晨`、`三天后`）归一化为与 `windowStart` 同体系的绝对锚点（如 `第4天 06:00`、`5月4日 18:00`、`2026-05-02 06:00`），根治跨轮基准漂移。

### 验收结果
- 13/13 JS 模块通过 `node --input-type=module --check` 与 ESLint `no-undef` / `no-unreachable`（0 报错），CSS 453 对大括号配平。
- Node ESM 自动化 Mock 测试：**167/167** 全部通过（新增 165–167 项覆盖快照剥离与无损回滚、诚实 API 计次、混用 `第3天 → 第二天清晨` 与绝对锚点归一化）。
- 真实外部 LLM API 联调与 SillyTavern 实机运行尚未执行，本版可直接上机实测。

## v3.8.12 — 实机验证冻结版：相对时间同级比较零叠加修复

### P2 修复
- **`mergeLiveNpcFields()` 相对时间同级比较不再叠加偏移（`core/store.js`）**：将 `parseFlexibleTimeMs(dTime, lMs, { rollover: false })` 收紧为 `parseFlexibleTimeMs(dTime, lAnchor === 3 ? lMs : null, { rollover: false })`，仅在双方同为日历日期锚点时传入 `lMs` 做跨年对齐；当双方同为相对时间标签（如 `live='三天后'` vs `draft='次日清晨'`）时基于同一默认基准比较，彻底杜绝相对偏移叠加导致的反向覆盖。

### 验收结果（冻结进入 SillyTavern 实机测试）
- 13/13 JS 模块通过 `node --input-type=module --check` 与 ESLint `no-undef` / `no-unreachable`（0 报错），CSS 453 对大括号配平。
- Node ESM 自动化 Mock 测试：**164/164** 全部通过（新增第 164 项覆盖 `三天后` vs `次日清晨` 与日历跨年回归）。
- 不再叠加新特性，直接作为 SillyTavern + 真实 LLM 实机验证候选版。

## v3.8.11 — 非中文质检落盘修复、并发时间锚点隔离与古风/中文天数边界收口

### P1 修复
1. **非中文幕后落盘完整保留 `skipped` / `skipReason`（`core/npc-theater.js`、`ui/panel.js`）**
   - 在合批与分步两处 `logEntry.quality` 落盘构造中补全 `skipped`、`skipReason`，并在 `qualityFlag` 判定增加 `score != null` 防护。
   - `ui/panel.js` 同时兼容历史存档（`q.skipped || q.grade === 'skipped' || q.score == null`），统一渲染灰色「跳过质检」徽章，杜绝界面出现橙色 `剧情 null/10`。
2. **修复 `mergeLiveNpcFields` 并发时间合并被自动顺延污染（`core/store.js`）**
   - 为 `parseFlexibleTimeMs(label, refMs, { rollover = true })` 新增 `rollover` 模式控制（`true` / `false` / `'overnight'`）。
   - `mergeLiveNpcFields()` 引入三级锚点优先级（日历日期 > `Day N`/`第N天` > 裸时段/相对词）并关闭自动顺延（`rollover: false`）：裸时段绝不覆盖带日期锚点，旧草稿更早时段（如 `live='晚上'` vs `draft='下午'`、`live='5月1日 晚上'` vs `draft='傍晚'`）不再被 `+24h` 反超覆盖。

### P2 边界加固
3. **阻断模型倒退纯白天时段幻觉绕过时间校验（`core/npc-theater.js`、`core/store.js`）**
   - `resolveTrustedEndTimeLabel()` 解析模型 `modelEndLabel` 时启用 `rollover: 'overnight'`：对 `5月1日 晚上 → 下午` 这类未写次日的倒退白天时段直接拦截，同时继续合法放行跨夜更次（`三更天`）与显式相对推进（`次日清晨`）。
4. **古风复合刻数与中文数字天数全覆盖（`core/store.js`）**
   - `scMatch` 改为 `([子丑寅卯辰巳午未申酉戌亥])时([初正])?(?:([一二两三四1-4])刻)?`，准确区分 `戌时初` < `戌时初三刻` < `戌时正` < `戌时正二刻` < `亥时`。
   - `RE_DAY_NUM` 扩展支持中文数字（`第三天`、`第五日 傍晚`），同时当参考基准为真实日历日期（如 `2026-05-01 18:00`）时，将 `第二天中午` 保持为相对次日偏移（`+18h`）而非误判为纪元 Day 2；`第三章`/`第三周` 仍返回 `null`。

### 验收结果
- 13/13 JS 模块通过 `node --input-type=module --check` 与 ESLint `no-undef` / `no-unreachable`（0 报错），CSS 453 对大括号配平。
- Node ESM 自动化 Mock 测试：**163/163** 通过（新增 160–163 项覆盖本次全部 2 项 P1 与 2 项 P2 回归场景）。
- 真实外部 LLM API 联调与 SillyTavern 实机运行尚未执行。

## v3.8.10 — 时间标签全覆盖、质检慢热日常适配与润色开关默认收敛

### 核心修复与优化
1. **严格日期边界，杜绝 `第3章` / `第3周` 误判（`core/store.js`）**
   - 重写 `RE_DAY_NUM`，将 `\bDay\s*(\d{1,3})\b` 与 `第\s*(\d{1,3})\s*[天日]` 拆分为独立分支并同步分组下标，避免正则 `\b` 在数字与汉字之间误匹配 `第3章`、`第3周`、`第12回` 或 `Today 3`。
2. **扩展相对时间、中文时段与古风时辰/更次解析（`core/store.js`）**
   - 新增 `parseCnNum()`、`extractChineseTimeOfDayHour()`（支持十二时辰+初/正/刻如 `辰时`、`戌时三刻`，以及五更如 `三更天`、`五更天`）与 `parseRelativeTimeMs()`。
   - 完整覆盖 `次日清晨`、`第二天中午`、`三天后`、`当晚`、`翌日黄昏`、`傍晚`、`半个时辰后`、`两小时后`、`后天下午`、`一周后` 等 25+ 常见写法；无时段相对天数偏移保留参考时刻（`三天后` 精确 `+72h`），仅写时段时相对 `refMs` 单调前推，无 `refMs` 时仍可与相对结束时间组成有效跨度分级。
3. **质检评分多语言跳过、慢热日常放宽与润色默认关闭（`core/store.js`、`core/npc-theater.js`、`ui/panel.js`）**
   - 新增配置项 `settings.quality.polish`（默认 `false`）及设置面板复选框：默认情况下低分草稿仅记录 `qualityFlag` 偏弱标记，不再自动消耗额外单人 API 进行定向润色，用户可按需手动开启。
   - `evaluateNarrativeQuality()` 检测汉字占比低于 30% 的非中文叙述直接跳过中文关键词启发式质检（返回 `skipped: true, skipReason: 'non_zh', needsRewrite: false`），面板显示「跳过质检」徽章。
   - 新增短时间窗慢热日常放行路径 `isQuietRoutine`（`outcome === 'routine'` 且短窗/未知窗、>=60 字、无 `EMPTY_TALK_RE` 寒暄词、无洗漱流水账、无虚假推进声明、无重复与立 Flag），避免将细腻日常情感互动误判为 0 分；同时继续严格拦截空洞寒暄与“声称推进但正文空转”。

### 验收结果
- 全仓 13 个 JS 模块通过 `node --input-type=module --check` 与 ESLint `no-undef` / `no-unreachable`（0 报错）。
- Node ESM 自动化 Mock 测试：**159/159** 通过（新增 155–159 项覆盖边界正则、25 类中文/古风时间标签、非中文跳过、慢热日常与 `quality.polish` 默认开关）。
- 真实外部 LLM API 联调与 SillyTavern 实机运行尚未执行，留待下一阶段实机验证。

## v3.8.9 (2026-12-26) — 实机上线候选版：午夜/深夜时段精修与 callModel 参数防呆

### P2 边界收口（无 P0/P1 残留）
1. **`resolveHourWithTod` 精确区分午夜 12 点与深夜 1–5 点**（`core/store.js`）：
   - `凌晨12点` 归 `00:00`（当天起始）；`午夜/半夜/深夜/晚上12点` 归 `24:00`（当天末尾，严格晚于 `23:xx`，不再误落至正午 `12:00`）。
   - `深夜/午夜/半夜` 搭配 `1–5 点`（如 `深夜1点`、`半夜2点`）保持 `01:00–05:00`，不再错误加 12 变成下午 `13:00–17:00`；搭配 `6–11 点`（如 `深夜11点`）仍正确折算为 `23:00`。
2. **`callModel()` 严格清洗非正数与 `NaN` 的 `maxTokens`**（`core/llm.js`）：
   - 当调用方传入 `maxTokens: 0`、负数或不可解析字符串（`NaN`）时，自动回退至用户配置的 `api.maxTokens`（或默认 `5000`），并对最终有效值施加最小安全下限 `Math.min(256, configuredUserMax)`，杜绝向 API 发送 `max_tokens: 0` 或 `NaN`。

## v3.8.8 (2026-12-26) — 第三方关系链写阻断、时间戳格式统一、全局 maxTokens 护栏与边界加固

### P1 权限、格式与预算上限修复
1. **`upsertRelationChain` 彻底阻断第三方写操作**（`core/cognition.js`）：
   - 当校验结果显示 `!callerIsInit && !callerIsTarget`（调用方既非发起方也非目标方）时，直接 `return null` 提前退出，彻底杜绝第三方篡改 `visibility`（隐私降级泄露）、`status`、`actualOutcome`、`sharedFollowUp` 或污染 `history`。
   - 同步收紧 `private` 关系链的 `visibility` 变更权限，仅允许发起方（`callerIsInit`）修改，防止目标侧将私密链外泄为 `public`。
2. **修复 `panel.js` 时间戳格式回退并加固 `pruneRelationChains`**（`ui/panel.js`、`core/store.js`）：
   - `ui/panel.js` 手动完结关系链恢复写入 ISO 字符串 `new Date().toISOString()`，与全库 `now()` 格式完全一致。
   - `core/store.js` `pruneRelationChains()` 的 `tsOf(c)` 同步兼容数字毫秒时间戳与 ISO 字符串，避免历史存档中的数字时间戳在 `Date.parse()` 下退化为 `NaN`。
3. **全链路与底层统一守住用户 `maxTokens` 硬上限**（`core/profile-pipeline.js`、`core/llm.js`）：
   - `core/profile-pipeline.js` 中 `profile-chat-npcs` 改为 `Math.min(2600, Math.max(256, maxTokens))`，`parseSingleCharacter` 精简重试改为 `baseMax`（不再强制拉高至 6144）。
   - 在 `core/llm.js` `callModel()` 入口新增集中式硬上限护栏：默认将每次请求的 `max_tokens` 截顶至用户配置的 `settings.api.maxTokens`（除非显式传入 `allowExceedUserCap: true`），从架构根源杜绝任何模块突破用户预算。

### P2 边界精修
4. **`deduplicateEntities` 同步清理 `pendingInitiatives` 自环与姓名**（`core/cleanup.js`）：重映射 `fromId`/`targetId` 后同步刷新 `fromName`/`targetName`，并剔除合体产生的 `fromId === targetId` 自环互动。
5. **`mergeLiveNpcFields` 覆盖 `delete le.personalArc` 且保留世界推演新 tick 写入**（`core/store.js`）：当 `liveWorld` 中通过 `delete le.personalArc` 删除个人线时，不再从旧 `draft` 中复活；同时通过 `dArc.updatedTick > liveWorld.tick` 精确识别世界推演本轮新产生的 `personalArcUpdate`，确保合法新写入不被误删。
6. **`parseFlexibleTimeMs` 支持「中文时段 + 12 小时制时刻」精确解析**（`core/store.js`）：覆盖 ISO 日期、`M月D日`、`Day N / 第N天` 三类格式，在日期与时刻间跳过可选中文时段词后正确折算小时（如 `下午3:30`→15:30、`下午5:00`→17:00、`晚上8:15`→20:15、`凌晨12:30`→00:30，且 `下午15:30` 不重复加 12）。

## v3.8.7 (2026-12-26) — UI 崩溃修复、关系链权限收口、并发合并与回滚边界加固

### P0 崩溃修复与静态护栏升级
1. **关系链管理按钮 `ReferenceError` 修复**（`ui/panel.js`）：
   - 修复 `resolve-relation-chain` 与 `delete-relation-chain` 点击回调中误写 `btn.dataset.id` 的作用域变量错误，统一改为循环变量 `b.dataset.id`；同步将 `item.updatedAt` 统一为毫秒时间戳 `Date.now()`，确保完结/删除按钮零异常可用。
   - 新增全项目 13 个 ES 模块的 ESLint `no-undef` / `no-unreachable` 静态作用域检查并纳入自动化验收，杜绝未声明变量漏检。

### P1 隔离、并发与状态一致性修复
2. **`upsertRelationChain` 按 `chainId` 更新防第三方越权篡改**（`core/cognition.js`）：
   - 在回填 `existingById` 之前先保留调用方原始 `actorId/actorName/initiatorId/initiatorName/targetId/targetName`，仅以原始调用方字段判定 `callerIsInit` 与 `callerIsTarget`。
   - 彻底阻断第三方传入 `{ chainId, initiatorId: 'C', actorRole: 'shared', targetFollowUp }` 或空身份冒充 `actorRole: 'target'` 篡改目标私密后续。
3. **`mergeLiveNpcFields` 防复活与中文时间严格单调比较**（`core/store.js`、`core/npc-theater.js`）：
   - `draft.relationChains` 与 `draft.meta.relationChainArchive` 以 `liveWorld` 为唯一权威源，不再从世界推演旧草稿中复活已删除或已归档的关系链。
   - `le.personalArc === null` 时同步清空 `de.personalArc = null`，不再复活已清空的个人线。
   - 抽出并导出 `parseFlexibleTimeMs` 至 `core/store.js`，支持中文时段词（凌晨/清晨/上午/中午/下午/黄昏/晚上/深夜）的数值单调映射，彻底替换 `localeCompare` 字符串比较，修复 `"5月12日 深夜"` 被 `"5月12日 黄昏"` 倒退覆盖的问题。
4. **`evalCtx.endTimeLabel` 全链路改用可信时间锚点**（`core/npc-theater.js`）：
   - 合批单人回退（`singleOut`）、合批匹配（`matched`）、合批补偿（`compOut`）与分步模式（`stepEvalCtx`）全部 4 处 `evalCtx.endTimeLabel` 均改为 `resolveTrustedEndTimeLabel(...)`，杜绝模型伪造结束时间透传至评分器或二次润色。
5. **消除重名角色首命中静默错绑**（`core/npc-theater.js`）：
   - 新增 `findUniqueEntityByRef`：提供 ID 时精确按 ID 匹配；仅提供姓名/别名时，仅在唯一命中（`matches.length === 1`）时绑定，重名歧义返回 `null`。全面替换 `initiatedInteractions`、`relationChainUpdates`、`pendingInitiatives`、`awareActors` 与 `findNpcByRef` 共 6 处不安全 `.find()`。
6. **`restoreSnapshot` 同 `tick` 跨楼层幕后日志精确过滤**（`core/store.js`）：
   - `snapshot()` 新增记录 `floor` 锚点（取 `lastFloor`、最新幕后日志 `endFloor` 与 `chatRound` 最大值）；`restoreSnapshot()` 在过滤 `strippedHeavy` 幕后日志与归档时同时校验 `tick <= s.tick` 与 `endFloor <= s.floor`，避免纯幕后推演不增加 `tick` 时泄露未来楼层日志。

### P2 边界精修
7. **楼层正则边界收紧**（`core/cognition.js`）：地下/地上楼层匹配前导边界由 `[^a-z]` 收紧为 `[^a-z0-9]`（`fN` 同步要求后导非字母数字边界），避免 `1f2` 误判 `F2`、`3b2层` 残留孤立数字。
8. **实体去重清理自环关系链与陈旧姓名**（`core/cleanup.js`）：`deduplicateEntities()` 重映射 `relationChains` 后自动过滤 `initiatorId === targetId` 自环链，并同步刷新保留实体的最新 `initiatorName`/`targetName`。
9. **导演层截断闭合标签保护与承诺可见性白名单**（`core/director.js`）：Layer 1/Layer 2 超预算截断时通过 `clipLayerWithClosingTag` 保留 `[/ORIGIN 世界背景层]` 与 `[/ORIGIN 当前场景层]` 闭合标签；`activeComms` 改为严格可见性白名单（`public`/`local`/`participants`），未知值（如 `secret`）默认拦截。

## v3.8.6（全仓深度审计收口：并发合并、合批隔离、导演预算与时空解析全面加固）

针对 v3.8.5 逐模块静态与逻辑深度审计暴露的 **6 项 P0 严重缺陷、7 项 P1 中高危缺陷与 3 项 P2 工程一致性问题** 完成全量修复：

### P0 严重 Bug 修复
1. **双通道并发提交静默覆盖修复（`core/store.js`、`core/engine.js`）**
   - 抽离共享合并函数 `mergeLiveNpcFields(draft, liveWorld)`，在 `reasonModules()` 的 `withWorldCommitLock` 提交阶段统一保留并按时间戳合并 `w.relationChains`、`w.meta.relationChainArchive`、`w.meta.latestWorldTime`（单调最大）、`w.meta.autoNpcLastMsgCount`（单调最大）及各实体的 `e.personalArc`，彻底消除世界推演覆盖并发幕后新数据的问题。
2. **角色卡 `fields` 路径修复（`core/npc-theater.js`、`core/engine.js`）**
   - `extractWorldviewSummary()` 与 `extractOrgsFromWorld()` 统一优先读取 `card.fields?.description` / `scenario` / `systemPrompt`（兼容顶层回退），解决世界观摘要与势力抽取恒为空的问题。
3. **合批模式欺骗性私密剧情零泄露（`core/npc-theater.js`）**
   - 合批上下文构造新增 `incomingLogIds` 去重与 `initiatedInteractions` 优先拦截：凡已通过 `incoming_initiative` 通道送达的日志，绝不再通过 `awareActors` 把包含私密内心意图的 `l.narrative` 泄露给目标 NPC。
4. **全链路重名角色跨 ID 隔离（`core/npc-theater.js`）**
   - 将 `npc-theater.js` 中 `pendingInitiatives`、`plans`、`commitments`、`npcPairAffinity`、`buildNpcRosterSnapshot` 与 `relationSignals` 的实体匹配全部升级为 `isSameActorIdentity()`（双方有 ID 时仅按 ID 判定），彻底封堵重名角色跨 ID 串收计划、承诺与主动互动。
5. **导演暗示优先级预算装配与私密承诺隔离（`core/director.js`）**
   - Layer 3（`continuityLayer`）改为预留起止标签长度后按「激活导演暗示 > 在场幕后 > 幕后引导 > 可见承诺」逐条装配，`activeHintsCount` 与 `injectedTitles` 严格仅统计实际注入条数，闭合标签永不被硬截断；`activeComms` 排除 `visibility === 'private'` 私密承诺。
6. **关系链权限校验、损坏态修复与归档收紧（`core/cognition.js`、`core/store.js`）**
   - `upsertRelationChain()` 对 `targetFollowUp` 补充目标方身份校验（禁止发起者覆盖目标私密后续）；更新传入新合法 `visibility` 时清除 `visibilityCorrupted`，传入非法值时强制收紧为 `private` 并打标 `visibilityCorrupted: true`；支持按 `chainId` 直接更新；`pruneRelationChains()` 归档异常/损坏 `visibility` 时同样收紧为 `private` 并保留损坏标记。

### P1 中高危 Bug 修复
7. **人物档案拆块、Token 硬限与字段类型修复（`core/profile-pipeline.js`）**：修复单块超长递归拆块改为读取 `item.content ?? item.text`；`profile-extract`/`profile-compact`/`profile-worldbook` 严格服从用户配置的 `maxTokens` 硬上限；`personality.contradictions` 改为数组合并保留。
8. **删除/去重实体联动清理（`core/cleanup.js`）**：修复 `archiveAndRemoveByIds` 与 `removeEntityById` 中提前清空 `d.targetIds` 导致孤立导演暗示无法自动取消及 `targetNames` 残留的问题；同步清理/重映射 `w.relationChains`、`pendingInitiatives` 与 `npcBackstageGuides`。
9. **合批复杂度预算生效（`core/npc-theater.js`）**：`complexityOfSnap()` 改为读取真实的 `selfPendingInitsSnapshot` 与 `targetNpc.relationChains`。
10. **互动可见性与目标侧关系链更新（`core/npc-theater.js`）**：清洗 `initiatedInteractions` 完整保留 `visibility`；`relationChainUpdates` 自动识别当前角色为目标方并写入 `targetFollowUp`。
11. **时间解析边界与锁内落盘修复（`core/npc-theater.js`）**：`parseFlexibleTimeMs()` 支持 `refMs` 跨年顺延（`12月31日 → 1月2日` 精准计 48h）；`parseExplicitDurationHours()` 剔除日期与序数防 `5月12日`/`第3天` 误判时长；`pendingExtras` 改用 `Date.parse()` 排序；`polishNpcNarrativeOnce()` 改用非空合并防空串覆盖；单人快路径接入 `resolveTrustedEndTimeLabel()`；分步模式 `latestWorldTime` 收拢至锁内且 `scopeLocation` 采用补写后位置。
12. **空间同域解析边界修复（`core/cognition.js`）**：英文 `b`/`f` 楼层正则补充非字母前边界（杜绝 `pub2楼`/`lab101室`/`cafe102` 误判地下/楼层）；将「前院/后院」移出建筑正则仅保留为子空间，消除「后院」与「主楼后院」分裂。
13. **快照/检查点回滚防未来时间线回流（`core/store.js`）**：`stripHeavyState()` 保留 `pendingInitiatives` 并标注 `_strippedHeavy`；回滚绝不继承未来分支的 `relationChains`、`pendingInitiatives` 或超出快照 `tick`/楼层的 `npcTheaterLogs`。

### P2 工程一致性与 UI 增强
- **隐藏楼层 `/hide` 统一口径（`index.js`、`core/engine.js`、`core/auto-runner.js`）**：`index.js` 统一通过 `getEffectiveAssistantCount(w)` 同步轮次；`auto-runner.js` 查找最新回复时过滤 `!m.hidden`；`estimateWorldSimCalls()` 消息窗口对齐为最近 4 条。
- **关系链管理面板与监听器回收（`ui/panel.js`）**：NPC 幕后标签页新增「跨轮关系链管理」折叠区（支持查看可见性/损坏隔离徽章与手动完结/删除）；`mountPanel()`/`unmountPanel()` 改用 `AbortController` 统一回收 `window` 与 `visualViewport` 监听器。

### 版本与测试
- `manifest.json`、`core/store.js` 与 `README.md` 同步升级至 `3.8.6`。
- 自动化 Mock 测试扩展至 **137/137 通过**（123 项历史回归 + 14 项 v3.8.6 专项红队与回归测试，0 未捕获异常）。

---

## v3.8.5（身份强隔离、四级建筑空间与默认收紧加固版）

聚焦修复 v3.8.4 独立深度审查暴露的 5 项边界缺陷（含 P0 重名跨 ID 泄露），未引入冗余功能：

### 核心修复
1. **重名角色 ID 强隔离（P0，`core/cognition.js`、`core/npc-theater.js`、`ui/panel.js`）**
   - 新增统一身份判定函数 `isSameActorIdentity(idA, nameA, idB, nameB)`：当双方均存在非空 ID 时，**仅按 ID 相等判定**，绝不因姓名相同而跨 ID 匹配；仅在至少一方缺失 ID 时才回退到规范化姓名匹配。
   - 同步覆盖关系链投射（`projectRelationChainsForNpc`）、归档召回（`recallArchivedRelationChains`）、关系链写入（`upsertRelationChain`）、关系好感更新（`updateRelationshipStanding`）、`pendingInitiatives` 互动过滤（`core/npc-theater.js`）及面板焦点卡（`ui/panel.js`）。
   - 彻底杜绝重名 NPC（如 `A1/林夕` 与 `A2/林夕`）互读私密关系链/归档，且双方之间可正常建立互动而不误判自环。
2. **四级建筑空间 + 残余场馆名同域判定（P1，`core/cognition.js`）**
   - 升级 `parseLocationStructure()` 与 `isSameScopeLocation()` 为「建筑（building）→ 楼层（floor）→ 房间（room）→ 子空间（subspace）+ 残余场馆名（residual）」结构化层级。
   - `A楼102房` vs `B楼102房`、`A栋102室` vs `B栋102室`、`A楼102房` vs `102房`、`A楼一层` vs `A楼十一层`、`1号楼` vs `1楼`、`松林酒店102房` vs `海景庄园102房` 全部判异；同时兼容 `A栋 === A号楼 === A楼 === A座`、`1号楼 === 一号楼` 等明确建筑别名。
3. **归档检索彻底移除子串 `.includes()` 误匹配（P2，`core/cognition.js`）**
   - 重构 `recallArchivedRelationChains()` 的对手方过滤：支持 `counterpartId`、`counterpart`（精确规范全名）与 `counterpartAliases`（显式别名列表），彻底移除 `.includes()` 子串匹配，杜绝检索 `Ann` 时误召回 `Anna`。
4. **异常/损坏 `visibility` 默认收紧隔离与旧存档显式迁移（P1，`core/cognition.js`、`core/store.js`、`ui/panel.js`）**
   - `projectRelationChainsForNpc()` 与 `recallArchivedRelationChains()` 对缺失、空值或拼写错误（如 `pubic`）的 `visibility` 一律按 `private`（仅发起者可见）默认收紧隔离，绝不宽放为 `participants`。
   - `upsertRelationChain()` 仅在未传入 `visibility` 时默认 `participants`，传入非法值时强制降级为 `private` 并打标 `visibilityCorrupted: true`。
   - `normalizeWorld()` 对 v3.8.5 之前的旧存档缺失 `visibility` 字段显式迁移为 `participants`，对损坏非法值打标 `visibilityCorrupted: true`；面板渲染未知/损坏可见性时显示「可见性未知/已隔离」。
5. **评分器结构化一致性交叉校验（P2，`core/npc-theater.js`）**
   - 在 `evaluateNarrativeQuality()` 中新增 `NO_ACTUAL_CHANGE_RE` 矛盾拦截（例如正文口头宣称「说服了对方」但随后承认「什么也没改变/维持原样/毫无进展」时，强制 `change = 0`、`jsonNarrativeMismatch = true`、`needsRewrite = true`）、`nextStep === prevDoing` 重复步骤扣分，以及 `consistency` 五项摘要对象（`actionGrounded`、`outcomeGrounded`、`stateAligned`、`continuityAligned`、`causalityAligned`），零额外 API 消耗。

### 版本与测试
- `manifest.json` 与 `core/store.js` 同步升级至 `3.8.5`。
- 自动化 Mock 测试扩展至 **123/123 通过**（含 114 项全量回归 + 9 项 v3.8.5 红队与重名/多建筑跨轮压测，0 未捕获异常）。

---

## v3.8.4（隐私边界、时序锁定与质检收口版）

聚焦修复 v3.8.3 独立深度审查暴露的 5 项核心缺陷与 2 项工程风险，未引入冗余功能：

### 核心修复
1. **五维剧情评分防空洞对话/嘴炮/空谈计划绕过（`core/npc-theater.js`）**
   - 不再将引号对话直接视作具体行动；解耦「具体动作动词」与「实质结果变化词」，引入 `EMPTY_TALK_RE` 与 `computeSelfRepeatRatio()` 句段自重复检测。
   - 空洞寒暄、原地重复商量、只谈计划不执行、放狠话嘴炮等即使填满 `progressed`/`planProgress` 等 JSON 字段，也稳定落入低分并触发定向补写。
2. **落盘时序铁律与 `latestWorldTime` 单调保护（`core/npc-theater.js`）**
   - 新增 `finalizeTrustedWindow()` 与 `formatDurationHours()`，统一应用于分步与合批落盘点：可信起止锚点绝不被模型伪造短跨度或倒退 `endTimeLabel` 覆盖，`w.meta.latestWorldTime` 仅允许单调递增。
3. **关系链四级可见性严格生效（`core/cognition.js`、`core/npc-theater.js`）**
   - `projectRelationChainsForNpc()` 完整执行 `private`（仅发起者）、`participants`（仅发起者与目标，目标隔离私密意图与后续）、`local`（参与者 + 同地点观察者，观察者隔离全部私密字段）、`public`（参与者 + 公开观察者，隔离全部私密字段）。
4. **势力推演统一可见性过滤（`core/cognition.js`、`core/engine.js`）**
   - 新增 `filterEventsForContext()` 替换 `core/engine.js` 中全部 3 处 `ev.visibility !== 'private'` 旧过滤；未知/缺失可见性默认非公开，`local` 事件仅在地点或参与者匹配时对势力可见。
5. **结构化地点同域判定（`core/cognition.js`）**
   - 新增 `isSameScopeLocation()`，彻底移除不安全的子串 `.includes()` 匹配：杜绝 `一楼`/`十一楼`、`2号房`/`12号房`、`东区`/`东区仓库`、`A楼`/`A楼地下室` 跨室/跨层误匹配，同时兼容 `二楼露台 === 2楼露台`、`一楼大厅 === 1F大厅`、`102号房 === 102房` 等规范别名。
6. **单人合批输入超预算终极保护（`core/npc-theater.js`）**
   - 为 `buildBatchPromptMessages()` 增加 `ultraCompact` 极限压缩档；当拆批至单人且极限压缩后仍超 `inputTokenBudget` 时，安全返回 `BUDGET_EXCEEDED` 并发送 0 次超限请求。
7. **归档关系链安全回溯（`core/store.js`、`core/cognition.js`、`core/npc-theater.js`）**
   - `pruneRelationChains()` 在 `w.meta.relationChainArchive` 中仅保存非私密索引与因果摘要（绝不存储私密目的/后续）；新增 `recallArchivedRelationChains()` 按角色与可见性安全回溯旧链摘要。

### 版本与测试
- `manifest.json` 与 `core/store.js` 同步升级至 `3.8.4`。
- 自动化 Mock 测试扩展至 **114/114 通过**（含 105 项全量回归 + 8 项红队对抗 + 1 项 5 NPC × 7 天连续多轮压测，0 未捕获异常）。

---

## v3.8.3（2026-12-26）— v3.8.2 深度审查收口修复与全面加固

> 针对 v3.8.2 实测复现的 8 项核心缺陷与 3 项架构薄弱点完成系统性修复；保留现有稳定架构，不引入复杂外部依赖。
> 附注：若从旧版 `v3.8.1 (12)` 升级，`core/profile-pipeline.js` 包含 v3.8.1 热修中的 `mergeUniqueArr()` 作用域提升（避免重扫人物时报错），属于预期内的稳定改动。

- **BUG 1 修复 — 五维评分防 JSON 刷分（`core/npc-theater.js`）**：
  - 重构 `evaluateNarrativeQuality()`，建立正文叙事信号（具体行动/对话引号/主体决策/实质变化/因果连词/日常水字数密度）与结构化字段的交叉验证机制。
  - 纯洗漱/喝咖啡/望窗外流水账即使填满 `goal`、`motive`、`actionOutcome: 'progressed'`、`planProgress`、`relationSignals`，也会被标记 `jsonNarrativeMismatch: true`，行动分与变化分封顶 0，必然触发单人定向补写。
- **BUG 2 修复 — 时间跨度锚点优先级与 `unknown` 档位（`core/npc-theater.js`）**：
  - `classifyTimeSpan()` 严格改为「可信起止时间锚点优先 → 仅无法解析时回退显式时长 → 仍未知归入 `unknown` 保守档（180~380 字、下限 120 字）」，彻底废除用聊天楼层数猜测时间跨度的逻辑，并新增 `resolveTrustedEndTimeLabel()` 防止模型篡改时间窗口。
- **BUG 3 修复 — 关系链三层隐私隔离与 UI 安全投射（`core/cognition.js`, `core/npc-theater.js`, `ui/panel.js`）**：
  - 关系链拆分为 `initiatorFollowUp`（仅发起者可见）、`targetFollowUp`（仅目标可见）与 `sharedFollowUp`（双方共享）；`projectRelationChainsForNpc()` 投射给目标 NPC 时彻底剥离 `initiatorGoal`、`myPrivateGoal`、`initiatorFollowUp` 及旧存档残留的 `followUp`。
  - `ui/panel.js` 角色焦点卡改用 `projectRelationChainsForNpc(w, selectedNpc)` 安全投射，禁止直接读取原始 `w.relationChains` 的私密字段。
- **BUG 4 修复 — 关系链严格 80 条硬上限与压缩归档（`core/store.js`）**：
  - 提取 `pruneRelationChains(w, 80)` 统一用于 `normalizeWorld()` 与 `enforceWorldArrayCaps()`：按 `waiting > shifted > active > resolved` 及最近更新排序，严格截断至 80 条，被淘汰的旧活跃/等待链压缩摘要存入 `w.meta.relationChainArchive`（上限 40 条）。
- **BUG 5 修复 — `personalArc` 显式字段清除与状态转换（`core/cognition.js`, `core/npc-theater.js`）**：
  - `syncPersonalArc()` 新增 `clearFields` 数组、`null`/`__CLEAR__` 清除语义与 `ops: { field: 'clear'|'keep' }`，同时保持普通空字符串 `""` 为维持原值；新增 `arcStatus`（`pursuing|blocked|waiting|completed|idle`）轻量级状态转换。
- **BUG 6 修复 — 合理等待独立保护（`core/npc-theater.js`）**：
  - 对具备明确 `waitReason` 且正文交代客观受限/观察权衡的 `waiting_with_reason` 建立独立合格路径，即使缺少大动作或 `goal` 也可正常达标，避免逼迫模型编造不必要冲突。
- **BUG 7 修复 — `local` 事件独立可见性语义（`core/npc-theater.js`, `ui/panel.js`）**：
  - 幕后里程碑写入 `w.events` 时完整保留 `visibility: 'local'`、`scopeLocation` 与 `description`；单步与合批的 `recentOtherBackstage` 投影按地点匹配放行同地 `local` 动静，异地无关 NPC 严格隔离；事件面板独立标注 `local · 地点`。
- **BUG 8 修复 — 私密幕后事件绝不进入公共世界事件推理（`core/engine.js`）**：
  - `world-layer-batch` 与 `events-causal` 两处世界事件推理输入严格过滤为仅读取 `visibility === 'public' || visibility === 'rumor'` 的事件与 `visibility === 'public'` 的公开计划，彻底封堵私密/局部幕后事件泄露进公共因果推理的路径。
- **深化加固 — 多条并行关系链 & 合批复杂度预算拆批（`core/cognition.js`, `core/npc-theater.js`）**：
  - 同一对 NPC 之间不同 `action` 类型（如合作 `collaborate` 与私下交易 `trade`）各自独立建链，不再互相吞并。
  - 合批模式按角色复杂度加权计算输出预算，当多日/一周长跨度批次总需求明显超出用户 `maxTokens` 硬上限（`> 1.45×`）时优先自动拆批，严守用户硬上限同时保障叙事空间。

## v3.8.2 — NPC 个人剧情与持续生活推进（结合真机长跨度实测优化）

- **个人目标、行动与结果闭环（`core/store.js`, `core/cognition.js`, `core/engine.js`, `core/npc-theater.js`）**：
  - 新增 `entity.personalArc`（核心目标、当前追求、个人困境、私人愿望、最近变化、上轮结果、下一步行动），在幕后推演与普通世界推演间统一同步，下轮推演必须承接上轮真实结果。
  - 幕后完成计划或产生重大里程碑时自动沉淀至 `w.events`（严守私密隔离：`unseen` 幕后记为 `private`），解决长跨度推演后世界事件长期为 0 的断层。
- **时间跨度分级与统一篇幅标准（`core/npc-theater.js`）**：
  - 新增 `classifyTimeSpan`，精准解析日期时间戳与时长标注，分步与合批统一执行 6 档时间分段与复杂度参考篇幅：数小时 `180~350` 字、半天 `280~520` 字、约一天 `380~700` 字、1~3 天 `550~950` 字（多阶段推进）、3~7 天 `750~1250` 字、7 天以上 `900~1600` 字；若客观受限/养伤可填写 `waitReason` 合理放宽，禁止编造虚假大事件。
  - 合批模式改为按每位 NPC 的时间跨度复杂度动态分配输出预算（仍受用户 `maxTokens` 硬上限约束），避免多日跨度角色互相挤占篇幅。
- **零额外 API 五维剧情质检 + 单人定向补写（`core/npc-theater.js`）**：
  - 新增 `evaluateNarrativeQuality`（主体性、实质行动、变化、因果性、后续性 5 项共 10 分），自动识别洗漱穿衣喝咖啡等日常流水账、跨轮复述上篇、在场复读正文、以及“眼底掠过锋芒/绝不认输”式空洞立 Flag 结尾，同时保护有合理 `waitReason` 的蛰伏/养伤剧情不被误杀。
  - 分步与合批均接入单人定向补写：仅对不合格单个 NPC 补写最多 1 次（绝不重跑整批、绝不无限重试），连续不达标时保留较优稿并打标。
  - 收紧 `unseen` 私密隔离角色的防上帝视角约束，禁止引用正文密室/私聊未公开细节。
- **连续 NPC 互动事件链与导演性格过滤（`core/cognition.js`, `core/director.js`）**：
  - 新增 `w.relationChains`（互动起因、发起者私密目的、对方反应、实际结果、关系影响、后续事项），跨轮追踪重要关系演变；通过 `projectRelationChainsForNpc` 严格隔离，绝不将发起者私密目的泄露给对方。
  - `enforceWorldArrayCaps` 纳入 `relationChains` 上限裁剪（≤80，始终保留活跃链）；`director.js` 为角色暗示注入性格过滤护栏。
- **面板个人剧情状态与质检展示（`ui/panel.js`）**：
  - 幕后卡片新增五维剧情质检标签（含是否已补写与偏弱提示），选中角色卡片新增核心目标、当前困境、近期变化、连续互动进展与停滞/等待原因展示。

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
  - **修复重扫已有角色报错 `mergeUniqueArr is not defined`（`core/profile-pipeline.js`）**：将 `mergeUniqueArr` 从 `mergeCharacterEntries()` 局部作用域提升至模块顶层，彻底消除对已有角色执行全量解析/单独解析/极速建档合并人设数组时的崩溃；同步通过 ESLint 全仓 `no-undef` 扫描确认 13 个 JS 文件零未定义变量。
  - **减少世界推演「偶发更新为 0」的静默丢失并明示跳过原因（`core/engine.js`、`ui/panel.js`）**：为人物/势力状态更新、新增计划与认知传闻接收方接入 `matchEntityStrictFirst()`（优先精确 ID/名称，其次统一中点/空格/大小写与唯一别名匹配，绝不误匹配其他角色），并在世界推演与高级模块推理 Toast 中直接展示首条跳过原因。
  - **修复「保存/清空总体导向」报错 `w is not defined` 与清空单独导向输入框回填残留（`ui/panel.js`）**：补齐 `save-backstage-guide` / `clear-backstage-guide` 内的 `getWorld()` 获取，并在清空总体/单独导向后同步重置输入框草稿，彻底消除点击保存总体导向时的弹窗报错。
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
