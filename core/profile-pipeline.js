import { getWorld, getSettings, saveWorld, bumpWorldRev, snapshot, audit, recordRejectedDraft, uid, now, fnv1a, isLikelySameCharacterName, inferImportanceFromRole, IMPORTANCE_RANK, withWorldCommitLock } from './store.js';
import { scanCharacters, chatMessages, looksLikeWorldOrTitleName, selectCharacterLoreEntries, stripPromptNoise } from './adapter.js';
import { callModel, createTaskId, beginTask, endTask, isTaskAborted, assertTaskNotAborted } from './llm.js';
import { classifyEntities, archiveAndRemoveByIds, deduplicateEntities, isTombstoned, clearTombstoneForAnchor, isFieldLocked } from './cleanup.js';
import { createWorkflowRun, runNode, finishWorkflowRun } from './workflow.js';
import { normalizeWorldPremise, normalizeMasterGoal } from './npc-momentum.js';
import { ensureWorldPremise, formatPremiseContextLine } from './world-premise.js';

const clean = (v, max = 1200) => String(v ?? '').trim().slice(0, max);
const stableKey = v => String(v ?? '').trim().toLowerCase();
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = (v, max = 8) => (Array.isArray(v) ? v.map(x => (typeof x === 'string' ? clean(x, 600) : x)).filter(Boolean).slice(0, max) : []);

export const PROFILE_SCHEMA = {
  identity: {
    canonicalName: '',
    tavernRole: 'unknown',
    storyRole: '未明确',
    worldRole: 'individual',
    realityStatus: 'confirmed',
    roleReason: '',
    classificationConfidence: 0,
    roleCandidates: [],
    needsHumanConfirmation: true,
    isPlayer: false,
    isCurrentChatCharacter: false,
  },
  cardAssessment: { isCharacterCard: true, cardMode: 'single_character', cardType: '人物角色卡', reason: '' },
  core: { worldAttributes: '', oneLine: '', archetype: '', age: '', gender: '', species: '', occupation: '', socialPosition: '', origin: '', appearance: '', attire: '', voiceAndManner: '' },
  personality: { surfaceTraits: [], deepTraits: [], values: [], desires: [], fears: [], insecurities: [], strengths: [], flaws: [], contradictions: [], emotionalTriggers: [], stressResponse: [], conflictStyle: [], decisionRules: [], boundaries: [], defenseMechanisms: [] },
  behavior: { dailyHabits: [], likes: [], dislikes: [], skills: [], limitations: [], speechStyle: '', samplePatterns: [], relationshipPatterns: [], romanticAttitude: '', socialAttitude: '' },
  history: { background: '', formativeExperiences: [], importantEvents: [], secrets: [], unresolvedIssues: [] },
  current: { scenario: '', currentSituation: '', goals: [], shortTermPlans: [], longTermPlans: [], relationships: [], resources: [], risks: [] },
  evidence: [],
  inferences: [],
  unknowns: [],
  conflicts: [],
  completeness: { score: 0, missingSections: [] },
};

/** Split long character cards cleanly by field semantics instead of truncating silently. */
export function buildCardChunks(card, maxChunkChars = 9500) {
  const sections = [];
  const f = card.fields || {};
  for (const [k, v] of Object.entries(f)) {
    const s = String(v || '').trim();
    if (s) sections.push({ field: k, content: s });
  }
  const cf = card.customFields || {};
  for (const [k, v] of Object.entries(cf)) {
    const s = String(v || '').trim();
    if (s) sections.push({ field: `custom.${k}`, content: s });
  }

  const chunks = [];
  let cur = [];
  let curLen = 0;

  const flush = () => {
    if (cur.length) {
      chunks.push({ index: chunks.length + 1, items: cur, charLength: curLen });
      cur = [];
      curLen = 0;
    }
  };

  for (const sec of sections) {
    if (sec.content.length > maxChunkChars) {
      flush();
      for (let i = 0; i < sec.content.length; i += maxChunkChars) {
        const part = sec.content.slice(i, i + maxChunkChars);
        chunks.push({
          index: chunks.length + 1,
          items: [{ field: `${sec.field}#${Math.floor(i / maxChunkChars) + 1}`, content: part }],
          charLength: part.length,
        });
      }
    } else if (curLen + sec.content.length > maxChunkChars && cur.length) {
      flush();
      cur.push(sec);
      curLen = sec.content.length;
    } else {
      cur.push(sec);
      curLen += sec.content.length;
    }
  }
  flush();

  return {
    cardName: card.rawCardName || card.name,
    chatRole: card.chatRole,
    worldbookName: card.worldbook?.name || '',
    worldbookEntryCount: Array.isArray(card.worldbook?.entries) ? card.worldbook.entries.length : 0,
    totalChunks: chunks.length,
    chunks,
  };
}

const NARRATOR_ROLE_RE = /^(叙述者|旁白|叙事者|发言者|讲解者|narrator|storyteller)$/i;

function sanitizeStoryRole(role, fallback = '未明确') {
  const r = clean(role || '', 48);
  if (!r) return fallback;
  if (NARRATOR_ROLE_RE.test(r)) return fallback;
  return r;
}

function formatSpeakerSafeMsg(m, maxLen = 320) {
  const raw = stripPromptNoise(m?.text || '');
  const body = raw.length > maxLen ? `…${raw.slice(-maxLen)}` : raw;
  const label = m?.role === 'user' ? (m?.name ? `玩家(${m.name})` : '玩家') : '[正文回复]';
  return `${label}: ${body}`;
}

async function runWithConcurrency(items, limit, worker, { taskId = '' } = {}) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const n = Math.max(1, Math.min(limit, items.length || 1));
  await Promise.allSettled(Array.from({ length: n }, async () => {
    while (nextIdx < items.length) {
      if (isTaskAborted(taskId)) break;
      const i = nextIdx++;
      try {
        results[i] = await worker(items[i], i);
      } catch (err) {
        results[i] = { __chunkErr: err };
        if (err?.code === 'ABORTED' || isTaskAborted(taskId)) break;
      }
    }
  }));
  return results;
}

/** Shared deduplicated array merger used across chunk merging and existing-profile re-parse merging. */
function mergeUniqueArr(target, src, limit = 10) {
  const out = Array.isArray(target) ? [...target] : [];
  for (const item of Array.isArray(src) ? src : []) {
    const key = typeof item === 'string' ? item.trim() : JSON.stringify(item);
    if (key && !out.some(x => (typeof x === 'string' ? x.trim() : JSON.stringify(x)) === key)) out.push(item);
  }
  return out.slice(0, limit);
}

