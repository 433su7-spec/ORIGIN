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
