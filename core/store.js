export const STORE_KEY = 'origin_world_engine_v3';
export const SETTINGS_KEY = 'origin_world_engine_settings_v3';
import { migrateLegacyVisibility } from './knowledge-access.js';

export const VERSION = '4.5.20';

// Shared P2-P4 world simulation & director behavioral rules (single source of truth)
import { normalizeWorldPremise, normalizeMasterGoal, normalizePacing } from './npc-momentum.js';

export const WORLD_BEHAVIOR_RULES = Object.freeze({
  autonomy: 'NPC 严格忠于自身性格、masterGoal 与 worldPremise 基调开展幕后自主行动（不必等玩家或正文触发）：该克制的角色用试探与试错推进，该直接的角色果断出手；追求他人、感情发展/NTR、主动帮扶、整蛊、修炼、交易或越界皆按角色本心自然发生，禁止用空转、无限观望或原地打转代替剧情演化；个人线独立于玩家主线，区分「主观态度」与「客观关系」。',
  offscreenTransit: '离场角色禁无故瞬移，跨地赶路与耗时行动不得一轮内瞬间完成；不限制其在所在地积极行动与互动。',
  conflictAdjudication: '世界规则作稳定约束，角色卡/世界书作初始事实，已发生且已确认的事件可改变初始设定中的动态状态，当前状态优先于过时历史，未证实推测不作事实。',
  directorSceneGate: '离场角色重登场须符合所在地、移动耗时、习惯/约定或合理动机，避免无故瞬移。',
  personalArcLoop: '每次推演须形成「个人目标/困境→自主决策→实质行动→具体结果→后续影响」闭环：计划推进或受阻须有具体依据，重大失败与互动后果须持续影响下一轮决策，不得自动复原。',
  antiFluff: '严禁以洗漱穿衣吃饭、无剧情意义的环境景物、重复外貌描写或“眼底掠过锋芒/绝不认输”式空洞心理立Flag凑字数；严禁复述上一篇幕后或正文已演过的桥段，只写新时间窗口内的实质增量与具体后续。',
});

export const ORG_KINDS = ['organization', 'faction', 'nation'];
export const isCharacterEntity = (e) => !e?.kind || e.kind === 'character';
export const isOrgEntity = (e) => ORG_KINDS.includes(e?.kind);
export const isLocationEntity = (e) => e?.kind === 'location';
export const isResourceEntity = (e) => e?.kind === 'resource';
export const isCoreEntity = (e) => Boolean(e?.isCore || e?.importance === 'core');

export const IMPORTANCE_RANK = { minor: 1, supporting: 2, core: 3 };
const CORE_ROLE_RE = /(核心|主角|女主|男主|主要角色|正牌|女主角|男主角)/;

export function inferImportanceFromRole(storyRole = '', explicitImportance = '') {
  const exp = IMPORTANCE_RANK[explicitImportance] ? explicitImportance : '';
  const role = String(storyRole || '');
  if (CORE_ROLE_RE.test(role)) return 'core';
  if (exp) return exp;
  if (/(配角|反派|常驻|重要)/.test(role)) return 'supporting';
  return 'minor';
}

const _nameKey = v => String(v ?? '').trim().toLowerCase().replace(/[\s·•・.\-—_「」『』（）()]/g, '');

const LATIN_STOPWORDS = new Set([
  'de', 'du', 'del', 'della', 'des', 'van', 'von', 'la', 'le', 'da', 'di',
  'lord', 'lady', 'sir', 'count', 'countess', 'duke', 'duchess', 'baron',
  'prince', 'princess', 'mr', 'mrs', 'ms', 'miss', 'dr', 'prof',
]);

export function extractLatinTokens(name) {
  const raw = String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[œŒ]/g, 'oe')
    .replace(/[øØ]/g, 'o')
    .replace(/[łŁ]/g, 'l')
    .toLowerCase();
  const tokens = raw.match(/[a-z]{2,}/g) || [];
  return [...new Set(tokens.filter(t => !LATIN_STOPWORDS.has(t)))];
}

function _isSameSinglePair(nameA, nameB) {
  const a = _nameKey(nameA);
  const b = _nameKey(nameB);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  const isCjk = (s) => /^[\u4e00-\u9fff\u3040-\u30ff]+$/.test(s);
  if (isCjk(shorter) && isCjk(longer)) {
    const diff = longer.length - shorter.length;
    if (shorter.length >= 2 && diff >= 1 && diff <= 2 && longer.endsWith(shorter)) {
      return true;
    }
  }
  const tokA = extractLatinTokens(nameA);
  const tokB = extractLatinTokens(nameB);
  if (tokA.length >= 2 && tokB.length >= 2 && tokA.length === tokB.length) {
    const setB = new Set(tokB);
    if (tokA.every(t => setB.has(t))) return true;
  }
  return false;
}

export function isLikelySameCharacterName(nameA, nameB, aliasesA = [], aliasesB = []) {
  if (_isSameSinglePair(nameA, nameB)) return true;
  const listA = [nameA, ...(Array.isArray(aliasesA) ? aliasesA : [])].map(x => String(x || '').trim()).filter(Boolean);
  const listB = [nameB, ...(Array.isArray(aliasesB) ? aliasesB : [])].map(x => String(x || '').trim()).filter(Boolean);
  if (listA.length <= 1 && listB.length <= 1) return false;
  const keysA = new Set(listA.map(_nameKey).filter(Boolean));
  for (const b of listB) {
    const kb = _nameKey(b);
    if (kb && keysA.has(kb)) return true;
  }
  for (const a of listA) {
    for (const b of listB) {
      if (a === nameA && b === nameB) continue;
      if (_isSameSinglePair(a, b)) return true;
    }
  }
  return false;
}

function _escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const PURE_LATIN_NAME_RE = /^[\p{Script=Latin}0-9\s.'\-]+$/u;
const REMOTE_MENTION_PREFIX_RE = /(?:听说|提到|想起|曾经|寄信给|写信给|说起|谈起|听闻|传闻|据说|回忆|梦里|念叨|打听|远在)/;

function _findCandidateMatchIndices(cand, text) {
  const s = String(cand || '').trim();
  const hay = String(text || '');
  if (!s || !hay) return [];
  const indices = [];
  if (PURE_LATIN_NAME_RE.test(s)) {
    if (s.replace(/[^\p{Script=Latin}]/gu, '').length < 2) return [];
    const re = new RegExp(`(?<!\\p{Script=Latin})${_escapeRe(s)}(?!\\p{Script=Latin})`, 'gu');
    let m;
    while ((m = re.exec(hay)) !== null) {
      indices.push(m.index);
      if (indices.length >= 6) break;
    }
    return indices;
  }
  let pos = 0;
  while ((pos = hay.indexOf(s, pos)) !== -1) {
    indices.push(pos);
    pos += s.length;
    if (indices.length >= 6) break;
  }
  return indices;
}

export function matchEntityInText(entity, text) {
  const hay = String(text || '');
  if (!entity || !hay) return false;
  const primary = String(entity.name || '').trim();
  const aliases = Array.isArray(entity.aliases) ? entity.aliases : [];
  const cands = [primary, ...aliases.map(a => String(a || '').trim()).filter(a => a.length >= 2)].filter(Boolean);
  for (const c of cands) {
    if (_findCandidateMatchIndices(c, hay).length > 0) return true;
  }
  return false;
}

function _scoreEntityPresenceInText(entity, text, baseWeight) {
  const hay = String(text || '');
  if (!entity || !hay) return 0;
  const primary = String(entity.name || '').trim();
  const aliases = Array.isArray(entity.aliases) ? entity.aliases : [];
  const cands = [primary, ...aliases.map(a => String(a || '').trim()).filter(a => a.length >= 2)].filter(Boolean);
  let best = 0;
  for (const c of cands) {
    const idxs = _findCandidateMatchIndices(c, hay);
    if (!idxs.length) continue;
    let hasDirect = false;
    for (const idx of idxs) {
      const ctxBefore = hay.slice(Math.max(0, idx - 12), idx).split(/[\n。！？!?.；;]/).pop() || '';
      if (!REMOTE_MENTION_PREFIX_RE.test(ctxBefore)) {
        hasDirect = true;
        break;
      }
    }
    const score = hasDirect ? baseWeight : Math.max(1, Math.round(baseWeight * 0.35));
    if (score > best) best = score;
  }
  return best;
}

export function setEntityCore(w, entityId, isCore, { lock = true } = {}) {
  const e = (w?.entities || []).find(x => x.id === entityId);
  if (!e) return false;
  const flag = Boolean(isCore);
  e.isCore = flag;
  e.importance = flag ? 'core' : (e.importance === 'core' ? 'supporting' : (e.importance || 'supporting'));
  if (lock) {
    e.manualLocks ||= {};
    e.manualLocks.isCore = { at: now(), value: flag };
  }
  e.provenance ||= {};
  e.provenance.manualEditedAt = now();
  return true;
}

/**
 * Select active non-player NPCs respecting the user's explicit "核心/主要角色" choices.
 * - If coreOnly is false: return all active non-player NPCs.
 * - If coreOnly is true and user marked >=1 core character: return ONLY those core characters.
 * - If coreOnly is true and user marked 0 core characters: auto-pick in-scene characters first
 *   (capped at maxFallback) so a 10-20 character worldbook never blasts every character at once.
 */
function _rankInSceneEntities(allActive, { recentMessages = null, fallbackRecentText = '' } = {}) {
  const vis = Array.isArray(recentMessages)
    ? recentMessages.filter(m => m && !m.hidden)
    : [];
  const scored = [];
  if (vis.length) {
    const tier1Text = vis.slice(-2).map(m => `${m.role === 'user' ? (m.name || '') : ''}\n${m.text ?? m.cleanText ?? ''}`).join('\n');
    const tier2Text = vis.slice(-6, -2).map(m => `${m.role === 'user' ? (m.name || '') : ''}\n${m.text ?? m.cleanText ?? ''}`).join('\n');
    for (let i = 0; i < allActive.length; i++) {
      const e = allActive[i];
      const s1 = _scoreEntityPresenceInText(e, tier1Text, 100);
      const s2 = _scoreEntityPresenceInText(e, tier2Text, 40);
      const total = s1 + s2;
      if (total > 0) scored.push({ e, score: total, idx: i });
    }
  } else {
    const hay = String(fallbackRecentText || '');
    if (hay) {
      for (let i = 0; i < allActive.length; i++) {
        const e = allActive[i];
        const s = _scoreEntityPresenceInText(e, hay, 100);
        if (s > 0) scored.push({ e, score: s, idx: i });
      }
    }
  }
  scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
  return scored.map(x => x.e);
}

export function selectActiveTargetNpcs(w, { coreOnly = true, scopeMode = '', fallbackRecentText = '', recentMessages = null, maxFallback = 4, strictCore = false } = {}) {
  const allActive = (w?.entities || []).filter(e =>
    isCharacterEntity(e) && e.status === 'active' && !isPlayerEntity(e, w)
  );
  const coreList = allActive.filter(e => isCoreEntity(e));
  const mode = (scopeMode === 'core' || scopeMode === 'scene' || scopeMode === 'all')
    ? scopeMode
    : (coreOnly ? 'core' : 'all');
  if (mode === 'all') {
    return { list: allActive, mode: 'all', totalActive: allActive.length, coreCount: coreList.length };
  }
  if (mode === 'scene') {
    const cap = Math.max(1, Math.min(12, Number(maxFallback) || 4));
    const inScene = _rankInSceneEntities(allActive, { recentMessages, fallbackRecentText });
    return { list: inScene.slice(0, cap), mode: 'scene', totalActive: allActive.length, coreCount: coreList.length };
  }
  // mode === 'core'
  if (coreList.length > 0) {
    return { list: coreList, mode: 'core', totalActive: allActive.length, coreCount: coreList.length };
  }
  if (strictCore || scopeMode === 'core') {
    return { list: [], mode: 'core_empty', totalActive: allActive.length, coreCount: 0 };
  }
  const cap = Math.max(1, Math.min(12, Number(maxFallback) || 4));
  const inScene = _rankInSceneEntities(allActive, { recentMessages, fallbackRecentText });
  const picked = (inScene.length ? inScene : allActive).slice(0, cap);
  return { list: picked, mode: 'auto_fallback', totalActive: allActive.length, coreCount: 0 };
}
export const isPlayerEntity = (e, w = null) => {
  if (!e) return false;
  if (e.identity?.isPlayer || e.identity?.tavernRole === 'player') return true;
  const name = String(e.name || '').trim();
  if (name === '<user>' || name === '{{user}}') return true;
  const pName = String(w?.meta?.player?.name || '').trim();
  if (pName && name && name === pName) return true;
  return false;
};
export const STRUCTURAL_DEADLINE_TIME_RE = /(?:天|日|小时|时辰|周|星期|个月|月底|年底|明晚|明早|今晚|今夜|明日|次日|子时|丑时|寅时|卯时|辰时|巳时|午时|未时|申时|酉时|戌时|亥时|截止|期限|倒计时|到期|三天|两天|一夜|三日|七日|半月)/;

export function inferClockKind(text = '') {
  return STRUCTURAL_DEADLINE_TIME_RE.test(String(text || ''))
    ? 'objective_deadline'
    : 'event_pressure';
}

export const DEFAULT_DIRECTOR_STATE = Object.freeze({
  tension: 'calm',          // 'calm' | 'rising' | 'climax' | 'aftermath'
  tensionMood: 'neutral',   // 'neutral' | 'conflict' | 'intimate' | 'aftermath'
  stageMode: 'normal',      // 'normal' | 'live_scene' | 'decelerate' | 'climax_blank'
  decelerateLens: 'air_aftermath', // 'air_aftermath' | 'inward_trace' | 'tabletop_profile'
  beatNote: '',
  consecutiveSame: 0,
  userLocked: false,
  updatedTick: 0,
  updatedAt: '',
  recentLevels: [],
});

export function normalizeDirectorState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const tension = ['calm', 'rising', 'climax', 'aftermath'].includes(src.tension) ? src.tension : 'calm';
  const tensionMood = ['neutral', 'conflict', 'intimate', 'aftermath'].includes(src.tensionMood) ? src.tensionMood : 'neutral';
  const stageMode = ['normal', 'live_scene', 'decelerate', 'climax_blank'].includes(src.stageMode) ? src.stageMode : 'normal';
  const decelerateLens = ['air_aftermath', 'inward_trace', 'tabletop_profile'].includes(src.decelerateLens) ? src.decelerateLens : 'air_aftermath';
  const recentLevels = Array.isArray(src.recentLevels)
    ? src.recentLevels
      .filter(x => x && typeof x === 'object')
      .slice(-8)
      .map(x => ({
        tick: Number(x.tick) || 0,
        tension: ['calm', 'rising', 'climax', 'aftermath'].includes(x.tension) ? x.tension : 'calm',
        mood: ['neutral', 'conflict', 'intimate', 'aftermath'].includes(x.mood) ? x.mood : 'neutral',
      }))
    : [];
  return {
    tension,
    tensionMood,
    stageMode,
    decelerateLens,
    beatNote: String(src.beatNote || '').trim().slice(0, 60),
    consecutiveSame: Math.max(0, Math.min(99, Number(src.consecutiveSame) || 0)),
    userLocked: Boolean(src.userLocked),
    updatedTick: Math.max(0, Number(src.updatedTick) || 0),
    updatedAt: String(src.updatedAt || ''),
    recentLevels,
  };
}

