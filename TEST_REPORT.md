## v4.5.20 回归验证记录
- **测试命令**：`node tests/run-all.mjs`
- **结果**：**9/9 套件、44/44 用例全部通过**；17 个核心 ESM 模块 `node --check` 语法与零循环依赖通过。
- **新增套件**：`tests/v4520-world-liveness.test.mjs`（6/6 通过）：
  1. 未标注可见性的角色卡普通人物与跑过私密幕后的 NPC 在 `projectEntitiesForWorldModule` 中保留 `doing`/`location`/`publicGoal`，显式 `private`、`stateVisibility: 'private'`、`unseen` 与 `privateGoal` 严格隔离。
  2. `sim-offscreen-people` 系统提示词包含完整 JSON Schema。
  3. 0 计划起步 → `sim-plans` 建立私有计划 → 下一轮 `sim-plans` 与 `sim-events` 推进计划并产出 `visibility: 'private'` / `narrativeLevel: 'db_only'` 因果事件，且不向玩家认知泄露。
  4. `npc-theater` 0 计划起步无显式 `worldEvent` 时自动沉淀轻量计划与私密事件。

## v4.5.20 Automated Verification（随包模块测试套件 8/8 · 38/38 + 405/405 全量回归）

- **实机反馈 5 项精准修复**：
  1. `core/profile-pipeline.js`：拆分 `core.attire`（设定常服）与 `current.attire`（当前正文即时穿着），未手动锁定时优先用最新 `current.attire` 直接更新 `state.attire`。
  2. `core/world-premise.js` + `core/adapter.js` + `core/npc-momentum.js` + `ui/panel.js`：新增独立 `ntrMode`（`none | element | core | forbidden`）与世界主轴「NTR 设定」手动锁定下拉框；世界书拼装优先保底保留 NTR/排雷条目不被 2400 字截断；移除 `ntr_drama` 词库中易误伤纯爱/剧情向的泛词（修罗场/第三者/抢走等）。
  3. `core/auto-director.js` + `core/store.js` + `ui/panel.js`：顶层新增 `recommendedStyle` 与 `selectionReason`，强制自主横向择优并同步高亮「🎯 导演自主首推」，不再机械默认数组第 0 项。
  4. `core/auto-director.js`：最新 2 轮正文改为保尾截断（单条上限 1100 字，开头 200 + 结尾保尾）并显式标注「当前最新正文结尾，下一步必须紧接此处推进」；提示词硬禁纯微动作水剧情。
  5. `ui/panel.js`：顶栏顺序调整为「总览 → 世界档案 → NPC幕后 → 自主导演 → 潜意识暗示 → 设置」。
- **新增专项测试套件**：`tests/v4519-live-fixes.test.mjs`（5/5 通过）。

## v4.5.18 Automated Verification（随包模块测试套件 7/7 · 33/33 + 405/405 全量回归）

### 运行方式（Node v18+ 原生 ESM）
在解压后的 `ORIGIN/` 根目录直接执行一键测试入口：
```bash
node tests/run-all.mjs
```

### 三栏验证状态（严格区分，禁止混写）

| 验证维度 | 执行状态 | 实测结果与覆盖范围 |
|---|---|---|
| **1. 自动化测试（Node 实跑）** | **已通过** | 随包 `node tests/run-all.mjs`：**7/7 套件、32/32 用例全部通过**（含新增 `tests/baseline-invariants.test.mjs` 5 组正负配对落盘基线）；26/26 JS/MJS 语法通过、`core/knowledge-access.js` 零导入、零循环依赖、CSS 490/490 括号平衡；独立归档全量回归 `test_v4518.mjs`：**405/405 通过（0 失败）**。 |
| **2. 实机验证（SillyTavern）** | **待测** | 尚未在目标 SillyTavern 环境中安装联调；建议作为下一阶段首轮 20–30 轮实机验证基线。 |
| **3. 模型对抗 / 长对话验证** | **待测** | 尚未接入在线真实大模型 API 进行连续长对话对抗与生态活跃度观察。 |


## v4.5.17 Automated Verification（随包模块测试套件 6/6 · 27/27 + 405/405 全量回归）

### 运行方式（Node v18+ 原生 ESM）
在解压后的 `ORIGIN/` 根目录直接执行一键测试入口：
```bash
node tests/run-all.mjs
```