/** Merge multiple partial profiles for the SAME character name across chunks. */
function mergeCharacterEntries(list) {
  const byName = new Map();

  const sortedList = [...list].sort((a, b) => {
    const aCard = a?.sourceTag === 'worldbook' ? 0 : 1;
    const bCard = b?.sourceTag === 'worldbook' ? 0 : 1;
    if (aCard !== bCard) return bCard - aCard;
    return clean(b?.name || b?.identity?.canonicalName, 60).length - clean(a?.name || a?.identity?.canonicalName, 60).length;
  });

  for (const raw of sortedList) {
    const name = clean(raw?.name || raw?.identity?.canonicalName, 60);
    if (!name || looksLikeWorldOrTitleName(name)) continue;
    const exactKey = stableKey(name);
    let matchedKey = byName.has(exactKey) ? exactKey : null;
    if (!matchedKey) {
      for (const [k, existing] of byName.entries()) {
        if (isLikelySameCharacterName(existing.name, name, existing.aliases, raw?.aliases)) { matchedKey = k; break; }
      }
    }
    const rawImp = inferImportanceFromRole(raw?.identity?.storyRole, raw?.importance);
    if (!matchedKey) {
      byName.set(exactKey, {
        name,
        importance: rawImp,
        identity: { ...PROFILE_SCHEMA.identity, ...obj(raw.identity), canonicalName: name },
        core: { ...PROFILE_SCHEMA.core, ...obj(raw.core) },
        personality: { ...PROFILE_SCHEMA.personality, ...obj(raw.personality) },
        behavior: { ...PROFILE_SCHEMA.behavior, ...obj(raw.behavior) },
        history: { ...PROFILE_SCHEMA.history, ...obj(raw.history) },
        current: { ...PROFILE_SCHEMA.current, ...obj(raw.current) },
        evidence: Array.isArray(raw.evidence) ? [...raw.evidence] : [],
        inferences: arr(raw.inferences, 10),
        unknowns: arr(raw.unknowns, 10),
        conflicts: arr(raw.conflicts, 10),
        aliases: Array.isArray(raw.aliases) ? [...raw.aliases] : [],
        masterGoal: raw.masterGoal && typeof raw.masterGoal === 'object' ? { ...raw.masterGoal } : null,
        lockedStages: Array.isArray(raw.lockedStages) ? [...raw.lockedStages] : [],
        completeness: { ...PROFILE_SCHEMA.completeness, ...obj(raw.completeness) },
        sourceTag: raw.sourceTag || 'card',
      });
      continue;
    }
    const dst = byName.get(matchedKey);
    if ((IMPORTANCE_RANK[rawImp] || 0) > (IMPORTANCE_RANK[dst.importance] || 0)) dst.importance = rawImp;
    if (name.length > dst.name.length && isLikelySameCharacterName(dst.name, name, dst.aliases, raw?.aliases)) {
      dst.name = name;
      dst.identity.canonicalName = name;
    }
    if (raw.sourceTag === 'card') dst.sourceTag = 'card';
    dst.aliases = mergeUniqueArr(dst.aliases, raw.aliases, 8);
    if (raw.masterGoal && typeof raw.masterGoal === 'object') {
      const rMg = raw.masterGoal;
      if (!dst.masterGoal || !dst.masterGoal.summary) {
        dst.masterGoal = { ...rMg, targetRefs: mergeUniqueArr(dst.masterGoal?.targetRefs, rMg.targetRefs, 6) };
      } else {
        dst.masterGoal = {
          ...dst.masterGoal,
          targetRefs: mergeUniqueArr(dst.masterGoal.targetRefs, rMg.targetRefs, 6),
          category: dst.masterGoal.category || clean(rMg.category, 32),
        };
      }
    }
    if (Array.isArray(raw.lockedStages) && raw.lockedStages.length) {
      dst.lockedStages = mergeUniqueArr(dst.lockedStages, raw.lockedStages, 8);
    }
    for (const k of Object.keys(dst.core)) if (!dst.core[k] && raw.core?.[k]) dst.core[k] = clean(raw.core[k], 500);
    for (const k of Object.keys(dst.personality)) dst.personality[k] = mergeUniqueArr(dst.personality[k], raw.personality?.[k], 8);
    for (const k of Object.keys(dst.behavior)) {
      if (Array.isArray(dst.behavior[k])) dst.behavior[k] = mergeUniqueArr(dst.behavior[k], raw.behavior?.[k], 8);
      else if (!dst.behavior[k] && raw.behavior?.[k]) dst.behavior[k] = clean(raw.behavior[k], 500);
    }
    if (raw.history?.background && !dst.history.background.includes(raw.history.background)) {
      dst.history.background = [dst.history.background, clean(raw.history.background, 900)].filter(Boolean).join('\n').slice(0, 1800);
    }
    for (const k of ['formativeExperiences', 'importantEvents', 'secrets', 'unresolvedIssues']) {
      dst.history[k] = mergeUniqueArr(dst.history[k], raw.history?.[k], 8);
    }
    for (const k of ['scenario', 'currentSituation']) if (!dst.current[k] && raw.current?.[k]) dst.current[k] = clean(raw.current[k], 600);
    if (raw.current?.attire && clean(raw.current.attire, 160)) dst.current.attire = clean(raw.current.attire, 160);
    for (const k of ['goals', 'shortTermPlans', 'longTermPlans', 'relationships', 'resources', 'risks']) {
      dst.current[k] = mergeUniqueArr(dst.current[k], raw.current?.[k], 8);
    }
    dst.evidence = mergeUniqueArr(dst.evidence, raw.evidence, 24);
    dst.inferences = mergeUniqueArr(dst.inferences, raw.inferences, 12);
    dst.unknowns = mergeUniqueArr(dst.unknowns, raw.unknowns, 12);
    dst.conflicts = mergeUniqueArr(dst.conflicts, raw.conflicts, 12);
    const candRole = sanitizeStoryRole(raw.identity?.storyRole, '未明确');
    if (candRole !== '未明确' && (dst.identity.storyRole === '未明确' || NARRATOR_ROLE_RE.test(dst.identity.storyRole || ''))) {
      dst.identity.storyRole = candRole;
      dst.identity.roleReason = clean(raw.identity.roleReason, 280);
      dst.identity.classificationConfidence = Number(raw.identity.classificationConfidence) || 0;
    }
    dst.completeness.score = Math.max(Number(dst.completeness.score) || 0, Number(raw.completeness?.score) || 0);
  }
  return [...byName.values()];
}

function normalizeCharacterResult(ch, card, cardMode) {
  const storyRole = sanitizeStoryRole(ch.identity?.storyRole || '未明确', '未明确');
  const confidence = Math.max(0, Math.min(1, Number(ch.identity?.classificationConfidence) || 0));
  const tavernRole = cardMode === 'multi_character_world' || ch.sourceTag === 'worldbook'
    ? (ch.sourceTag === 'worldbook' ? 'worldbook_character' : 'extracted_from_world_card')
    : card.chatRole;

  const identity = {
    canonicalName: ch.name,
    tavernRole,
    storyRole,
    worldRole: clean(ch.identity?.worldRole || 'individual', 40) || 'individual',
    realityStatus: 'confirmed',
    isPlayer: false,
    isProtagonist: storyRole === '主角' && confidence >= 0.75,
    roleReason: clean(ch.identity?.roleReason || '', 280),
    confidence,
    candidates: arr(ch.identity?.roleCandidates, 6),
    needsHumanConfirmation: storyRole === '未明确' || confidence < 0.75 || ch.identity?.needsHumanConfirmation !== false,
    roleLabel: tavernRole === 'worldbook_character'
      ? '世界书人物'
      : tavernRole === 'extracted_from_world_card'
        ? '世界卡人物'
        : card.chatRole === 'active_chat_character' ? '当前聊天角色' : '群聊成员',
  };

  const aiParsed = {
    ...PROFILE_SCHEMA,
    identity,
    cardAssessment: { isCharacterCard: true, cardMode, cardType: cardMode === 'multi_character_world' ? '世界/群像卡提取人物' : '人物角色卡', reason: '' },
    core: { ...PROFILE_SCHEMA.core, ...obj(ch.core), attire: clean(ch.core?.attire || ch.attire || '', 160) },
    personality: { ...PROFILE_SCHEMA.personality, ...obj(ch.personality) },
    behavior: { ...PROFILE_SCHEMA.behavior, ...obj(ch.behavior) },
    history: { ...PROFILE_SCHEMA.history, ...obj(ch.history) },
    current: { ...PROFILE_SCHEMA.current, ...obj(ch.current), attire: clean(ch.current?.attire || '', 160) },
    evidence: Array.isArray(ch.evidence) ? ch.evidence.filter(x => x && typeof x === 'object').slice(0, 24) : [],
    inferences: arr(ch.inferences, 12),
    unknowns: arr(ch.unknowns, 12),
    conflicts: arr(ch.conflicts, 12),
    lockedStages: Array.isArray(ch.lockedStages) ? ch.lockedStages.slice(0, 8).map(x => typeof x === 'string' ? { condition: '条件未达成', note: clean(x, 120) } : { condition: clean(x?.condition || '条件未达成', 60), note: clean(x?.note || x?.trait || x?.goal || '', 120) }).filter(x => x.note) : [],
    completeness: { ...PROFILE_SCHEMA.completeness, ...obj(ch.completeness) },
  };

  // Code-level gate: quarantine future/conditional traits or unachieved stage goals out of active current.goals
  const STAGE_GATE_RE = /(好感度?|亲密度?|信任度?|征服度?|堕落度?|顺从度?|淫堕|调教度?|阶段\s*[2345二三四五]|LV\s*[2-9]|黑化后|沦陷后|完全征服|解锁条件|达到\s*\d+\s*(%|分|级)?\s*(后|时|才)|affection\s*>=?|conquest\s*>=?|trust\s*>=?)/i;
  if (Array.isArray(aiParsed.current?.goals)) {
    const activeGoals = [];
    for (const g of aiParsed.current.goals) {
      const gs = String(g || '').trim();
      if (!gs) continue;
      if (STAGE_GATE_RE.test(gs)) {
        aiParsed.lockedStages.push({ condition: '需达成好感/征服等条件', note: clean(gs, 120) });
      } else {
        activeGoals.push(gs);
      }
    }
    aiParsed.current.goals = activeGoals.slice(0, 5);
  }
  // Deduplicate lockedStages
  const seenStages = new Set();
  aiParsed.lockedStages = aiParsed.lockedStages.filter(st => {
    const k = `${st.condition}|${st.note}`;
    if (seenStages.has(k)) return false;
    seenStages.add(k);
    return true;
  }).slice(0, 8);

  const importance = inferImportanceFromRole(storyRole, ch.importance);
  const rawAliases = Array.isArray(ch.aliases) ? ch.aliases : (Array.isArray(ch.identity?.aliases) ? ch.identity.aliases : []);
  const aliases = [...new Set(rawAliases.map(a => clean(a, 40)).filter(a => a && a !== ch.name))].slice(0, 8);
  const rawMg = ch.masterGoal && typeof ch.masterGoal === 'object' ? ch.masterGoal : null;
  const fallbackGoal = clean(aiParsed.current?.goals?.[0] || '', 180);
  const masterGoal = normalizeMasterGoal(rawMg && rawMg.summary ? rawMg : (fallbackGoal ? { summary: fallbackGoal, status: 'active', progress: 0 } : {}));
  return { name: ch.name, importance, identity, aiParsed, aliases, masterGoal, sourceTag: ch.sourceTag || 'card' };
}