export const SCHEMA_VERSION = 5;

export const now = () => new Date().toISOString();
export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export function fnv1a(text) {
  const s = String(text ?? '');
  let hash = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${s.length}:${(hash >>> 0).toString(16)}`;
}

export function clone(v) {
  try {
    return typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v));
  } catch {
    return JSON.parse(JSON.stringify(v ?? null));
  }
}

export function getCtx() {
  try {
    return globalThis.SillyTavern?.getContext?.() || null;
  } catch {
    return null;
  }
}

export function normalizeAutoDirector(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const vRaw = r.vault && typeof r.vault === 'object' ? r.vault : {};
  const validRanks = ['primary', 'alt', 'fallback'];
  const validStyles = ['character_intimate', 'plot_momentum', 'twist_contrast', 'general'];
  const validStatuses = ['ready', 'adopted', 'active', 'fulfilled', 'expired', 'rejected'];
  const validModes = ['off', 'review', 'auto'];
  const proposals = (Array.isArray(r.proposals) ? r.proposals : [])
    .filter(p => p && typeof p === 'object' && p.id)
    .map(p => ({
      id: String(p.id),
      batchId: String(p.batchId || ''),
      createdFloor: Number.isFinite(Number(p.createdFloor)) ? Math.floor(Number(p.createdFloor)) : 0,
      rank: validRanks.includes(p.rank) ? p.rank : 'alt',
      style: validStyles.includes(p.style) ? p.style : '',
      styleLabel: String(p.styleLabel || '').slice(0, 24),
      intensityAnchor: String(p.intensityAnchor || '').slice(0, 24),
      title: String(p.title || '').slice(0, 60),
      hook: String(p.hook || '').slice(0, 260),
      triggerCondition: String(p.triggerCondition || '').slice(0, 60),
      involvedNpcs: Array.isArray(p.involvedNpcs) ? p.involvedNpcs.map(x => String(x || '').trim()).filter(Boolean).slice(0, 4) : [],
      npcAttitude: String(p.npcAttitude || '').slice(0, 100),
      beats: Array.isArray(p.beats) ? p.beats.map(x => String(x || '').trim()).filter(Boolean).slice(0, 4) : [],
      ...(Array.isArray(p.requiredOutcomes) && p.requiredOutcomes.length ? { requiredOutcomes: p.requiredOutcomes.map(x => String(x || '').trim().slice(0, 60)).filter(Boolean).slice(0, 6) } : {}),
      ...(Array.isArray(p.fulfilledOutcomes) && p.fulfilledOutcomes.length ? { fulfilledOutcomes: p.fulfilledOutcomes.map(x => String(x || '').trim().slice(0, 60)).filter(Boolean).slice(0, 6) } : {}),
      ...(Array.isArray(p.remainingOutcomes) && p.remainingOutcomes.length ? { remainingOutcomes: p.remainingOutcomes.map(x => String(x || '').trim().slice(0, 60)).filter(Boolean).slice(0, 6) } : {}),
      status: validStatuses.includes(p.status) ? p.status : 'ready',
      linkedDirectiveId: String(p.linkedDirectiveId || ''),
      createdAt: String(p.createdAt || ''),
      updatedAt: String(p.updatedAt || ''),
    }))
    .slice(-9);
  const rejected = (Array.isArray(r.rejected) ? r.rejected : [])
    .filter(x => x && typeof x === 'object' && (x.title || x.hookSnippet))
    .map(x => ({
      id: String(x.id || ''),
      title: String(x.title || '').slice(0, 60),
      hookSnippet: String(x.hookSnippet || '').slice(0, 80),
      floor: Number.isFinite(Number(x.floor)) ? Math.floor(Number(x.floor)) : 0,
      ttl: Number.isFinite(Number(x.ttl)) ? Math.max(0, Math.floor(Number(x.ttl))) : 8,
      at: String(x.at || ''),
    }))
    .filter(x => x.ttl > 0)
    .slice(-8);
  return {
    mode: validModes.includes(r.mode) ? r.mode : 'review',
    vault: {
      actFocus: String(vRaw.actFocus || '').slice(0, 120),
      hiddenThreads: (Array.isArray(vRaw.hiddenThreads) ? vRaw.hiddenThreads : []).map(x => String(x || '').trim().slice(0, 80)).filter(Boolean).slice(0, 4),
      dormantSeeds: (Array.isArray(vRaw.dormantSeeds) ? vRaw.dormantSeeds : []).map(x => String(x || '').trim().slice(0, 60)).filter(Boolean).slice(0, 4),
    },
    proposals,
    rejected,
    lastDecision: r.lastDecision === 'propose' || r.lastDecision === 'keep_blank' ? r.lastDecision : '',
    lastReason: String(r.lastReason || '').slice(0, 60),
    recommendedStyle: ['character_intimate', 'plot_momentum', 'twist_contrast'].includes(r.recommendedStyle) ? r.recommendedStyle : '',
    selectionReason: String(r.selectionReason || '').slice(0, 120),
    blankAdvisory: String(r.blankAdvisory || '').slice(0, 120),
    lastRunFloor: Number.isFinite(Number(r.lastRunFloor)) ? Math.floor(Number(r.lastRunFloor)) : -1,
    lastRunAt: String(r.lastRunAt || ''),
    microTrace: String(r.microTrace || '').slice(0, 100),
  };
}

export function normalizeTimeMeta(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const validScales = ['moment', 'scene', 'day', 'days'];
  const validReasons = ['', 'ooc_explicit', 'narrative_jump', 'short_dialogue', 'default_scene', 'idempotent_downgrade', 'explicit_arg'];
  return {
    lastTimeScale: validScales.includes(r.lastTimeScale) ? r.lastTimeScale : 'scene',
    lastReason: validReasons.includes(r.lastReason) ? r.lastReason : '',
    lastJumpFloor: Number.isFinite(Number(r.lastJumpFloor)) ? Math.floor(Number(r.lastJumpFloor)) : -1,
    lastJumpSig: typeof r.lastJumpSig === 'string' ? r.lastJumpSig.slice(0, 64) : '',
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : '',
  };
}

export function blankWorld() {
  return {
    schema: SCHEMA_VERSION,
    version: VERSION,
    createdAt: now(),
    updatedAt: now(),
    tick: 0,
    chatRound: 0,
    seq: { commitment: 0, event: 0, entity: 0 },
    lastProcessed: null,
    entities: [],
    plans: [],
    events: [],
    delayedQueue: [],
    interactions: [],
    rumors: [],
    commitments: [],
    knowledge: { world: [], player: [] },
    snapshots: [],
    checkpoints: [],
    audit: [],
    rejectedDrafts: [],
    workflowRuns: [],
    pendingCleanup: [],
    tombstones: [],
    directives: [],
    npcTheaterLogs: [],
  npcTheaterArchive: [],
    pendingInitiatives: [],
    relationChains: [],
    npcBackstageGuide: '',
    npcBackstageGuides: {},
    swipeCache: [],
    extractionCache: {},
    recentCommitKeys: [],
    settings: {
      auto: false,
      autoEvery: 1,
      rumorDecayFloors: 6,
      maxRumorsPerEntity: 4,
      maxSnapshots: 5,
      maxCheckpoints: 6,
      autoSleepFloors: 60,
      theater: { pacing: '', override: false },
    },
    meta: {
      migration: [],
      outOfScopeArchive: [],
      player: null,
      activeScope: null,
      activeWorldCard: null,
      lastScanReport: null,
      worldPremise: null,
      theaterRunSeq: 0,
      lastApiStats: { calls: 0, failures: 0, estimatedTokens: 0 },
      lastBatchLedger: null,
      directorState: normalizeDirectorState(null),
      avoidanceAnchors: [],
      avoidanceTracker: { swipes: {}, lastDelete: null },
      timeScale: 'scene',
      timeMeta: normalizeTimeMeta(null),
      autoDirector: normalizeAutoDirector(null),
      stateRev: 0,
      worldRev: 0,
    simRev: 0,
      lastTickDiff: null,
    },
  };
}

function normalizeSource(src, fallbackKind = 'unknown') {
  if (src && typeof src === 'object' && !Array.isArray(src)) {
    return { ...src };
  }
  if (typeof src === 'string' && src.trim()) {
    const s = src.trim();
    if (s.startsWith('legacy')) return { type: 'legacy', legacyTag: s };
    if (s === 'manual') return { type: 'manual' };
    return { type: fallbackKind, note: s };
  }
  return { type: fallbackKind };
}

function normalizeIdentity(e) {
  const old = e.identity && typeof e.identity === 'object' ? e.identity : {};
  const srcType = e.source?.type;
  const chatRole = e.source?.chatRole;
  const tavernRole = old.tavernRole || (
    old.isPlayer ? 'player'
      : chatRole === 'active_chat_character' ? 'active_chat_character'
        : chatRole === 'group_member' ? 'group_member'
          : srcType === 'world-card-npc' ? 'extracted_from_world_card'
            : srcType === 'worldbook' ? 'worldbook_character'
              : srcType === 'manual' ? 'manual_entry'
                : 'unknown'
  );
  return {
    tavernRole,
    storyRole: old.storyRole || '未明确',
    worldRole: old.worldRole || (e.kind && e.kind !== 'character' ? e.kind : 'individual'),
    realityStatus: old.realityStatus || (srcType === 'manual' || srcType === 'character-card' || srcType === 'world-card-npc' ? 'confirmed' : 'unverified'),
    isPlayer: Boolean(old.isPlayer),
    isProtagonist: Boolean(old.isProtagonist),
    roleReason: old.roleReason || '',
    confidence: typeof old.confidence === 'number' ? old.confidence : null,
    candidates: Array.isArray(old.candidates) ? old.candidates : [],
    needsHumanConfirmation: old.needsHumanConfirmation !== false,
    roleLabel: old.roleLabel || (
      tavernRole === 'active_chat_character' ? '当前聊天角色'
        : tavernRole === 'group_member' ? '群聊成员'
          : tavernRole === 'extracted_from_world_card' ? '世界卡人物'
            : tavernRole === 'manual_entry' ? '手动实体'
              : tavernRole === 'worldbook_character' ? '世界书人物'
                : '待确认来源'
    ),
  };
}

function normalizeEntity(raw) {
  const e = raw && typeof raw === 'object' ? { ...raw } : {};
  e.id = e.id || uid(e.kind === 'character' ? 'char' : 'entity');
  e.name = String(e.name || '').trim() || '未命名实体';
  e.kind = ['character', 'organization', 'faction', 'nation', 'location', 'resource'].includes(e.kind) ? e.kind : 'character';
  e.status = ['active', 'sleeping', 'dead'].includes(e.status) ? e.status : 'active';
  e.source = normalizeSource(e.source, e.provenance?.created === 'manual' ? 'manual' : 'unknown');
  e.identity = normalizeIdentity(e);
  e.profile = e.profile && typeof e.profile === 'object' ? e.profile : {};
  e.state = {
    goal: '',
    publicGoal: '',
    privateGoal: '',
    doing: '日常事务',
    mood: '平静',
    location: '未知',
    attire: '',
    nextStep: '',
    resources: [],
    lastMentionFloor: 0,
    ...((e.state && typeof e.state === 'object') ? e.state : {}),
  };
  if (e.state.goal && !e.state.publicGoal && !e.state.privateGoal) {
    e.state.publicGoal = e.state.goal;
  }
  for (const k of ['knowledge', 'relationships', 'commitments', 'plans', 'timeline', 'secrets']) {
    if (!Array.isArray(e[k])) e[k] = [];
  }
  const rawArc = e.personalArc && typeof e.personalArc === 'object' && !Array.isArray(e.personalArc) ? e.personalArc : {};
  e.personalArc = {
    coreGoal: String(rawArc.coreGoal || '').trim().slice(0, 200),
    currentPursuit: String(rawArc.currentPursuit || '').trim().slice(0, 200),
    dilemma: String(rawArc.dilemma || '').trim().slice(0, 200),
    privateDesire: String(rawArc.privateDesire || '').trim().slice(0, 200),
    lastChange: String(rawArc.lastChange || '').trim().slice(0, 220),
    lastOutcome: String(rawArc.lastOutcome || '').trim().slice(0, 180),
    nextAction: String(rawArc.nextAction || '').trim().slice(0, 200),
    arcStatus: ['pursuing', 'blocked', 'waiting', 'completed', 'idle'].includes(rawArc.arcStatus) ? rawArc.arcStatus : '',
    updatedTick: Number(rawArc.updatedTick) || 0,
  };
  // v4.0 dynamic direction & momentum fields (kept in snapshots directly, NEVER stripped into _profileMirror!)
  e.masterGoal = normalizeMasterGoal(e.masterGoal);
  e.aliases = Array.isArray(e.aliases) ? [...new Set(e.aliases.map(x => String(x || '').trim().slice(0, 32)).filter(Boolean))].slice(0, 8) : [];
  e.prepStreak = Math.max(0, Number(e.prepStreak) || 0);
  e.approachStreak = Math.max(0, Number(e.approachStreak) || 0);
  e.resolveStreak = Math.max(0, Number(e.resolveStreak) || 0);
  e.consecutiveWaitTicks = Math.max(0, Number(e.consecutiveWaitTicks) || 0);
  e.sameReasonWaitTicks = Math.max(0, Number(e.sameReasonWaitTicks) || 0);
  if (typeof e.lastStepKind !== 'string') e.lastStepKind = '';
  e.manualLocks = e.manualLocks && typeof e.manualLocks === 'object' && !Array.isArray(e.manualLocks) ? e.manualLocks : {};
  e.provenance = e.provenance && typeof e.provenance === 'object' ? e.provenance : { created: e.source.type || 'unknown', updated: now() };
  return e;
}

export function pruneRelationChains(w, hardCap = 80) {
  if (!w || !Array.isArray(w.relationChains)) return 0;
  const cap = Math.max(1, Math.round(Number(hardCap) || 80));
  if (w.relationChains.length <= cap) return 0;
  const rank = (status) => {
    if (status === 'waiting') return 3;
    if (status === 'shifted') return 2;
    if (status === 'active') return 1;
    return 0;
  };
  const tsOf = (c) => {
    if (typeof c?.updatedAt === 'number') return Number.isFinite(c.updatedAt) ? c.updatedAt : 0;
    const t = Date.parse(c?.updatedAt || '');
    return Number.isFinite(t) ? t : 0;
  };
  const indexed = w.relationChains
    .filter(c => c && typeof c === 'object')
    .map((c, idx) => ({ c, idx }));
  indexed.sort((a, b) => {
    const rDiff = rank(b.c.status) - rank(a.c.status);
    if (rDiff !== 0) return rDiff;
    const tickDiff = (Number(b.c.updatedTick) || 0) - (Number(a.c.updatedTick) || 0);
    if (tickDiff !== 0) return tickDiff;
    const flDiff = (Number(b.c.updatedFloor) || 0) - (Number(a.c.updatedFloor) || 0);
    if (flDiff !== 0) return flDiff;
    const tDiff = tsOf(b.c) - tsOf(a.c);
    if (tDiff !== 0) return tDiff;
    return b.idx - a.idx;
  });
  const kept = indexed.slice(0, cap).sort((a, b) => a.idx - b.idx).map(x => x.c);
  const dropped = indexed.slice(cap).map(x => x.c);
  w.relationChains = kept;
  if (dropped.length) {
    w.meta ||= {};
    if (!Array.isArray(w.meta.relationChainArchive)) w.meta.relationChainArchive = [];
    for (const d of dropped) {
      if (d.status === 'resolved' && !d.actualOutcome && !d.relationImpact) continue;
      w.meta.relationChainArchive.push({
        id: d.id || '',
        initiatorId: d.initiatorId || '',
        initiatorName: d.initiatorName || '',
        targetId: d.targetId || '',
        targetName: d.targetName || '',
        pair: `${d.initiatorName || d.initiatorId || '?'}→${d.targetName || d.targetId || '?'}`,
        action: d.action || 'contact',
        visibility: d.visibility === undefined ? 'participants' : (['private', 'participants', 'local', 'public'].includes(d.visibility) && !d.visibilityCorrupted ? d.visibility : 'private'),
        ...(d.visibility !== undefined && (!['private', 'participants', 'local', 'public'].includes(d.visibility) || d.visibilityCorrupted) ? { visibilityCorrupted: true } : {}),
        scopeLocation: d.scopeLocation || '',
        status: d.status || 'active',
        summary: String(d.actualOutcome || d.relationImpact || d.observableSignal || d.cause || '').slice(0, 140),
        updatedTick: Number(d.updatedTick) || 0,
        archivedAt: now(),
      });
    }
    if (w.meta.relationChainArchive.length > 40) {
      w.meta.relationChainArchive = w.meta.relationChainArchive.slice(-40);
    }
  }
  return dropped.length;
}

export function normalizeWorld(raw) {
  const base = blankWorld();
  const w = raw && typeof raw === 'object' ? { ...base, ...raw } : base;
  for (const k of ['entities', 'plans', 'events', 'delayedQueue', 'interactions', 'rumors', 'commitments', 'snapshots', 'checkpoints', 'audit', 'rejectedDrafts', 'workflowRuns', 'pendingCleanup', 'tombstones', 'directives', 'npcTheaterLogs', 'npcTheaterArchive', 'pendingInitiatives', 'relationChains', 'swipeCache', 'recentCommitKeys']) {
    if (!Array.isArray(w[k])) w[k] = [];
  }
  w.entities = w.entities.map(normalizeEntity);
  w.seq = { ...base.seq, ...(w.seq && typeof w.seq === 'object' ? w.seq : {}) };
  w.knowledge = {
    world: Array.isArray(w.knowledge?.world) ? w.knowledge.world : [],
    player: Array.isArray(w.knowledge?.player) ? w.knowledge.player : [],
  };
  w.settings = { ...base.settings, ...(w.settings && typeof w.settings === 'object' ? w.settings : {}) };
  w.meta = {
    ...base.meta,
    ...(w.meta && typeof w.meta === 'object' ? w.meta : {}),
  };
  if (!Array.isArray(w.meta.migration)) w.meta.migration = [];
  if (!Array.isArray(w.meta.outOfScopeArchive)) w.meta.outOfScopeArchive = [];
  if (!Array.isArray(w.meta.relationChainArchive)) w.meta.relationChainArchive = [];
  const _validChainVis = new Set(['private', 'participants', 'local', 'public']);
  const _isLegacyPre385 = !raw?.version || String(raw.version).localeCompare('3.8.5', undefined, { numeric: true }) < 0;
  for (const _arr of [w.relationChains, w.meta.relationChainArchive]) {
    for (const _c of _arr) {
      if (!_c || typeof _c !== 'object') continue;
      if (_c.visibility === undefined && _isLegacyPre385) {
        _c.visibility = 'participants';
      } else if (!_validChainVis.has(_c.visibility)) {
        _c.visibilityCorrupted = true;
      }
    }
  }
  // Legacy migration (v4.5.13): unified fail-closed visibility migration via core/knowledge-access.js
  migrateLegacyVisibility(w);
  if (!w.extractionCache || typeof w.extractionCache !== 'object' || Array.isArray(w.extractionCache)) {
    w.extractionCache = {};
  } else {
    const _ecKeys = Object.keys(w.extractionCache);
    if (_ecKeys.length > 60) {
      for (const _k of _ecKeys.slice(0, _ecKeys.length - 60)) delete w.extractionCache[_k];
    }
  }
  if (!w.meta.lastApiStats || typeof w.meta.lastApiStats !== 'object') {
    w.meta.lastApiStats = { calls: 0, failures: 0, estimatedTokens: 0 };
  }
  w.meta.directorState = normalizeDirectorState(w.meta.directorState);
  if (!Array.isArray(w.meta.avoidanceAnchors)) w.meta.avoidanceAnchors = [];
  if (w.meta.avoidanceAnchors.length > 8) w.meta.avoidanceAnchors = w.meta.avoidanceAnchors.slice(-8);
  if (!w.meta.avoidanceTracker || typeof w.meta.avoidanceTracker !== 'object') {
    w.meta.avoidanceTracker = { swipes: {}, lastDelete: null };
  }
  if (!['moment', 'scene', 'day', 'days'].includes(w.meta.timeScale)) {
    w.meta.timeScale = 'scene';
  }
  w.meta.timeMeta = normalizeTimeMeta(w.meta.timeMeta);
  w.meta.autoDirector = normalizeAutoDirector(w.meta.autoDirector);
  w.meta.stateRev = Number.isFinite(Number(w.meta.stateRev)) ? Math.max(0, Math.floor(Number(w.meta.stateRev))) : 0;
  w.meta.worldRev = Number.isFinite(Number(w.meta.worldRev)) ? Math.max(0, Math.floor(Number(w.meta.worldRev))) : 0;
  w.meta.simRev = Number.isFinite(Number(w.meta.simRev)) ? Math.max(0, Math.floor(Number(w.meta.simRev))) : 0;
  w.schema = SCHEMA_VERSION;
  w.version = VERSION;
  if (Array.isArray(w.events) && w.events.length > 120) w.events = w.events.slice(-120);
  if (Array.isArray(w.interactions) && w.interactions.length > 120) w.interactions = w.interactions.slice(-120);
  if (Array.isArray(w.rumors) && w.rumors.length > 60) w.rumors = w.rumors.slice(-60);
  pruneRelationChains(w, 80);
  if (Array.isArray(w.snapshots) && w.snapshots.length > 10) w.snapshots = w.snapshots.slice(-10);
  if (Array.isArray(w.checkpoints) && w.checkpoints.length > 12) w.checkpoints = w.checkpoints.slice(-12);
  if (Array.isArray(w.recentCommitKeys) && w.recentCommitKeys.length > 60) w.recentCommitKeys = w.recentCommitKeys.slice(-60);
  return w;
}

export function getWorld() {
  const c = getCtx();
  if (!c) return null;
  c.chatMetadata ||= {};
  const raw = c.chatMetadata[STORE_KEY];
  if (raw && typeof raw === 'object' && raw.schema === SCHEMA_VERSION && raw.version === VERSION && Array.isArray(raw.entities) && Array.isArray(raw.snapshots) && Array.isArray(raw.audit) && Array.isArray(raw.tombstones) && Array.isArray(raw.directives) && Array.isArray(raw.npcTheaterLogs) && Array.isArray(raw.npcTheaterArchive) && Array.isArray(raw.pendingInitiatives) && Array.isArray(raw.relationChains)) {
    return raw;
  }
  c.chatMetadata[STORE_KEY] = normalizeWorld(raw);
  return c.chatMetadata[STORE_KEY];
}

export async function saveWorld() {
  const c = getCtx();
  const w = getWorld();
  if (!c || !w) return;
  w.updatedAt = now();
  try {
    await c.saveMetadata?.();
  } catch (e) {
    console.error('[ORIGIN] metadata save failed', e);
    throw e;
  }
}

/**
 * Shared runtime & UI check for smart pending-initiative bypass (B4).
 * Defaults to 'smart' (enabled) when unset.
 */
export function isPendingBypassEnabled(tokenSaving) {
  const raw = tokenSaving?.allowPendingBypass;
  const val = raw === undefined ? 'smart' : raw;
  return val === true || val === 'smart';
}

export function getSettings() {
  const c = getCtx();
  if (!c) {
    return {
      api: { baseUrl: '', key: '', model: '', models: [], temperature: 0.7, maxTokens: 5000, timeoutMs: 60000, maxRetries: 2, qualityMode: 'balanced', chunkSize: 10000, includeWorldbookCharacters: true },
      npcApi: { enabled: false, baseUrl: '', key: '', model: '', models: [], temperature: 0.85, maxTokens: 6000, timeoutMs: 90000 },
      autoRun: { worldEnabled: false, worldInterval: 1, npcEnabled: false, npcInterval: 1, directorEnabled: false, directorCooldown: 4 },
      tokenSaving: { coreOnlyWorld: true, coreOnlyNpc: true, worldLoreMaxChars: 2200, maxAutoFallbackChars: 4, allowPendingBypass: 'smart', strictIsolation: false, strictPrivateIsolation: false },
      batch: { mode: 'step', npcBatchSize: 4, worldLayerBatch: true, isolateSensitiveNpc: true, inputTokenBudget: 9000 },
      theater: { pacing: 'balanced' },
      quality: { polish: false },
      ui: { orbTop: null, orbSide: 'right' },
    };
  }
  c.extensionSettings ||= {};
  c.extensionSettings[SETTINGS_KEY] ||= {};
  const s = c.extensionSettings[SETTINGS_KEY];
  s.api = {
    baseUrl: '',
    key: '',
    model: '',
    temperature: 0.7,
    maxTokens: 5000,
    timeoutMs: 60000,
    maxRetries: 2,
    qualityMode: 'balanced',
    chunkSize: 10000,
    includeWorldbookCharacters: true,
    includeChatCharacters: true,
    broadWorldbookScan: false,
    ...(s.api || {}),
  };
  s.api.models = Array.isArray(s.api.models) ? s.api.models : [];
  s.npcApi = {
    enabled: false,
    baseUrl: '',
    key: '',
    model: '',
    models: [],
    temperature: 0.85,
    maxTokens: 6000,
    timeoutMs: 90000,
    ...(s.npcApi || {}),
  };
  s.npcApi.models = Array.isArray(s.npcApi.models) ? s.npcApi.models : [];
  s.autoRun = {
    worldEnabled: false,
    worldInterval: 1,
    npcEnabled: false,
    npcInterval: 1,
    directorEnabled: false,
    directorCooldown: 4,
    ...(s.autoRun || {}),
  };
  s.tokenSaving = {
    coreOnlyWorld: true,
    coreOnlyNpc: true,
    worldLoreMaxChars: 2200,
    maxAutoFallbackChars: 4,
    allowPendingBypass: 'smart',
    strictIsolation: false,
    strictPrivateIsolation: false,
    ...(s.tokenSaving || {}),
  };
  s.batch = {
    mode: 'step',
    npcBatchSize: 4,
    worldLayerBatch: true,
    isolateSensitiveNpc: true,
    inputTokenBudget: 9000,
    ...(s.batch || {}),
  };
  if (!['step', 'save_calls', 'light_batch'].includes(s.batch.mode)) s.batch.mode = 'step';
  s.batch.npcBatchSize = Math.max(2, Math.min(6, Math.round(Number(s.batch.npcBatchSize) || 4)));
  s.batch.inputTokenBudget = Math.max(3000, Math.min(24000, Math.round(Number(s.batch.inputTokenBudget) || 9000)));
  s.theater = { pacing: 'balanced', ...(s.theater || {}) };
  if (!['slow_burn', 'balanced', 'proactive', 'dramatic'].includes(s.theater.pacing)) s.theater.pacing = 'balanced';
  s.quality = { polish: false, ...(s.quality || {}) };
  s.quality.polish = Boolean(s.quality.polish);
  s.ui = { orbTop: null, orbSide: 'right', ...(s.ui || {}) };
  return s;
}

export async function saveSettings() {
  const c = getCtx();
  try {
    c?.saveSettingsDebounced?.();
  } catch (e) {
    console.warn('[ORIGIN] saveSettingsDebounced failed', e);
  }
}

export function bumpWorldRev(w) {
  if (!w) return 0;
  w.meta ||= {};
  const cur = Number.isFinite(Number(w.meta.worldRev)) ? Math.max(0, Math.floor(Number(w.meta.worldRev))) : 0;
  w.meta.worldRev = cur + 1;
  return w.meta.worldRev;
}

export function bumpSimRev(w) {
  if (!w) return 0;
  w.meta ||= {};
  const cur = Number.isFinite(Number(w.meta.simRev)) ? Math.max(0, Math.floor(Number(w.meta.simRev))) : 0;
  w.meta.simRev = cur + 1;
  return w.meta.simRev;
}

export function audit(w, type, detail, meta = null) {
  if (!w) return;
  w.audit.unshift({ id: uid('audit'), at: now(), tick: w.tick, type, detail, ...(meta ? { meta } : {}) });
  if (w.audit.length > 300) w.audit.length = 300;
}

export function recordRejectedDraft(w, { task, target = '', reason = '', rawOutput = '', parsed = null }) {
  if (!w) return null;
  const item = {
    id: uid('draft'),
    at: now(),
    tick: w.tick,
    task: String(task || 'unknown'),
    target: String(target || ''),
    reason: String(reason || '').slice(0, 600),
    rawOutput: String(rawOutput || '').slice(0, 12000),
    parsed: parsed ? clone(parsed) : null,
  };
  w.rejectedDrafts.unshift(item);
  if (w.rejectedDrafts.length > 30) w.rejectedDrafts.length = 30;
  return item;
}

const STATIC_ENTITY_PROFILE_KEYS = [
  'profile', 'identity',
  'personality', 'behavior', 'background', 'appearance', 'bio', 'description',
  'speechStyle', 'worldviewNotes', 'traits', 'tags', 'secrets', 'profileSummary', 'cardExcerpt',
];

function stripEntityStaticProfile(e) {
  if (!e || typeof e !== 'object') return e;
  const slim = {};
  for (const [k, v] of Object.entries(e)) {
    if (STATIC_ENTITY_PROFILE_KEYS.includes(k)) continue;
    slim[k] = v;
  }
  return slim;
}

function captureProfileMirror(w) {
  if (!w || typeof w !== 'object') return;
  w.meta ||= {};
  const mirror = (w.meta._profileMirror && typeof w.meta._profileMirror === 'object') ? w.meta._profileMirror : {};
  for (const e of w.entities || []) {
    if (!e?.id) continue;
    let hasStatic = false;
    const rec = mirror[e.id] ? { ...mirror[e.id] } : {};
    for (const k of STATIC_ENTITY_PROFILE_KEYS) {
      const val = e[k];
      if (val === undefined || val === null || val === '') continue;
      if (typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length === 0 && rec[k] && typeof rec[k] === 'object' && Object.keys(rec[k]).length > 0) {
        hasStatic = true;
        continue;
      }
      rec[k] = clone(val);
      hasStatic = true;
    }
    if (hasStatic) mirror[e.id] = rec;
  }
  w.meta._profileMirror = mirror;
}

function rehydrateEntityProfiles(entities, prevEntityById, profileMirror) {
  for (const e of entities || []) {
    if (!e?.id) continue;
    const live = prevEntityById?.get(e.id);
    const cached = profileMirror?.[e.id];
    for (const k of STATIC_ENTITY_PROFILE_KEYS) {
      if (e[k] === undefined) {
        if (live && live[k] !== undefined) e[k] = clone(live[k]);
        else if (cached && cached[k] !== undefined) e[k] = clone(cached[k]);
      }
    }
  }
}

/**
 * Lightweight draft clone for world reasoning & NPC commits:
 * shallow-omits read-only history/cache arrays before cloning so snapshots/checkpoints/logs
 * are never deep-copied unnecessarily (cuts draft clone time by ~90%).
 */
export function cloneWorldForDraft(w) {
  if (!w || typeof w !== 'object') return w;
  const slimMeta = w.meta && typeof w.meta === 'object' ? { ...w.meta } : {};
  delete slimMeta._profileMirror;
  return clone({
    ...w,
    meta: slimMeta,
    audit: [],
    snapshots: [],
    checkpoints: [],
    workflowRuns: [],
    rejectedDrafts: [],
    swipeCache: [],
    extractionCache: {},
    npcTheaterArchive: [],
  });
}

function stripHeavyState(w) {
  captureProfileMirror(w);
  const slimMeta = w.meta && typeof w.meta === 'object' ? { ...w.meta } : {};
  delete slimMeta._profileMirror;
  return clone({
    ...w,
    meta: slimMeta,
    entities: Array.isArray(w.entities) ? w.entities.map(stripEntityStaticProfile) : [],
    audit: Array.isArray(w.audit) ? w.audit.slice(0, 30) : [],
    snapshots: [],
    checkpoints: [],
    workflowRuns: [],
    rejectedDrafts: [],
    swipeCache: [],
    extractionCache: {},
    npcTheaterLogs: [],
    npcTheaterArchive: [],
    _strippedHeavy: { npcTheaterLogs: true, npcTheaterArchive: true, entityProfiles: true },
  });
}

const CN_DIGIT_MAP = { 零: 0, 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function parseCnNum(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  if (s === '半') return 0.5;
  let total = 0;
  let cur = 0;
  let matched = false;
  for (const ch of s) {
    if (ch in CN_DIGIT_MAP) {
      cur = CN_DIGIT_MAP[ch];
      matched = true;
    } else if (ch === '十') {
      total += (cur || 1) * 10;
      cur = 0;
      matched = true;
    } else if (ch === '百') {
      total += (cur || 1) * 100;
      cur = 0;
      matched = true;
    } else {
      return null;
    }
  }
  total += cur;
  return matched ? total : null;
}

const SHICHEN_HOURS = { 子: 0, 丑: 2, 寅: 4, 卯: 6, 辰: 8, 巳: 10, 午: 12, 未: 14, 申: 16, 酉: 18, 戌: 20, 亥: 22 };
const GENG_HOURS = { 初: 20, 一: 20, 二: 22, 三: 0, 四: 2, 五: 4 };
const CN_TIME_OF_DAY_HOURS = [
  [/凌晨/, 3],
  [/拂晓|黎明/, 5],
  [/清晨/, 6],
  [/早晨/, 7],
  [/早上/, 8],
  [/上午/, 9],
  [/中午|正午/, 12],
  [/午后/, 14],
  [/下午/, 15],
  [/傍晚|黄昏/, 18],
  [/晚上|当晚|今晚/, 20],
  [/夜晚|入夜/, 21],
  [/深夜/, 23],
  [/午夜|半夜/, 24],
];

function extractChineseTimeOfDayHour(txt) {
  // 1. 传统十二时辰（支持初/正与刻的独立或复合写法，如 辰时=8.0, 戌时三刻=20.75, 戌时初三刻=20.75, 戌时正二刻=21.5）
  const scMatch = txt.match(/([子丑寅卯辰巳午未申酉戌亥])时([初正])?(?:([一二两三四1-4])刻)?/);
  if (scMatch) {
    let hr = SHICHEN_HOURS[scMatch[1]];
    if (scMatch[2] === '正') hr += 1;
    if (scMatch[3]) {
      const ke = parseCnNum(scMatch[3]);
      if (ke != null) hr += ke * 0.25;
    }
    return hr;
  }
  // 2. 传统五更（一更/初更=20, 二更=22, 三更=0, 四更=2, 五更=4）
  const gengMatch = txt.match(/([初一二三四五])更(?:天|时|半)?/);
  if (gengMatch) {
    let hr = GENG_HOURS[gengMatch[1]];
    if (/更半/.test(gengMatch[0])) hr += 1;
    return hr;
  }
  // 3. 现代中文时段词
  for (const [re, hr] of CN_TIME_OF_DAY_HOURS) {
    if (re.test(txt)) return hr;
  }
  return null;
}

/**
 * Parse flexible calendar/day/time-of-day/relative/ancient labels into comparable UTC milliseconds.
 * Recognizes YYYY-MM-DD[ HH:MM], M月D日[ HH:MM], Day N / 第N天, Chinese time-of-day phrases,
 * ancient Shichen/Ke/Geng (辰时/戌时三刻/三更天), and relative offsets (次日清晨/三天后/当晚/半个时辰后).
 */
function resolveHourWithTod(rawHour, txt) {
  if (rawHour == null) return extractChineseTimeOfDayHour(txt) ?? 0;
  let hr = Number(rawHour);
  if (!Number.isFinite(hr)) return 0;
  // 凌晨12点 -> 00:00 (start of day); 午夜/半夜/深夜/晚上12点 -> 24:00 (end of day, strictly later than 23:xx)
  if (/凌晨/.test(txt) && hr === 12) return 0;
  if (/(?:午夜|半夜|深夜|晚上|夜晚|入夜|当晚|今晚)/.test(txt) && hr === 12) return 24;
  // 下午/午后/傍晚/黄昏/晚上/夜晚/入夜: 1..11 -> +12 (13:00..23:00)
  if (/(?:下午|午后|傍晚|黄昏|晚上|夜晚|入夜|当晚|今晚)/.test(txt) && hr >= 1 && hr < 12) {
    return hr + 12;
  }
  // 深夜/午夜/半夜: 1..5 stay as early-morning 01:00..05:00 (NEVER +12 into afternoon!); 6..11 -> +12 (e.g. 深夜11点 -> 23:00)
  if (/(?:深夜|午夜|半夜)/.test(txt) && hr >= 6 && hr < 12) {
    return hr + 12;
  }
  return hr;
}

const OPT_CN_TOD = '(?:(?:凌晨|拂晓|黎明|清晨|早晨|早上|上午|中午|正午|午后|下午|傍晚|黄昏|晚上|夜晚|入夜|深夜|午夜|半夜|当晚|今晚)\\s*)?';
const RE_ISO_DATE = new RegExp(`(\\d{4})[\\/\\-.](\\d{1,2})[\\/\\-.](\\d{1,2})(?:[T\\s]+${OPT_CN_TOD}(\\d{1,2})[:点时](\\d{1,2})?(?::(\\d{1,2}))?)?`);
const RE_CN_DATE = new RegExp(`(\\d{1,2})月(\\d{1,2})[日号](?:\\s*${OPT_CN_TOD}(\\d{1,2})[:点时](\\d{1,2})?)?`);
// Strict day matcher: supports Arabic & Chinese numerals (Day 3 / 第3天 / 第三天 / 第五日), never matches 第3章 / 第3周 / Today 3
const RE_DAY_NUM = new RegExp(`(?:\\bDay\\s*(\\d{1,3})\\b|第\\s*(\\d{1,3}|[一二两三四五六七八九十百]+)\\s*[天日])(?:\\s*${OPT_CN_TOD}(\\d{1,2})[:点时](\\d{1,2})?)?`, 'i');
const RE_REL_CLOCK = new RegExp(`${OPT_CN_TOD}(\\d{1,2})[:点时](\\d{1,2})?`);
const RE_OVERNIGHT_NIGHT_LABEL = /(?:三更|四更|五更|子时|丑时|寅时|凌晨|午夜|半夜)/;

function getTimeAnchorLevel(label) {
  const txt = String(label || '').trim();
  if (!txt) return 0;
  if (RE_ISO_DATE.test(txt) || RE_CN_DATE.test(txt)) return 3; // explicit calendar date
  if (RE_DAY_NUM.test(txt) && !/^第二天(?![\d一二三四五六七八九十])/.test(txt)) return 2; // explicit Day N / 第N天
  return 1; // relative offset or bare time-of-day
}

function parseRelativeTimeMs(txt, refMs, { rollover = true } = {}) {
  const hasRef = refMs != null && Number.isFinite(refMs);
  const baseMs = hasRef ? refMs : 86400000;
  const day0 = Math.floor(baseMs / 86400000) * 86400000;

  // Sub-day relative offsets (e.g. 两小时后 / 半个时辰后 / 两个时辰后 / 半天后 / 一刻钟后)
  if (/半\s*[天日][后之]/.test(txt)) return baseMs + 12 * 3600000;
  const subDayShichen = txt.match(/(半|\d+|[一二两三四五六七八九十]+)\s*个?时辰[后之]/);
  if (subDayShichen) {
    const n = parseCnNum(subDayShichen[1]);
    if (n != null && n > 0) return baseMs + Math.round(n * 2 * 3600000);
  }
  const subDayHour = txt.match(/(半|\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(?:个)?(?:小时|钟头)[后之]/);
  if (subDayHour) {
    const n = parseCnNum(subDayHour[1]);
    if (n != null && n > 0) return baseMs + Math.round(n * 3600000);
  }
  const subDayKe = txt.match(/(\d+|[一二两三四五六七八九十]+)\s*刻钟?[后之]/);
  if (subDayKe) {
    const n = parseCnNum(subDayKe[1]);
    if (n != null && n > 0) return baseMs + Math.round(n * 15 * 60000);
  }

  // Day-level relative offsets
  let off = null;
  if (/大后天/.test(txt)) off = 3;
  else if (/后天/.test(txt)) off = 2;
  else if (/次日|翌日|第二天|隔天|隔日|明[天日早晚]/.test(txt)) off = 1;
  else if (/当晚|当天|今[晚天日早]|当日|同日/.test(txt)) off = 0;
  else {
    const mDay = txt.match(/(\d+|[一二两三四五六七八九十百]+)\s*[天日][后之]/);
    const mWeek = txt.match(/(\d+|[一二两三四五六七八九十]+)\s*(?:个)?(?:周|星期|礼拜)[后之]/);
    const mMonth = txt.match(/(半|\d+|[一二两三四五六七八九十]+)\s*(?:个)?月[后之]/);
    if (mDay) off = parseCnNum(mDay[1]);
    else if (mWeek) {
      const w = parseCnNum(mWeek[1]);
      if (w != null) off = w * 7;
    } else if (mMonth) {
      const mo = parseCnNum(mMonth[1]);
      if (mo != null) off = Math.round(mo * 30);
    }
  }

  // Optional explicit clock time or Chinese TOD / Shichen / Geng
  let h = null;
  let min = 0;
  const clk = txt.match(RE_REL_CLOCK);
  if (clk && clk[1] != null) {
    h = resolveHourWithTod(clk[1], txt);
    min = Number(clk[2] || 0);
  } else {
    h = extractChineseTimeOfDayHour(txt);
    if (h == null && /明早|今早/.test(txt)) h = 7;
    else if (h == null && /明晚/.test(txt)) h = 20;
  }

  if (off == null && h == null) return null;

  // Relative day offset without explicit TOD preserves reference time-of-day (e.g. 三天后 = exact +72h)
  if (off != null && h == null) {
    return baseMs + off * 86400000;
  }
  if (off != null && h != null) {
    let t = day0 + off * 86400000 + Math.round(h * 3600000) + min * 60000;
    if (rollover && off === 0 && hasRef && t <= refMs && RE_OVERNIGHT_NIGHT_LABEL.test(txt)) {
      t += 86400000;
    }
    return t;
  }
  // Only TOD / Shichen / Geng (off == null, h != null)
  let t = day0 + Math.round(h * 3600000) + min * 60000;
  if (hasRef && t <= refMs) {
    if (rollover === true) {
      t += 86400000;
    } else if (rollover === 'overnight') {
      const refHour = (refMs - day0) / 3600000;
      if (refHour >= 18 && RE_OVERNIGHT_NIGHT_LABEL.test(txt)) {
        t += 86400000;
      }
    }
  }
  return t;
}

export function parseFlexibleTimeMs(label, refMs = null, { rollover = true } = {}) {
  const txt = String(label || '').trim();
  if (!txt) return null;
  let m = txt.match(RE_ISO_DATE);
  if (m) {
    const hr = resolveHourWithTod(m[4], txt);
    const wholeHr = Math.floor(hr);
    const fracMin = Math.round((hr - wholeHr) * 60);
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), wholeHr, Number(m[5] || 0) + fracMin, Number(m[6] || 0));
  }
  m = txt.match(RE_CN_DATE);
  if (m) {
    const refYear = (refMs != null && Number.isFinite(refMs) && refMs > 86400000 * 365 * 20)
      ? new Date(refMs).getUTCFullYear()
      : 2026;
    const hr = resolveHourWithTod(m[3], txt);
    const wholeHr = Math.floor(hr);
    const fracMin = Math.round((hr - wholeHr) * 60);
    let cand = Date.UTC(refYear, Number(m[1]) - 1, Number(m[2]), wholeHr, Number(m[4] || 0) + fracMin, 0);
    if (refMs != null && Number.isFinite(refMs) && cand < refMs - 180 * 86400000) {
      cand = Date.UTC(refYear + 1, Number(m[1]) - 1, Number(m[2]), wholeHr, Number(m[4] || 0) + fracMin, 0);
    }
    return cand;
  }
  m = txt.match(RE_DAY_NUM);
  if (m) {
    const isCalendarRef = refMs != null && Number.isFinite(refMs) && refMs > 86400000 * 365 * 20;
    const isColloquialNextDay = /^第二天(?![\d一二三四五六七八九十])/.test(txt);
    // When anchored to a real calendar date, treat "第二天..." as relative (+1 day) rather than epoch Day 2
    if (isCalendarRef && isColloquialNextDay) {
      return parseRelativeTimeMs(txt, refMs, { rollover });
    }
    const dayNum = parseCnNum(m[1] || m[2]);
    if (dayNum != null && dayNum > 0) {
      // When anchored to Day N (e.g. 第3天 晚上), colloquial "第二天清晨" means next day (Day 4), not backwards to Day 2!
      if (refMs != null && Number.isFinite(refMs) && !isCalendarRef && isColloquialNextDay) {
        const refDayNum = Math.floor(refMs / 86400000);
        if (dayNum <= refDayNum) {
          return parseRelativeTimeMs(txt, refMs, { rollover });
        }
      }
      const hr = resolveHourWithTod(m[3], txt);
      const min = Number(m[4] || 0);
      return dayNum * 86400000 + Math.round(hr * 3600000) + min * 60000;
    }
  }
  return parseRelativeTimeMs(txt, refMs, { rollover });
}

/**
 * Normalize a relative endTimeLabel (e.g. 次日清晨 / 第二天清晨 / 三天后) back into the same
 * absolute anchor system as windowStart (YYYY-MM-DD HH:MM, M月D日 HH:MM, Day N HH:MM, or 第N天 HH:MM)
 * so persisted latestWorldTime never loses its anchor across turns.
 */
export function normalizeTimeLabelToAnchor(windowStart = '', endTimeLabel = '', endMs = null) {
  const startTxt = String(windowStart || '').trim();
  const endTxt = String(endTimeLabel || '').trim();
  if (!startTxt || !endTxt || endMs == null || !Number.isFinite(endMs)) return endTxt;
  const startLevel = getTimeAnchorLevel(startTxt);
  const endLevel = getTimeAnchorLevel(endTxt);
  if (startLevel < 2 || endLevel >= 2) return endTxt;
  const pad2 = (n) => String(Math.max(0, Math.floor(n))).padStart(2, '0');
  if (RE_ISO_DATE.test(startTxt)) {
    const d = new Date(endMs);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  }
  if (RE_CN_DATE.test(startTxt)) {
    const d = new Date(endMs);
    return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  }
  if (RE_DAY_NUM.test(startTxt)) {
    const dayNum = Math.floor(endMs / 86400000);
    const remMs = endMs - dayNum * 86400000;
    const hr = Math.floor(remMs / 3600000);
    const min = Math.floor((remMs % 3600000) / 60000);
    if (/\bDay\s*\d/i.test(startTxt)) return `Day ${dayNum} ${pad2(hr)}:${pad2(min)}`;
    return `第${dayNum}天 ${pad2(hr)}:${pad2(min)}`;
  }
  return endTxt;
}

/**
 * Shared concurrent commit merger: preserves live NPC backstage state (relationChains,
 * relationChainArchive, latestWorldTime, autoNpcLastMsgCount, per-entity personalArc, etc.)
 * when world simulation commits after an overlapping NPC backstage run.
 */
export function mergeLiveNpcFields(draft, liveWorld, { hasNewerCommit = false } = {}) {
  if (!draft || !liveWorld) return;
  const liveEntityById = new Map((liveWorld.entities || []).map(e => [e.id, e]));
  for (const de of draft.entities || []) {
    const le = liveEntityById.get(de.id);
    if (!le) continue;
    // Preserve personalArc from liveWorld (including explicit null AND delete/undefined clearing)
    // while still retaining a brand-new personalArcUpdate produced by world simulation at a strictly newer tick.
    const liveTick = Number(liveWorld.tick) || 0;
    const dArc = de.personalArc && typeof de.personalArc === 'object' ? de.personalArc : null;
    const draftWroteFreshArc = Boolean(dArc && (Number(dArc.updatedTick) || 0) > liveTick);
    if (le.personalArc === null) {
      de.personalArc = draftWroteFreshArc ? dArc : null;
    } else if (le.personalArc === undefined) {
      if (!draftWroteFreshArc) delete de.personalArc;
    } else if (typeof le.personalArc === 'object') {
      const lArc = le.personalArc;
      const lArcUpd = String(lArc.updatedAt || '');
      const dArcUpd = String(dArc?.updatedAt || '');
      if (!dArc || (lArcUpd && (!dArcUpd || lArcUpd >= dArcUpd)) || (hasNewerCommit && !dArcUpd)) {
        de.personalArc = clone(lArc);
      }
    }
    // B3: preserve live v4.0 masterGoal & momentum/wait/cooldown fields on overlapping commits
    const lMg = le.masterGoal && typeof le.masterGoal === 'object' ? le.masterGoal : null;
    const dMg = de.masterGoal && typeof de.masterGoal === 'object' ? de.masterGoal : null;
    const lMgTick = Number(lMg?.updatedTick) || 0;
    const dMgTick = Number(dMg?.updatedTick) || 0;
    const lMomAt = Number(le.momentumUpdatedAt) || 0;
    const dMomAt = Number(de.momentumUpdatedAt) || 0;
    // B3: also preserve live masterGoal when UI edited it on the same tick (lMomAt > dMomAt)
    if (lMg && (!dMg || lMgTick > dMgTick || (lMomAt > dMomAt) || (hasNewerCommit && lMgTick >= dMgTick))) {
      de.masterGoal = clone(lMg);
    }
    if (hasNewerCommit || (lMgTick > dMgTick) || (lMomAt > dMomAt)) {
      for (const mk of [
        'prepStreak', 'approachStreak', 'resolveStreak',
        'consecutiveWaitTicks', 'sameReasonWaitTicks', 'waitingTicks',
        'lastWaitReason', 'stagnantTicks', 'lastStepKind', 'bypassCooldownUntilTick',
        'momentumUpdatedAt',
      ]) {
        if (le[mk] !== undefined) de[mk] = le[mk];
      }
    }
  }

  // World simulation does not mutate relationChains; liveWorld.relationChains is the sole authoritative state
  // (never resurrect chains that were deleted or archived in liveWorld while world simulation was running!)
  draft.relationChains = clone(Array.isArray(liveWorld.relationChains) ? liveWorld.relationChains : []);

  draft.meta ||= {};
  const liveMeta = liveWorld.meta || {};
  // Preserve live relationChainArchive authoritatively (avoid resurrecting purged entries)
  draft.meta.relationChainArchive = clone(Array.isArray(liveMeta.relationChainArchive) ? liveMeta.relationChainArchive : []).slice(-40);
  draft.meta.theaterRunSeq = Math.max(Number(draft.meta.theaterRunSeq) || 0, Number(liveMeta.theaterRunSeq) || 0);

  // Preserve latestWorldTime monotonically using numeric timestamp parsing (never lexicographic localeCompare)
  const lTime = String(liveMeta.latestWorldTime || '').trim();
  const dTime = String(draft.meta.latestWorldTime || '').trim();
  const lTimeAt = String(liveMeta.latestWorldTimeUpdatedAt || '');
  const dTimeAt = String(draft.meta.latestWorldTimeUpdatedAt || '');
  if (lTime) {
    if (!dTime) {
      draft.meta.latestWorldTime = lTime;
      if (lTimeAt) draft.meta.latestWorldTimeUpdatedAt = lTimeAt;
    } else {
      const lAnchor = getTimeAnchorLevel(lTime);
      const dAnchor = getTimeAnchorLevel(dTime);
      let takeLive = false;
      if (lAnchor > dAnchor) {
        // Never allow an unanchored bare TOD / relative label to overwrite a calendar or Day-N anchor
        takeLive = true;
      } else if (dAnchor > lAnchor) {
        takeLive = false;
      } else {
        const lMs = parseFlexibleTimeMs(lTime, null, { rollover: false });
        const dMs = parseFlexibleTimeMs(dTime, lAnchor === 3 ? lMs : null, { rollover: false });
        if (lMs != null && dMs != null) {
          takeLive = lMs >= dMs;
        } else if (lMs != null && dMs == null) {
          takeLive = true;
        } else if (lMs == null && dMs == null) {
          const lTod = extractChineseTimeOfDayHour(lTime);
          const dTod = extractChineseTimeOfDayHour(dTime);
          if (lTod != null && dTod != null && lTod !== dTod) {
            takeLive = lTod > dTod;
          } else {
            takeLive = Boolean(lTimeAt && (!dTimeAt || lTimeAt > dTimeAt));
          }
        }
      }
      if (takeLive) {
        draft.meta.latestWorldTime = lTime;
        if (lTimeAt) draft.meta.latestWorldTimeUpdatedAt = lTimeAt > dTimeAt ? lTimeAt : dTimeAt;
      }
    }
  }
  // Preserve autoNpcLastMsgCount (monotonic max)
  if (Number.isFinite(Number(liveMeta.autoNpcLastMsgCount))) {
    const lCnt = Number(liveMeta.autoNpcLastMsgCount);
    const dCnt = Number.isFinite(Number(draft.meta.autoNpcLastMsgCount)) ? Number(draft.meta.autoNpcLastMsgCount) : -1;
    if (lCnt > dCnt) draft.meta.autoNpcLastMsgCount = lCnt;
  }
  // Preserve live _profileMirror (cloneWorldForDraft omits it to avoid deep-copying static profiles)
  if (liveMeta._profileMirror && typeof liveMeta._profileMirror === 'object') {
    draft.meta._profileMirror = {
      ...(draft.meta._profileMirror && typeof draft.meta._profileMirror === 'object' ? draft.meta._profileMirror : {}),
      ...liveMeta._profileMirror,
    };
  }
  // Preserve live worldPremise (always protect userLocked edits & newer premise timestamps from overwrite)
  if (liveMeta.worldPremise && typeof liveMeta.worldPremise === 'object') {
    const dWp = draft.meta.worldPremise && typeof draft.meta.worldPremise === 'object' ? draft.meta.worldPremise : null;
    const lWpAt = String(liveMeta.worldPremise.updatedAt || '');
    const dWpAt = String(dWp?.updatedAt || '');
    if (liveMeta.worldPremise.userLocked || !dWp || !dWp.coreConflictOrTheme || (lWpAt && (!dWpAt || lWpAt > dWpAt))) {
      draft.meta.worldPremise = clone(normalizeWorldPremise(liveMeta.worldPremise));
    }
  }
  // B3: Preserve live per-save settings.theater (pacing / override) on overlapping commits
  const lTh = liveWorld.settings?.theater;
  if (lTh && typeof lTh === 'object') {
    draft.settings ||= {};
    const dTh = draft.settings.theater && typeof draft.settings.theater === 'object' ? draft.settings.theater : {};
    const lThAt = Number(lTh.updatedAt) || 0;
    const dThAt = Number(dTh.updatedAt) || 0;
    if (!dTh || lThAt >= dThAt || (lTh.override === true && dTh.override !== true)) {
      draft.settings.theater = clone(lTh);
    }
  }
}

/**
 * Shared bounded history retention & runtime array cap enforcement.
 * Preserves ALL active/blocked plans, active/delayed commitments, and pending delayed events.
 */
export function enforceWorldArrayCaps(w) {
  if (!w || typeof w !== 'object') return [];
  if (Array.isArray(w.events) && w.events.length > 120) w.events = w.events.slice(-120);
  if (Array.isArray(w.interactions) && w.interactions.length > 120) w.interactions = w.interactions.slice(-120);
  if (Array.isArray(w.rumors) && w.rumors.length > 60) w.rumors = w.rumors.slice(-60);
  pruneRelationChains(w, 80);
  if (w.knowledge) {
    if (Array.isArray(w.knowledge.world) && w.knowledge.world.length > 120) w.knowledge.world = w.knowledge.world.slice(-120);
    if (Array.isArray(w.knowledge.player) && w.knowledge.player.length > 120) w.knowledge.player = w.knowledge.player.slice(-120);
  }
  for (const e of w.entities || []) {
    if (Array.isArray(e?.knowledge) && e.knowledge.length > 60) e.knowledge = e.knowledge.slice(-60);
  }
  const capWarnings = [];
  if (Array.isArray(w.plans) && w.plans.length > 120) {
    const open = w.plans.filter(p => p && (p.status === 'active' || p.status === 'blocked'));
    const closed = w.plans.filter(p => p && p.status !== 'active' && p.status !== 'blocked');
    const keepClosed = Math.max(0, 120 - open.length);
    const keptClosed = keepClosed > 0 ? closed.slice(-keepClosed) : [];
    w.plans = [...open, ...keptClosed];
    if (open.length > 120) capWarnings.push(`活跃/阻塞计划 ${open.length} 项已超过历史上限 120，已全部保留`);
  }
  if (Array.isArray(w.commitments) && w.commitments.length > 100) {
    const open = w.commitments.filter(c => c && (c.status === 'active' || c.status === 'delayed'));
    const closed = w.commitments.filter(c => c && c.status !== 'active' && c.status !== 'delayed');
    const keepClosed = Math.max(0, 100 - open.length);
    const keptClosed = keepClosed > 0 ? closed.slice(-keepClosed) : [];
    w.commitments = [...open, ...keptClosed];
    if (open.length > 100) capWarnings.push(`活跃/延期承诺 ${open.length} 项已超过历史上限 100，已全部保留`);
  }
  if (Array.isArray(w.delayedQueue) && w.delayedQueue.length > 60) {
    const pending = w.delayedQueue.filter(d => d && !d.fired);
    const fired = w.delayedQueue.filter(d => d && d.fired);
    const keepFired = Math.max(0, 60 - pending.length);
    const keptFired = keepFired > 0 ? fired.slice(-keepFired) : [];
    w.delayedQueue = [...pending, ...keptFired];
    if (pending.length > 60) capWarnings.push(`未触发延迟事件 ${pending.length} 项已超过历史上限 60，已全部保留`);
  }
  if (capWarnings.length) {
    console.warn('[ORIGIN] 有限历史保留策略提示:', capWarnings.join('；'));
    w.meta ||= {};
    w.meta.lastCapWarning = capWarnings.join('；');
  }
  return capWarnings;
}

export function snapshot(w, reason = 'manual') {
  const maxLogFloor = (Array.isArray(w.npcTheaterLogs) ? w.npcTheaterLogs : []).reduce((m, l) => Math.max(m, Number(l?.endFloor) || 0), 0);
  const floorAnchor = Math.max(Number(w.meta?.lastFloor) || 0, maxLogFloor, Number(w.chatRound) || 0);
  const snap = { id: uid('snap'), at: now(), tick: w.tick, floor: floorAnchor, reason, state: stripHeavyState(w) };
  w.snapshots.push(snap);
  const max = Math.max(3, Number(w.settings?.maxSnapshots) || 5);
  while (w.snapshots.length > max) w.snapshots.shift();
  return snap;
}

export function restoreSnapshot(w, id, { preserveBackstage = false } = {}) {
  const s = w.snapshots.find(x => x.id === id);
  if (!s) throw Error('找不到指定快照');
  const keepSnaps = w.snapshots.filter(x => x.tick <= s.tick);
  const keepCheckpoints = w.checkpoints;
  const keepRuns = w.workflowRuns;
  const keepDrafts = w.rejectedDrafts;
  const keepLogs = Array.isArray(w.npcTheaterLogs) ? w.npcTheaterLogs : [];
  const keepArchive = Array.isArray(w.npcTheaterArchive) ? w.npcTheaterArchive : [];
  const keepGuide = w.npcBackstageGuide;
  const keepGuides = clone(w.npcBackstageGuides || {});
  const prevEntityById = new Map((w.entities || []).map(e => [e.id, e]));
  const keepProfileMirror = w.meta?._profileMirror ? clone(w.meta._profileMirror) : null;
  const keepAvoidanceAnchors = Array.isArray(w.meta?.avoidanceAnchors) ? clone(w.meta.avoidanceAnchors) : [];
  const keepAvoidanceTracker = w.meta?.avoidanceTracker ? clone(w.meta.avoidanceTracker) : null;
  const keepTimeScale = ['moment', 'scene', 'day', 'days'].includes(w.meta?.timeScale) ? w.meta.timeScale : 'scene';
  const keepLockedDirectorState = w.meta?.directorState?.userLocked ? clone(w.meta.directorState) : null;
  const keepAdMode = ['off', 'review', 'auto'].includes(w.meta?.autoDirector?.mode) ? w.meta.autoDirector.mode : 'review';
  const keepAdRejected = Array.isArray(w.meta?.autoDirector?.rejected) ? clone(w.meta.autoDirector.rejected) : [];
  const prevStateRev = Number.isFinite(Number(w.meta?.stateRev)) ? Math.max(0, Math.floor(Number(w.meta.stateRev))) : 0;
  const prevWorldRev = Number.isFinite(Number(w.meta?.worldRev)) ? Math.max(0, Math.floor(Number(w.meta.worldRev))) : 0;
  const snapTargetFloor = Number.isFinite(Number(s?.floor)) ? Number(s.floor) : Infinity;
  const strippedHeavy = s.state?._strippedHeavy || null;
  const rawRestored = clone(s.state);
  if (strippedHeavy?.entityProfiles) {
    rehydrateEntityProfiles(rawRestored.entities, prevEntityById, keepProfileMirror);
  }
  const restored = normalizeWorld(rawRestored);
  delete restored._strippedHeavy;
  Object.assign(w, restored);
  delete w._strippedHeavy;
  w.meta ||= {};
  if (keepProfileMirror) {
    w.meta._profileMirror = keepProfileMirror;
  }
  w.meta.avoidanceAnchors = keepAvoidanceAnchors.slice(-8);
  if (keepAvoidanceTracker) w.meta.avoidanceTracker = keepAvoidanceTracker;
  w.meta.timeScale = keepTimeScale;
  if (keepLockedDirectorState) w.meta.directorState = normalizeDirectorState(keepLockedDirectorState);
  {
    const ad = normalizeAutoDirector(w.meta.autoDirector);
    ad.mode = keepAdMode;
    ad.rejected = keepAdRejected;
    const validDirIds = new Set((w.directives || []).map(d => d?.id).filter(Boolean));
    ad.proposals = ad.proposals
      .filter(p => (Number(p.createdFloor) || 0) <= snapTargetFloor)
      .map(p => (p.linkedDirectiveId && !validDirIds.has(p.linkedDirectiveId) && (p.status === 'adopted' || p.status === 'active')) ? { ...p, status: 'expired' } : p);
    if (Number.isFinite(snapTargetFloor)) ad.lastRunFloor = Math.min(ad.lastRunFloor, snapTargetFloor);
    w.meta.autoDirector = ad;
  }
  w.meta.stateRev = Math.max(prevStateRev, Number(w.meta.stateRev) || 0) + 1;
  w.meta.worldRev = Math.max(prevWorldRev, Number(w.meta.worldRev) || 0) + 1;
  w.snapshots = keepSnaps;
  w.checkpoints = keepCheckpoints;
  w.workflowRuns = keepRuns;
  w.rejectedDrafts = keepDrafts;
  // Never resurrect future-timeline relationChains or pendingInitiatives from abandoned branch.
  // For stripped npcTheaterLogs/Archive, filter by BOTH tick <= s.tick AND endFloor <= s.floor
  // (pure NPC backstage runs do not increment w.tick, so tick-only filtering would leak future-floor logs!).
  const snapTick = Number(s.tick) || 0;
  const snapFloor = s.floor != null ? Number(s.floor) : (s.state?.meta?.lastFloor != null ? Number(s.state.meta.lastFloor) : null);
  const logWithinSnap = (l) => (Number(l?.tick) || 0) <= snapTick && (snapFloor == null || (Number(l?.endFloor) || 0) <= snapFloor);
  if (keepLogs.length && (!Array.isArray(w.npcTheaterLogs) || !w.npcTheaterLogs.length) && (preserveBackstage || strippedHeavy?.npcTheaterLogs)) {
    w.npcTheaterLogs = preserveBackstage ? keepLogs : keepLogs.filter(logWithinSnap);
  }
  if (keepArchive.length && (!Array.isArray(w.npcTheaterArchive) || !w.npcTheaterArchive.length) && (preserveBackstage || strippedHeavy?.npcTheaterArchive)) {
    w.npcTheaterArchive = preserveBackstage ? keepArchive : keepArchive.filter(logWithinSnap);
  }
  if (typeof keepGuide === 'string' && keepGuide.trim()) w.npcBackstageGuide = keepGuide;
  if (Object.keys(keepGuides).length) w.npcBackstageGuides = { ...(w.npcBackstageGuides || {}), ...keepGuides };
  audit(w, 'rollback', `恢复至快照「${s.reason}」/ tick ${s.tick}`);
  return s;
}

export function saveCheckpoint(w, { floor, swipe = 0, textHash = '', reason = 'floor-sync' }) {
  if (!w || typeof floor !== 'number' || floor < 0) return null;
  const existingIdx = w.checkpoints.findIndex(cp => cp.floor === floor && cp.swipe === swipe && cp.textHash === textHash);
  const cp = {
    id: uid('cp'),
    at: now(),
    tick: w.tick,
    floor,
    swipe,
    textHash,
    reason,
    state: stripHeavyState(w),
  };
  if (existingIdx >= 0) w.checkpoints.splice(existingIdx, 1);
  w.checkpoints.push(cp);
  const max = Math.max(4, Number(w.settings?.maxCheckpoints) || 6);
  while (w.checkpoints.length > max) w.checkpoints.shift();
  return cp;
}

export function findCheckpointForMessage(w, { floor, swipe = 0, textHash = '' }) {
  if (!w) return null;
  const exact = w.checkpoints.find(cp => cp.floor === floor && cp.swipe === swipe && cp.textHash === textHash);
  if (exact) return { checkpoint: exact, match: 'exact' };
  const byFloor = w.checkpoints.filter(cp => cp.floor < floor).sort((a, b) => b.floor - a.floor);
  if (byFloor.length) return { checkpoint: byFloor[0], match: 'previous-floor' };
  return null;
}

export function restoreCheckpoint(w, cpId, reason = 'branch-rollback', { preserveBackstage = false } = {}) {
  const cp = w.checkpoints.find(x => x.id === cpId);
  if (!cp) throw Error('找不到对应楼层检查点');
  const keepSnaps = w.snapshots;
  const keepRuns = w.workflowRuns;
  const keepDrafts = w.rejectedDrafts;
  const keepGuide = w.npcBackstageGuide;
  const keepGuides = clone(w.npcBackstageGuides || {});
  const keepArchive = Array.isArray(w.npcTheaterArchive) ? w.npcTheaterArchive : [];
  const keepLogs = Array.isArray(w.npcTheaterLogs) ? w.npcTheaterLogs : [];
  const keepPermDirs = (w.directives || []).filter(d => d && (d.status === 'active' || d.status === 'scheduled'));
  const keepCps = w.checkpoints.filter(x => x.floor < cp.floor || (x.floor === cp.floor && x.id === cp.id));
  const prevEntityById = new Map((w.entities || []).map(e => [e.id, e]));
  const keepProfileMirror = w.meta?._profileMirror ? clone(w.meta._profileMirror) : null;
  const keepAvoidanceAnchors = Array.isArray(w.meta?.avoidanceAnchors) ? clone(w.meta.avoidanceAnchors) : [];
  const keepAvoidanceTracker = w.meta?.avoidanceTracker ? clone(w.meta.avoidanceTracker) : null;
  const keepTimeScale = ['moment', 'scene', 'day', 'days'].includes(w.meta?.timeScale) ? w.meta.timeScale : 'scene';
  const keepLockedDirectorState = w.meta?.directorState?.userLocked ? clone(w.meta.directorState) : null;
  const keepAdMode = ['off', 'review', 'auto'].includes(w.meta?.autoDirector?.mode) ? w.meta.autoDirector.mode : 'review';
  const keepAdRejected = Array.isArray(w.meta?.autoDirector?.rejected) ? clone(w.meta.autoDirector.rejected) : [];
  const prevStateRev = Number.isFinite(Number(w.meta?.stateRev)) ? Math.max(0, Math.floor(Number(w.meta.stateRev))) : 0;
  const prevWorldRev = Number.isFinite(Number(w.meta?.worldRev)) ? Math.max(0, Math.floor(Number(w.meta.worldRev))) : 0;
  const cpTargetFloor = Number.isFinite(Number(cp?.floor)) ? Number(cp.floor) : Infinity;
  const strippedHeavy = cp.state?._strippedHeavy || null;
  const rawRestored = clone(cp.state);
  if (strippedHeavy?.entityProfiles) {
    rehydrateEntityProfiles(rawRestored.entities, prevEntityById, keepProfileMirror);
  }
  const restored = normalizeWorld(rawRestored);
  delete restored._strippedHeavy;
  Object.assign(w, restored);
  delete w._strippedHeavy;
  w.meta ||= {};
  if (keepProfileMirror) {
    w.meta._profileMirror = keepProfileMirror;
  }
  w.meta.avoidanceAnchors = keepAvoidanceAnchors.slice(-8);
  if (keepAvoidanceTracker) w.meta.avoidanceTracker = keepAvoidanceTracker;
  w.meta.timeScale = keepTimeScale;
  if (keepLockedDirectorState) w.meta.directorState = normalizeDirectorState(keepLockedDirectorState);
  {
    const ad = normalizeAutoDirector(w.meta.autoDirector);
    ad.mode = keepAdMode;
    ad.rejected = keepAdRejected;
    const validDirIds = new Set((w.directives || []).map(d => d?.id).filter(Boolean));
    ad.proposals = ad.proposals
      .filter(p => (Number(p.createdFloor) || 0) <= cpTargetFloor)
      .map(p => (p.linkedDirectiveId && !validDirIds.has(p.linkedDirectiveId) && (p.status === 'adopted' || p.status === 'active')) ? { ...p, status: 'expired' } : p);
    if (Number.isFinite(cpTargetFloor)) ad.lastRunFloor = Math.min(ad.lastRunFloor, cpTargetFloor);
    w.meta.autoDirector = ad;
  }
  w.meta.stateRev = Math.max(prevStateRev, Number(w.meta.stateRev) || 0) + 1;
  w.meta.worldRev = Math.max(prevWorldRev, Number(w.meta.worldRev) || 0) + 1;
  w.snapshots = keepSnaps;
  w.checkpoints = keepCps;
  w.workflowRuns = keepRuns;
  w.rejectedDrafts = keepDrafts;
  if (typeof keepGuide === 'string' && keepGuide.trim()) w.npcBackstageGuide = keepGuide;
  if (Object.keys(keepGuides).length) w.npcBackstageGuides = { ...(w.npcBackstageGuides || {}), ...keepGuides };
  // Never resurrect future-timeline relationChains, pendingInitiatives, or future-floor npcTheaterLogs
  if (keepArchive.length && (preserveBackstage || strippedHeavy?.npcTheaterArchive)) {
    w.npcTheaterArchive = preserveBackstage ? keepArchive : keepArchive.filter(l => (Number(l?.endFloor) || 0) <= (Number(cp.floor) || 0) && (Number(l?.tick) || 0) <= (Number(cp.tick) || 0));
  }
  if (keepLogs.length && (!Array.isArray(w.npcTheaterLogs) || !w.npcTheaterLogs.length) && (preserveBackstage || strippedHeavy?.npcTheaterLogs)) {
    w.npcTheaterLogs = preserveBackstage ? keepLogs : keepLogs.filter(l => (Number(l?.endFloor) || 0) <= (Number(cp.floor) || 0) && (Number(l?.tick) || 0) <= (Number(cp.tick) || 0));
  }
  if (keepPermDirs.length) {
    w.directives ||= [];
    const seenIds = new Set(w.directives.map(d => d.id));
    for (const d of keepPermDirs) {
      if (!seenIds.has(d.id)) w.directives.push(d);
    }
  }
  audit(w, 'branch-rollback', `${reason}：回滚至楼层 ${cp.floor} (swipe ${cp.swipe}) / tick ${cp.tick}`);
  return cp;
}

export function migrateLegacy(w) {
  const c = getCtx();
  const old = c?.chatMetadata?.origin_world_engine_v2;
  if (!old || w.meta.migration.includes('v2')) return false;
  for (const e of old.entities || []) {
    if (!w.entities.some(x => x.name === e.name)) {
      w.entities.push(normalizeEntity({
        id: e.id || uid('legacy'),
        name: e.name,
        kind: e.kind || 'character',
        status: e.status || 'active',
        profile: e.profile || {},
        state: { goal: e.goal || '', publicGoal: e.goal || '', doing: '', mood: '', location: '未知', attire: '' },
        source: { type: 'legacy', legacyTag: 'origin_world_engine_v2' },
        provenance: { kind: 'legacy', created: 'legacy', at: now() },
      }));
    }
  }
  for (const a of old.actions || []) {
    w.plans.push({
      id: a.id || uid('plan'),
      title: a.title,
      owner: a.owner,
      ownerId: w.entities.find(x => x.name === a.owner)?.id || null,
      status: a.status === '已完成' ? 'completed' : 'active',
      progress: Number(a.progress) || 0,
      nextStep: a.nextStep || '',
      history: [],
      visibility: a.visibility || 'private',
      source: 'legacy-v2',
    });
  }
  w.meta.migration.push('v2');
  audit(w, 'migration', '导入 ORIGIN 0.2.x 人物与行动数据并规范化 source 结构');
  return true;
}

/**
 * Single read-only identity resolver so UI & engine modules never disagree on tavernRole vs storyRole vs importance.
 */
export function resolveEntityIdentity(entity) {
  if (!entity) return null;
  const id = entity.identity || {};
  const locks = entity.manualLocks || {};
  const lockedRole = Boolean(locks['identity.storyRole']);
  const storyRole = String(id.storyRole || '未明确').trim();
  const importance = inferImportanceFromRole(storyRole, entity.importance);
  const conflicts = [];
  if (storyRole === '主角' && importance === 'minor') {
    conflicts.push('故事身份为主角但重要度标为边缘，建议人工确认。');
  }
  if (id.isProtagonist && storyRole && storyRole !== '主角' && storyRole !== '未明确') {
    conflicts.push(`isProtagonist=true 与故事身份「${storyRole}」不一致。`);
  }
  return {
    name: entity.name,
    tavernRole: id.tavernRole || 'unknown',
    storyRole,
    worldRole: id.worldRole || 'individual',
    realityStatus: id.realityStatus || 'confirmed',
    importance,
    isProtagonist: storyRole === '主角' || Boolean(id.isProtagonist && !lockedRole),
    isManualLocked: lockedRole,
    confidence: Number(id.confidence ?? 0),
    conflicts,
  };
}

/**
 * Deterministic, zero-token data health checker for ORIGIN world state.
 */
export function runDataHealthCheck(w) {
  const issues = [];
  if (!w) return { healthy: true, count: 0, issues };
  const byId = new Map((w.entities || []).map(e => [e.id, e]));
  const aliveByName = new Map();

  for (const e of w.entities || []) {
    if (e.kind === 'character' && e.status !== 'dead') {
      const key = String(e.name || '').trim().toLowerCase();
      if (aliveByName.has(key)) {
        issues.push({ level: 'warn', category: 'duplicate_name', message: `存在同名存活人物「${e.name}」，请核对是否为同一角色。` });
      } else {
        aliveByName.set(key, e.id);
      }
    }
    const idCheck = resolveEntityIdentity(e);
    for (const c of idCheck?.conflicts || []) {
      issues.push({ level: 'warn', category: 'identity_conflict', message: `「${e.name}」${c}` });
    }
    for (const r of e.relationships || []) {
      if (r.targetId && !byId.has(r.targetId)) {
        issues.push({ level: 'error', category: 'dangling_ref', message: `「${e.name}」的关系引用了已删除实体 ${r.target || r.targetId}` });
      }
    }
  }

  for (const p of w.plans || []) {
    if ((p.status === 'active' || p.status === 'blocked') && p.ownerId) {
      const owner = byId.get(p.ownerId);
      if (!owner) issues.push({ level: 'error', category: 'dangling_ref', message: `计划「${p.title}」指向已不存在的实体 ${p.ownerId}` });
      else if (owner.status === 'dead') issues.push({ level: 'warn', category: 'dead_actor', message: `已故人物「${owner.name}」仍有未完计划「${p.title}」` });
    }
  }

  for (const d of w.directives || []) {
    if (d.status !== 'active' && d.status !== 'scheduled') continue;
    for (const tid of d.targetIds || []) {
      const target = byId.get(tid);
      if (!target) issues.push({ level: 'error', category: 'dangling_ref', message: `导演引导「${d.title}」绑定了已删除实体 ${tid}` });
      else if (target.status === 'dead') issues.push({ level: 'warn', category: 'dead_actor', message: `导演引导「${d.title}」仍绑定已故人物「${target.name}」` });
    }
  }

  return { healthy: issues.length === 0, count: issues.length, issues };
}

/** Fast, overflow-safe 32-bit FNV-1a content fingerprint (used for idempotency & cache guards). */
export function fnv1a32(str) {
  const s = String(str ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${s.length}:${(h >>> 0).toString(16)}`;
}


// Shared commit lock so manual UI runs & auto-runner never race world mutations
let __worldCommitChain = Promise.resolve();
export function withWorldCommitLock(fn) {
  const p = __worldCommitChain.then(fn, fn);
  __worldCommitChain = p.catch(() => {});
  return p;
}

/** Bounded idempotency key tracking (rolling window, max 60 keys) to prevent duplicate commits on retry/crash. */
export function hasCommitKey(w, key) {
  if (!w || !key) return false;
  return Array.isArray(w.recentCommitKeys) && w.recentCommitKeys.includes(key);
}

export function recordCommitKey(w, key, max = 60) {
  if (!w || !key) return;
  w.recentCommitKeys = Array.isArray(w.recentCommitKeys) ? w.recentCommitKeys : [];
  if (!w.recentCommitKeys.includes(key)) {
    w.recentCommitKeys.push(key);
  }
  if (w.recentCommitKeys.length > max) {
    w.recentCommitKeys = w.recentCommitKeys.slice(-max);
  }
}