### 随包专项对抗测试结果（6/6 套件 · 27/27 用例通过，ZIP 内可直接独立复跑）
- `tests/static-integrity.test.mjs`（4/4 PASS）：17 个核心 ESM 语法、`core/knowledge-access.js` 零导入零反向依赖、跨模块符号 100% 对齐与零循环依赖、`manifest.json` 未误注册 `tests/`、CSS 490/490 括号平衡。
- `tests/knowledge-access.test.mjs`（9/9 PASS）：新增 **无关事件借用公开 `parentEventId` 拦截、`cause` 文本伪造拦截、随意挂载公开势力拦截、无来源双公开 NPC 造谣拦截、无关私人计划借用宏观公开事件拦截、无 `visibility` 实体隐藏未核验后台状态、目击正文进入玩家知识库 vs 凭空秘密拦截**。
- `tests/commitment-isolation.test.mjs`（2/2 PASS）：`participants` 权限组拆分与跨室 `local` 承诺双模式保护。
- `tests/world-batch-isolation.test.mjs`（6/6 PASS）：新增 **端到端多跳传闻传播（A → B → C 经 `sim-cognition` 保持 `rumor` 与 `transmissionPath` 持续扩散）+ 无来源秘密同步拦截（NPC 认知与 `playerVisible` 均零泄露）**。
- `tests/director-integrity.test.mjs`（5/5 PASS）：跨轮多目标核销、`simRev` 隐私边界与仅发言人 `publicGoal` 门控。
- `tests/legacy-migration.test.mjs`（1/1 PASS）：旧档零删除 fail-closed 迁移（含 `model-inference` 强迁 `private`）。

### 全量历史回归套件（独立归档 `test_v4517.mjs`）
- **405/405 项全部通过（`FAIL_COUNT=0`）**：随版本独立交付，可在源码根目录直接运行 `node test_v4517.mjs` 复核。

### 实机与在线 API 状态（Not Executed）
- SillyTavern 实机长对话联调与在线真实大模型 API 联调：**待测**。


## v4.5.16 Automated Verification（随包模块测试套件 6/6 · 25/25 + 405/405 全量回归）

### 运行方式（Node v18+ 原生 ESM）
在解压后的 `ORIGIN/` 根目录直接执行一键测试入口：
```bash
node tests/run-all.mjs
```

### 随包专项对抗测试结果（6/6 套件 · 25/25 用例通过，ZIP 内可直接独立复跑）
- `tests/static-integrity.test.mjs`（4/4 PASS）：17 个核心 ESM 语法、`core/knowledge-access.js` 零导入零反向依赖、跨模块符号 100% 对齐与零循环依赖、`manifest.json` 未误注册 `tests/`、CSS 490/490 括号平衡。
- `tests/knowledge-access.test.mjs`（8/8 PASS）：新增 **模型自标 `rumor`/`participants`/`local` 降级与 `transferKnowledge` 正常传播验证**、**`verifiedPublicBasis` 伪造拦截与计划所属 NPC 关联核验**、**`resolveModelEventVisibility` 未核验公开事件拦截**、**旧 `offscreen_secret` 日志降级与新公开日志恢复可见性**。
- `tests/commitment-isolation.test.mjs`（2/2 PASS）：`participants` 权限组拆分与跨室 `local` 承诺双模式保护。
- `tests/world-batch-isolation.test.mjs`（5/5 PASS）：新增 **端到端人物通道 `rumor` 知识 + `verifiedPublicBasis` 伪造 + 事件通道未核验 `public`/`delayedEvents` 全链路 fail-closed 与延迟触发继承 `authorizedVisibility` 验证**。
- `tests/director-integrity.test.mjs`（5/5 PASS）：跨轮多目标核销、`simRev` 隐私边界与仅发言人 `publicGoal` 门控。
- `tests/legacy-migration.test.mjs`（1/1 PASS）：新增 **显式 `visibility: 'public'` 的旧 `model-inference` 互动强制迁移为 `private`**。

### 全量历史回归套件（独立归档 `test_v4516.mjs`）
- **405/405 项全部通过（`FAIL_COUNT=0`）**：作为独立回归文件随版本一并交付（未打入酒馆扩展 ZIP 以免膨胀扩展目录，可在源码根目录直接 `node test_v4516.mjs` 独立复跑）。

### 实机与在线 API 状态（Not Executed）
- SillyTavern 实机长对话联调与在线真实大模型 API 联调：**待测**。


## v4.5.15 Automated Verification（随包模块测试套件 6/6 · 22/22 + 405/405 全量回归）

### 运行方式（Node v18+ 原生 ESM）
在解压后的 `ORIGIN/` 根目录直接执行统一跨平台测试入口：
```bash
node tests/run-all.mjs
```
（自动依次执行 `tests/*.test.mjs` 全部 6 组套件、22 项对抗用例，避免不同 shell 对通配符的展开差异。）

### 随包专项对抗测试结果（6/6 套件 · 22/22 用例通过）
- `tests/static-integrity.test.mjs`（4/4 PASS）：17 个核心 ESM 语法、`core/knowledge-access.js` 零导入零反向依赖、跨模块符号 100% 对齐与零循环依赖、`manifest.json` 未误注册 `tests/`、CSS 490/490 括号平衡。
- `tests/knowledge-access.test.mjs`（6/6 PASS）：四级地点解析与 fail-closed、枚举归一化、`rumor !== public`、四级承诺/计划可见性、**伪造 `source: '公开报道'` 与模型自提 `visibility: 'public'` 拦截**、**带 `scopeLocation` 谣言全局 fail-closed 与模型 `newPlans` 公开计划程序核验**。
- `tests/commitment-isolation.test.mjs`（2/2 PASS）：`participants` 权限组拆分与 `ownCommitments` 投递、跨室 `local` 承诺默认模式保留与严格模式物理拆分。
- `tests/world-batch-isolation.test.mjs`（4/4 PASS）：默认合批不退化红线 vs 严格隔离物理拆分、`sim-world-batch`/`sim-plans`/`sim-events`/`sim-cognition` 隐私拦截、**未标注 `model-inference` 交互 fail-closed 与 `private`/`unseen`/`local` NPC 统一投影拦截**、**端到端人物通道写回 + 世界层合批零泄露**。
- `tests/director-integrity.test.mjs`（5/5 PASS）：`requiredOutcomes` 多目标跨轮滚动窗口累积核销、`simRev` 硬前置校验与隐私边界保护、**仅发言人 NPC `publicGoal` 门控**。
- `tests/legacy-migration.test.mjs`（1/1 PASS）：v4.5.0 旧档零删除 fail-closed 迁移（含 **旧 `interactions` 交互记录迁移**：`model-inference` → `private`，其余未标注旧交互 → `participants`）。