/**
 * Multi-character-aware card extraction.
 * Correctly distinguishes:
 *   - single_character card -> extracts 1 real person
 *   - multi_character_world card (e.g. "关于人人只想着修仙只有我在意CCB这件事") -> extracts ALL real people inside the card AND character-like embedded worldbook entries, NEVER registering the world/story title as an NPC!
 *   - non_character card -> skips registering as NPC
 */
async function parseSingleCard(card, chunkSize, maxTokens, includeWorldbookCharacters = true, { fastMode = false, cache = null, taskId = '', priority = 1, premiseContext = '' } = {}) {
  const packed = buildCardChunks(card, chunkSize);
  const keepTailText = (raw, maxChars = 760, headChars = 140) => {
    const t = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length <= maxChars) return t;
    const mk = '……（中段略）……';
    const tail = Math.max(80, maxChars - headChars - mk.length);
    return `${t.slice(0, headChars)}${mk}${t.slice(-tail)}`;
  };
  const recentVisible = chatMessages().filter(m => !m.hidden).slice(-4);
  const recentCtx = recentVisible.map((m, idx) => {
    const isLatestTwo = idx >= recentVisible.length - 2;
    if (!isLatestTwo) return formatSpeakerSafeMsg(m, 220);
    const sp = m.role === 'user' ? '玩家' : (m.name || '角色');
    return `${sp}: ${keepTailText(stripPromptNoise(String(m?.mes ?? m?.text ?? '')), 760, 140)}`;
  }).join('\n').slice(-2000);
  const stageAnchorBlock = recentCtx
    ? `【当前正文进度（用于判定角色目前处于哪个阶段，并优先提取当前最新穿着写入 current.attire，禁止脑补未发生剧情）】：\n${recentCtx}`
    : '【当前正文进度】：尚未开始正戏（默认按角色初始阶段提取，所有高好感/征服度/后续阶段设定必须放进 lockedStages！）';
  const isBroad = getSettings().api?.broadWorldbookScan === true;
  const wbCharEntries = includeWorldbookCharacters
    ? selectCharacterLoreEntries(card.worldbook?.entries || [], fastMode ? 8 : (isBroad ? 18 : 12), {
        broad: !fastMode && isBroad,
        contextText: recentCtx,
        maxTotalChars: fastMode ? 2400 : (isBroad ? 6200 : 4200),
      }).filter(e => {
        const sample = String(e.content || '').trim().slice(0, 80);
        if (!sample) return false;
        const cardHay = packed.chunks.map(ch => JSON.stringify(ch.items)).join(' ');
        return !cardHay.includes(sample);
      })
    : [];
  if (!packed.chunks.length && !wbCharEntries.length) throw Error('角色卡与世界书均为空，没有可解析内容');

  let cardMode = card.looksLikeWorldCard ? 'multi_character_world' : 'single_character';
  const rawCharacters = [];
  let assessment = { isCharacterCard: true, cardType: cardMode === 'multi_character_world' ? '世界/群像卡' : '人物角色卡', reason: '' };

  const trimCache = (c, maxLen = 60) => {
    if (!c || typeof c !== 'object') return;
    const keys = Object.keys(c);
    if (keys.length > maxLen) {
      for (const k of keys.slice(0, keys.length - maxLen)) delete c[k];
    }
  };
  const chunkOutputs = await runWithConcurrency(packed.chunks, 2, async (chunk) => {
    assertTaskNotAborted(taskId);
    const cacheKey = cache ? fnv1a(`${card.anchor}|${fastMode ? 'fast' : 'full'}|${premiseContext ? fnv1a(premiseContext) : ''}|${fnv1a(stageAnchorBlock)}|${JSON.stringify(chunk.items)}`) : '';
    if (cache && cacheKey && Array.isArray(cache[cacheKey]) && cache[cacheKey].length) {
      const hit = cache[cacheKey];
      delete cache[cacheKey];
      cache[cacheKey] = hit;
      return hit;
    }
    const sys = fastMode
      ? `你是严谨的 SillyTavern 极速人物建档专家（第 ${chunk.index}/${packed.totalChunks} 块）。请快速提取**真正具体的人物角色**（跳过作品名/世界观名/插件名/<user>；**严禁把角色卡本人、亲属或具名角色标为「叙述者/旁白」**；仅输出精简关键字段以节省 Token）。只输出单个合法 JSON 对象：{"cardAssessment":{"isCharacterCard":true,"cardMode":"single_character|multi_character_world","cardType":"","reason":""},"characters":[{"name":"真实姓名","importance":"core|supporting|minor","identity":{"storyRole":"未明确","classificationConfidence":0},"core":{"worldAttributes":"","oneLine":"","occupation":""},"personality":{"surfaceTraits":[]},"current":{"goals":[]},"completeness":{"score":0}}]}`
      : `你是严谨的 SillyTavern 角色卡与群像人物提取专家。阅读本分块原文（第 ${chunk.index}/${packed.totalChunks} 块），提取**真正具体的人物角色**。
铁律：
1. 绝对不要把作品名、世界观名、记忆插件名（例如「柏宝书」「白白书」「ST-BaiBai-Book」）、或 <user> / {{user}} 占位符当成人物姓名！（但记忆插件条目**里面的前情剧情内容**可以正常参考，用来了解过去和现在发生了什么以及各真实人物的经历与状态。）
2. **务必提取全部具名人物（包括主要人物、次要配角、师长、同门、反派、以及有具体姓名与特征的边缘/龙套人物）**，不要只挑 1~2 个主角！为每人标注 importance（"core"核心 / "supporting"常驻配角 / "minor"边缘人物）。多于 1 人时将 cardMode 设为 "multi_character_world"。
3. 如果是纯规则/系统指令且完全没有任何人物，将 cardAssessment.isCharacterCard 设为 false，characters 为 []。
4. 严格区分四层身份：酒馆身份、故事身份（主角/亲属/师长/配角/反派/路人/未明确）、世界身份、真实性。**严禁把角色卡本人、亲属或正文中的具名角色标为「叙述者/旁白」**（单卡模式下酒馆回复常带全知旁白，角色身份必须以角色卡和世界书设定为准！）；玩家角色不要登记为 NPC。
5. 只提取有原文依据的内容，未知留空或写进 unknowns，禁止编造；矛盾写进 conflicts。
6. 【终态锁定、意图放行（v4.0）】：高门槛的**最终结果态**（如“已彻底黑化沦陷”“已结成道侣”“已晋升元婴”“已公开彻底决裂”）仍统一放进 lockedStages（{"condition":"触发条件","note":"简短概括"}）；但指向该目标的**初始欲望、动念、试探、筹备与前序行动**必须保留在主档案与 current.goals 中，避免角色丢失行动动机！
只输出单个合法 JSON 对象：
{"cardAssessment":{"isCharacterCard":true,"cardMode":"single_character|multi_character_world","cardType":"","reason":""},${premiseContext ? '' : '"worldPremise":{"genreTone":[],"coreConflictOrTheme":"","worldRules":[],"factionsOrPowerMap":[]},'}"characters":[{"name":"真实人物姓名","aliases":[],"masterGoal":{"summary":"贯穿全篇的长期核心目标","targetRefs":["目标关联角色名或势力"],"category":""},"identity":{"canonicalName":"","storyRole":"未明确","worldRole":"individual","roleReason":"","classificationConfidence":0,"needsHumanConfirmation":true},"core":{"worldAttributes":"世界观决定属性(如境界/灵能/阶位/特殊体质)","oneLine":"","occupation":"","origin":"","age":"","gender":"","appearance":"","attire":"设定常服穿搭(未知留空)"},"personality":{"surfaceTraits":[],"deepTraits":[],"values":[],"desires":[],"fears":[],"flaws":[],"contradictions":[]},"behavior":{"dailyHabits":[],"likes":[],"dislikes":[],"skills":[],"speechStyle":""},"history":{"background":"","formativeExperiences":[],"secrets":[]},"current":{"attire":"当前正文即时穿着(正文有明确描写必填,无描写留空)","goals":[],"relationships":[]},"evidence":[{"field":"","quote":""}],"unknowns":[],"conflicts":[],"lockedStages":[{"condition":"","note":""}],"completeness":{"score":0}}]}。
每数组最多 4 项，evidence 最多 3 条（quote 不超过 40 字）。`;

    const userMsg = `卡片标题：${packed.cardName}（注意：标题可能是世界/作品名，不一定是人名！）\n嵌入世界书名：${packed.worldbookName || '无'}（共 ${packed.worldbookEntryCount} 条）\n分块 ${chunk.index}/${packed.totalChunks}\n原文：\n${JSON.stringify(chunk.items)}`;

    const parseItems = async (items, label, depth = 0) => {
      assertTaskNotAborted(taskId);
      const premiseLine = premiseContext ? `【已识别世界主轴】${premiseContext}\n` : '';
      const localMsg = `${premiseLine}${stageAnchorBlock}\n\n卡片标题：${packed.cardName}（注意：标题可能是世界/作品名，不一定是人名！）\n嵌入世界书名：${packed.worldbookName || '无'}（共 ${packed.worldbookEntryCount} 条）\n分块 ${label}\n原文：\n${JSON.stringify(items)}`;
      try {
        return [await callModel('profile-extract', [
          { role: 'system', content: sys },
          { role: 'user', content: localMsg },
        ], {
          maxTokens: Math.max(256, Number(maxTokens) || 4000),
          temperature: 0.1,
          target: `${card.name}#${label}`,
          taskId,
          priority,
          truncationRetry: false,
        })];
      } catch (firstErr) {
        if (firstErr?.code === 'ABORTED' || isTaskAborted(taskId)) throw firstErr;
        const isLen = firstErr?.code === 'TRUNCATED' || /finish_reason=length|截断|max_tokens/i.test(String(firstErr?.message || ''));
        const compactSys = `提取文本中出现的真实具名人物（严禁把标题/世界观/模拟器名当人名！字段从简，每数组最多 3 项，禁止输出冗长引文）。只输出 JSON：{"cardAssessment":{"isCharacterCard":true,"cardMode":"multi_character_world","reason":""},"characters":[{"name":"","importance":"core|supporting|minor","identity":{"storyRole":"未明确","classificationConfidence":0},"core":{"worldAttributes":"","oneLine":"","occupation":""},"personality":{"surfaceTraits":[],"deepTraits":[]},"history":{"background":""},"current":{"goals":[]},"completeness":{"score":0}}]}`;
        try {
          assertTaskNotAborted(taskId);
          return [await callModel('profile-compact', [
            { role: 'system', content: compactSys },
            { role: 'user', content: localMsg },
          ], {
            maxTokens: Math.max(256, Number(maxTokens) || 4000),
            temperature: 0.1,
            target: `${card.name}#${label}-compact`,
            taskId,
            priority,
            truncationRetry: false,
          })];
        } catch (secondErr) {
          if (secondErr?.code === 'ABORTED' || isTaskAborted(taskId)) throw secondErr;
          const _itemText = (it) => (typeof it === 'string' ? it : String(it?.content ?? it?.text ?? ''));
          const canSplit = depth < 2 && (items.length > 1 || (items.length === 1 && _itemText(items[0]).length > 1800));
          const isLen2 = isLen || secondErr?.code === 'TRUNCATED' || /finish_reason=length|截断|max_tokens/i.test(String(secondErr?.message || ''));
          if (isLen2 && canSplit) {
            let left, right;
            if (items.length > 1) {
              const mid = Math.ceil(items.length / 2);
              left = items.slice(0, mid);
              right = items.slice(mid);
            } else {
              const raw = items[0];
              const txt = _itemText(raw);
              const mid = Math.ceil(txt.length / 2);
              if (typeof raw === 'string') {
                left = [txt.slice(0, mid)];
                right = [txt.slice(mid)];
              } else if (raw && typeof raw === 'object' && 'content' in raw) {
                left = [{ ...raw, content: txt.slice(0, mid) }];
                right = [{ ...raw, content: txt.slice(mid) }];
              } else {
                left = [{ ...raw, text: txt.slice(0, mid) }];
                right = [{ ...raw, text: txt.slice(mid) }];
              }
            }
            assertTaskNotAborted(taskId);
            const r1 = await parseItems(left, `${label}a`, depth + 1);
            assertTaskNotAborted(taskId);
            const r2 = await parseItems(right, `${label}b`, depth + 1);
            return [...r1, ...r2];
          }
          throw Error(`第 ${label} 块解析失败：${clean(firstErr.message, 120)}；精简重试失败：${clean(secondErr.message, 120)}`);
        }
      }
    };

    let chunkResults = [];
    try {
      chunkResults = await parseItems(chunk.items, `${chunk.index}/${packed.totalChunks}`);
    } catch (chunkErr) {
      return { __chunkErr: chunkErr };
    }
    if (cache && cacheKey && chunkResults.length) {
      delete cache[cacheKey];
      cache[cacheKey] = chunkResults;
      trimCache(cache, 60);
    }
    return chunkResults;
  }, { taskId });

  const chunkErrors = [];
  let extractedWorldPremise = null;
  for (const chunkResults of chunkOutputs) {
    if (!chunkResults) continue;
    if (chunkResults.__chunkErr) {
      chunkErrors.push(chunkResults.__chunkErr);
      continue;
    }
    if (!Array.isArray(chunkResults)) continue;
    for (const res of chunkResults) {
      if (!res || typeof res !== 'object') continue;
      if (res.cardAssessment?.cardMode === 'multi_character_world') cardMode = 'multi_character_world';
      if (res.cardAssessment?.reason) assessment.reason = clean(res.cardAssessment.reason, 400);
      if (res.cardAssessment?.cardType) assessment.cardType = clean(res.cardAssessment.cardType, 60);
      if (res.worldPremise && typeof res.worldPremise === 'object') {
        const wpCand = normalizeWorldPremise(res.worldPremise);
        if (wpCand.coreConflictOrTheme || wpCand.genreTone.length || wpCand.worldRules.length || wpCand.factionsOrPowerMap.length) {
          if (!extractedWorldPremise) {
            extractedWorldPremise = wpCand;
          } else {
            const pickConflict = (a, b) => (!a ? b : (!b ? a : (b.length > a.length && a.length < 24 ? b : a)));
            extractedWorldPremise = normalizeWorldPremise({
              genreTone: mergeUniqueArr(extractedWorldPremise.genreTone, wpCand.genreTone, 6),
              coreConflictOrTheme: pickConflict(extractedWorldPremise.coreConflictOrTheme, wpCand.coreConflictOrTheme),
              worldRules: mergeUniqueArr(extractedWorldPremise.worldRules, wpCand.worldRules, 6),
              factionsOrPowerMap: mergeUniqueArr(extractedWorldPremise.factionsOrPowerMap, wpCand.factionsOrPowerMap, 8),
            });
          }
        }
      }

      // Support both new `characters[]` format and legacy single-object fallback
      if (Array.isArray(res.characters) && res.characters.length) {
        for (const ch of res.characters) {
          if (ch && typeof ch === 'object') rawCharacters.push({ ...ch, sourceTag: 'card' });
        }
      } else if (res.identity?.canonicalName || res.core?.oneLine) {
        const fallbackName = clean(res.identity?.canonicalName, 60) || (!looksLikeWorldOrTitleName(card.name) ? card.name : '');
        if (fallbackName) rawCharacters.push({ ...res, name: fallbackName, sourceTag: 'card' });
      }
      if (res.cardAssessment?.isCharacterCard === false && !rawCharacters.length) {
        assessment.isCharacterCard = false;
      }
    }
  }
  if (chunkErrors.length) {
    if (rawCharacters.length > 0) {
      const summary = chunkErrors.map(e => clean(e?.message || String(e), 90)).filter(Boolean).slice(0, 2).join('；');
      assessment.reason = [assessment.reason, `部分分块跳过（${chunkErrors.length}块）：${summary}`].filter(Boolean).join('；');
    } else {
      throw chunkErrors[0];
    }
  }

  // Dedicated second track: extract real NPCs from embedded character-like worldbook entries (batched to stay compact)
  if (wbCharEntries.length) {
    const batchSize = 6;
    for (let i = 0; i < wbCharEntries.length; i += batchSize) {
      const batch = wbCharEntries.slice(i, i + batchSize).map(e => ({
        title: e.name,
        keys: e.keys,
        content: String(e.content || '').slice(0, 1000),
      }));
      try {
        const wbSys = `你从嵌入世界书的词条中**完整提取所有真实具名 NPC 人物（核心、次要配角、长老、弟子、反派、有名字的边缘角色全部列出，不要只挑主角！）**。跳过纯地点、功法、境界、规则、物品。若词条只写角色简称（如名），优先输出完整姓名避免重复建档。【终态锁定、意图放行（v4.0）】：仅高门槛的**最终结果态**放进 lockedStages；指向该目标的**初始欲望、动念、筹备与前序行动**保留在主档案与 current.goals/masterGoal 中！每人标注 importance(core|supporting|minor)。输出 JSON：{"characters":[{"name":"真实人名","aliases":[],"masterGoal":{"summary":"贯穿全篇的长期核心目标","targetRefs":["目标关联角色名或势力"],"category":""},"identity":{"storyRole":"配角|反派|路人|未明确","roleReason":"","classificationConfidence":0},"core":{"oneLine":"","occupation":"","origin":"","age":"","gender":""},"personality":{"surfaceTraits":[],"deepTraits":[],"values":[],"flaws":[]},"behavior":{"speechStyle":"","likes":[],"dislikes":[]},"history":{"background":"","secrets":[]},"current":{"goals":[],"relationships":[]},"lockedStages":[{"condition":"","note":""}],"completeness":{"score":0}}]}`;
        assertTaskNotAborted(taskId);
        const wbRes = await callModel('profile-worldbook', [
          { role: 'system', content: wbSys },
          { role: 'user', content: `${stageAnchorBlock}\n\n世界书名称：${packed.worldbookName || packed.cardName}\n候选词条：\n${JSON.stringify(batch)}` },
        ], { maxTokens: Math.min(3800, Math.max(256, Number(maxTokens) || 3800)), temperature: 0.1, target: `${card.name}#wb-${Math.floor(i / batchSize) + 1}`, taskId, priority });
        if (Array.isArray(wbRes.characters) && wbRes.characters.length) {
          cardMode = 'multi_character_world';
          for (const ch of wbRes.characters) {
            if (ch && typeof ch === 'object') rawCharacters.push({ ...ch, sourceTag: 'worldbook' });
          }
        }
      } catch (e) {
        if (e?.code === 'ABORTED' || isTaskAborted(taskId)) throw e;
        console.warn('[ORIGIN] worldbook character extraction skipped batch', e);
      }
    }
  }

  const mergedChars = mergeCharacterEntries(rawCharacters);
  if (!mergedChars.length) {
    if (!assessment.isCharacterCard) return { isCharacter: false, cardMode, assessment, characters: [], card };
    throw Error(`未从「${card.name}」中提取到真实具名人物（已拦截将世界/作品标题误当成人物）。可检查卡片是否含有人物姓名，或开启「包含世界书人物词条」。`);
  }

  return {
    isCharacter: true,
    cardMode,
    worldPremise: extractedWorldPremise,
    assessment: { ...assessment, isCharacterCard: true },
    characters: mergedChars.map(ch => normalizeCharacterResult(ch, card, cardMode)),
    chunkCount: packed.totalChunks,
    worldbookScanned: wbCharEntries.length,
    card,
  };
}

