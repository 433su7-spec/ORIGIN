export const STORE_KEY = 'origin_world_engine_v3';
export const SETTINGS_KEY = 'origin_world_engine_settings_v3';
export const VERSION = '3.8.1';

// Shared P2-P4 world simulation & director behavioral rules (single source of truth)
export const WORLD_BEHAVIOR_RULES = Object.freeze({
  autonomy: 'NPC 须按自身性格、处境与世界观自由开展幕后自主行动（不限于任何预设举例，不必等玩家，但须克制平衡、不强行制造越界闹剧；追求他人、感情发展/NTR、主动帮扶、交易竞争或私愿等皆按角色本心自然发生）；行动源于真实动机与能力，禁把聪明演成算计；个人线独立于玩家主线，区分「主观态度」与「客观关系」。',
  offscreenTransit: '离场角色禁无故瞬移，跨地赶路与耗时行动不得一轮内瞬间完成；不限制其在所在地积极行动与互动。',
  conflictAdjudication: '世界规则作稳定约束，角色卡/世界书作初始事实，已发生且已确认的事件可改变初始设定中的动态状态，当前状态优先于过时历史，未证实推测不作事实。',
  directorSceneGate: '离场角色重登场须符合所在地、移动耗时、习惯/约定或合理动机，避免无故瞬移。',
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

export function isLikelySameCharacterName(nameA, nameB) {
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
  return false;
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
export function selectActiveTargetNpcs(w, { coreOnly = true, scopeMode = '', fallbackRecentText = '', maxFallback = 4, strictCore = false } = {}) {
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
    const hay = String(fallbackRecentText || '');
    const inScene = hay ? allActive.filter(e => e.name && hay.includes(e.name)) : [];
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
  const hay = String(fallbackRecentText || '');
  const inScene = hay ? allActive.filter(e => e.name && hay.includes(e.name)) : [];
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
      maxSnapshots: 8,
      maxCheckpoints: 10,
      autoSleepFloors: 60,
    },
    meta: {
      migration: [],
      outOfScopeArchive: [],
      player: null,
      activeScope: null,
      activeWorldCard: null,
      lastScanReport: null,
      lastApiStats: { calls: 0, failures: 0, estimatedTokens: 0 },
      lastBatchLedger: null,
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
  e.manualLocks = e.manualLocks && typeof e.manualLocks === 'object' && !Array.isArray(e.manualLocks) ? e.manualLocks : {};
  e.provenance = e.provenance && typeof e.provenance === 'object' ? e.provenance : { created: e.source.type || 'unknown', updated: now() };
  return e;
}

export function normalizeWorld(raw) {
  const base = blankWorld();
  const w = raw && typeof raw === 'object' ? { ...base, ...raw } : base;
  for (const k of ['entities', 'plans', 'events', 'delayedQueue', 'interactions', 'rumors', 'commitments', 'snapshots', 'checkpoints', 'audit', 'rejectedDrafts', 'workflowRuns', 'pendingCleanup', 'tombstones', 'directives', 'npcTheaterLogs', 'npcTheaterArchive', 'pendingInitiatives', 'swipeCache', 'recentCommitKeys']) {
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
  w.schema = SCHEMA_VERSION;
  w.version = VERSION;
  if (Array.isArray(w.events) && w.events.length > 120) w.events = w.events.slice(-120);
  if (Array.isArray(w.interactions) && w.interactions.length > 120) w.interactions = w.interactions.slice(-120);
  if (Array.isArray(w.rumors) && w.rumors.length > 60) w.rumors = w.rumors.slice(-60);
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
  if (raw && typeof raw === 'object' && raw.schema === SCHEMA_VERSION && raw.version === VERSION && Array.isArray(raw.entities) && Array.isArray(raw.snapshots) && Array.isArray(raw.audit) && Array.isArray(raw.tombstones) && Array.isArray(raw.directives) && Array.isArray(raw.npcTheaterLogs) && Array.isArray(raw.npcTheaterArchive) && Array.isArray(raw.pendingInitiatives)) {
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

export function getSettings() {
  const c = getCtx();
  if (!c) {
    return {
      api: { baseUrl: '', key: '', model: '', models: [], temperature: 0.7, maxTokens: 5000, timeoutMs: 60000, maxRetries: 2, qualityMode: 'balanced', chunkSize: 10000, includeWorldbookCharacters: true },
      npcApi: { enabled: false, baseUrl: '', key: '', model: '', models: [], temperature: 0.85, maxTokens: 6000, timeoutMs: 90000 },
      autoRun: { worldEnabled: false, worldInterval: 1, npcEnabled: false, npcInterval: 1 },
      tokenSaving: { coreOnlyWorld: true, coreOnlyNpc: true, worldLoreMaxChars: 2200, maxAutoFallbackChars: 4 },
      batch: { mode: 'step', npcBatchSize: 4, worldLayerBatch: true, isolateSensitiveNpc: true, inputTokenBudget: 9000 },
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
    ...(s.autoRun || {}),
  };
  s.tokenSaving = {
    coreOnlyWorld: true,
    coreOnlyNpc: true,
    worldLoreMaxChars: 2200,
    maxAutoFallbackChars: 4,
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

function stripHeavyState(w) {
  return clone({
    ...w,
    audit: Array.isArray(w.audit) ? w.audit.slice(0, 30) : [],
    snapshots: [],
    checkpoints: [],
    workflowRuns: [],
    rejectedDrafts: [],
    swipeCache: [],
    extractionCache: {},
    npcTheaterLogs: [],
    npcTheaterArchive: [],
    pendingInitiatives: [],
  });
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
  const snap = { id: uid('snap'), at: now(), tick: w.tick, reason, state: stripHeavyState(w) };
  w.snapshots.push(snap);
  const max = Math.max(5, Number(w.settings?.maxSnapshots) || 8);
  while (w.snapshots.length > max) w.snapshots.shift();
  return snap;
}

export function restoreSnapshot(w, id) {
  const s = w.snapshots.find(x => x.id === id);
  if (!s) throw Error('找不到指定快照');
  const keepSnaps = w.snapshots.filter(x => x.tick <= s.tick);
  const keepCheckpoints = w.checkpoints;
  const keepRuns = w.workflowRuns;
  const keepDrafts = w.rejectedDrafts;
  const keepLogs = Array.isArray(w.npcTheaterLogs) ? w.npcTheaterLogs : [];
  const keepArchive = Array.isArray(w.npcTheaterArchive) ? w.npcTheaterArchive : [];
  const keepPendingInits = Array.isArray(w.pendingInitiatives) ? w.pendingInitiatives : [];
  const keepGuide = w.npcBackstageGuide;
  const keepGuides = clone(w.npcBackstageGuides || {});
  const restored = normalizeWorld(clone(s.state));
  Object.assign(w, restored);
  w.snapshots = keepSnaps;
  w.checkpoints = keepCheckpoints;
  w.workflowRuns = keepRuns;
  w.rejectedDrafts = keepDrafts;
  if (keepLogs.length && (!Array.isArray(w.npcTheaterLogs) || !w.npcTheaterLogs.length)) w.npcTheaterLogs = keepLogs;
  if (keepArchive.length && (!Array.isArray(w.npcTheaterArchive) || !w.npcTheaterArchive.length)) w.npcTheaterArchive = keepArchive;
  if (keepPendingInits.length && (!Array.isArray(w.pendingInitiatives) || !w.pendingInitiatives.length)) w.pendingInitiatives = keepPendingInits;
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
  const max = Math.max(6, Number(w.settings?.maxCheckpoints) || 10);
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

export function restoreCheckpoint(w, cpId, reason = 'branch-rollback') {
  const cp = w.checkpoints.find(x => x.id === cpId);
  if (!cp) throw Error('找不到对应楼层检查点');
  const keepSnaps = w.snapshots;
  const keepRuns = w.workflowRuns;
  const keepDrafts = w.rejectedDrafts;
  const keepGuide = w.npcBackstageGuide;
  const keepGuides = clone(w.npcBackstageGuides || {});
  const keepArchive = Array.isArray(w.npcTheaterArchive) ? w.npcTheaterArchive : [];
  const keepLogs = Array.isArray(w.npcTheaterLogs) ? w.npcTheaterLogs : [];
  const keepPendingInits = Array.isArray(w.pendingInitiatives) ? w.pendingInitiatives : [];
  const keepPermDirs = (w.directives || []).filter(d => d && (d.status === 'active' || d.status === 'scheduled'));
  const keepCps = w.checkpoints.filter(x => x.floor < cp.floor || (x.floor === cp.floor && x.id === cp.id));
  const restored = normalizeWorld(clone(cp.state));
  Object.assign(w, restored);
  w.snapshots = keepSnaps;
  w.checkpoints = keepCps;
  w.workflowRuns = keepRuns;
  w.rejectedDrafts = keepDrafts;
  if (typeof keepGuide === 'string' && keepGuide.trim()) w.npcBackstageGuide = keepGuide;
  if (Object.keys(keepGuides).length) w.npcBackstageGuides = { ...(w.npcBackstageGuides || {}), ...keepGuides };
  if (keepArchive.length) w.npcTheaterArchive = keepArchive;
  if (keepLogs.length && (!Array.isArray(w.npcTheaterLogs) || !w.npcTheaterLogs.length)) w.npcTheaterLogs = keepLogs;
  if (keepPendingInits.length && (!Array.isArray(w.pendingInitiatives) || !w.pendingInitiatives.length)) w.pendingInitiatives = keepPendingInits;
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