### 全量历史回归套件（独立归档 `test_v4515.mjs`）
- **405/405 项全部通过（`FAIL_COUNT=0`）**。

### 实机与在线 API 状态（Not Executed）
- SillyTavern 实机长对话联调与在线真实大模型 API 联调：**待测**。


### 1. 自动化测试（Modular `tests/` + Full Regression）
- **随包模块测试套件（`tests/*.test.mjs`）**：6/6 文件全部通过（**17/17 专项断言 100% PASS，0 FAIL**），新增跨轮滚动窗口 `requiredOutcomes` 核销与 `fulfilledOutcomes` 累加、跨室 `local` 承诺默认不丢失 vs 严格模式物理拆组、以及 `private` 计划不误杀公开导演方案对抗测试。
- **历史全量回归套件（`test_v4514.mjs`）**：**405/405 passed (0 failures)**。
- **本地复跑说明（Node ESM）**：因浏览器端 SillyTavern 插件目录不含 `package.json`，使用 Node 22+ 可直接运行 `node tests/*.test.mjs`；若在 Node 18/20 下解压复跑，请在插件目录外（或当前工作目录）放置临时 `{"type":"module"}` 的 `package.json` 后执行。

### 2. 静态与循环依赖检查
- **ESM 语法检查**：17/17 核心原生 ES Module + 7/7 测试脚本全部通过 `node --check`。
- **零反向依赖 & 零循环依赖**：`core/knowledge-access.js` 导入数为 `0`；全 17 模块符号 100% 对齐，DFS 检测 0 循环依赖；`manifest.json` 未注册 `tests/`；`style.css` 490/490 大括号平衡；`ORIGIN-v4.5.14.zip` CRC 校验通过。

### 3. 端到端载荷测试（Mocked LLM HTTP Payload Assertions）
- 覆盖 `inScene` / `offScreen` / `sim-world-batch` / `sim-plans` / `sim-cognition` / `auto-director`，验证跨室 `local` 承诺、私密计划、`owner` 知识及 `participants`/`local` 互动全链路零泄露。

### 4. SillyTavern 实机测试（待测）
- 状态：**待实机联调**（建议直接安装 `ORIGIN-v4.5.14.zip` 进行 20～30 轮长对话联调）。

### 5. 在线 API 实测（待测）
- 状态：**待在线反代实测**。

## v4.5.13 Automated Verification

### 1. 自动化测试（Modular `tests/` + Full Regression）
- **随包模块测试套件（`tests/*.test.mjs`）**：6/6 文件全部通过（14/14 专项断言 100% PASS，0 FAIL）：
  - `tests/knowledge-access.test.mjs`（4/4 PASS）：四级地点隔离与 fail-closed、`resolveVisibility`、`certainty` vs `visibility`（`rumor !== public`）、承诺/计划四级权限判定。
  - `tests/commitment-isolation.test.mjs`（1/1 PASS）：在场多 NPC 权限分组、`ownCommitments` 隔离、非参与者物理隔离与 `estimateWorldSimCalls` 100% 一致性。
  - `tests/world-batch-isolation.test.mjs`（2/2 PASS）：默认合批模式在迁移 `owner` 知识下零拆单退化 vs `strictIsolation=true` 物理拆单；`bShareableKnow`/`bOpenPlans`/`sim-plans`/`recentInteractions` 零泄露。
  - `tests/director-integrity.test.mjs`（2/2 PASS）：4 项 `requiredOutcomes` 3/4 部分完成保留并记录 `remainingOutcomes`、4/4 完整核销；`simRev` 普通 `doing`/进度微调不误淘汰、计划废弃/关系决裂精确淘汰。
  - `tests/legacy-migration.test.mjs`（1/1 PASS）：v4.5.0 老存档迁移零扩权、零删数据。
  - `tests/static-integrity.test.mjs`（4/4 PASS）：静态与循环依赖门禁。
- **历史全量回归套件（`test_v4513.mjs`）**：**405/405 passed (0 failures)**。