function mergeExistingAiParsed(prev, next, { fastMode = false } = {}) {
  const p = prev && typeof prev === 'object' ? prev : {};
  const n = next && typeof next === 'object' ? next : {};
  const pickStr = (a, b) => {
    const sa = String(a || '').trim();
    const sb = String(b || '').trim();
    if (fastMode) return sa || sb;
    return sb || sa;
  };
  const pickArr = (a, b, cap = 12) => {
    const aa = Array.isArray(a) ? a.filter(Boolean) : [];
    const bb = Array.isArray(b) ? b.filter(Boolean) : [];
    if (fastMode && aa.length) return aa;
    if (!bb.length) return aa;
    return mergeUniqueArr(aa, bb, cap);
  };
  return {
    ...p,
    ...n,
    core: {
      ...(p.core || {}),
      ...(n.core || {}),
      worldAttributes: pickStr(p.core?.worldAttributes, n.core?.worldAttributes),
      oneLine: pickStr(p.core?.oneLine, n.core?.oneLine),
      occupation: pickStr(p.core?.occupation, n.core?.occupation),
      origin: pickStr(p.core?.origin, n.core?.origin),
      age: pickStr(p.core?.age, n.core?.age),
      gender: pickStr(p.core?.gender, n.core?.gender),
      appearance: pickStr(p.core?.appearance, n.core?.appearance),
      attire: pickStr(p.core?.attire, n.core?.attire),
    },
    personality: {
      ...(p.personality || {}),
      ...(n.personality || {}),
      surfaceTraits: pickArr(p.personality?.surfaceTraits, n.personality?.surfaceTraits, 8),
      deepTraits: pickArr(p.personality?.deepTraits, n.personality?.deepTraits, 8),
      values: pickArr(p.personality?.values, n.personality?.values, 6),
      desires: pickArr(p.personality?.desires, n.personality?.desires, 6),
      fears: pickArr(p.personality?.fears, n.personality?.fears, 6),
      flaws: pickArr(p.personality?.flaws, n.personality?.flaws, 6),
      contradictions: pickArr(Array.isArray(p.personality?.contradictions) ? p.personality.contradictions : (p.personality?.contradictions ? [p.personality.contradictions] : []), Array.isArray(n.personality?.contradictions) ? n.personality.contradictions : (n.personality?.contradictions ? [n.personality.contradictions] : []), 6),
    },
    behavior: {
      ...(p.behavior || {}),
      ...(n.behavior || {}),
      dailyHabits: pickArr(p.behavior?.dailyHabits, n.behavior?.dailyHabits, 6),
      likes: pickArr(p.behavior?.likes, n.behavior?.likes, 6),
      dislikes: pickArr(p.behavior?.dislikes, n.behavior?.dislikes, 6),
      skills: pickArr(p.behavior?.skills, n.behavior?.skills, 6),
      speechStyle: pickStr(p.behavior?.speechStyle, n.behavior?.speechStyle),
    },
    history: {
      ...(p.history || {}),
      ...(n.history || {}),
      background: pickStr(p.history?.background, n.history?.background),
      formativeExperiences: pickArr(p.history?.formativeExperiences, n.history?.formativeExperiences, 6),
      secrets: pickArr(p.history?.secrets, n.history?.secrets, 6),
    },
    current: {
      ...(p.current || {}),
      ...(n.current || {}),
      attire: clean(n.current?.attire || '', 160) || clean(p.current?.attire || '', 160),
      goals: pickArr(p.current?.goals, n.current?.goals, 6),
      relationships: pickArr(p.current?.relationships, n.current?.relationships, 8),
    },
    evidence: pickArr(p.evidence, n.evidence, 6),
    unknowns: pickArr(p.unknowns, n.unknowns, 8),
    conflicts: pickArr(p.conflicts, n.conflicts, 8),
    lockedStages: pickArr(p.lockedStages, n.lockedStages, 8),
    completeness: {
      score: Math.max(Number(p.completeness?.score) || 0, Number(n.completeness?.score) || 0),
    },
  };
}

