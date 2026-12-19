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