### 2. 静态与循环依赖检查
- **ESM 语法检查**：17/17 原生 ES Module 全部通过 `node --check`（含 `core/knowledge-access.js`）。
- **零反向依赖校验**：`core/knowledge-access.js` 导入数为 `0`，严格遵守单向依赖架构。
- **跨文件符号对齐与 DFS 零循环依赖**：全 17 模块 import/export 符号 100% 对齐，DFS 依赖图检测 0 循环依赖。
- **包与样式完整性**：`manifest.json` 未注册 `tests/`；`style.css` 490/490 大括号平衡；`ORIGIN-v4.5.13.zip` CRC 校验通过。

### 3. 端到端载荷测试（Mocked LLM HTTP Payload Assertions）
- 已对 `inScene` / `offScreen` / `sim-world-batch` / `sim-plans` / `sim-cognition` / `auto-director` 实际发出的序列化 JSON 请求体执行全量字符串级断言，验证非参与者请求体不含任何受限承诺、私人计划、`owner` 知识或私密互动。

### 4. SillyTavern 实机测试（待测）
- 状态：**待实机联调**（建议安装 `ORIGIN-v4.5.13.zip` 后进行 20～30 轮长对话实机联调，核验默认合批与严格隔离模式、NPC 互动自然度及通道 C 方案稳定性）。

### 5. 在线 API 实测（待测）
- 状态：**待在线反代实测**（建议结合真实反代账单核验默认合批调用次数与 Token 消耗）。

## v4.5.12 Automated Verification
- **Suite**: `test_v4512.mjs` (Node v18 ESM Mock) — **405/405 passed (0 failures)**
- **Static Checks**: 16/16 ESM syntax passed (`node --check`); Gate 1 16-module static import/export & undeclared cross-module call scan (0 errors); `style.css` 490/490 braces balanced; `ORIGIN-v4.5.12.zip` CRC verified.
- **New Coverage (395–405)**: `partitionEntitiesByAuthGroups` physical isolation for partial-participant commitments (Linxi+Zhouming auth_group isolated from Wangqiang); entity knowledge `visibility` (`owner|public|rumor`) + legacy save migration fail-closed to `owner`; strict isolation mode splitting untagged/owner knowledge; bidirectional `simRev` state fingerprint (`doing`, empty->non-empty `publicGoal`, empty->new plan); 3-tier Chinese time disambiguation (`三天后他会离开` / `三天后他们将结婚` / `两周后她要回来` vs `三天后才发现真相` / `三天后才收到消息` / `三天后才知道他离开了`); 3-objective joint fulfillment check; speaker-only `doing` isolation + v4.5.12 version sync.

## v4.5.4 Automated Verification
- **Suite**: `test_v454.mjs` (Node v18 ESM Mock) — **330/330 passed (0 failures)**
- **Static Checks**: 16/16 ESM syntax passed (`node --check`); `style.css` 490/490 braces balanced; `ORIGIN-v4.5.4.zip` CRC verified.
- **New Coverage (328–330)**: `runManualDeduplicateEntities()` one-click zero-token dedup with pre-merge rollback snapshot, `mergedPairs` reporting, and no-op snapshot cleanup when 0 duplicates exist; `state.director.lastSkipReason / lastSkipAt` visibility in `getAutoRunStatus().director` on climax/OOC/cooldown skip; UI button `data-act="dedupe-people"`, subtitle `上次静默：`, and v4.5.4 version sync.

## v4.5.3 Automated Verification
- **Suite**: `test_v453.mjs` (Node v18 ESM Mock) — **327/327 passed (0 failures)**
- **Static Checks**: 16/16 ESM syntax passed (`node --check`); `style.css` 490/490 braces balanced; `ORIGIN-v4.5.3.zip` CRC verified.
- **New Coverage (324–327)**: `buildInjectedPromptPreview` alias-aware `in_scene_only` hint injection & word-boundary exclusion (`Gaspard` hits `Gaspard de Valois`, `Greenwich` does NOT hit `Green`, alias event relevance boost) (P1-1); `remapEntityReferences` 1:1 parity with `archiveAndRemoveByIds` preserving `rumors`, `events`, `interactions`, `delayedQueue`, `plans.owner`, and per-entity name-only `relationships`/`commitments`/`knowledge` across auto-dedup & manual merge (P1-2); `deduplicateEntities` player protagonist protection (`Raymond` vs player `Raymond Augustine`) (P2-1); Unicode `\p{Script=Latin}` word boundaries for European diacritics (`Céline`, `François`, `Éléna`, `Müller`) + `ß/œ` ligature normalization (P2-2); v4.5.3 version sync.

## v4.5.2 Automated Verification
- **Suite**: `test_v452.mjs` (Node v18 ESM Mock) — **323/323 passed (0 failures)**
- **Static Checks**: 16/16 ESM syntax passed (`node --check`); `style.css` 490/490 braces balanced; `ORIGIN-v4.5.2.zip` CRC verified.
- **New Coverage (314–323)**: Channel C staggered auto-scheduling when only `directorEnabled` is active (P0-1); cross-system dedup reading real `pendingInitiatives` (`fromName/targetName/action`) and `commitments` (`active/delayed` + `owner`) + newline-preserving P3 context + bigram Dice similarity (P0-2); `retireLinkedDirective` across all 4 lifecycle paths without touching manual directives (P1-1); `ad.rejected` TTL decay & write-back pruning (P1-2); hidden-floor-safe `syncAutoDirectorLifecycle` + unified `isHiddenRow` + `index.js` `visibleMsgs` fix (P1-3); foreign name normalization, alias cross-match, unique single-token merge with ambiguity refusal; `matchEntityInText` case-sensitive Latin word-boundary + tiered scene presence with sentence-bounded remote-mention down-weighting; `mergeEntityInto` full reference remap & snapshot; NDE-inspired OOC wakeup yield & rewind negative-elapsed prevention; UI P2 polish & v4.5.2 version sync.