export async function scanWorld({ onlyFailed = false, allowTombstoned = false, fastMode = false, taskId = '', priority = 1 } = {}) {
  const wfTaskId = taskId || createTaskId('profile-scan');
  beginTask(wfTaskId, { scope: 'main', kind: 'profile-scan', priority });
  try {
  const w = getWorld();
  const scope = scanCharacters();
  const cards = scope.cards;
  if (!cards.length) throw Error('当前聊天没有可扫描的人物角色卡');

  const run = createWorkflowRun(w, onlyFailed ? '重试失败人物' : '人物与群像解析', onlyFailed ? 'retry-failed' : 'manual');
  const settings = getSettings();
  const chunkSize = Math.max(4000, Number(settings.api?.chunkSize) || 10000);
  const maxTokens = Number(settings.api?.maxTokens) || 5000;
  const includeWb = settings.api?.includeWorldbookCharacters !== false;

  try {
    // 1. Deterministic roster reconciliation + auto-clean any old entity mistakenly named after a world/book title!
    const cleanStats = await runNode(run, 'roster-reconcile', '名单校准与标题杂项清理', async () => {
      const { definiteRemove, pendingReview } = classifyEntities(w, scope);
      const titleJunk = w.entities.filter(e =>
        e.kind === 'character'
        && e.source?.type !== 'manual'
        && looksLikeWorldOrTitleName(e.name)
      );
      const toRemoveMap = new Map();
      for (const x of definiteRemove) toRemoveMap.set(x.entity.id, x.entity);
      for (const x of titleJunk) toRemoveMap.set(x.id, x);

      w.pendingCleanup = pendingReview
        .filter(item => !toRemoveMap.has(item.entity.id))
        .map(item => ({
          id: item.entity.id,
          name: item.entity.name,
          reason: item.reason,
          sourceType: item.entity.source?.type || 'unknown',
        }));

      let removed = 0;
      const toRemove = [...toRemoveMap.values()];
      if (toRemove.length) {
        snapshot(w, `人物名单与标题杂项清理前：${scope.label}`);
        removed = archiveAndRemoveByIds(w, toRemove, 'world-title-or-stale-roster', { recordTombstone: false });
      }
      removed += deduplicateEntities(w);
      return { removed, pending: w.pendingCleanup.length, __summary: `清理旧/标题杂项 ${removed} 条，待确认 ${w.pendingCleanup.length} 条` };
    }, `范围：${scope.label}（${cards.length} 张卡）`);

    let targetCards = cards;
    if (onlyFailed && Array.isArray(w.meta?.lastScanReport?.failed) && w.meta.lastScanReport.failed.length) {
      const failAnchors = new Set(w.meta.lastScanReport.failed.map(x => x.anchor).filter(Boolean));
      const failNames = new Set(w.meta.lastScanReport.failed.map(x => stableKey(x.name)));
      const subset = cards.filter(c => (c.anchor && failAnchors.has(c.anchor)) || failNames.has(stableKey(c.name)));
      if (subset.length) targetCards = subset;
    }

    if (!allowTombstoned) {
      targetCards = targetCards.filter(c => !isTombstoned(w, { anchor: c.anchor, name: c.name, scopeKey: scope.scopeKey }));
    } else {
      for (const c of targetCards) clearTombstoneForAnchor(w, c.anchor, c.name);
    }

    const extractedBatches = [];
    const failed = [];
    const ignored = [];
    let totalExtractedChars = 0;

    await runNode(run, 'ai-parse', '智能识别单卡/世界群像卡并提取真实人物', async () => {
      let premiseChecked = false;
      for (const card of targetCards) {
        try {
          assertTaskNotAborted(wfTaskId);
          // B3 fix: run once per scan and let ensureWorldPremise's 6 guardrails handle upgrade/cache/stale/cooldown
          if (!premiseChecked && !w.meta?.worldPremise?.userLocked) {
            premiseChecked = true;
            try {
              await ensureWorldPremise(w, {
                chatKey: w.meta?.chatId || 'default',
                card,
                mode: fastMode ? 'scan-fast' : 'auto',
                taskId: wfTaskId,
                priority,
              });
            } catch { /* non-blocking premise fallback */ }
          }
        const premiseContext = formatPremiseContextLine(w.meta?.worldPremise);
        const out = await parseSingleCard(card, chunkSize, maxTokens, includeWb, { fastMode, cache: w.extractionCache, taskId: wfTaskId, priority, premiseContext });
          if (!out.isCharacter) {
            ignored.push({ name: card.name, anchor: card.anchor, sourceIndex: card.sourceIndex, reason: out.assessment.reason || '纯规则/非人物资料', cardType: out.assessment.cardType });
          } else {
            extractedBatches.push(out);
            totalExtractedChars += out.characters.length;
          }
        } catch (e) {
          if (e?.code === 'ABORTED' || isTaskAborted(wfTaskId)) throw e;
          failed.push({ name: card.name, anchor: card.anchor, sourceIndex: card.sourceIndex, error: clean(e?.message || e, 500) });
          recordRejectedDraft(w, { task: 'profile-parse', target: card.name, reason: e?.message || String(e), rawOutput: e?.rawOutput || '' });
        }
      }
      return {
        batches: extractedBatches.length,
        characters: totalExtractedChars,
        ignored: ignored.length,
        failed: failed.length,
        __summary: `提取到真实人物 ${totalExtractedChars} 名，非人物 ${ignored.length}，失败 ${failed.length}`,
      };
    }, `目标 ${targetCards.length} 张卡（世界书人物词条：${includeWb ? '开启' : '关闭'}）`);

    // Track 3: Discover named NPCs introduced directly in recent chat messages
    const includeChat = settings.api?.includeChatCharacters !== false;
    if (includeChat && !onlyFailed) {
      const recentChat = chatMessages().filter(m => !m.hidden).slice(fastMode ? -4 : -10);
      if (recentChat.length >= 2) {
        const chatText = recentChat.map(m => formatSpeakerSafeMsg(m, fastMode ? 420 : 650)).join('\n');
        const knownNames = new Set(extractedBatches.flatMap(b => b.characters.map(x => stableKey(x.name))));
        const playerKey = stableKey(scope.playerName);
        await runNode(run, 'chat-npcs', '聊天正文新出现 NPC 扫描', async () => {
          try {
            const cSys = `从以下对话正文中找出**新出现的真实具名 NPC 人物**（跳过玩家「${scope.playerName}」，跳过已在名单中的人物，跳过纯地点/功法/称号，严禁把[正文回复]本身当成“叙述者”角色）。只输出 JSON：{"characters":[{"name":"","importance":"supporting|minor","identity":{"storyRole":"配角|路人|未明确"},"core":{"oneLine":"","occupation":""},"personality":{"surfaceTraits":[]},"evidence":[{"field":"chat","quote":""}]}]}`;
            assertTaskNotAborted(wfTaskId);
            const cRes = await callModel('profile-chat-npcs', [
              { role: 'system', content: cSys },
              { role: 'user', content: `已有角色：${[...knownNames].join('、') || '无'}\n对话片段：\n${chatText.slice(0, 6000)}` },
            ], { maxTokens: Math.min(2600, Math.max(256, maxTokens)), temperature: 0.1, target: 'chat-npcs', taskId: wfTaskId, priority });
            const extras = (Array.isArray(cRes.characters) ? cRes.characters : [])
              .filter(ch => ch && ch.name && !looksLikeWorldOrTitleName(ch.name) && stableKey(ch.name) !== playerKey && !knownNames.has(stableKey(ch.name)) && ![...knownNames].some(kn => isLikelySameCharacterName(kn, ch.name)))
              .map(ch => normalizeCharacterResult({ ...ch, sourceTag: 'chat' }, scope.cards[0], 'multi_character_world'));
            if (extras.length) {
              extractedBatches.push({ card: scope.cards[0], cardMode: 'multi_character_world', characters: extras });
              totalExtractedChars += extras.length;
            }
            return { found: extras.length, __summary: `聊天中新增发现 ${extras.length} 名 NPC` };
          } catch (e) {
            if (e?.code === 'ABORTED' || isTaskAborted(wfTaskId)) throw e;
            return { found: 0, __summary: `跳过：${clean(e.message, 80)}` };
          }
        }, `扫描最近 ${recentChat.length} 条对话`);
      }
    }

    assertTaskNotAborted(wfTaskId);
    w.meta ||= {};
    w.meta.player = { name: scope.playerName, isSeparateFromCharacters: true, updatedAt: now() };
    w.meta.activeScope = { key: scope.scopeKey, type: scope.scope, label: scope.label, rosterComplete: scope.rosterComplete, missingRefs: scope.missingRefs || [], updatedAt: now() };

    const worldCardBatch = extractedBatches.find(b => b.cardMode === 'multi_character_world');
    if (worldCardBatch) {
      w.meta.activeWorldCard = {
        title: worldCardBatch.card.name,
        worldbookName: worldCardBatch.card.worldbook?.name || '',
        extractedCount: worldCardBatch.characters.length,
        worldbookScanned: worldCardBatch.worldbookScanned || 0,
        updatedAt: now(),
      };
    } else if (scope.cards.length === 1 && scope.cards[0].looksLikeWorldCard) {
      w.meta.activeWorldCard = {
        title: scope.cards[0].name,
        worldbookName: scope.cards[0].worldbook?.name || '',
        extractedCount: totalExtractedChars,
        updatedAt: now(),
      };
    } else {
      w.meta.activeWorldCard = null;
    }

    if (w.extractionCache && typeof w.extractionCache === 'object') {
      const cKeys = Object.keys(w.extractionCache);
      if (cKeys.length > 60) {
        for (const k of cKeys.slice(0, cKeys.length - 60)) delete w.extractionCache[k];
      }
    }

    if (!totalExtractedChars && failed.length > 0) {
      w.meta.lastScanReport = {
        scope: scope.label,
        total: cards.length,
        parsed: 0,
        failed,
        ignored,
        removed: cleanStats.removed,
        partial: true,
        at: now(),
      };
      audit(w, 'profile-parse-failed', `「${scope.label}」解析失败 ${failed.length}/${targetCards.length}`);
      finishWorkflowRun(run, 'failed', `解析失败 ${failed.length}`);
      await saveWorld();
      throw Error(`人物解析失败：${failed[0]?.name}：${failed[0]?.error}`);
    }

    let added = 0;
    let updated = 0;
    assertTaskNotAborted(wfTaskId);
    await runNode(run, 'commit', '事务提交与手动锁保护', async () => withWorldCommitLock(async () => {
      assertTaskNotAborted(wfTaskId);
      snapshot(w, `人物档案更新前：${scope.label}`);
      for (const batch of extractedBatches) {
        const c = batch.card;
        if (batch.worldPremise && !w.meta?.worldPremise?.userLocked) {
          w.meta ||= {};
          const prevWp = normalizeWorldPremise(w.meta.worldPremise);
          // Self-audit fix: preserve all v4.3.x autonomous recognition metadata (primaryGenre, subGenres, excludedGenres,
          // recommendedPacing, confidence, evidence, detectedBy, sourceHash, protagonistDynamic) when merging chunk prose
          w.meta.worldPremise = normalizeWorldPremise({
            ...prevWp,
            genreTone: prevWp.genreTone?.length ? prevWp.genreTone : (batch.worldPremise.genreTone || []),
            coreConflictOrTheme: prevWp.coreConflictOrTheme || batch.worldPremise.coreConflictOrTheme || '',
            worldRules: prevWp.worldRules?.length ? prevWp.worldRules : (batch.worldPremise.worldRules || []),
            factionsOrPowerMap: prevWp.factionsOrPowerMap?.length ? prevWp.factionsOrPowerMap : (batch.worldPremise.factionsOrPowerMap || []),
            detectedBy: prevWp.detectedBy || 'profile',
            userLocked: false,
            updatedAt: now(),
          });
        }
        for (const ch of batch.characters) {
          const charAnchor = `${c.anchor}::npc:${stableKey(ch.name)}`;
          let e = w.entities.find(x => x.source?.anchor === charAnchor)
            || w.entities.find(x => x.source?.parentAnchor === c.anchor && stableKey(x.name) === stableKey(ch.name))
            || w.entities.find(x => x.source?.type !== 'manual' && x.kind === 'character' && stableKey(x.name) === stableKey(ch.name))
            || w.entities.find(x => x.source?.type !== 'manual' && x.kind === 'character' && isLikelySameCharacterName(x.name, ch.name, x.aliases, ch.aliases));

          const profilePayload = {
            aiParsed: ch.aiParsed,
            parsedAt: now(),
            parserModel: settings.api?.model || 'unknown',
            parseVersion: 'profile-v6-multichar',
            sourceCardName: c.name,
            sourceWorldbookName: c.worldbook?.name || '',
            extractOrigin: ch.sourceTag,
          };

          const sourceType = ch.sourceTag === 'worldbook'
            ? 'worldbook'
            : batch.cardMode === 'multi_character_world' ? 'world-card-npc' : 'character-card';

          if (!e) {
            w.entities.push({
              id: uid('char'),
              name: ch.name,
              kind: 'character',
              importance: ch.importance || 'supporting',
              isCore: ch.importance === 'core',
              aliases: Array.isArray(ch.aliases) ? ch.aliases : [],
              masterGoal: normalizeMasterGoal(ch.masterGoal || {}),
              stagnantTicks: 0,
              prepStreak: 0,
              approachStreak: 0,
              resolveStreak: 0,
              consecutiveWaitTicks: 0,
              sameReasonWaitTicks: 0,
              waitingTicks: 0,
              lastWaitReason: '',
              lastStepKind: 'prep',
              bypassCooldownUntilTick: 0,
              status: 'active',
              profile: profilePayload,
              state: {
                goal: ch.aiParsed.current?.goals?.[0] || '',
                publicGoal: ch.aiParsed.current?.goals?.[0] || '',
                privateGoal: '',
                doing: '日常事务',
                mood: '平静',
                location: '未知',
                attire: clean(ch.aiParsed.core?.attire || ch.aiParsed.current?.attire || '', 160),
                nextStep: '',
                resources: [],
                lastMentionFloor: 0,
              },
              knowledge: [],
              relationships: [],
              commitments: [],
              plans: [],
              timeline: [],
              secrets: ch.aiParsed.history?.secrets || [],
              manualLocks: {},
              source: {
                type: sourceType,
                managedBy: 'origin-card-sync',
                anchor: charAnchor,
                parentAnchor: c.anchor,
                index: c.sourceIndex,
                scopeKey: scope.scopeKey,
                chatScope: scope.scope,
                chatRole: ch.identity.tavernRole,
                chatLabel: c.name,
              },
              identity: ch.identity,
              provenance: { created: sourceType, updated: now(), cardScannedAt: now() },
            });
            added += 1;
          } else {
            if (!isFieldLocked(e, 'name') && (ch.name.length >= String(e.name || '').length || !isLikelySameCharacterName(e.name, ch.name, e.aliases, ch.aliases))) e.name = ch.name;
            if (!isFieldLocked(e, 'isCore')) {
              const curRank = IMPORTANCE_RANK[e.importance] || 0;
              const nextRank = IMPORTANCE_RANK[ch.importance] || 0;
              if (!e.importance || nextRank > curRank) e.importance = ch.importance;
              if (ch.importance === 'core' && !e.isCore) e.isCore = true;
            }
            const prevProfile = e.profile || {};
            const prevIsFull = prevProfile.parseMode === 'full' || ((prevProfile.aiParsed?.personality?.deepTraits?.length || 0) > 0 || Boolean(prevProfile.aiParsed?.history?.background));
            e.profile = {
              ...prevProfile,
              ...profilePayload,
              parseMode: (fastMode && prevIsFull) ? 'full' : (fastMode ? 'fast' : 'full'),
              aiParsed: mergeExistingAiParsed(prevProfile.aiParsed, ch.aiParsed, { fastMode: fastMode || prevIsFull }),
            };
            e.source = {
              ...e.source,
              type: sourceType,
              managedBy: 'origin-card-sync',
              anchor: charAnchor,
              parentAnchor: c.anchor,
              index: c.sourceIndex,
              scopeKey: scope.scopeKey,
              chatScope: scope.scope,
              chatRole: ch.identity.tavernRole,
              chatLabel: c.name,
            };
            e.identity = {
              ...ch.identity,
              ...(isFieldLocked(e, 'identity.storyRole')
                ? { storyRole: e.identity.storyRole, isProtagonist: e.identity.storyRole === '主角', needsHumanConfirmation: false }
                : ((ch.identity?.storyRole === '未明确' && e.identity?.storyRole && e.identity.storyRole !== '未明确' && !NARRATOR_ROLE_RE.test(e.identity.storyRole))
                    ? { storyRole: e.identity.storyRole }
                    : {})),
              ...(isFieldLocked(e, 'identity.worldRole') ? { worldRole: e.identity.worldRole } : {}),
            };
            // Prefer live current.attire from latest chat to update state.attire when unlocked;
            // fall back to core.attire only when current.attire is empty and state.attire is currently empty.
            const liveAttire = clean(ch.aiParsed.current?.attire || '', 160);
            const coreAttire = clean(ch.aiParsed.core?.attire || '', 160);
            if (!isFieldLocked(e, 'state.attire')) {
              if (liveAttire) {
                e.state ||= {};
                e.state.attire = liveAttire;
              } else if (coreAttire && !String(e.state?.attire || '').trim()) {
                e.state ||= {};
                e.state.attire = coreAttire;
              }
            }
            if (!isFieldLocked(e, 'aliases') && Array.isArray(ch.aliases) && ch.aliases.length) {
              const mergedAliases = [...new Set([...(Array.isArray(e.aliases) ? e.aliases : []), ...ch.aliases])].slice(0, 8);
              e.aliases = mergedAliases;
            }
            if (!e.masterGoal?.summary && ch.masterGoal?.summary) {
              e.masterGoal = normalizeMasterGoal({
                ...(e.masterGoal || {}),
                summary: ch.masterGoal.summary,
                targetRefs: ch.masterGoal.targetRefs || [],
                category: ch.masterGoal.category || '',
                updatedTick: Number(w.tick) || 0,
              });
            }
            e.provenance = { ...(e.provenance || {}), updated: now(), cardScannedAt: now() };
            updated += 1;
          }
        }
      }
      const mergedDupes = deduplicateEntities(w);
      if (added > 0 || updated > 0 || mergedDupes > 0 || cleanStats.removed > 0) bumpWorldRev(w);
      return { added, updated, mergedDupes, __summary: `新增真实人物 ${added}，更新 ${updated}${mergedDupes ? `，合并重复 ${mergedDupes}` : ''}` };
    }), `待提交 ${totalExtractedChars} 名人物`);

    await withWorldCommitLock(async () => {
    assertTaskNotAborted(wfTaskId);
    w.meta.lastScanReport = {
      scope: scope.label,
      total: cards.length,
      parsed: totalExtractedChars,
      failed,
      ignored,
      removed: cleanStats.removed,
      partial: failed.length > 0,
      at: now(),
    };
    audit(w, 'scan-reconcile', `「${scope.label}」提取真实人物 ${totalExtractedChars} 名（新增 ${added}，更新 ${updated}，清理标题/旧杂项 ${cleanStats.removed}）`);
    finishWorkflowRun(run, failed.length ? 'partial' : 'completed', `提取 ${totalExtractedChars} 名真实人物`);
    await saveWorld();
    });

    return {
      total: cards.length,
      targeted: targetCards.length,
      parsed: totalExtractedChars,
      added,
      updated,
      removed: cleanStats.removed,
      pending: w.pendingCleanup.length,
      failed,
      ignored,
      partial: failed.length > 0,
      scope: scope.scope,
      label: scope.label,
      worldCard: w.meta.activeWorldCard,
      rosterComplete: scope.rosterComplete,
      missingRefs: scope.missingRefs || [],
    };
  } catch (e) {
    if (run.status === 'running') finishWorkflowRun(run, e?.code === 'ABORTED' ? 'cancelled' : 'failed', e.message);
    if (e?.code !== 'ABORTED' && !isTaskAborted(wfTaskId)) await saveWorld().catch(() => {});
    throw e;
  }
  } finally {
    endTask(wfTaskId);
  }
}