## v4.5.1 Automated Verification
- **Suite**: `test_v451.mjs` (Node v18 ESM Mock) — **314/314 passed (0 failures)**
- **Static Checks**: 16/16 ESM syntax passed; `style.css` balanced braces; `ORIGIN-v4.5.1.zip` CRC verified.
- **New Coverage (306–314)**: v4.5.0 P0/P1 fixes (`navigateTo` global click, `转眼间拔剑` not days, `等他/静等` real jumps kept, OOC idempotency), `auto-director` strict isolation (`vault` & `unseen`/`privateGoal` boundaries), 6-state lifecycle (no `fulfilled` jump on inject), cross-system dedup & player sovereignty, split rollback (`mode`/`rejected` live, `vault` rolled back, future `proposals` purged), and 3rd channel `evaluateDirectorWakeup` + version sync.

## v4.5.0 Automated Verification
- **Suite**: `test_v450.mjs` (Node v18 ESM Mock) — **305/305 passed (0 failures)**
- **Static Checks**: 15/15 ESM syntax passed; `style.css` balanced braces; `ORIGIN-v4.5.0.zip` CRC verified.
- **New Coverage (300–305)**: `inferTimeScaleFromChat` 4-tier priority (OOC / non-elapsed context filter / narrative jump / idempotent downgrade / short dialogue / default scene), `store.normalizeTimeMeta` & snapshot rollback, single-entry `resolvedTimeScale` in `engine.js`, 6-tab `navigateTo()` + lazy subtabs + dead `[data-dtarget]` removal + empty onboarding overview, and v4.5.0 version/doc sync.

## v4.4.7 Automated Verification
- **Suite**: `test_v447.mjs` (Node v18 ESM Mock) — **299/299 passed (0 failures)**
- **Static Checks**: 15/15 ESM syntax passed; `style.css` balanced braces; `ORIGIN-v4.4.7.zip` CRC verified.
- **New Coverage (297–299)**: Dedicated `director` and `hints` tabs + 3-column spotlight cards, isolated `dirDraft`/`hintDraft` + `add-hint`/`add-directive` submission separation + `[data-hint-for]` jump to `hints` tab, and v4.4.7 version/doc sync.

## v4.4.6 Automated Verification
- **Suite**: `test_v446.mjs` (Node v18 ESM Mock) — **296/296 passed (0 failures)**
- **Static Checks**: 15/15 ESM syntax passed; `style.css` 471/471 braces balanced; `ORIGIN-v4.4.6.zip` CRC verified.
- **New Coverage (295–296)**: Existential negation exclusions (`剧情中不会出现NTR`, `绝对不会有出轨`, `不会包含修仙`, `不可能出现NTR`, `并无NTR`) preserving Step 2 character-trait protection (`笨拙不会恋爱`, `绝不会背叛同伴`), plus v4.4.6 version sync.

## v4.4.5 Automated Verification
- **Suite**: `test_v445.mjs` (Node v18 ESM Mock) — **294/294 passed (0 failures)**
- **Static Checks**: 15/15 ESM syntax passed; `style.css` 471/471 braces balanced; `ORIGIN-v4.4.5.zip` CRC verified.
- **New Coverage (289–294)**: 3-step orthogonal prefix pipeline (`不禁产生心动`, `无法避免的修罗场`), loyalty/behavior negation (`从未背叛任何人`, `从来不背叛朋友`, `从不出轨`, `不会背叛恋人`, `绝不会背叛同伴`), political/friend betrayal → `revenge_scheme`, past-trauma/ex-partner guard (`曾被前任出轨伤害` + `纯爱甜宠`, `不想写NTR，但是角色遭遇出轨创伤`, `讨论信任修复与曾经的情感背叛`), and v4.4.5 version sync.

## v4.4.4 Automated Verification
- **Suite**: `test_v444.mjs` (Node v18 ESM Mock) — **288/288 passed (0 failures)**
- **Static Checks**: 15/15 ESM syntax passed; `style.css` 471/471 braces balanced; `ORIGIN-v4.4.4.zip` CRC verified.
- **New Coverage (285–288)**: Chinese negation connectors (`明确禁止出现 NTR` / `不希望出现 NTR` / `不要有任何 NTR` / `拒绝任何形式的 NTR` / `不希望出现修仙`), NTR-vs-pure_romance couple-setup disambiguation (`情侣/青梅竹马/同居` + `黄毛/苦主/NTR` → `ntr_drama`), `从未背叛` character-trait non-exclusion, and `README.md` / `manifest.json` / `store.VERSION` v4.4.4 sync.

## v4.4.3 Automated Verification
- **Suite**: `test_v443.mjs` (Node v18 ESM Mock) — **284/284 passed (0 failures)**
- **Static Checks**: 15/15 ESM syntax passed; `style.css` 471/471 braces balanced; `ORIGIN-v4.4.3.zip` CRC verified.
- **New Coverage (282–284)**: UI light-beat finished-state button suppression, `advanceDirectiveBeat()` finished-state immutability across `defer`/`jump`/`resume`/`complete`, and v4.4.3 version/doc sync.

# ORIGIN v4.4.2 测试报告

- **版本**：`4.4.2`
- **环境**：Node.js ESM Mock 回归与对抗复现套件（`test_v442.mjs`）
- **结果**：**281 / 281 项全部通过**（含 v4.3.6 全量 257 项 + v4.4.0 8 项 + v4.4.1 10 项 + v4.4.2 新增 6 项边界修复与第三阶段专项测试）
- **未执行项（Not Executed）**：真实 SillyTavern 浏览器实机渲染与实网 LLM 联调需在酒馆环境中手工抽检。

---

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

## v4.5.6–v4.5.10 新增回归与对抗测试用例清单（`test_v4510.mjs` · 333–352）

| 编号 | 覆盖模块 | 测试场景与验收断言 |
|---|---|---|
| 333 | `core/auto-director.js` | 三风格导演 + `forcePropose: true` + 底层强度锚点（`日常铺垫`）+ `blankAdvisory` 不阻断出卡 |
| 334 | `core/auto-director.js` | `forcePropose: true` 返回 0 方案时抛错并保留现有方案；`forcePropose: false` 保留留白 |
| 335 | `core/auto-director.js` | `[P1-1]` `nextStep` 永不泄露；`unseen` 幕后日志彻底隐藏 NPC 位置、在做与公开动向 |
| 336 | `core/auto-director.js` | `[P1-2]` 承诺仅限全局 `public` 白名单；动议进 Prompt 仅读 `public`/`local` 场景内 `observableSignal`，代码级去重仍覆盖私密动议 |
| 337 | `core/store.js` / `engine.js` | `[P1-3]` `restoreSnapshot` / `restoreCheckpoint` / `importWorld` 单调递增 `stateRev` |
| 338 | `core/auto-director.js` / `cleanup.js` | `adoptProposal` 按 `involvedNpcs`（含别名）绑定 `targetIds`，实体合并时同步重映射 |
| 339 | `core/director.js` | Depth 0 动态借用 Depth 3 + Depth 1 剩余字数，五方共注不超 `maxChars` |
| 340 | `core/store.js` / `auto-runner.js` | 三态 `ad.mode`（`off/review/auto`）持久化与回滚保留，`off` 态静默唤醒 |
| 341 | `core/director.js` | `[v4.5.10 P0]` 严格时间单位回归：`不知不觉过了几分钟` / `就这样过了片刻` → `moment`；`不知不觉过了半小时` / `不知不觉过了几个小时` / `就这样过了一刻钟` → `scene`；`转眼间已是第二天` → `day`；`不知不觉过了三天` / `就这样过了三天` / `转眼已过去两周` → `days` |
| 342 | `core/auto-director.js` | `[v4.5.10 P1-A]` 私密/离场无可见依据 NPC 地点不进入最终导演 Prompt |
| 343 | `core/auto-director.js` | `[v4.5.10 P1-B]` `participants` 限定主动动议不进入最终导演 Prompt |
| 344 | `core/auto-director.js` | `[v4.5.10 P1-C]` `local` 与 `participants` 局部承诺不作为全局公开事实进入最终导演 Prompt |
| 345 | `core/auto-director.js` | `[v4.5.10 P1-D]` `backend_only` 指令标题与内容均不进入最终导演 Prompt |
| 346 | `core/auto-runner.js` | `[v4.5.10 P1]` 导演请求期间恢复快照（`stateRev` 变化）丢弃过期结果 |
| 347 | `core/auto-runner.js` | `[v4.5.10 P1]` 导演请求期间 NPC/人物状态更新（`worldRev` 变化）丢弃过期结果 |
| 348 | `core/auto-runner.js` | `[v4.5.10 P1]` 导演请求期间玩家新增手动指令（`worldRev` 变化）不提交冲突方案 |
| 349 | `core/auto-director.js` | `[v4.5.10 P2-1]` 模型虚假核销或仅提名词无正文原文证据时，不退役对应引导；真实原文证据才核销 |
| 350 | `core/auto-director.js` | `[v4.5.10 P2-2]` 模型重复输出同种风格或高相似内容时，直接过滤而非伪装成三种不同风格 |
| 351 | `ui/panel.js` | `[v4.5.10 P2-3]` 关闭后重新切换至审阅模式或全自动托管，通道 C `directorEnabled` 对称恢复为 `true` |
| 352 | 全库同步 | `manifest.json`、`store.js`、`README.md`、`CHANGELOG.md`、`TEST_REPORT.md` 版本号 `4.5.7` 与文档同步校验 |
| 353 | `1天`/`1天后` 归入 `day`（不误判 `days`）且无前缀经过时长（`过了两个小时`/`过去了五分钟`/`过了三天`）准确分级 | PASS |
| 354 | 被对话提及的 `private`/`unseen` NPC 不进入 `inSceneIds` 且不间接泄漏 `local` 动议或私密地点 | PASS |
| 355 | `syncAutoDirectorLifecycle` 索引实体别名，避免别名出场导致活跃方案误过期 | PASS |
| 356 | `runDirectorChannel` 在未配置 API 或熔断冷却期前置拦截，不触发无效 LLM 调用 | PASS |
| 357 | `mergeEntityInto` / `removeEntityById` 加 `withWorldCommitLock` 并发锁并清理悬空 `pendingInitiatives` 与 `npcBackstageGuides` | PASS |
| 358 | 快照/检查点回滚保持 `worldRev` 单调递增，提案/避雷/指令编辑均递增 `worldRev` | PASS |
| 359 | 设置页重新勾选 `#og-auto-director` 时同步将 `ad.mode` 从 `off` 恢复为 `review` | PASS |
| 360 | 聊天仅提及不在场 `local` NPC 名字 → `verifiedInSceneIds` 不收录，导演上下文 0 泄露 | PASS |
| 361 | 上游 `npc-theater` 动议与 `addCommitment` 写入 `visibility` → 公开项正常进导演上下文、私密项严格拦截、本地去重覆盖全量活跃承诺 | PASS |
| 362 | 双轨版本锁：通道 A/B 推进 `simRev` 不误杀飞行中通道 C；档案扫描/手动改删人物推进 `worldRev` 准确丢弃过期方案 | PASS |
| 363 | 无效避雷/不存在指令删除与无变化 `setManualField` 均不提前误递增 `worldRev` | PASS |
| 364 | 中文复合多日跨度（`十几天`/`两三天`/`三五天`/`数十天`）与分句语境（「她准备离开，不知不觉过了三天」）准确判为 `days` | PASS |
| 365 | 泛化对话「我知道了」无法核销具体剧情方案，含方案关键词的真实正文摘录可正常核销 | PASS |
| 366 | 弱模型未知/空 `style` 诚实落 `general`（`🎬 综合构思`），重复核心风格仍丢弃不冒充 + UI `await saveSettings()` 与 `clearDirectorSkipReason()` 同步 | PASS |
| 367 | [Gate 1] 全 16 模块 import/export 对齐与未声明跨模块函数调用静态扫描（0 漏导，`ui/panel.js` 承诺回调无 ReferenceError） | PASS |
| 368 | [P1 + Gate 2/3] 承诺默认 `participants`、`filterCommitmentsForEntities` 四级权限隔离与 v4.5.0 无新字段老存档迁移实测 | PASS |
| 369 | [P1] 不在场 `local` NPC 仅被聊天提及名字不泄露地点/动议，`informed` 不绕过在场门禁 | PASS |
| 370 | [P1] 前置数词跨时（「三天过去了 / 十几天过去了 / 两周过去了 / 半个月过去了 / 她记得过了三天」）全判 `days`，且「她准备三天后离开」不误判 | PASS |
| 371 | [P2] `profile-pipeline.js` 在第一次 `withWorldCommitLock` 事务内原子递增 `worldRev`（无锁间隙） | PASS |
| 372 | [P2] `simRev` 变化时通道 C 零 Token 重筛：剔除撞车方案、保留有效方案、全撞车优雅跳过 `sim-rev-superseded` | PASS |
| 373 | [P2] `npcAnchors` 与 `actionAnchors` 拆分：仅含 NPC 名字（「林夕今天说了话」）无法核销「找到密信」方案 | PASS |
| 374 | [P2] 弱模型未知 `style` 诚实落 `🎬 综合构思` 且不冒充三大风格 + v4.5.10 全量版本号与文档同步 | PASS |