/**
 * Focused single-character profile re-parse (low token cost).
 * Reads only the matched character card snippet + matched worldbook entries mentioning this character + cleaned latest chat replies.
 */
export async function parseSingleCharacter(entityId, { taskId = '', priority = 1 } = {}) {
  const wfTaskId = taskId || createTaskId('profile-single');
  beginTask(wfTaskId, { scope: 'main', kind: 'profile-single', priority });
  try {
  const w = getWorld();
  const e = (w?.entities || []).find(x => x.id === entityId && x.kind === 'character');
  if (!e) throw Error('未找到该人物实体');
  const settings = getSettings();
  const scope = scanCharacters();
  const card = scope.cards.find(c => c.anchor && c.anchor === e.source?.parentAnchor)
    || scope.cards.find(c => isLikelySameCharacterName(c.name, e.name))
    || scope.cards[0];
  if (!card) throw Error('当前聊天没有可用的角色卡上下文');

  // Build focused context mentioning this character (card text + matching worldbook entries)
  const nameRaw = String(e.name || '').trim();
  const shortAlias = nameRaw.length >= 3 ? nameRaw.slice(-2) : '';
  const matchChar = (text) => {
    const t = String(text || '');
    return (nameRaw && t.includes(nameRaw)) || (shortAlias && t.includes(shortAlias));
  };

  const parts = [];
  const f = card.fields || {};
  const cardText = [
    card.description ?? f.description,
    card.personality ?? f.personality,
    card.scenario ?? f.scenario,
    card.firstMessage ?? card.first_mes ?? f.first_mes,
  ]
    .filter(Boolean)
    .map(t => stripPromptNoise(String(t)))
    .join('\n');
  if (cardText) parts.push(`【角色卡摘要】\n${cardText.slice(0, 5000)}`);

  const wbEntries = Array.isArray(card.worldbook?.entries) ? card.worldbook.entries : [];
  const entryKeyText = (en) => Array.isArray(en?.keys) ? en.keys.join(' ') : String(en?.key || '');
  const matchedWb = wbEntries
    .filter(en => matchChar(entryKeyText(en)) || matchChar(en?.comment) || matchChar(en?.content))
    .slice(0, 6);
  if (matchedWb.length) {
    parts.push('【相关世界书词条】\n' + matchedWb.map(en => {
      const title = clean(en?.comment || entryKeyText(en) || '词条', 60);
      return `[${title}] ${stripPromptNoise(String(en?.content || '')).slice(0, 900)}`;
    }).join('\n\n'));
  }

  const recentMsgs = (Array.isArray(chatMessages()) ? chatMessages() : [])
    .slice(-4)
    .map(m => stripPromptNoise(String(m?.mes ?? m?.text ?? '')))
    .filter(Boolean);
  if (recentMsgs.length) {
    const keepSingleTail = (t, maxC = 800, headC = 150) => {
      const s = String(t || '').replace(/\s+/g, ' ').trim();
      if (!s || s.length <= maxC) return s;
      const mk = '……（中段略）……';
      return `${s.slice(0, headC)}${mk}${s.slice(-(maxC - headC - mk.length))}`;
    };
    parts.push('【当前正文进度（判断哪些设定已解锁/未解锁，并优先提取当前最新穿着写入 current.attire）】\n' + recentMsgs.map((t, idx) => idx >= recentMsgs.length - 2 ? keepSingleTail(t, 800, 150) : keepSingleTail(t, 300, 80)).join('\n---\n'));
  }

  const sys = `你是严谨的角色设定提取器。现在**只解析「${nameRaw}」这 1 名人物**（忽略其他角色）。
严格规则：
1. 只提取当前/初始阶段已生效的设定；若好感度/征服度/信任度/后期阶段才解锁的性格或目标，**必须放进 lockedStages**，禁止混入主档案！
2. 禁止编造正文或设定中不存在的经历。
3. importance 从 "core"|"supporting"|"minor" 中选择。
4. 控制篇幅以防截断：每条数组项保持精炼短句（尽量不超过 60 字），history.background 控制在 280~450 字并自然分段（可用 \n 分段），evidence 最多保留 4 条关键短摘。
只输出合法 JSON：{"character":{"name":"${nameRaw}","importance":"core|supporting|minor","identity":{"storyRole":"","roleReason":"","classificationConfidence":0.8},"core":{"worldAttributes":"","oneLine":"","occupation":"","origin":"","age":"","gender":"","attire":"设定常服穿搭(未知留空)"},"personality":{"surfaceTraits":[],"deepTraits":[],"values":[],"fears":[],"contradictions":[]},"behavior":{"speechStyle":"","dailyHabits":[],"skills":[],"likes":[],"dislikes":[]},"history":{"background":"","secrets":[]},"current":{"attire":"当前正文即时穿着(正文有明确描写必填,无描写留空)","goals":[],"relationships":[]},"lockedStages":[{"condition":"","note":""}],"evidence":[{"field":"","quote":""}],"completeness":{"score":0}}}`;

  const userContent = parts.join('\n\n').slice(0, 9500);
  const configuredMax = Number(settings.api?.maxTokens) || 0;
  const baseMax = Math.min(8192, Math.max(4096, configuredMax || 4096));
  const isTruncErr = (err) => err?.code === 'TRUNCATED' || /finish_reason\s*=\s*length|截断|truncat/i.test(String(err?.message || err || ''));
  let parsed = null;
  let retriedCompact = false;
  try {
    parsed = await callModel('profile-single', [
      { role: 'system', content: sys },
      { role: 'user', content: userContent },
    ], {
      maxTokens: baseMax,
      temperature: 0.15,
      target: `${nameRaw}#single`,
      taskId: wfTaskId,
      priority,
      truncationRetry: false,
    });
  } catch (firstErr) {
    if (firstErr?.code === 'ABORTED' || isTaskAborted(wfTaskId)) throw firstErr;
    if (!isTruncErr(firstErr)) throw firstErr;
    retriedCompact = true;
    const compactSys = sys + '\n5. 【紧急精简模式】上一次输出因过长被截断！请大幅精炼每个字段（数组每项≤30字、最多3~4项，background≤220字，evidence≤2条），务必输出完整闭合的合法 JSON。';
    assertTaskNotAborted(wfTaskId);
    parsed = await callModel('profile-single', [
      { role: 'system', content: compactSys },
      { role: 'user', content: userContent.slice(0, 7500) },
    ], {
      maxTokens: baseMax,
      temperature: 0.1,
      target: `${nameRaw}#single-compact`,
      taskId: wfTaskId,
      priority,
      truncationRetry: false,
    });
  }
  assertTaskNotAborted(wfTaskId);
  const rawChar = parsed?.character || (Array.isArray(parsed?.characters) ? parsed.characters[0] : parsed);
  if (!rawChar || typeof rawChar !== 'object') throw Error('模型未提取到有效人物字段');

  const merged = mergeCharacterEntries([{ ...rawChar, name: rawChar.name || nameRaw, sourceTag: e.profile?.extractOrigin || 'card' }]);
  const ch = normalizeCharacterResult(merged[0] || { ...rawChar, name: nameRaw }, card, e.source?.type === 'world-card-npc' ? 'multi_character_world' : 'single_character');

  await withWorldCommitLock(async () => {
  assertTaskNotAborted(wfTaskId);
  snapshot(w, `单独解析人物前：${nameRaw}`);
  if (!isFieldLocked(e, 'name') && ch.name && ch.name.length >= nameRaw.length && isLikelySameCharacterName(nameRaw, ch.name)) {
    e.name = ch.name;
  }
  if (!isFieldLocked(e, 'isCore')) {
    const curRank = IMPORTANCE_RANK[e.importance] || 0;
    const nextRank = IMPORTANCE_RANK[ch.importance] || 0;
    if (!e.importance || nextRank > curRank) e.importance = ch.importance;
    if (ch.importance === 'core' && !e.isCore) e.isCore = true;
  }
  e.profile = {
    ...(e.profile || {}),
    aiParsed: ch.aiParsed,
    parsedAt: now(),
    parserModel: settings.api?.model || 'unknown',
    parseVersion: 'profile-v6-single',
    sourceCardName: card.name,
    sourceWorldbookName: card.worldbook?.name || '',
    extractOrigin: e.profile?.extractOrigin || ch.sourceTag,
  };
  e.identity = {
    ...(e.identity || {}),
    ...ch.identity,
    ...(isFieldLocked(e, 'identity.storyRole') ? { storyRole: e.identity.storyRole, isProtagonist: e.identity.storyRole === '主角', needsHumanConfirmation: false } : {}),
    ...(isFieldLocked(e, 'identity.worldRole') ? { worldRole: e.identity.worldRole } : {}),
  };
  const liveSingleAttire = clean(ch.aiParsed.current?.attire || '', 160);
  const coreSingleAttire = clean(ch.aiParsed.core?.attire || '', 160);
  if (!isFieldLocked(e, 'state.attire')) {
    if (liveSingleAttire) {
      e.state ||= {};
      e.state.attire = liveSingleAttire;
    } else if (coreSingleAttire && !String(e.state?.attire || '').trim()) {
      e.state ||= {};
      e.state.attire = coreSingleAttire;
    }
  }
  e.provenance = { ...(e.provenance || {}), updated: now(), cardScannedAt: now() };
  bumpWorldRev(w);
  audit(w, 'parse-single', `单独解析人物「${e.name}」（匹配世界书 ${matchedWb.length} 条，隔离阶段 ${ch.aiParsed.lockedStages?.length || 0} 条）`);
  await saveWorld();
  });
  return {
    id: e.id,
    name: e.name,
    importance: e.importance,
    retriedCompact,
    matchedWb: matchedWb.length,
    lockedStages: ch.aiParsed.lockedStages?.length || 0,
  };
  } finally {
    endTask(wfTaskId);
  }
}