### v4.5.10 新增对抗测试清单（Tests 375–384）
- **Test 375**: 长地址 301 室 vs 302 室（前 24 字符完全相同）→ `projectWorldFactsForDirector` 拒绝授权不在场 `local` NPC。
- **Test 376**: 长地址 301 室 vs 302 室（前 24 字符完全相同）→ `filterCommitmentsForEntities` 拒绝授权 `local` 承诺，`未明确`/`暂无` 同步 fail-closed。
- **Test 377**: 同一房间的规范化同义写法（`A栋3楼301室` vs `A号楼3层301号房`）→ 导演上下文与局部承诺均正确放行。
- **Test 378**: 多 NPC 合批（林夕+周明）中，林夕的 `private` 承诺物理隔离（林夕走独立单人隔离通道，绝不进入含周明的共享请求上下文；`sim-world-batch` / `sim-plans` 同步排除 `private`）。
- **Test 379**: 普通多 NPC 合批分层挂载：顶层 `activeCommitments` 仅含共享 `public` + 共同在场 `local`，`participants` 承诺挂载至各自 `ownCommitments`。
- **Test 380**: 中文持续时间与长期跨度（`等了三天终于见面 / 等待了三天 / 熬过三天 / 连续三天都在搜寻 / 半年过去了 / 一年过去了`）全部判为 `days`。
- **Test 381**: 语境精准区分：`她答应后过了三天` 判为 `days`，`她答应三天后见面` 与 `她准备三天后离开` 不误判为 `days`。
- **Test 382**: 通道 C 飞行期间 `simRev` 递增且涉及 NPC 离开原地点（`!isSameScopeLocation`）或归档 → 零 Token 有效性校验拦截旧方案。
- **Test 383**: 通道 C 飞行期间 `simRev` 递增且新增公开事件重合（`charOverlapRatio >= 0.55`）→ 零 Token 有效性校验拦截旧方案。
- **Test 384**: 方案兑现防泛动词 + 物件级校验：「林夕找到了一封普通信」无法核销「林夕找到密信」，「林夕终于找到密信」准确核销；全仓 4.5.10 版本同步校验通过。

### v4.5.11 新增对抗测试清单（Tests 385–394）
- **Test 385**: 两名 NPC 共同进入 `sim-world-batch` / `sim-plans` → `participants` 承诺绝不进入共享上下文。
- **Test 386**: 两名 NPC 不在同一地点共同进入世界层/计划合批 → `local` 承诺绝不进入共同上下文；仅全员同地才放行。
- **Test 387**: 两名 NPC 共享请求（在场与离场通道）→ 持有 `privateGoal` 的 NPC 自动单人隔离，绝不向含另一 NPC 的共享请求传入彼此的 `privateGoal`。
- **Test 388**: NPC 携带 `personalArc.privateDesire` 或 `visibility:'private'` 知识 → 其他 NPC 的共享请求绝对无法读取。
- **Test 389**: 未来时间防误判：`我们三天后再见`、`三天后再联系`、`三天后就是她的生日`、`我想三天后离开`、`三天后见面吧` 全部不误判为 `days`。
- **Test 390**: 真实时间流逝保持准确：`三天过去了`、`三天后，林夕终于回来了`、`她答应后过了三天`、`等了三天终于见面` 全部正确判为 `days`。
- **Test 391**: 通道 C 飞行期间 `simRev` 递增且涉及 NPC 的 `publicGoal` / `currentPursuit` 发生实质转变（同地点、仍 active）→ 零 Token 状态指纹校验拦截旧方案；无关 NPC 变化不误杀。
- **Test 392**: `isDirectSpeaker` 边界收紧：直接发言者不会把未验证幕后地点注入 `currentSceneLocs` 或解锁同地离场 `local` 动议。
- **Test 393**: 多目标方案部分完成防提前核销：方案「林夕找到密信并确认交易对象」在正文仅出现「林夕终于找到密信」时不核销，同时满足「找到密信」与「确认交易对象」才核销。
- **Test 394**: 全仓 v4.5.11 版本同步、`README.md` 措辞修正与 `TEST_REPORT.md` 顶部覆盖一致性校验。


### v4.5.12 新增对抗测试清单（Tests 395–405）
- **Test 395**: 林夕与周明存在 `participants` 承诺，王强不参与 → `inScene` 物理分组为 `[林夕, 周明]` 授权小组与 `[王强]` 普通组，王强请求中绝不出现该承诺。
- **Test 396**: 林夕与周明在授权小组内共同知情 → `[林夕, 周明]` 共享该 `participants` 承诺（仅 1 次请求，不拆散二人）。
- **Test 397**: NPC 携带普通/老存档无 `visibility` 知识记录 → `normalizeWorld()` 自动回填为 `owner`，`compactEntityView({ includeSecrets: false })` 默认拒绝不跨 NPC 共享。
- **Test 398**: 开启严格单人私密推演模式（`strictPrivateIsolation: true`）→ 仅携带普通无标记知识（默认 `owner`）的 NPC 也能被准确识别并拆入单人隔离请求。
- **Test 399**: `simRev` 双向指纹：原本 `publicGoal` 为空、飞行期间新增 `publicGoal` → 旧导演方案被零 Token 拦截。
- **Test 400**: `simRev` 双向指纹：涉及 NPC 的 `doing` 发生实质变化 → 旧导演方案被零 Token 拦截。
- **Test 401**: `simRev` 双向指纹：原本无计划、飞行期间新增活跃计划 → 旧导演方案被零 Token 拦截。
- **Test 402**: 三层级中文时间判定：主语插入未来结构「三天后他会离开」「三天后他们将结婚」「两周后她要回来」全部不误判 `days`。
- **Test 403**: 三层级中文时间判定：真实叙事跳转「三天后才发现真相」「三天后才收到消息」「三天后才知道他离开了」全部准确判为 `days`。
- **Test 404**: 三目标方案核销：方案含 3 个独立结果（「找到密信」「确认交易对象」「证据交给周明」），仅完成前 2 个不核销，3 个全部完成才核销。
- **Test 405**: `isDirectSpeaker` 边界加强：纯发言者无公开/在场证据时不透出后台 `doing`；全仓 v4.5.12 版本与文档同步校验通过。