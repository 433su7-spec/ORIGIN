import {
  getWorld,
  getSettings,
  saveWorld,
  uid,
  now,
  audit,
  isCharacterEntity,
  isPlayerEntity,
  isOrgEntity,
  isLocationEntity,
  isResourceEntity,
  selectActiveTargetNpcs,
  fnv1a32,
  withWorldCommitLock,
  clone,
  getCtx,
  hasCommitKey,
  recordCommitKey,
  WORLD_BEHAVIOR_RULES,
  enforceWorldArrayCaps,
} from './store.js';

export const INITIATIVE_ACTIONS = Object.freeze(['contact', 'pursue', 'assist', 'seduce', 'negotiate', 'trade', 'deceive', 'warn', 'spy', 'collaborate', 'confront']);
import { chatMessages, scanCharacters, stripPromptNoise, compactJson } from './adapter.js';
import { callModel, createTaskId, beginTask, endTask, isTaskAborted, assertTaskNotAborted, estimateTokens, estimateBatchTokens } from './llm.js';
import { isFieldLocked } from './cleanup.js';
import { getBackendHintsForEntity, getBackendGlobalDirectives } from './director.js';
import { recordEntityKnowledge, updateRelationshipStanding } from './cognition.js';

const clean = (v, max = 600) => String(v ?? '').trim().slice(0, max);
const sameOrigin = (a, b) => { try { return Boolean(a && b) && new URL(a).origin === new URL(b).origin; } catch { return false; } };

export function countReadableChars(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

export const PERCEPTION_META = {
  in_scene: { label: '在场 · 正文优先管制', cls: 'emerald', injects: true },
  witnessed: { label: '被目击 · 动作锁定连续', cls: 'sapphire', injects: true },
  predicted_or_sensed: { label: '被察觉/预测 · 动作锁定连续', cls: 'violet', injects: true },
  informed: { label: '被告知 · 信息同步', cls: 'gold', injects: true },
  unseen: { label: '幕后私密 · 信息隔离', cls: 'amber', injects: false },
};

/**
 * Resolve which API powers NPC Theater:
 * uses dedicated settings.npcApi when enabled and configured; otherwise falls back to main unified API.
 */
export function getEffectiveNpcApi() {
  const s = getSettings();
  const n = s?.npcApi;
  if (n?.enabled && n.baseUrl && n.model) {
    return {
      isDedicated: true,
      apiOverride: {
        baseUrl: n.baseUrl,
        key: n.key || (sameOrigin(n.baseUrl, s.api?.baseUrl) ? (s.api?.key || '') : ''),
        model: n.model,
        temperature: Number(n.temperature ?? 0.85),
        maxTokens: Math.max(256, Number(n.maxTokens ?? 6000)),
        timeoutMs: Math.max(30000, Number(n.timeoutMs ?? 90000)),
      },
      model: n.model,
    };
  }
  return {
    isDedicated: false,
    apiOverride: {
      maxTokens: Math.max(256, Number(s?.api?.maxTokens ?? 5000)),
      timeoutMs: Math.max(90000, Number(s?.api?.timeoutMs ?? 60000)),
    },
    model: s?.api?.model || '',
  };
}

function buildNpcRosterSnapshot(w, target) {
  const allActive = (w.entities || []).filter(e => isCharacterEntity(e) && e.status === 'active');
  return allActive.map(e => ({
    name: e.name,
    isPlayer: isPlayerEntity(e, w),
    isTarget: e.id === target.id,
    role: e.identity?.storyRole || '',
    location: e.state?.location || '未知',
    doing: e.state?.doing || '',
    mood: e.state?.mood || '平静',
    attire: e.state?.attire || '',
    publicGoal: e.state?.publicGoal || e.state?.goal || '',
    relationshipWithTarget: (target.relationships || []).find(r => r.target === e.name || r.targetId === e.id)?.standing || '',
  }));
}

function buildWorldAssetsContext(w) {
  const orgs = (w.entities || []).filter(isOrgEntity).slice(0, 10).map(o => ({
    name: o.name,
    kind: o.kind,
    doing: o.state?.doing || '',
    goal: o.state?.publicGoal || '',
  }));
  const locs = (w.entities || []).filter(isLocationEntity).slice(0, 12).map(l => ({
    name: l.name,
    note: l.state?.publicGoal || l.profile?.description || '',
  }));
  const items = (w.entities || []).filter(isResourceEntity).slice(0, 12).map(r => ({
    name: r.name,
    owner: r.profile?.owner || r.state?.location || '未知',
    function: r.profile?.itemFunction || r.state?.publicGoal || r.profile?.description || '',
  }));
  return { orgs, locs, items };
}

function extractWorldviewSummary() {
  try {
    const scope = scanCharacters();
    const first = scope?.cards?.[0];
    if (!first) return '';
    return [first.description, first.scenario].filter(Boolean).join('\n').slice(0, 750);
  } catch {
    return '';
  }
}

/**
 * Run dedicated long-form NPC Theater simulation for a single NPC or all active non-player NPCs.
 * - Completely separated from static 人物档案; borrows stable profile, world rules, assets & directives.
 * - Strictly excludes player protagonist.
 * - Automated epistemic perception gating (NO manual reveal override):
 *   * in_scene / witnessed / predicted_or_sensed / informed -> main chat governs NPC (main_controls_npc)
 *   * unseen -> strictly locked out of prompt until perceived; establishes binding world facts (npc_controls_main)
 * - Advances time to the latest end timestamp of recent main chat and records explicit timeSpan.
 */

/**
 * Resolve effective NPC Theater batching configuration from settings.batch.
 * - 'step': 1-NPC per call (100% preserves v3.7.9 behavior)
 * - 'light_batch': 2~3 NPCs per batch (balances call savings & mobile/CF timeout safety)
 * - 'save_calls': 2~6 NPCs per batch (default 4, maximizes RPM/RPD savings)
 */
export function getEffectiveNpcBatchConfig(settings = getSettings()) {
  const b = settings?.batch || {};
  const mode = ['step', 'save_calls', 'light_batch'].includes(b.mode) ? b.mode : 'step';
  const rawSize = Math.round(Number(b.npcBatchSize) || 4);
  const batchSize = mode === 'step'
    ? 1
    : (mode === 'light_batch' ? Math.max(2, Math.min(3, rawSize)) : Math.max(2, Math.min(6, rawSize)));
  const isolateSensitiveNpc = b.isolateSensitiveNpc !== false;
  const inputTokenBudget = Math.max(3000, Math.min(24000, Math.round(Number(b.inputTokenBudget) || 9000)));
  return { mode, batchSize, isolateSensitiveNpc, inputTokenBudget };
}

/**
 * Deterministic sensitivity check (NEVER model-guessed):
 * isolates NPCs with explicit manual flag, individual backstage guide, or active strong directive hint.
 */
export function isSensitiveNpcForBatch(w, e) {
  if (!e) return false;
  if (e.isolateBatch) return true;
  if (w?.npcBackstageGuides?.[e.id] && String(w.npcBackstageGuides[e.id]).trim()) return true;
  const hints = getBackendHintsForEntity(w, e.id);
  if (hints.some(h => h?.intensity === 'strong' || String(h?.intensity || '').includes('强') || (w?.directives || []).some(d => d?.id === h?.id && d?.intensity === 'strong'))) return true;
  return false;
}

function npcPairAffinity(w, a, b) {
  if (!a || !b || a.id === b.id) return 0;
  let score = 0;
  // 1. Mutual or directed pending initiatives (+10)
  const inits = Array.isArray(w?.pendingInitiatives) ? w.pendingInitiatives : [];
  for (const pi of inits) {
    if (!pi || (pi.status !== 'pending' && pi.status !== 'delivered_unresolved')) continue;
    const aToB = pi.fromId === a.id && (pi.targetId === b.id || pi.targetName === b.name);
    const bToA = pi.fromId === b.id && (pi.targetId === a.id || pi.targetName === a.name);
    if (aToB || bToA) { score += 10; break; }
  }
  // 2. Same known location (+5)
  const locA = String(a.state?.location || '').trim();
  const locB = String(b.state?.location || '').trim();
  if (locA && locB && locA !== '未知' && locA === locB) score += 5;
  // 3. Direct relationship (+4)
  const relAB = (a.relationships || []).some(r => r.targetId === b.id || r.target === b.name)
    || (b.relationships || []).some(r => r.targetId === a.id || r.target === a.name);
  if (relAB) score += 4;
  // 4. Shared recent public/rumor event (+3)
  const recentPub = (w?.events || []).filter(ev => ev.visibility !== 'private').slice(-8);
  for (const ev of recentPub) {
    const parts = Array.isArray(ev.participants) ? ev.participants : [];
    if (parts.includes(a.name) && parts.includes(b.name)) { score += 3; break; }
  }
  return score;
}

/**
 * Plan deterministic NPC batches:
 * - Sensitive NPCs (when isolateSensitiveNpc is on) get dedicated 1-NPC batches for physical isolation.
 * - Remaining NPCs are greedily clustered by affinity up to batchSize.
 */
export function planNpcBatches(w, entities, settings = getSettings()) {
  const list = Array.isArray(entities) ? entities.filter(Boolean) : [];
  const cfg = getEffectiveNpcBatchConfig(settings);
  if (!list.length) return [];
  if (cfg.mode === 'step' || list.length <= 1) {
    return list.map(e => ({ entities: [e], isolated: false, reason: 'step' }));
  }

  const batches = [];
  const regular = [];
  for (const e of list) {
    if (cfg.isolateSensitiveNpc && isSensitiveNpcForBatch(w, e)) {
      batches.push({ entities: [e], isolated: true, reason: '高机密/强暗示独立隔离' });
    } else {
      regular.push(e);
    }
  }

  const pool = regular.slice();
  while (pool.length) {
    const seed = pool.shift();
    const group = [seed];
    while (group.length < cfg.batchSize && pool.length) {
      let bestIdx = 0;
      let bestScore = -1;
      for (let i = 0; i < pool.length; i++) {
        let sum = 0;
        for (const member of group) sum += npcPairAffinity(w, member, pool[i]);
        if (sum > bestScore) {
          bestScore = sum;
          bestIdx = i;
        }
      }
      group.push(pool.splice(bestIdx, 1)[0]);
    }
    batches.push({ entities: group, isolated: false, reason: group.length > 1 ? '关联智能合批' : '单人批次' });
  }
  return batches;
}

/**
 * Estimate NPC Theater API calls matching the exact active batching & isolation rules.
 */
export function estimateNpcTheaterCalls(world, targets = [], settings = getSettings()) {
  const w = world || getWorld();
  const list = Array.isArray(targets) ? targets.filter(Boolean) : [];
  const cfg = getEffectiveNpcBatchConfig(settings);
  const baselineCalls = list.length;
  if (!baselineCalls) {
    return { mode: cfg.mode, batchSize: cfg.batchSize, baselineCalls: 0, estimatedCalls: 0, isolatedCount: 0, savedCalls: 0, label: '0 次 API' };
  }
  const planned = planNpcBatches(w, list, settings);
  const estimatedCalls = planned.length;
  const isolatedCount = planned.filter(b => b.isolated).length;
  const savedCalls = Math.max(0, baselineCalls - estimatedCalls);
  const label = savedCalls > 0
    ? `${estimatedCalls} 次 API（合批省 ${savedCalls} 次）`
    : `${estimatedCalls} 次 API`;
  return { mode: cfg.mode, batchSize: cfg.batchSize, baselineCalls, estimatedCalls, isolatedCount, savedCalls, label };
}

export async function runNpcTheater({ targetEntityId = null, force = false, includeAll = false, replaceLogId = null, taskId = null, priority = 1 } = {}) {
  const w = getWorld();
  if (!w) throw Error('世界状态未就绪');
  w.npcTheaterLogs ||= [];

  const allVisible = chatMessages().filter(m => !m.hidden);
  const rawLatestFloor = Number(allVisible.at(-1)?.id ?? allVisible.length);
  const lastTheaterFloor = Number(w.npcTheaterLogs?.[0]?.endFloor ?? -999);
  const isNormalContinuousTurn = Number.isFinite(lastTheaterFloor) && rawLatestFloor - lastTheaterFloor >= 1 && rawLatestFloor - lastTheaterFloor <= 2;
  // Adaptive context (huge token saver): on normal consecutive turns, pass ONLY the tail snippet of
  // the previous message + cleaned latest reply; on catch-up/first run, pass the last 4 cleaned messages.
  const msgs = (isNormalContinuousTurn ? allVisible.slice(-2) : allVisible.slice(-4)).map(m => ({
    id: m.id,
    role: m.role,
    name: m.name,
    swipe: m.swipe,
    cleanText: stripPromptNoise(m.text || ''),
  }));
  const recentChatText = msgs.map((m, idx) => {
    const t = m.cleanText;
    const isLatest = idx === msgs.length - 1;
    const cap = isLatest ? 780 : (isNormalContinuousTurn ? 260 : 480);
    const sp = m.role === 'user' ? (m.name ? `玩家(${m.name})` : '玩家') : '[正文回复]';
    return `${sp}: ${t.length > cap ? `…${t.slice(-cap)}` : t}`;
  }).join('\n');

  let allTargets;
  let selectionMeta = { mode: 'single', selectedCount: 1, totalActive: 1, coreCount: 0 };
  if (targetEntityId) {
    const rawTarget = (w.entities || []).find(e => e.id === targetEntityId);
    if (rawTarget && isPlayerEntity(rawTarget, w)) {
      throw Error('玩家主角由你亲自扮演，无需生成 NPC 幕后');
    }
    allTargets = (w.entities || []).filter(e =>
      isCharacterEntity(e) && e.status === 'active' && !isPlayerEntity(e, w) && e.id === targetEntityId
    );
  } else {
    const ts = getSettings().tokenSaving || {};
    const coreOnlyNpc = !includeAll && (ts.coreOnlyNpc !== false);
    const npcScopeMode = includeAll
      ? 'all'
      : (ts.npcScopeMode === 'core' || ts.npcScopeMode === 'scene' || ts.npcScopeMode === 'all')
        ? ts.npcScopeMode
        : (coreOnlyNpc ? 'core' : 'all');
    const allowPendingBypass = Boolean(ts.allowPendingBypass);
    const picked = selectActiveTargetNpcs(w, {
      coreOnly: coreOnlyNpc,
      scopeMode: npcScopeMode,
      strictCore: npcScopeMode === 'core',
      fallbackRecentText: recentChatText,
      maxFallback: ts.maxAutoFallbackChars || 4,
    });
    const pickedIds = new Set(picked.list.map(x => x.id));
    const pendingExtras = (npcScopeMode === 'core' && allowPendingBypass)
      ? (w.entities || [])
          .filter(ent => isCharacterEntity(ent) && ent.status === 'active' && !isPlayerEntity(ent, w) && !pickedIds.has(ent.id))
          .map(ent => {
            const waiting = (w.pendingInitiatives || []).filter(pi =>
              pi &&
              (pi.status === 'pending' || pi.status === 'delivered_unresolved') &&
              pi.fromId !== ent.id &&
              ((pi.targetId && pi.targetId === ent.id) || pi.targetName === ent.name)
            );
            if (!waiting.length) return null;
            const oldestAt = Math.min(...waiting.map(pi => Number(pi.at || 0) || 0));
            return { ent, oldestAt };
          })
          .filter(Boolean)
          .sort((a, b) => a.oldestAt - b.oldestAt)
          .slice(0, 2)
          .map(x => x.ent)
      : [];
    allTargets = [...picked.list, ...pendingExtras];
    selectionMeta = {
      mode: picked.mode,
      selectedCount: picked.list.length,
      totalActive: picked.totalActive,
      coreCount: picked.coreCount,
    };
  }
  if (!allTargets.length) {
    if (targetEntityId) throw Error('目标人物不存在或未处于活跃状态');
    const activeNonPlayers = (w.entities || []).filter(ent => isCharacterEntity(ent) && ent.status === 'active' && !isPlayerEntity(ent, w)).length;
    if (activeNonPlayers > 0) {
      throw Error(`当前为「仅核心人物」模式，尚未勾选任何核心 NPC（已有 ${activeNonPlayers} 位活跃 NPC；请先在人物页勾选核心，或切换为全部活跃 NPC）`);
    }
    throw Error('当前没有可推演的活跃 NPC（已自动排除玩家主角）');
  }
  const lastAssistantMsg = [...msgs].reverse().find(m => m.role === 'assistant') || msgs.at(-1);
  const latestEndingAnchor = String(lastAssistantMsg?.cleanText || '').slice(-400);
  const anchorMsg = msgs.at(-1) || allVisible.at(-1) || null;
  const floor = anchorMsg?.id ?? 0;
  const anchorSwipe = Number(anchorMsg?.swipe ?? 0);
  const worldview = extractWorldviewSummary();
  const assets = buildWorldAssetsContext(w);
  const globalDirectives = getBackendGlobalDirectives(w);
  const { apiOverride, isDedicated, model } = getEffectiveNpcApi();
  const wfTaskId = taskId || createTaskId('npc-theater');
  const scope = isDedicated ? 'npc' : 'main';
  const telemetry = { httpRequests: 0, retries: 0, usageTokens: 0, usageReported: false };
  const batchCfg = getEffectiveNpcBatchConfig(getSettings());
  const startChatId = getCtx()?.chatId || '';
  const startChatMeta = getCtx()?.chatMetadata || null;
  const isChatChanged = () => {
    const cur = getCtx();
    if ((cur?.chatId || '') !== startChatId) return true;
    if (startChatMeta && cur?.chatMetadata && cur.chatMetadata !== startChatMeta) return true;
    return false;
  };
  const committedIds = new Set();
  let batchSplits = 0;
  let batchCompensations = 0;
  beginTask(wfTaskId, { scope, kind: 'npc-theater', priority });
  try {

  const backstageGuide = clean(w.npcBackstageGuide || '', 800);
  w.npcBackstageGuides ||= {};
  w.pendingInitiatives = Array.isArray(w.pendingInitiatives) ? w.pendingInitiatives : [];
  const trimInitiatives = (list, maxLen = 120) => {
    if (list.length <= maxLen) return list;
    const rank = (x) => (x.status === 'pending' ? 3 : x.status === 'delivered_unresolved' ? 2 : x.status === 'delivered' ? 1 : 0);
    // Keep highest-priority (pending > delivered_unresolved > delivered > responded), tie-breaking by newest
    const indexed = list.map((item, idx) => ({ item, idx, r: rank(item) }));
    indexed.sort((a, b) => (b.r - a.r) || (b.idx - a.idx));
    const keepIdx = new Set(indexed.slice(0, maxLen).map(x => x.idx));
    return list.filter((_, idx) => keepIdx.has(idx));
  };
  w.pendingInitiatives = trimInitiatives(w.pendingInitiatives.filter(pi => {
    if (!pi || !pi.targetName || !pi.observableSignal) return false;
    if (pi.status === 'pending' || pi.status === 'delivered_unresolved') {
      const tgt = (w.entities || []).find(x => (pi.targetId && x.id === pi.targetId) || x.name === pi.targetName);
      if (!tgt || tgt.status === 'dead') return false;
    }
    return true;
  }), 120);
  const generated = [];
  const failures = [];
  const saveWarnings = [];
  let unpersistedCount = 0;
  let skippedCached = 0;
  const matchEntityRef = (ent, ref) => {
    const r = String(ref || '').trim();
    if (!r || !ent) return false;
    if (r === ent.id || r === ent.name) return true;
    return Array.isArray(ent.aliases) && ent.aliases.some(a => String(a || '').trim() === r);
  };
  const findNpcByRef = (ref) => {
    const r = String(ref || '').trim();
    if (!r) return null;
    return (w.entities || []).find(x => isCharacterEntity(x) && matchEntityRef(x, r)) || null;
  };
  // Fairness ordering: NPCs waiting longest / most stagnant act first in the batch
  const orderedTargets = allTargets.length > 1
    ? allTargets.slice().sort((a, b) => {
        const stagDiff = (Number(b.stagnantTicks) || 0) - (Number(a.stagnantTicks) || 0);
        if (stagDiff !== 0) return stagDiff;
        const logA = w.npcTheaterLogs.find(l => l.entityId === a.id);
        const logB = w.npcTheaterLogs.find(l => l.entityId === b.id);
        const floorA = Number.isFinite(Number(logA?.endFloor)) ? Number(logA.endFloor) : -1;
        const floorB = Number.isFinite(Number(logB?.endFloor)) ? Number(logB.endFloor) : -1;
        return floorA - floorB;
      })
    : allTargets;

  const useSmartBatch = batchCfg.mode !== 'step' && !targetEntityId && orderedTargets.length > 1;
  const sameBatchEvents = [];

  if (useSmartBatch) {
    // --- v3.8.0 Smart Batch Orchestration for NPC Theater ---
    // 1) Build immutable per-NPC snapshots from current world state (never mutating live world)
    const allChatMsgs = chatMessages().filter(m => !m.hidden);
    const uncachedSnaps = [];
    const worldTickAnchor = Number(w.tick) || 0;
    const chatRoundAnchor = Number(w.chatRound) || 0;

    for (const e of orderedTargets) {
      const ai = e.profile?.aiParsed || {};
      const hints = getBackendHintsForEntity(w, e.id);
      const latestTwoText = msgs.slice(-2).map(m => m.cleanText || '').join('\n');
      const nameCandidates = [e.name, ...(Array.isArray(e.aliases) ? e.aliases : [])].map(x => String(x || '').trim()).filter(x => x.length >= 2);
      const inSceneHint = nameCandidates.some(n => latestTwoText.includes(n));
      const roster = buildNpcRosterSnapshot(w, e);
      const npcGuide = clean(w.npcBackstageGuides[e.id] || '', 600);

      let replaceTargetLog = null;
      const sameAnchorIdx = w.npcTheaterLogs.findIndex(l =>
        l.entityId === e.id &&
        Number(l.endFloor) === floor &&
        (l.endSwipe == null || Number(l.endSwipe) === anchorSwipe)
      );
      if (sameAnchorIdx >= 0 && force) replaceTargetLog = w.npcTheaterLogs[sameAnchorIdx];
      const prevSelfLog = replaceTargetLog
        ? w.npcTheaterLogs.slice(sameAnchorIdx + 1).find(l => l.entityId === e.id) || null
        : w.npcTheaterLogs.find(l => l.entityId === e.id) || null;
      const prevFloor = Number.isFinite(Number(prevSelfLog?.endFloor)) ? Number(prevSelfLog.endFloor) : null;
      const windowStart = prevSelfLog?.endTimeLabel
        ? clean(prevSelfLog.endTimeLabel, 80)
        : (replaceTargetLog?.windowStart ? clean(replaceTargetLog.windowStart, 80) : '新剧情开始');
      const spanMsgs = prevFloor != null
        ? allChatMsgs.filter(m => Number(m.id) > prevFloor).slice(-12)
        : allChatMsgs.slice(-12);

      const selfPendingInits = (w.pendingInitiatives || []).filter(pi =>
        (pi.status === 'pending' || pi.status === 'delivered_unresolved') &&
        (matchEntityRef(e, pi.targetId) || matchEntityRef(e, pi.targetName)) &&
        pi.fromId !== e.id
      );

      const recentOtherBackstage = [];
      for (const pi of selfPendingInits.slice(0, 6)) {
        recentOtherBackstage.push({
          id: pi.sourceLogId || pi.id,
          initiativeId: pi.id,
          entityId: pi.fromId || '',
          entityName: pi.fromName || '未知角色',
          timeSpan: pi.timeSpan || '',
          relation: 'incoming_initiative',
          directedToYou: true,
          action: pi.action || 'contact',
          summary: clean(pi.observableSignal, 180),
        });
      }
      for (const l of w.npcTheaterLogs.filter(x => x.entityId !== e.id).slice(0, 12)) {
        if (recentOtherBackstage.length >= 8) break;
        const aware = (l.awareActors || []).some(r => matchEntityRef(e, r));
        const isPub = l.worldVisibility === 'public';
        if (!aware && !isPub) continue;
        recentOtherBackstage.push({
          id: l.id,
          entityId: l.entityId,
          entityName: l.entityName,
          timeSpan: l.timeSpan,
          relation: aware ? 'aware' : 'public',
          directedToYou: aware,
          summary: clean(aware ? l.narrative : (l.stateSnapshot || l.narrative), aware ? 240 : 140),
        });
      }

      const activePlans = (Array.isArray(w.plans) ? w.plans : [])
        .filter(p => (p.status === 'active' || p.status === 'blocked') && (matchEntityRef(e, p.ownerId) || matchEntityRef(e, p.owner)))
        .slice(0, 6)
        .map(p => ({ id: p.id, title: p.title, status: p.status, progress: Math.round(Number(p.progress) || 0), nextStep: p.nextStep || '' }));
      const openCommitments = (Array.isArray(w.commitments) ? w.commitments : [])
        .filter(c => (c.status === 'active' || c.status === 'delayed') && (matchEntityRef(e, c.ownerId) || matchEntityRef(e, c.ownerName) || matchEntityRef(e, c.partnerId) || matchEntityRef(e, c.partnerName)))
        .slice(0, 6)
        .map(c => ({ id: c.id, owner: c.ownerName, partner: c.partnerName, content: c.content }));

      const fingerprint = fnv1a32(JSON.stringify({
        e: e.id, floor, swipe: anchorSwipe,
        msg: latestEndingAnchor.slice(-180),
        guide: backstageGuide, npcGuide,
        hints: hints.map(h => `${h.id}:${h.intensity}:${h.stage}`).join(','),
        inits: selfPendingInits.map(pi => `${pi.id}:${pi.status}`).join(','),
        state: `${e.state?.doing || ''}|${e.state?.location || ''}|${e.state?.mood || ''}`,
      }));

      const cached = !force && !replaceTargetLog
        ? w.npcTheaterLogs.find(l => l.entityId === e.id && l.endFloor === floor && Number(l.endSwipe ?? 0) === anchorSwipe && l.contextHash === fingerprint)
        : null;
      if (cached) {
        skippedCached += 1;
        generated.push(cached);
        committedIds.add(e.id);
        continue;
      }

      uncachedSnaps.push({
        entityId: e.id,
        entityName: e.name,
        entity: e,
        fingerprint,
        windowStart,
        prevFloor,
        npcGuide,
        hints: clone(hints),
        inSceneHint,
        roster: clone(roster),
        selfPendingInitIds: selfPendingInits.map(pi => pi.id),
        recentOtherBackstage: clone(recentOtherBackstage),
        activePlans: clone(activePlans),
        openCommitments: clone(openCommitments),
        spanChat: spanMsgs.map(m => {
          const t = stripPromptNoise(m.text || '');
          const sp = m.role === 'user' ? (m.name ? `玩家(${m.name})` : '玩家') : '[正文回复]';
          return `${sp}: ${t.length > 520 ? `…${t.slice(-520)}` : t}`;
        }),
        replaceTargetLogId: replaceTargetLog?.id || '',
        worldTickAnchor,
        chatRoundAnchor,
        targetNpc: clone({
          entityId: e.id,
          name: e.name,
          role: e.identity?.storyRole || '',
          worldAttributes: ai.worldAttributes || ai.core?.worldAttributes || '',
          bio: ai.core?.oneLine || e.profile?.description || '',
          traits: [...(ai.personality?.surfaceTraits || []), ...(ai.personality?.deepTraits || [])].slice(0, 8),
          values: (ai.personality?.values || []).slice(0, 4),
          fears: (ai.personality?.fears || []).slice(0, 4),
          skills: (ai.behavior?.skills || []).slice(0, 6),
          speechStyle: ai.behavior?.speechStyle || '',
          currentState: e.state || {},
          lastState: e.lastState || null,
          knownFacts: (e.knowledge || []).slice(-10).map(k => ({ fact: k.fact, certainty: k.certainty })),
          relationships: (e.relationships || []).slice(-8),
          activePlans,
          openCommitments,
          stagnantTicks: Number(e.stagnantTicks) || 0,
          waitingTicks: Number(e.waitingTicks) || 0,
        }),
      });
    }

    // Atomic single-NPC commit via deep-cloned draft (NEVER mutates live world on validation error!)
    const commitSingleNpcAtomically = async (snap, out) => {
      if (!snap || !out || typeof out !== 'object') return null;
      if (committedIds.has(snap.entityId)) return null;

      let narrative = clean(out.narrative, 4500);
      let charCount = countReadableChars(narrative);
      const validPerceptions = ['in_scene', 'witnessed', 'predicted_or_sensed', 'informed', 'unseen'];
      let perception = validPerceptions.includes(out.perception) ? out.perception : 'unseen';
      const rawAware = Array.isArray(out.awareActors) ? out.awareActors.map(x => clean(x, 40)).filter(Boolean) : [];
      const pName = String(w.meta?.player?.name || '').trim();
      const playerAware = rawAware.some(n => (pName && n === pName) || /^(主角|玩家|user|<user>|\{\{user\}\})$/i.test(n));
      if ((perception === 'witnessed' || perception === 'informed') && !playerAware) perception = 'unseen';
      const validWorldVis = ['private', 'local', 'public'];
      const worldVisibility = validWorldVis.includes(out.worldVisibility) ? out.worldVisibility : 'private';
      const initiatedInteractions = Array.isArray(out.initiatedInteractions)
        ? out.initiatedInteractions
            .filter(ix => ix?.target && ix?.observableSignal)
            .map(ix => ({
              target: clean(ix.target, 40),
              action: INITIATIVE_ACTIONS.includes(ix.action) ? ix.action : 'contact',
              intent: clean(ix.intent || '', 160),
              observableSignal: clean(ix.observableSignal, 180),
            }))
            .slice(0, 3)
        : [];
      const governingRule = (perception === 'in_scene') ? 'main_controls_npc' : 'npc_controls_main';
      const rawEnd = clean(out.endTimeLabel || '', 80);
      const endTimeLabel = (!rawEnd || /最新正文结束时间/.test(rawEnd))
        ? clean(w.meta?.latestWorldTime || `第 ${snap.chatRoundAnchor} 轮结束`, 80)
        : rawEnd;
      let timeSpan = clean(out.timeSpan || `${snap.windowStart} → ${endTimeLabel}`, 120);
      if (!timeSpan.includes('→') || (snap.windowStart !== endTimeLabel && timeSpan.startsWith(endTimeLabel))) {
        timeSpan = `${snap.windowStart} → ${endTimeLabel}`;
      }

      let committedLog = null;
      await withWorldCommitLock(async () => {
        assertTaskNotAborted(wfTaskId);
        if (isChatChanged()) throw Error('聊天已切换，已阻止旧任务写入');
        const liveW = getWorld();
        if (!liveW) throw Error('世界状态不可用');
        const commitKey = `npc:${wfTaskId}:${snap.entityId}`;
        if (committedIds.has(snap.entityId) || hasCommitKey(liveW, commitKey)) return;

        // Build isolated lightweight clone (never deep-cloning snapshots/checkpoints/archive per NPC!)
        const preservedHeavy = {
          snapshots: liveW.snapshots,
          checkpoints: liveW.checkpoints,
          workflowRuns: liveW.workflowRuns,
          rejectedDrafts: liveW.rejectedDrafts,
          swipeCache: liveW.swipeCache,
          extractionCache: liveW.extractionCache,
          npcTheaterArchive: liveW.npcTheaterArchive,
        };
        const draftW = clone({
          ...liveW,
          snapshots: [],
          checkpoints: [],
          workflowRuns: [],
          rejectedDrafts: [],
          swipeCache: [],
          extractionCache: {},
          npcTheaterArchive: [],
        });
        const de = (draftW.entities || []).find(x => x.id === snap.entityId);
        if (!de || de.status !== 'active') return;

        if (out.endTimeLabel) {
          draftW.meta ||= {};
          draftW.meta.latestWorldTime = endTimeLabel;
        }
        const su = out.stateUpdate || {};
        const logEntry = {
          id: uid('th'),
          entityId: de.id,
          entityName: de.name,
          at: now(),
          tick: snap.worldTickAnchor,
          chatRound: snap.chatRoundAnchor,
          apiUsed: isDedicated ? `独立API(${model})·合批` : `主API(${model})·合批`,
          relatedToMainChat: Boolean(perception !== 'unseen'),
          timeSpan,
          windowStart: snap.windowStart,
          endFloor: floor,
          endSwipe: anchorSwipe,
          npcGuideUsed: snap.npcGuide,
          endTimeLabel,
          endStateMatchCheck: clean(out.endStateMatchCheck || '', 260),
          perception,
          playerAwareness: perception,
          worldVisibility,
          visibility: worldVisibility === 'public' ? 'public' : (perception === 'unseen' ? 'offscreen_secret' : 'in_scene'),
          perceptionReason: clean(out.perceptionReason || '', 220),
          governingRule,
          moodSnapshot: clean(su.mood || de.state?.mood || '平静', 32),
          stateSnapshot: clean(su.doing || de.state?.doing || '日常', 90),
          locationSnapshot: clean(su.location || de.state?.location || '未知', 60),
          goal: clean(out.goal || de.state?.publicGoal || '', 240),
          motive: clean(out.motive || '', 300),
          schemes: clean(out.schemes || '', 400),
          capabilityCheck: clean(out.capabilityCheck || '', 300),
          affectedActors: Array.isArray(out.affectedActors) ? out.affectedActors.map(x => clean(x, 40)).filter(Boolean).slice(0, 8) : [],
          awareActors: rawAware.slice(0, 8),
          observableEffects: Array.isArray(out.observableEffects)
            ? out.observableEffects.filter(fx => fx?.actor && fx?.effect).map(fx => ({ actor: clean(fx.actor, 40), effect: clean(fx.effect, 160) })).slice(0, 6)
            : [],
          initiatedInteractions,
          links: Array.isArray(out.links) ? out.links.map(x => clean(x, 160)).filter(Boolean).slice(0, 6) : [],
          narrative,
          charCount,
          contextHash: snap.fingerprint,
          expandedRetry: false,
          actionOutcome: ['progressed', 'blocked', 'shifted', 'completed', 'waiting_with_reason', 'routine'].includes(out.actionOutcome) ? out.actionOutcome : 'routine',
          waitReason: clean(out.waitReason || '', 160),
          mainChatBridge: perception === 'unseen' ? '' : clean(out.mainChatBridge || '', 320),
        };

        draftW.npcTheaterLogs ||= [];
        draftW.npcTheaterArchive ||= [];
        draftW.pendingInitiatives ||= [];
        let replacedInPlace = false;
        if (snap.replaceTargetLogId) {
          const liveIdx = draftW.npcTheaterLogs.findIndex(l => l.id === snap.replaceTargetLogId);
          if (liveIdx >= 0) {
            logEntry.id = snap.replaceTargetLogId;
            logEntry.replacedAt = now();
            draftW.npcTheaterLogs[liveIdx] = logEntry;
            draftW.pendingInitiatives = draftW.pendingInitiatives.filter(pi => pi?.sourceLogId !== snap.replaceTargetLogId);
            replacedInPlace = true;
          }
        }
        if (!replacedInPlace) draftW.npcTheaterLogs.unshift(logEntry);

        // Archive trim
        const selfCount = draftW.npcTheaterLogs.filter(x => x.entityId === de.id).length;
        if (selfCount > 10) {
          let seen = 0;
          const keep = [];
          for (const item of draftW.npcTheaterLogs) {
            if (item.entityId === de.id && ++seen > 10) draftW.npcTheaterArchive.unshift({ ...item, archivedAt: now() });
            else keep.push(item);
          }
          draftW.npcTheaterLogs = keep;
        }
        if (draftW.npcTheaterLogs.length > 300) {
          draftW.npcTheaterArchive.unshift(...draftW.npcTheaterLogs.splice(300).map(x => ({ ...x, archivedAt: now() })));
        }
        if (draftW.npcTheaterArchive.length > 1000) draftW.npcTheaterArchive.length = 1000;

        // Pending initiatives response (idempotent: only mark initiatives from snapshot)
        const respMap = new Map();
        for (const ir of Array.isArray(out.initiativeResponses) ? out.initiativeResponses : []) {
          const idKey = String(ir?.initiativeId || '').trim();
          if (idKey) respMap.set(idKey, ir);
        }
        const validReactions = ['accept', 'reject', 'misunderstand', 'counter', 'exploit', 'ignore'];
        for (const piId of snap.selfPendingInitIds) {
          const pi = draftW.pendingInitiatives.find(x => x.id === piId);
          if (!pi || pi.status === 'responded') continue;
          const ir = respMap.get(pi.id);
          if (ir && validReactions.includes(ir.reaction)) {
            pi.status = 'responded';
            pi.reaction = ir.reaction;
            pi.responseNote = clean(ir.note || '', 160);
          } else {
            pi.unresolvedTicks = (Number(pi.unresolvedTicks) || 0) + 1;
            pi.status = pi.unresolvedTicks >= 2 ? 'delivered' : 'delivered_unresolved';
          }
          pi.handledAt = now();
          pi.handledFloor = floor;
        }

        // Enqueue newly initiated interactions (dedup against same fromId+target+signal on same floor)
        for (const ix of initiatedInteractions) {
          const tgtEnt = (draftW.entities || []).find(x => x.status !== 'dead' && matchEntityRef(x, ix.target));
          const dup = draftW.pendingInitiatives.some(pi =>
            pi.fromId === de.id &&
            pi.targetName === (tgtEnt?.name || ix.target) &&
            pi.createdFloor === floor &&
            pi.observableSignal === ix.observableSignal
          );
          if (dup) continue;
          draftW.pendingInitiatives.push({
            id: uid('ini'),
            fromId: de.id,
            fromName: de.name,
            targetId: tgtEnt?.id || '',
            targetName: tgtEnt?.name || ix.target,
            action: ix.action,
            observableSignal: ix.observableSignal,
            sourceLogId: logEntry.id,
            timeSpan: logEntry.timeSpan,
            endTimeLabel: logEntry.endTimeLabel,
            createdFloor: floor,
            createdTick: snap.worldTickAnchor,
            at: now(),
            status: 'pending',
          });
        }
        if (draftW.pendingInitiatives.length > 120) {
          draftW.pendingInitiatives = trimInitiatives(draftW.pendingInitiatives, 120);
        }

        // Entity live state sync (respecting manual locks)
        const prevLoc = de.state?.location || '';
        const prevDoing = de.state?.doing || '';
        for (const k of ['doing', 'mood', 'location', 'attire', 'publicGoal', 'nextStep']) {
          const val = clean(su[k], k === 'publicGoal' ? 200 : 140);
          if (val && !isFieldLocked(de, `state.${k}`)) {
            de.state ||= {};
            de.state[k] = val;
          }
        }
        if (de.state?.publicGoal && !isFieldLocked(de, 'state.publicGoal')) de.state.goal = de.state.publicGoal;

        // Plan progress
        let planMoved = false;
        const pp = out.planProgress;
        if (pp && (String(pp.id || '').trim() || String(pp.title || '').trim())) {
          const ppId = String(pp.id || '').trim();
          const ppTitle = String(pp.title || '').trim();
          const ownOpenPlans = (Array.isArray(draftW.plans) ? draftW.plans : []).filter(p =>
            (p.status === 'active' || p.status === 'blocked') &&
            (matchEntityRef(de, p.ownerId) || matchEntityRef(de, p.owner))
          );
          const targetPlan = ppId
            ? (ownOpenPlans.find(p => p.id === ppId) || null)
            : (ownOpenPlans.filter(p => String(p.title || '').trim() === ppTitle).length === 1
                ? ownOpenPlans.find(p => String(p.title || '').trim() === ppTitle)
                : null);
          if (targetPlan) {
            const prevProg = Math.round(Number(targetPlan.progress) || 0);
            const prevStatus = targetPlan.status;
            const delta = Number(pp.delta);
            if (Number.isFinite(delta) && delta !== 0) {
              targetPlan.progress = Math.max(0, Math.min(100, prevProg + Math.max(-30, Math.min(40, delta))));
            }
            if (['active', 'blocked', 'completed'].includes(pp.status)) {
              targetPlan.status = pp.status;
              if (pp.status === 'completed') targetPlan.progress = 100;
            }
            const progChanged = Math.round(Number(targetPlan.progress) || 0) !== prevProg;
            if (progChanged || targetPlan.status !== prevStatus) {
              targetPlan.updatedAt = now();
              targetPlan.history = Array.isArray(targetPlan.history) ? targetPlan.history : [];
              targetPlan.history.push({ at: now(), tick: snap.worldTickAnchor, fromProgress: prevProg, toProgress: Math.round(Number(targetPlan.progress) || 0), status: targetPlan.status, reason: clean(pp.reason || logEntry.stateSnapshot || '', 120), sourceLogId: logEntry.id });
              if (targetPlan.history.length > 12) targetPlan.history = targetPlan.history.slice(-12);
              if (progChanged || targetPlan.status === 'completed') planMoved = true;
            }
          }
        }

        const stateMoved = ((de.state?.doing || '') !== prevDoing) || ((de.state?.location || '') !== prevLoc);
        const outcome = logEntry.actionOutcome;
        const clearWaitState = () => {
          de.waitingTicks = 0;
          de.lastWaitReason = '';
          if (de.state?.waitReason) delete de.state.waitReason;
        };
        if (outcome === 'waiting_with_reason' && logEntry.waitReason) {
          de.state ||= {};
          de.state.waitReason = logEntry.waitReason;
          const sameReason = Boolean(de.lastWaitReason && de.lastWaitReason === logEntry.waitReason);
          de.waitingTicks = sameReason ? Math.min(20, (Number(de.waitingTicks) || 0) + 1) : 1;
          de.lastWaitReason = logEntry.waitReason;
          if (sameReason && de.waitingTicks >= 3) de.stagnantTicks = Math.min(20, (Number(de.stagnantTicks) || 0) + 1);
        } else if (outcome === 'progressed' || outcome === 'completed' || planMoved || (outcome === 'shifted' && stateMoved)) {
          de.lastState = { location: prevLoc, doing: prevDoing, tick: snap.worldTickAnchor };
          de.stagnantTicks = 0;
          clearWaitState();
        } else if (outcome === 'blocked') {
          clearWaitState();
          if (stateMoved) de.lastState = { location: prevLoc, doing: prevDoing, tick: snap.worldTickAnchor };
          else de.stagnantTicks = Math.min(20, (Number(de.stagnantTicks) || 0) + 1);
        } else {
          clearWaitState();
          de.stagnantTicks = Math.min(20, (Number(de.stagnantTicks) || 0) + 1);
        }

        // Cross-NPC awareness propagation (strictly gated by explicit awarenessEvidence)
        const evList = Array.isArray(out.awarenessEvidence) ? out.awarenessEvidence : [];
        const evByActor = new Map();
        for (const ev of evList) if (ev?.actor && ev?.fact) evByActor.set(String(ev.actor).trim(), ev);
        for (const actorRef of logEntry.awareActors) {
          const otherNpc = (draftW.entities || []).find(x => isCharacterEntity(x) && matchEntityRef(x, actorRef));
          if (!otherNpc || otherNpc.id === de.id || isPlayerEntity(otherNpc, draftW)) continue;
          const ev = evByActor.get(String(actorRef).trim()) || evByActor.get(otherNpc.name);
          if (!ev?.fact || !String(ev.fact).trim()) continue;
          const method = ['observed', 'told', 'inferred', 'rumor'].includes(ev?.method) ? ev.method : 'inferred';
          recordEntityKnowledge(otherNpc, { fact: clean(ev.fact, 200), source: clean(ev?.source || '幕后知情同步', 60), sourceEntityId: de.id, certainty: method, about: de.name, aboutId: de.id, floor });
        }
        for (const k of Array.isArray(out.knowledgeGained) ? out.knowledgeGained.slice(0, 4) : []) {
          if (k?.fact) recordEntityKnowledge(de, { fact: k.fact, source: k.source || '幕后经历', certainty: k.certainty || 'inferred', floor });
        }
        for (const rs of Array.isArray(out.relationSignals) ? out.relationSignals.slice(0, 4) : []) {
          if (rs?.target && rs?.signal) {
            const tgt = (draftW.entities || []).find(x => x.name === rs.target);
            updateRelationshipStanding(de, tgt?.id || null, rs.target, rs.signal, rs.evidence || '');
          }
        }

        recordCommitKey(draftW, commitKey);
        enforceWorldArrayCaps(draftW);
        if (Array.isArray(draftW.npcTheaterArchive) && draftW.npcTheaterArchive.length) {
          const mergedArchive = [...draftW.npcTheaterArchive, ...(Array.isArray(preservedHeavy.npcTheaterArchive) ? preservedHeavy.npcTheaterArchive : [])];
          if (mergedArchive.length > 1000) mergedArchive.length = 1000;
          draftW.npcTheaterArchive = mergedArchive;
        } else {
          draftW.npcTheaterArchive = preservedHeavy.npcTheaterArchive;
        }
        draftW.snapshots = preservedHeavy.snapshots;
        draftW.checkpoints = preservedHeavy.checkpoints;
        draftW.workflowRuns = preservedHeavy.workflowRuns;
        draftW.rejectedDrafts = preservedHeavy.rejectedDrafts;
        draftW.swipeCache = preservedHeavy.swipeCache;
        draftW.extractionCache = preservedHeavy.extractionCache;
        // Atomic swap into liveW + persist
        Object.assign(liveW, draftW);
        committedIds.add(snap.entityId);
        committedLog = logEntry;
        try {
          await saveWorld();
          logEntry.persisted = true;
        } catch (saveErr) {
          logEntry.persisted = false;
          unpersistedCount += 1;
          const msg = String(saveErr?.message || saveErr).slice(0, 160);
          saveWarnings.push({ entityId: snap.entityId, entityName: snap.entityName, error: msg });
          console.warn('[ORIGIN] saveWorld failed:', saveErr);
          const curW = getWorld();
          if (curW?.meta) curW.meta.lastSaveError = msg;
        }
        generated.push(logEntry);
      });
      return committedLog;
    };

    // Assemble final batch prompt and measure post-assembly token budget (compressing ONLY secondary history!)
    const buildBatchPromptMessages = (batchSnaps, compressSecondary = false) => {
      const sys = `你是 ORIGIN 的「NPC 幕后合批推演引擎」。你将在一次请求中为 ${batchSnaps.length} 位 NPC **分别独立**推演各自在当前时间窗口内的幕后自主行动。
核心铁律（必须严格遵守）：
1. **独立思考与信息隔离**：每位 NPC 只能基于 \`sharedPublicContext\` 与自身 \`targetNpc.knownFacts\` / \`recentOtherBackstage\` / \`hints\` 做决定；**严禁**将同批其他 NPC 的私密目标、小算盘或未公开行动泄露给另一位 NPC！
2. **禁止时间悖论**：同批 NPC 是同期独立决策，NPC B 绝不能提前知道同批 NPC A 本轮刚刚决定但尚未送达的行动。
3. **高主动性、合理耗时与冲突裁决**：${WORLD_BEHAVIOR_RULES.autonomy} 优先实质推进并用 initiatedInteractions（含 pursue|assist|seduce）主动互动，少用 routine。${WORLD_BEHAVIOR_RULES.offscreenTransit} ${WORLD_BEHAVIOR_RULES.conflictAdjudication}
4. **自适应篇幅**：日常 120~240 字，一般互动 200~380 字，重大转折 350~650 字；严禁写成所有人的集体汇总，必须逐人独立输出。
5. **严格 JSON 结构**：只输出单个 JSON 对象：
{"results":[{"entityId":"原样填回该NPC的entityId","name":"角色名","timeSpan":"开始→结束","endTimeLabel":"结束时间","perception":"in_scene|witnessed|predicted_or_sensed|informed|unseen","perceptionReason":"","goal":"","motive":"","schemes":"","affectedActors":[],"awareActors":[],"narrative":"该角色独立的幕后正文","mainChatBridge":"","stateUpdate":{"doing":"","mood":"","location":"","attire":"","publicGoal":"","nextStep":""},"knowledgeGained":[],"actionOutcome":"progressed|blocked|shifted|completed|waiting_with_reason|routine","waitReason":"","worldVisibility":"private|local|public","observableEffects":[],"initiatedInteractions":[],"awarenessEvidence":[],"planProgress":null,"initiativeResponses":[],"relationSignals":[]}]}`;

      const sharedPublicContext = {
        worldview: compressSecondary ? worldview.slice(0, 260) : worldview.slice(0, 600),
        worldAssets: compressSecondary
          ? { orgs: assets.orgs.slice(0, 4), locs: assets.locs.slice(0, 5), items: assets.items.slice(0, 4) }
          : assets,
        globalDirectives,
        backstageGuide,
        latestMainChatEndingAnchor: compressSecondary ? latestEndingAnchor.slice(-220) : latestEndingAnchor,
        recentChat: (compressSecondary ? msgs.slice(-2) : msgs).map(m => ({
          role: m.role,
          name: m.name,
          text: compressSecondary ? String(m.cleanText || '').slice(-300) : String(m.cleanText || '').slice(-600),
        })),
        worldTime: {
          worldTick: worldTickAnchor,
          chatRound: chatRoundAnchor,
          previousLatestTime: w.meta?.latestWorldTime || '尚未标注',
        },
      };

      // NEVER compress core goals, knownFacts, activePlans, openCommitments, hints, or pending initiatives!
      const npcs = batchSnaps.map(sp => ({
        entityId: sp.entityId,
        name: sp.entityName,
        targetNpc: sp.targetNpc,
        hints: sp.hints,
        npcGuide: sp.npcGuide,
        inSceneHint: sp.inSceneHint,
        strictTimeWindow: { start: sp.windowStart, prevEndFloor: sp.prevFloor, currentFloor: floor },
        recentOtherBackstage: compressSecondary
          ? sp.recentOtherBackstage.filter(x => x.relation === 'incoming_initiative').concat(sp.recentOtherBackstage.filter(x => x.relation !== 'incoming_initiative').slice(0, 2))
          : sp.recentOtherBackstage,
        spanChatSinceLastBackstage: compressSecondary ? sp.spanChat.slice(-2) : sp.spanChat.slice(-5),
        roster: compressSecondary ? sp.roster.filter(r => r.isTarget || r.isPlayer || r.location === sp.targetNpc.currentState?.location).slice(0, 6) : sp.roster.slice(0, 10),
      }));

      const userContent = compactJson({ sharedPublicContext, npcs });
      const messages = [
        { role: 'system', content: sys },
        { role: 'user', content: userContent },
      ];
      return { messages, estInputTokens: estimateBatchTokens(sys + '\n' + userContent) };
    };

    const matchSingleResultItem = (out, snap) => {
      if (!out || typeof out !== 'object') return null;
      if (Array.isArray(out.results)) {
        const items = out.results.filter(r => r && typeof r === 'object');
        if (!items.length) return null;
        // 1. Exact entityId match
        const byId = items.find(r => r.entityId && r.entityId === snap.entityId);
        if (byId) return byId;
        // 2. Exact name/entityName match (without conflicting entityId)
        const byName = items.find(r => (!r.entityId || r.entityId === snap.entityId) && (r.name === snap.entityName || r.entityName === snap.entityName));
        if (byName) return byName;
        // 3. Single-element fallback ONLY if it carries no conflicting identity
        if (items.length === 1) {
          const only = items[0];
          const conflictId = only.entityId && only.entityId !== snap.entityId;
          const conflictName = (only.name && only.name !== snap.entityName) || (only.entityName && only.entityName !== snap.entityName);
          if (!conflictId && !conflictName) return only;
        }
        return null;
      }
      const conflictId = out.entityId && out.entityId !== snap.entityId;
      const conflictName = (out.name && out.name !== snap.entityName) || (out.entityName && out.entityName !== snap.entityName);
      if (conflictId || conflictName) return null;
      return out;
    };

    const callSingleNpcSnapshot = async (snap) => {
      let built = buildBatchPromptMessages([snap], false);
      if (built.estInputTokens > batchCfg.inputTokenBudget) {
        built = buildBatchPromptMessages([snap], true);
      }
      if (built.estInputTokens > batchCfg.inputTokenBudget) {
        const bErr = new Error(`「${snap.entityName}」压缩次要历史后仍超过输入 Token 预算（估算 ${built.estInputTokens} > 上限 ${batchCfg.inputTokenBudget}），已安全终止避免超限`);
        bErr.code = 'BUDGET_EXCEEDED';
        throw bErr;
      }
      assertTaskNotAborted(wfTaskId);
      const out = await callModel('npc-theater', built.messages, {
        apiOverride,
        circuitScope: scope,
        target: isDedicated ? `${snap.entityName}-npc-api` : `${snap.entityName}-npc-fallback`,
        taskId: wfTaskId,
        priority,
        truncationRetry: false,
        telemetry,
      });
      return matchSingleResultItem(out, snap);
    };

    const compensationQueue = [];
    const isDegradableBatchError = (err) => {
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      return code === 'TRUNCATED' || code === 'TIMEOUT' || /HTTP 52[24]\b|JSON parse failed|截断|超时|timed out/i.test(msg);
    };

    const runBatchWithDegradation = async (batchSnaps, depth = 0, maxDepth = null) => {
      const pending = batchSnaps.filter(sp => !committedIds.has(sp.entityId));
      if (!pending.length) return;
      const effectiveMaxDepth = maxDepth != null ? maxDepth : Math.max(2, Math.ceil(Math.log2(Math.max(2, pending.length))));
      if (isTaskAborted(wfTaskId)) {
        const abErr = new Error('任务已取消');
        abErr.code = 'ABORTED';
        abErr.partialCount = generated.length;
        throw abErr;
      }

      // Single-NPC execution (also reached when isolated or degraded to size 1)
      if (pending.length === 1) {
        const sp = pending[0];
        try {
          const singleOut = await callSingleNpcSnapshot(sp);
          const hasValidBody = singleOut && typeof singleOut === 'object' && (String(singleOut.narrative || '').trim() || singleOut.stateUpdate);
          if (!hasValidBody) throw Error(`「${sp.entityName}」返回结果为空或格式无效`);
          await commitSingleNpcAtomically(sp, singleOut);
        } catch (err) {
          if (err?.code === 'ABORTED' || isTaskAborted(wfTaskId)) {
            if (!generated.length) throw err;
            const abErr = new Error(err.message || '请求已被用户取消');
            abErr.code = 'ABORTED';
            abErr.partialCount = generated.length;
            throw abErr;
          }
          failures.push({ entityId: sp.entityId, entityName: sp.entityName, error: String(err?.message || err).slice(0, 180) });
        }
        return;
      }

      // Post-assembly Token budget check -> compress secondary history -> pre-split if still over budget
      let built = buildBatchPromptMessages(pending, false);
      if (built.estInputTokens > batchCfg.inputTokenBudget) {
        built = buildBatchPromptMessages(pending, true);
      }
      if (built.estInputTokens > batchCfg.inputTokenBudget && pending.length > 1) {
        if (depth < effectiveMaxDepth) {
          batchSplits += 1;
          const mid = Math.ceil(pending.length / 2);
          await runBatchWithDegradation(pending.slice(0, mid), depth + 1, effectiveMaxDepth);
          await runBatchWithDegradation(pending.slice(mid), depth + 1, effectiveMaxDepth);
          return;
        }
        // Fallback safety: never send an over-budget multi-NPC batch; degrade directly to 1-NPC checks
        for (const sp of pending) {
          await runBatchWithDegradation([sp], depth + 1, effectiveMaxDepth);
        }
        return;
      }

      // Dynamic output max_tokens strictly bounded by user-configured maxTokens (hard ceiling!)
      const userHardMax = Math.max(256, Number(apiOverride?.maxTokens) || 5000);
      const batchMaxTokens = Math.min(userHardMax, Math.max(Math.min(userHardMax, 2400), pending.length * 1400));

      try {
        assertTaskNotAborted(wfTaskId);
        const batchOut = await callModel('npc-theater-batch', built.messages, {
          apiOverride: { ...apiOverride, maxTokens: batchMaxTokens },
          circuitScope: scope,
          target: isDedicated ? `npc-batch-${pending.length}` : `npc-batch-fallback-${pending.length}`,
          taskId: wfTaskId,
          priority,
          truncationRetry: false,
          telemetry,
        });
        assertTaskNotAborted(wfTaskId);

        const resArr = Array.isArray(batchOut?.results)
          ? batchOut.results
          : (Array.isArray(batchOut) ? batchOut : []);

        for (const sp of pending) {
          if (committedIds.has(sp.entityId)) continue;
          const matched = resArr.find(r => r && typeof r === 'object' && (r.entityId === sp.entityId || ((!r.entityId || r.entityId === sp.entityId) && (r.name === sp.entityName || r.entityName === sp.entityName))));
          const valid = matched && (countReadableChars(matched.narrative || '') >= 12 || (matched.stateUpdate && typeof matched.stateUpdate === 'object'));
          if (valid) {
            try {
              await commitSingleNpcAtomically(sp, matched);
            } catch (cErr) {
              if (cErr?.code === 'ABORTED' || isTaskAborted(wfTaskId)) throw cErr;
              compensationQueue.push({ snap: sp, reason: String(cErr?.message || cErr) });
            }
          } else {
            compensationQueue.push({ snap: sp, reason: '批次输出缺失或格式不完整' });
          }
        }
      } catch (bErr) {
        if (bErr?.code === 'ABORTED' || isTaskAborted(wfTaskId)) {
          if (!generated.length) throw bErr;
          const abErr = new Error(bErr.message || '请求已被用户取消');
          abErr.code = 'ABORTED';
          abErr.partialCount = generated.length;
          throw abErr;
        }
        // Bounded half-split degradation on TRUNCATED / 524 / 522 / TIMEOUT (dynamic maxDepth guarantees reaching 1-NPC!)
        if (isDegradableBatchError(bErr) && depth < effectiveMaxDepth && pending.length > 1) {
          batchSplits += 1;
          const mid = Math.ceil(pending.length / 2);
          await runBatchWithDegradation(pending.slice(0, mid), depth + 1, effectiveMaxDepth);
          await runBatchWithDegradation(pending.slice(mid), depth + 1, effectiveMaxDepth);
          return;
        }
        for (const sp of pending) {
          if (!committedIds.has(sp.entityId)) {
            failures.push({ entityId: sp.entityId, entityName: sp.entityName, error: String(bErr?.message || bErr).slice(0, 180) });
          }
        }
      }
    };

    const snapById = new Map(uncachedSnaps.map(sp => [sp.entityId, sp]));
    const plannedBatches = planNpcBatches(w, uncachedSnaps.map(sp => sp.entity), getSettings());
    for (const b of plannedBatches) {
      const bSnaps = b.entities.map(e => snapById.get(e.id)).filter(Boolean);
      await runBatchWithDegradation(bSnaps, 0);
    }

    // Single-NPC compensation pass (at most 1 retry per failed NPC using its ORIGINAL input snapshot)
    for (const item of compensationQueue) {
      const sp = item.snap;
      if (committedIds.has(sp.entityId)) continue;
      if (isTaskAborted(wfTaskId)) {
        const abErr = new Error('任务已取消');
        abErr.code = 'ABORTED';
        abErr.partialCount = generated.length;
        throw abErr;
      }
      batchCompensations += 1;
      try {
        const compOut = await callSingleNpcSnapshot(sp);
        const valid = compOut && typeof compOut === 'object' && (String(compOut.narrative || '').trim().length > 0 || compOut.stateUpdate);
        if (!valid) throw Error('单人补偿返回内容无效');
        await commitSingleNpcAtomically(sp, compOut);
      } catch (compErr) {
        if (compErr?.code === 'ABORTED' || isTaskAborted(wfTaskId)) {
          if (!generated.length) throw compErr;
          const abErr = new Error(compErr.message || '请求已被用户取消');
          abErr.code = 'ABORTED';
          abErr.partialCount = generated.length;
          throw abErr;
        }
        failures.push({ entityId: sp.entityId, entityName: sp.entityName, error: `单人补偿失败：${String(compErr?.message || compErr).slice(0, 150)}` });
      }
    }
  } else {
  for (const e of orderedTargets) {
   if (isTaskAborted(wfTaskId)) {
     const abErr = new Error('任务已取消');
     abErr.code = 'ABORTED';
     abErr.partialCount = generated.length;
     throw abErr;
   }
   try {
    const ai = e.profile?.aiParsed || {};
    const hints = getBackendHintsForEntity(w, e.id);
    const latestTwoText = msgs.slice(-2).map(m => m.cleanText || '').join('\n');
    const nameCandidates = [e.name, ...(Array.isArray(e.aliases) ? e.aliases : [])].map(x => String(x || '').trim()).filter(x => x.length >= 2);
    const inSceneHint = nameCandidates.some(n => latestTwoText.includes(n));
    const roster = buildNpcRosterSnapshot(w, e);
    const npcGuide = clean(w.npcBackstageGuides[e.id] || '', 600);
    // CRITICAL FIX: Per-NPC start time MUST come strictly from THIS NPC's last backstage log,
    // or '新剧情开始' if this NPC has never been run yet — NEVER from global w.meta.latestWorldTime
    // (which already equals the END of main chat and caused "最后时间 → 最后时间"!).
    // When replacing an explicit log card (重推) OR re-running at the exact same floor/swipe,
    // compute windowStart from the log *strictly older* than the overwritten entry so time never jumps forward
    // to the overwritten card's own endTimeLabel!
    let replaceIdx = -1;
    let replaceTargetLog = null;
    if (replaceLogId && targetEntityId === e.id) {
      replaceIdx = w.npcTheaterLogs.findIndex(l => l.id === replaceLogId && l.entityId === e.id);
      if (replaceIdx >= 0) replaceTargetLog = w.npcTheaterLogs[replaceIdx];
    } else {
      const sameAnchorIdx = w.npcTheaterLogs.findIndex(l =>
        l.entityId === e.id &&
        Number(l.endFloor) === floor &&
        (l.endSwipe == null || Number(l.endSwipe) === anchorSwipe)
      );
      if (sameAnchorIdx >= 0 && force) {
        replaceIdx = sameAnchorIdx;
        replaceTargetLog = w.npcTheaterLogs[sameAnchorIdx];
      }
    }
    const prevSelfLog = replaceTargetLog
      ? w.npcTheaterLogs.slice(replaceIdx + 1).find(l => l.entityId === e.id) || null
      : w.npcTheaterLogs.find(l => l.entityId === e.id) || null;
    const prevFloor = Number.isFinite(Number(prevSelfLog?.endFloor)) ? Number(prevSelfLog.endFloor) : null;
    const windowStart = prevSelfLog?.endTimeLabel
      ? clean(prevSelfLog.endTimeLabel, 80)
      : (replaceTargetLog?.windowStart ? clean(replaceTargetLog.windowStart, 80) : '新剧情开始');
    const allChatMsgs = chatMessages().filter(m => !m.hidden);
    const spanMsgs = prevFloor != null
      ? allChatMsgs.filter(m => Number(m.id) > prevFloor).slice(-16)
      : allChatMsgs.slice(-16);
    const findIncomingInitiativeForSelf = (item) => {
      const list = Array.isArray(item?.initiatedInteractions) ? item.initiatedInteractions : [];
      const hit = list.find(ix => ix?.target && ix?.observableSignal && matchEntityRef(e, ix.target));
      if (!hit) return null;
      return {
        action: clean(hit.action || 'contact', 32),
        observableSignal: clean(hit.observableSignal, 180),
      };
    };
    const isWorldPublic = (item) => {
      if (item?.worldVisibility) return item.worldVisibility === 'public';
      // Legacy fallback: NEVER treat player-only witnessed/informed logs as world-public!
      const pAware = item?.playerAwareness || item?.perception || '';
      if (pAware === 'witnessed' || pAware === 'informed') return false;
      return item?.visibility === 'public';
    };
    const classifyRelationToSelf = (item) => {
      // Check incoming_initiative BEFORE awareActors so a deceptive initiator's private narrative
      // NEVER leaks just because the target was also listed in awareActors!
      if (findIncomingInitiativeForSelf(item)) return 'incoming_initiative';
      const awareMatch = (item?.awareActors || []).some(r => matchEntityRef(e, r));
      if (awareMatch) return 'aware';
      const affectedMatch = (item?.affectedActors || []).some(r => matchEntityRef(e, r));
      if (affectedMatch) return 'affected_unaware';
      if (isWorldPublic(item)) return 'public';
      return 'secret_unrelated';
    };
    const batchIds = new Set(sameBatchEvents.map(x => x.id).filter(Boolean));
    const otherCandidates = [
      ...sameBatchEvents.filter(x => x.entityName !== e.name).map(x => ({ ...x, _batch: true })),
      ...w.npcTheaterLogs
        .filter(l => l.entityId !== e.id && !batchIds.has(l.id))
        .slice(0, 18)
        .map(l => ({
          id: l.id,
          entityId: l.entityId,
          entityName: l.entityName,
          timeSpan: l.timeSpan,
          endTimeLabel: l.endTimeLabel,
          visibility: l.visibility,
          worldVisibility: l.worldVisibility || '',
          playerAwareness: l.playerAwareness || l.perception || '',
          summary: clean(l.narrative, 320),
          stateSnapshot: clean(l.stateSnapshot || '', 120),
          observableEffects: Array.isArray(l.observableEffects) ? l.observableEffects : [],
          initiatedInteractions: Array.isArray(l.initiatedInteractions) ? l.initiatedInteractions : [],
          affectedActors: l.affectedActors || [],
          awareActors: l.awareActors || [],
          perception: l.perception,
          _batch: false,
        })),
    ];
    // Strict 3-layer epistemic projection: NEVER leak unrelated private backstage narratives!
    const findObservableEffectForSelf = (item) => {
      const list = Array.isArray(item?.observableEffects) ? item.observableEffects : [];
      const hit = list.find(fx => fx?.actor && fx?.effect && matchEntityRef(e, fx.actor));
      return hit ? clean(hit.effect, 160) : '';
    };
    const projected = [];
    for (const item of otherCandidates) {
      const rel = classifyRelationToSelf(item);
      if (rel === 'secret_unrelated') continue;
      if (rel === 'affected_unaware' && !findObservableEffectForSelf(item)) continue;
      projected.push({ ...item, _rel: rel });
    }
    projected.sort((a, b) => {
      const score = (x) => (x._rel === 'aware' ? 5 : x._rel === 'incoming_initiative' ? 4 : x._rel === 'affected_unaware' ? 3 : 1) + (x._batch ? 1 : 0);
      return score(b) - score(a);
    });
    const selfPendingInits = (w.pendingInitiatives || []).filter(pi =>
      (pi.status === 'pending' || pi.status === 'delivered_unresolved') &&
      (matchEntityRef(e, pi.targetId) || matchEntityRef(e, pi.targetName)) &&
      pi.fromId !== e.id
    );
    const seenInitSourceIds = new Set(
      projected.filter(x => x._rel === 'incoming_initiative' && x.id).map(x => x.id)
    );
    const queuedInitCards = selfPendingInits
      .filter(pi => !pi.sourceLogId || !seenInitSourceIds.has(pi.sourceLogId))
      .map(pi => ({
        id: pi.sourceLogId || pi.id,
        initiativeId: pi.id,
        entityId: pi.fromId || '',
        entityName: pi.fromName || '未知角色',
        timeSpan: pi.timeSpan || '',
        endTimeLabel: pi.endTimeLabel || '',
        relation: 'incoming_initiative',
        directedToYou: true,
        action: pi.action || 'contact',
        summary: clean(pi.observableSignal, 180),
        perception: 'unseen',
        fromQueue: true,
      }));
    const mappedProjected = projected.slice(0, 8).map(item => {
      if (item._rel === 'aware') {
        return {
          id: item.id || '',
          entityId: item.entityId || '',
          entityName: item.entityName,
          timeSpan: item.timeSpan,
          endTimeLabel: item.endTimeLabel,
          relation: 'aware',
          directedToYou: true,
          summary: clean(item.summary, 320),
          perception: item.perception,
        };
      }
      if (item._rel === 'incoming_initiative') {
        const init = findIncomingInitiativeForSelf(item);
        const qMatch = selfPendingInits.find(pi => pi.sourceLogId && pi.sourceLogId === item.id);
        return {
          id: item.id || '',
          initiativeId: qMatch?.id || '',
          entityId: item.entityId || '',
          entityName: item.entityName,
          timeSpan: item.timeSpan,
          endTimeLabel: item.endTimeLabel,
          relation: 'incoming_initiative',
          directedToYou: true,
          action: init?.action || 'contact',
          // Only expose observableSignal — NEVER leak initiator's hidden intent!
          summary: init?.observableSignal || '',
          perception: 'unseen',
        };
      }
      if (item._rel === 'affected_unaware') {
        // Hide actor identity & private motives — only objective effect reaches the target!
        return {
          id: item.id || '',
          entityId: '',
          entityName: '未知来源',
          timeSpan: item.timeSpan,
          endTimeLabel: item.endTimeLabel,
          relation: 'affected_unaware',
          directedToYou: true,
          summary: findObservableEffectForSelf(item),
          perception: 'unseen',
        };
      }
      return {
        id: item.id || '',
        entityId: item.entityId || '',
        entityName: item.entityName,
        timeSpan: item.timeSpan,
        endTimeLabel: item.endTimeLabel,
        relation: 'public',
        directedToYou: false,
        summary: clean((item.stateSnapshot && item.stateSnapshot !== '日常') ? item.stateSnapshot : item.summary, 180),
        perception: item.perception,
      };
    });
    const recentOtherBackstage = [...queuedInitCards, ...mappedProjected].slice(0, 10);
    const activePlans = (Array.isArray(w.plans) ? w.plans : [])
      .filter(p => (p.status === 'active' || p.status === 'blocked') && (matchEntityRef(e, p.ownerId) || matchEntityRef(e, p.owner)))
      .slice(0, 5)
      .map(p => ({ id: p.id || '', title: p.title, status: p.status, progress: Math.round(Number(p.progress) || 0), nextStep: p.nextStep || '', blocker: p.blocker || '' }));
    const openCommitments = (Array.isArray(w.commitments) ? w.commitments : [])
      .filter(c => ['open', 'active', 'delayed', 'pending'].includes(c.status) && (matchEntityRef(e, c.ownerId) || matchEntityRef(e, c.ownerName) || matchEntityRef(e, c.partnerName)))
      .slice(0, 5)
      .map(c => ({ owner: c.ownerName, partner: c.partnerName || '', content: clean(c.content, 100), status: c.status }));
    const fingerprint = fnv1a32(compactJson({
      id: e.id,
      floor,
      tail: recentChatText.slice(-300),
      time: w.meta?.latestWorldTime || '',
      guide: backstageGuide,
      npcGuide,
      windowStart,
      state: e.state || {},
      hints: hints.map(h => h.id || h.content),
      dirs: globalDirectives.map(d => d.id || d.content),
      plans: activePlans.map(p => `${p.id || p.title}:${p.progress}:${p.status}`),
      relatedEvents: recentOtherBackstage.map(x => ({
        id: x.id || '',
        who: x.entityName,
        rel: x.relation,
        h: fnv1a32(x.summary || ''),
      })),
    }));
    const cached = (!force && !replaceTargetLog) && w.npcTheaterLogs.find(l => l.entityId === e.id && l.contextHash === fingerprint && Number(l.charCount) >= 60);
    if (cached) {
      skippedCached += 1;
      generated.push(cached);
      continue;
    }

    const sys = `你是 ORIGIN 的「NPC 幕后引擎」。你的任务是补全**上一次幕后（或剧情开始）直到最新正文结束时间为止**的同步幕后剧情，**绝对不是往后预测未来剧情**！
必须严格遵守以下全部规则：
1. 【严格时间截止红线（最高铁律）】
   - 时间窗口：严格使用 user.strictTimeWindow.start → 最新正文结束时间（硬截止线！）。
   - **严禁把起始时间写成「最新正文结束时间」！** 你必须完整覆盖从 user.strictTimeWindow.start 一路推进到最新正文结束时间为止的经过（若 prevEndFloor 为 null，则从新剧情开头写到最新正文结尾）。
   - **强制对齐 latestMainChatEndingAnchor**：在 JSON 中先填写 endStateMatchCheck，确认结尾定格动作与最新正文最后几句 100% 一致；若本角色在正文结尾正在睡觉/拥抱/原地等待，幕后结尾**只能停在那一刻**！
   - **除非世界观明确允许预言/时空回溯，严禁描写任何发生在最新正文结束时间之后的剧情！**
   - 例如：若最新正文结束时该角色正躺在床上睡着或留在偏殿内，那么幕后结尾**必须仍停在睡着/留在偏殿的状态**，绝不允许提前醒来、穿衣、对话或出门离开！
2. 【按复杂度自适应篇幅（充实不注水）】narrative（独立幕后正文）根据事件价值控制长度：日常/简单过渡 **180~300 字**（写出画面、动作与神态，别敷衍）；有行动、互动或心理博弈 **300~550 字**；重要事件、冲突、转折或暗线推进 **500~900 字**。严禁空洞凑字数，每段都要有真实推进或细腻质感。
3. 【导向层级与多维驱动（严格优先级：总体导向 > 单独导向）】
   - **① 总体导向（最高优先级，全局约束）**：见 user.backstageGuide；
   - **② 该角色单独幕后导向（次级优先级，服从总体导向）**：见 user.npcGuide；
   - 若②与①有任何冲突，**必须无条件以①总体导向为准**，在不违背总体导向的前提下执行②单独导向！
   - 同时受角色自身目的（publicGoal / privateGoal）、深层动机与性格，以及绑定暗示（hints）与导演伏笔/氛围（globalDirectives，严格按【弱/中/强】强度与淡出规则）约束。
4. 【时间先后双向强制管制】
   - **正文先出现 / 在场同步（in_scene）**：正文强制管制幕后（\`governingRule: "main_controls_npc"\`），幕后严禁违背正文里主角与该角色已发生的动作和最终状态。
   - **幕后先发生且主角之后可观察/接触到（witnessed / predicted_or_sensed / informed / unseen确立客观结果）**：幕后强制管制正文（\`governingRule: "npc_controls_main"\`）。若幕后提前确立了可被主角观察到的行动，之后正文出现的对应内容**必须继承并保留幕后已经出现的动作，绝对保持、不可被打断或吃书**！
5. 【跨 NPC 幕后强关联 + 严格信息隔离】
   - 必须检查 \`recentOtherBackstage\`：如果其他 NPC 的幕后行动已经实质影响到本角色，本角色的幕后**必须作出真实反应与状态变化**！
   - 但在写完本角色行动后，务必严格区分：
     * \`affectedActors\`：客观上确实受到本次行动影响的人物姓名列表；
     * \`awareActors\`：当下**真正知情**的人物姓名列表（只有亲眼看见、被告知、远程传讯或当场察觉者才知情！没被告知的角色——包括主角或其他 NPC——必须保持信息隔离，绝不允许未卜先知！）。
   - 若遭到正文主角或他人被告知/远程控制打断，幕后与正文都必须受该打断影响。
6. 【高主动性自主意志 + 反磨洋工（活世界核心）】
   - **平衡且不限形式的自主行动（第一原则）**：角色不是原地等玩家的背景板。凡符合其性格、身份、处境与世界观的自主行动皆可自由发挥（不限于任何预设清单），但须保持自然分寸与节奏平衡——既不长期消极观望，也不为刷存在感强行制造过激冲突或失真闹剧（诸如追求心仪对象、私下感情发展/移情/NTR、主动帮扶、交易结盟、竞争复仇或日常私愿，均应顺应角色本心与真实动机自然发生，含对主角不利的行动）。
   - **拒绝敷衍原地踏步**：优先结合 targetNpc.activePlans、openCommitments 与自身私愿推进具体步骤，并积极通过 initiatedInteractions 主动联系/追求/帮扶/暧昧试探/拉拢/对抗其他 NPC，少用无实质进展的 routine。若已停滞（stagnantTicks >= 1），禁止只写“仍在考虑/观望”，必须采取实际行动、遇到真实阻碍或给出明确 waitReason。
   - **反编剧视角与个人线独立**：${WORLD_BEHAVIOR_RULES.autonomy}
   - **反瞬移、合理耗时与信息冲突裁决**：${WORLD_BEHAVIOR_RULES.offscreenTransit} ${WORLD_BEHAVIOR_RULES.conflictAdjudication}
   - **导演暗示必须经由角色性格过滤**：同一暗示对不同性格的角色会产生不同反应（多疑者调查、谨慎者观望、坦率者直问、冷漠者暂缓），绝不能机械服从暗示而失去角色本色。
7. 【关联性标记】只要 \`perception !== "unseen"\` 或角色在近期正文出场，\`relatedToMainChat\` 必须为 \`true\`；只有完全在场外且未受无关正文影响时才为 \`false\`。
8. 只输出单个合法 JSON 对象：
{
  "relatedToMainChat": true,
  "timeSpan": "起始时间 → 结束时间（时长）",
  "endTimeLabel": "最新正文结束时间",
  "endStateMatchCheck": "写正文前先核对：最新正文结尾锚点（latestMainChatEndingAnchor）里本角色确切停在什么动作/姿势/地点？本段幕后结尾必须严格停在这里，绝不提前醒来/起身/出门/说后续台词！",
  "perception": "in_scene|witnessed|predicted_or_sensed|informed|unseen",
  "perceptionReason": "一句话说明主角为何看见/察觉/预测/被告知，或为何完全不知情",
  "governingRule": "main_controls_npc|npc_controls_main",
  "goal": "本段核心目的",
  "motive": "深层动机",
  "schemes": "心里的小算盘 / 隐秘权衡",
  "capabilityCheck": "耗时、境界/灵能/能力边界与效果判定",
  "affectedActors": ["客观上受到本段幕后行动影响的角色名"],
  "awareActors": ["当下真正知情的角色名（严格信息隔离，未获知者严禁列入）"],
  "links": ["关联人物/势力/物品及具体牵连"],
  "narrative": "按复杂度 180~900 字（日常 180~300 / 互动 300~550 / 冲突转折 500~900）、严格截止至正文结束时间的幕后正文",
  "mainChatBridge": "仅当 perception 不是 unseen 时填写 1~2 句正文衔接或动作锁定提示；若 perception 为 unseen 必须留空字符串",
  "stateUpdate": {"doing":"","mood":"","location":"","attire":"当前服装穿搭(简洁描述，无变化可留空)","publicGoal":"","nextStep":""},
  "knowledgeGained": [{"fact":"","source":"","certainty":"observed|told|inferred|rumor"}],
  "actionOutcome": "progressed|blocked|shifted|completed|waiting_with_reason|routine",
  "waitReason": "仅当 waiting_with_reason 时填写具体等待原因，否则留空",
  "worldVisibility": "private|local|public（严格区分：仅世界范围人人皆知时才填 public，玩家目击或私下得知均不得填 public）",
  "observableEffects": [{"actor":"受影响但不知情的角色名","effect":"仅写对方实际感受到的客观异常/变化，禁含你的身份与真实动机"}],
  "initiatedInteractions": [{"target":"主动接触/针对的NPC名","action":"contact|pursue|assist|seduce|negotiate|trade|deceive|warn|spy|collaborate|confront","intent":"你的真实意图（不会直接泄露给对方）","observableSignal":"对方能实际察觉的动作/口信/异动"}],
  "awarenessEvidence": [{"actor":"其他知情角色名","method":"observed|told|inferred|rumor","fact":"对方实际得知的客观事实（禁含你的私人算计）","source":"信息来源"}],
  "planProgress": {"id":"优先填 activePlans 中的 id，没有再填 title","title":"计划标题","delta":10,"status":"active|blocked|completed","reason":"进度变化或受阻原因"},
  "initiativeResponses": [{"initiativeId":"对应 incoming_initiative 的 initiativeId","reaction":"accept|reject|misunderstand|counter|exploit|ignore","note":"应对方式简述"}],
  "relationSignals": [{"target":"","signal":"hostile|betray|distrust|conflict|warm|trust|cooperate","evidence":""}]
}`;

    const userPayload = {
      worldview,
      worldAssets: assets,
      globalDirectives,
      backstageGuide,
      recentChat: msgs,
      worldTime: {
        worldTick: Number(w.tick) || 0,
        chatRound: Number(w.chatRound) || 0,
        previousLatestTime: w.meta?.latestWorldTime || '尚未标注',
        stagnantTicks: Number(e.stagnantTicks) || 0,
        waitingTicks: Number(e.waitingTicks) || 0,
        ...(Number(e.waitingTicks) >= 1 ? { waitCheckAlert: `已连续等待 ${Number(e.waitingTicks)} 轮（原因：${e.lastWaitReason || '未说明'}），请核实等待条件是否依然成立，否则立即转入替代行动或重新规划` } : {}),
        ...(Number(e.stagnantTicks) >= 1 ? { antiStallAlert: `已连续 ${Number(e.stagnantTicks)} 轮无实质推进，本轮请主动采取具体行动（追求/帮扶/推进计划/互动/私事等）或明确说明阻碍` } : {}),
        weakNameMentionHint: inSceneHint,
        inSceneRule: '仅作弱参考：名字被提及不等于真在现场，请结合角色 location、对话对象与正文上下文判定 perception', 
      },
      targetNpc: {
        name: e.name,
        role: e.identity?.storyRole || '',
        worldAttributes: ai.worldAttributes || ai.core?.worldAttributes || '',
        bio: ai.core?.oneLine || e.profile?.description || '',
        traits: [...(ai.personality?.surfaceTraits || []), ...(ai.personality?.deepTraits || [])],
        values: ai.personality?.values || [],
        fears: ai.personality?.fears || [],
        contradictions: ai.personality?.contradictions || '',
        skills: ai.behavior?.skills || [],
        speechStyle: ai.behavior?.speechStyle || '',
        currentState: e.state || {},
        lastState: e.lastState || null,
        knownFacts: (e.knowledge || []).slice(-10).map(k => ({ fact: k.fact, certainty: k.certainty })),
        relationships: (e.relationships || []).slice(-8),
        activePlans,
        openCommitments,
      },
      npcGuide,
      guidePrecedence: '总体导向 > 单独导向',
      strictTimeWindow: {
        start: windowStart,
        prevEndFloor: prevFloor,
        currentFloor: floor,
        hardEnd: '最新正文结束时间（严禁越过，也严禁写成最后时间→最后时间！）',
      },
      spanChatSinceLastBackstage: spanMsgs.map(m => { const t = stripPromptNoise(m.text || ''); const sp = m.role === 'user' ? (m.name ? `玩家(${m.name})` : '玩家') : '[正文回复]'; return `${sp}: ${t.length > 700 ? `…${t.slice(-700)}` : t}`; }),
      latestMainChatEndingAnchor: latestEndingAnchor,
      recentOtherBackstage,
      hints,
      roster,
    };

    assertTaskNotAborted(wfTaskId);
    const out = await callModel('npc-theater', [
      { role: 'system', content: sys },
      { role: 'user', content: JSON.stringify(userPayload) },
    ], {
      apiOverride,
      circuitScope: scope,
      target: isDedicated ? 'npc-theater-api' : 'npc-theater-fallback',
      taskId: wfTaskId,
      priority,
      telemetry,
    });
    assertTaskNotAborted(wfTaskId);

    const validPerceptions = ['in_scene', 'witnessed', 'predicted_or_sensed', 'informed', 'unseen'];
    let perception = validPerceptions.includes(out.perception)
      ? out.perception
      : 'unseen';
    const rawAware = Array.isArray(out.awareActors) ? out.awareActors.map(x => clean(x, 40)).filter(Boolean) : [];
    const pName = String(w.meta?.player?.name || '').trim();
    const playerAware = rawAware.some(n => (pName && n === pName) || /^(主角|玩家|user|<user>|\{\{user\}\})$/i.test(n));
    // Code-level epistemic safeguard: witnessed/informed require explicit player awareness — weak name mention NEVER bypasses!
    if ((perception === 'witnessed' || perception === 'informed') && !playerAware) {
      perception = 'unseen';
    }
    const validWorldVis = ['private', 'local', 'public'];
    const worldVisibility = validWorldVis.includes(out.worldVisibility) ? out.worldVisibility : 'private';
    const initiatedInteractions = Array.isArray(out.initiatedInteractions)
      ? out.initiatedInteractions
          .filter(ix => ix?.target && ix?.observableSignal)
          .map(ix => ({
            target: clean(ix.target, 40),
            action: INITIATIVE_ACTIONS.includes(ix.action) ? ix.action : 'contact',
            intent: clean(ix.intent || '', 160),
            observableSignal: clean(ix.observableSignal, 180),
          }))
          .slice(0, 3)
      : [];
    const governingRule = (perception === 'in_scene') ? 'main_controls_npc' : 'npc_controls_main';
    let narrative = clean(out.narrative, 4500);
    let charCount = countReadableChars(narrative);

    // Empty/truncated stub guard (<80 chars): run one targeted polish pass only if first draft is abnormally short
    let expandedRetry = false;
    if (charCount < 60) {
      try {
        assertTaskNotAborted(wfTaskId);
        const expOut = await callModel('npc-theater-expand', [
          { role: 'system', content: '你是 NPC 幕后补全器。当前草稿过短，请在不改变既定事实、时间区间与感知判定的前提下，将其补全为至少 120~240 字、自然完整的独立幕后正文（严禁注水）。只输出 JSON：{"narrative":"补全后的正文"}' },
          { role: 'user', content: compactJson({ npc: e.name, timeSpan: out.timeSpan, perception, goal: out.goal, schemes: out.schemes, draft: narrative }) },
        ], {
          apiOverride,
          circuitScope: scope,
          temperature: 0.75,
          maxTokens: 2500,
          target: `${e.name}-expand`,
          taskId: wfTaskId,
          priority,
          telemetry,
        });
        const expText = clean(expOut?.narrative || '', 4500);
        if (countReadableChars(expText) > charCount) {
          narrative = expText;
          charCount = countReadableChars(narrative);
          expandedRetry = true;
        }
      } catch (expErr) {
        if (expErr?.code === 'ABORTED' || isTaskAborted(wfTaskId)) throw expErr;
        /* keep original narrative if expansion fails */
      }
    }
    const rawEnd = clean(out.endTimeLabel || '', 80);
    const endTimeLabel = (!rawEnd || /最新正文结束时间/.test(rawEnd))
      ? clean(w.meta?.latestWorldTime || `第 ${Number(w.chatRound) || 0} 轮结束`, 80)
      : rawEnd;
    let timeSpan = clean(out.timeSpan || `${windowStart} → ${endTimeLabel}`, 120);
    if (!timeSpan.includes('→') || (windowStart !== endTimeLabel && timeSpan.startsWith(endTimeLabel))) {
      timeSpan = `${windowStart} → ${endTimeLabel}`;
    }

    if (out.endTimeLabel) {
      w.meta ||= {};
      w.meta.latestWorldTime = endTimeLabel;
    }

    const su = out.stateUpdate || {};
    const moodSnapshot = clean(su.mood || e.state?.mood || '平静', 32);
    const stateSnapshot = clean(su.doing || e.state?.doing || '日常', 90);
    const locationSnapshot = clean(su.location || e.state?.location || '未知', 60);

    const logEntry = {
      id: uid('th'),
      entityId: e.id,
      entityName: e.name,
      at: now(),
      tick: Number(w.tick) || 0,
      chatRound: Number(w.chatRound) || 0,
      apiUsed: isDedicated ? `独立API(${model})` : `主API(${model})`,
      relatedToMainChat: Boolean(perception !== 'unseen'),
      timeSpan,
      windowStart,
      endFloor: floor,
      endSwipe: anchorSwipe,
      npcGuideUsed: npcGuide,
      endTimeLabel,
      endStateMatchCheck: clean(out.endStateMatchCheck || '', 260),
      perception,
      playerAwareness: perception,
      worldVisibility,
      visibility: worldVisibility === 'public' ? 'public' : (perception === 'unseen' ? 'offscreen_secret' : 'in_scene'),
      perceptionReason: clean(out.perceptionReason || '', 220),
      governingRule,
      moodSnapshot,
      stateSnapshot,
      locationSnapshot,
      goal: clean(out.goal || e.state?.publicGoal || '', 240),
      motive: clean(out.motive || '', 300),
      schemes: clean(out.schemes || '', 400),
      capabilityCheck: clean(out.capabilityCheck || '', 300),
      affectedActors: Array.isArray(out.affectedActors) ? out.affectedActors.map(x => clean(x, 40)).filter(Boolean).slice(0, 8) : [],
      awareActors: Array.isArray(out.awareActors) ? out.awareActors.map(x => clean(x, 40)).filter(Boolean).slice(0, 8) : [],
      observableEffects: Array.isArray(out.observableEffects)
        ? out.observableEffects
            .filter(fx => fx?.actor && fx?.effect)
            .map(fx => ({ actor: clean(fx.actor, 40), effect: clean(fx.effect, 160) }))
            .slice(0, 6)
        : [],
      initiatedInteractions,
      links: Array.isArray(out.links) ? out.links.map(x => clean(x, 160)).filter(Boolean).slice(0, 6) : [],
      narrative,
      charCount,
      contextHash: fingerprint,
      expandedRetry,
      actionOutcome: ['progressed', 'blocked', 'shifted', 'completed', 'waiting_with_reason', 'routine'].includes(out.actionOutcome) ? out.actionOutcome : 'routine',
      waitReason: clean(out.waitReason || '', 160),
      mainChatBridge: perception === 'unseen' ? '' : clean(out.mainChatBridge || '', 320),
    };

    await withWorldCommitLock(async () => {
    assertTaskNotAborted(wfTaskId);
    if (isChatChanged()) throw Error('聊天已切换，已阻止旧任务写入');
    const commitKey = `npc:${wfTaskId}:${e.id}`;
    if (committedIds.has(e.id) || hasCommitKey(w, commitKey)) return;
    let replacedInPlace = false;
    if (replaceTargetLog) {
      const liveIdx = w.npcTheaterLogs.findIndex(l => l.id === replaceTargetLog.id);
      if (liveIdx >= 0) {
        logEntry.id = replaceTargetLog.id;
        logEntry.replacedAt = now();
        w.npcTheaterLogs[liveIdx] = logEntry;
        // Remove stale pending initiatives spawned by the overwritten draft so no ghost duplicates remain
        w.pendingInitiatives = (w.pendingInitiatives || []).filter(pi => pi?.sourceLogId !== replaceTargetLog.id);
        replacedInPlace = true;
      }
    }
    if (!replacedInPlace) {
      w.npcTheaterLogs.unshift(logEntry);
    }
    // Long-test preservation: keep 10 active logs per NPC (300 active total) and MOVE older ones
    // to w.npcTheaterArchive (up to 1000 archived) so past backstage history is NEVER silently lost!
    w.npcTheaterArchive ||= [];
    const selfCount = w.npcTheaterLogs.filter(x => x.entityId === e.id).length;
    if (selfCount > 10) {
      let seen = 0;
      const keep = [];
      for (const item of w.npcTheaterLogs) {
        if (item.entityId === e.id && ++seen > 10) {
          w.npcTheaterArchive.unshift({ ...item, archivedAt: now() });
        } else {
          keep.push(item);
        }
      }
      w.npcTheaterLogs = keep;
    }
    if (w.npcTheaterLogs.length > 300) {
      const overflow = w.npcTheaterLogs.splice(300);
      w.npcTheaterArchive.unshift(...overflow.map(x => ({ ...x, archivedAt: now() })));
    }
    if (w.npcTheaterArchive.length > 1000) {
      w.npcTheaterArchive.length = 1000;
    }
    generated.push(logEntry);
    sameBatchEvents.push({
      id: logEntry.id,
      entityId: logEntry.entityId,
      entityName: logEntry.entityName,
      timeSpan: logEntry.timeSpan,
      endTimeLabel: logEntry.endTimeLabel,
      visibility: logEntry.visibility,
      worldVisibility: logEntry.worldVisibility,
      playerAwareness: logEntry.playerAwareness,
      stateSnapshot: logEntry.stateSnapshot,
      observableEffects: logEntry.observableEffects,
      initiatedInteractions: logEntry.initiatedInteractions,
      summary: clean(logEntry.narrative, 320),
      affectedActors: logEntry.affectedActors,
      awareActors: logEntry.awareActors,
      perception: logEntry.perception,
    });

    // Mark delivered / responded pendingInitiatives targeting THIS NPC
    const respMap = new Map();
    for (const ir of Array.isArray(out.initiativeResponses) ? out.initiativeResponses : []) {
      const idKey = String(ir?.initiativeId || '').trim();
      if (idKey) respMap.set(idKey, ir);
    }
    const validReactions = ['accept', 'reject', 'misunderstand', 'counter', 'exploit', 'ignore'];
    for (const pi of selfPendingInits) {
      const ir = respMap.get(pi.id);
      if (ir && validReactions.includes(ir.reaction)) {
        pi.status = 'responded';
        pi.reaction = ir.reaction;
        pi.responseNote = clean(ir.note || '', 160);
      } else {
        pi.unresolvedTicks = (Number(pi.unresolvedTicks) || 0) + 1;
        pi.status = pi.unresolvedTicks >= 2 ? 'delivered' : 'delivered_unresolved';
      }
      pi.handledAt = now();
      pi.handledFloor = floor;
    }

    // Enqueue newly initiated interactions into w.pendingInitiatives so archiving logs NEVER loses them!
    for (const ix of initiatedInteractions) {
      const tgtEnt = (w.entities || []).find(x => x.status !== 'dead' && matchEntityRef(x, ix.target));
      w.pendingInitiatives.push({
        id: uid('ini'),
        fromId: e.id,
        fromName: e.name,
        targetId: tgtEnt?.id || '',
        targetName: tgtEnt?.name || ix.target,
        action: ix.action,
        observableSignal: ix.observableSignal,
        sourceLogId: logEntry.id,
        timeSpan: logEntry.timeSpan,
        endTimeLabel: logEntry.endTimeLabel,
        createdFloor: floor,
        createdTick: Number(w.tick) || 0,
        at: now(),
        status: 'pending',
      });
    }
    if (w.pendingInitiatives.length > 120) {
      w.pendingInitiatives = trimInitiatives(w.pendingInitiatives, 120);
    }
    enforceWorldArrayCaps(w);

    // Sync concise live state back to entity (respecting manual locks; NEVER touching e.profile!)
    const prevLoc = e.state?.location || '';
    const prevDoing = e.state?.doing || '';
    for (const k of ['doing', 'mood', 'location', 'attire', 'publicGoal', 'nextStep']) {
      const val = clean(su[k], k === 'publicGoal' ? 200 : 140);
      if (val && !isFieldLocked(e, `state.${k}`)) {
        e.state ||= {};
        e.state[k] = val;
      }
    }
    if (e.state?.publicGoal && !isFieldLocked(e, 'state.publicGoal')) e.state.goal = e.state.publicGoal;
    // Close the personal action loop: match active/blocked plans by ID first (never overwrite completed!)
    let planMoved = false;
    const pp = out.planProgress;
    if (pp && (String(pp.id || '').trim() || String(pp.title || '').trim())) {
      const ppId = String(pp.id || '').trim();
      const ppTitle = String(pp.title || '').trim();
      const ownOpenPlans = (Array.isArray(w.plans) ? w.plans : []).filter(p =>
        (p.status === 'active' || p.status === 'blocked') &&
        (matchEntityRef(e, p.ownerId) || matchEntityRef(e, p.owner))
      );
      let targetPlan = null;
      if (ppId) {
        targetPlan = ownOpenPlans.find(p => p.id === ppId) || null;
      } else if (ppTitle) {
        const titleMatches = ownOpenPlans.filter(p => String(p.title || '').trim() === ppTitle);
        if (titleMatches.length === 1) targetPlan = titleMatches[0];
      }
      if (targetPlan) {
        const prevProg = Math.round(Number(targetPlan.progress) || 0);
        const prevStatus = targetPlan.status;
        const delta = Number(pp.delta);
        if (Number.isFinite(delta) && delta !== 0) {
          targetPlan.progress = Math.max(0, Math.min(100, prevProg + Math.max(-30, Math.min(40, delta))));
        }
        if (['active', 'blocked', 'completed'].includes(pp.status)) {
          targetPlan.status = pp.status;
          if (pp.status === 'completed') targetPlan.progress = 100;
        }
        const progChanged = Math.round(Number(targetPlan.progress) || 0) !== prevProg;
        const statusChanged = targetPlan.status !== prevStatus;
        if (progChanged || statusChanged) {
          targetPlan.updatedAt = now();
          targetPlan.history = Array.isArray(targetPlan.history) ? targetPlan.history : [];
          targetPlan.history.push({
            at: now(),
            tick: Number(w.tick) || 0,
            fromProgress: prevProg,
            toProgress: Math.round(Number(targetPlan.progress) || 0),
            status: targetPlan.status,
            reason: clean(pp.reason || logEntry.stateSnapshot || '', 120),
            sourceLogId: logEntry.id,
          });
          if (targetPlan.history.length > 12) targetPlan.history = targetPlan.history.slice(-12);
          // Only real progress or completion counts as moving the plan forward (NOT active->blocked!)
          if (progChanged || targetPlan.status === 'completed') planMoved = true;
        }
      }
    }
    const stateMoved = ((e.state?.doing || '') !== prevDoing) || ((e.state?.location || '') !== prevLoc);
    const outcome = logEntry.actionOutcome;
    const clearWaitState = () => {
      e.waitingTicks = 0;
      e.lastWaitReason = '';
      if (e.state?.waitReason) delete e.state.waitReason;
    };
    if (outcome === 'waiting_with_reason' && logEntry.waitReason) {
      e.state ||= {};
      e.state.waitReason = logEntry.waitReason;
      const sameReason = Boolean(e.lastWaitReason && e.lastWaitReason === logEntry.waitReason);
      e.waitingTicks = sameReason ? Math.min(20, (Number(e.waitingTicks) || 0) + 1) : 1;
      e.lastWaitReason = logEntry.waitReason;
      // 3rd+ consecutive wait with same reason forces anti-stall re-planning
      if (sameReason && e.waitingTicks >= 3) {
        e.stagnantTicks = Math.min(20, (Number(e.stagnantTicks) || 0) + 1);
      }
    } else if (outcome === 'progressed' || outcome === 'completed' || planMoved || (outcome === 'shifted' && stateMoved)) {
      e.lastState = { location: prevLoc, doing: prevDoing, tick: Number(w.tick) || 0 };
      e.stagnantTicks = 0;
      clearWaitState();
    } else if (outcome === 'blocked') {
      clearWaitState();
      if (stateMoved) {
        e.lastState = { location: prevLoc, doing: prevDoing, tick: Number(w.tick) || 0 };
      } else {
        e.stagnantTicks = Math.min(20, (Number(e.stagnantTicks) || 0) + 1);
      }
    } else {
      clearWaitState();
      e.stagnantTicks = Math.min(20, (Number(e.stagnantTicks) || 0) + 1);
    }

    // Automatic cross-NPC awareness propagation using awarenessEvidence (NEVER leaks private schemes!)
    const evList = Array.isArray(out.awarenessEvidence) ? out.awarenessEvidence : [];
    const evByActor = new Map();
    for (const ev of evList) {
      if (ev?.actor && ev?.fact) evByActor.set(String(ev.actor).trim(), ev);
    }
    for (const actorRef of logEntry.awareActors) {
      const otherNpc = findNpcByRef(actorRef);
      if (!otherNpc || otherNpc.id === e.id || isPlayerEntity(otherNpc, w)) continue;
      const ev = evByActor.get(String(actorRef).trim()) || evByActor.get(otherNpc.name);
      if (!ev?.fact || !String(ev.fact).trim()) continue; // Strict gate: never propagate private prose without explicit evidence!
      const method = ['observed', 'told', 'inferred', 'rumor'].includes(ev?.method) ? ev.method : 'inferred';
      const factText = clean(ev.fact, 200);
      recordEntityKnowledge(otherNpc, {
        fact: factText,
        source: clean(ev?.source || '幕后知情同步', 60),
        sourceEntityId: e.id,
        certainty: method,
        about: e.name,
        aboutId: e.id,
        floor,
      });
    }
    for (const k of Array.isArray(out.knowledgeGained) ? out.knowledgeGained.slice(0, 4) : []) {
      if (k?.fact) recordEntityKnowledge(e, { fact: k.fact, source: k.source || '幕后经历', certainty: k.certainty || 'inferred', floor });
    }
    for (const rs of Array.isArray(out.relationSignals) ? out.relationSignals.slice(0, 4) : []) {
      if (rs?.target && rs?.signal) {
        const tgt = w.entities.find(x => x.name === rs.target);
        updateRelationshipStanding(e, tgt?.id || null, rs.target, rs.signal, rs.evidence || '');
      }
    }
    recordCommitKey(w, commitKey);
    committedIds.add(e.id);
    // Persist incrementally after each NPC so mobile refresh/app-switch NEVER loses completed logs!
    try {
      await saveWorld();
      logEntry.persisted = true;
    } catch (saveErr) {
      logEntry.persisted = false;
      unpersistedCount += 1;
      const msg = String(saveErr?.message || saveErr).slice(0, 160);
      saveWarnings.push({ entityId: e.id, entityName: e.name, error: msg });
      console.warn('[ORIGIN] saveWorld failed:', saveErr);
      const curW = getWorld();
      if (curW?.meta) curW.meta.lastSaveError = msg;
    }
    });
   } catch (npcErr) {
     if (npcErr?.code === 'ABORTED' || isTaskAborted(wfTaskId)) {
       if (!generated.length) throw npcErr;
       const abErr = new Error(npcErr.message || '请求已被用户取消');
       abErr.code = 'ABORTED';
       abErr.partialCount = generated.length;
       throw abErr;
     }
     failures.push({ entityId: e.id, entityName: e.name, error: String(npcErr?.message || npcErr).slice(0, 180) });
     console.warn(`[ORIGIN] NPC 幕后推演跳过「${e.name}」:`, npcErr);
   }
  }

  }

  if (!generated.length && failures.length) {
    throw Error(failures[0].error);
  }
  assertTaskNotAborted(wfTaskId);
  const baselineCalls = Math.max(0, orderedTargets.length - skippedCached);
  const actualRequests = telemetry.httpRequests;
  const savedCalls = Math.max(0, baselineCalls - actualRequests);
  const savedPct = baselineCalls > 0 ? Math.round((savedCalls / baselineCalls) * 100) : 0;
  const ledger = {
    type: 'npc',
    mode: useSmartBatch ? batchCfg.mode : 'step',
    batched: useSmartBatch,
    baselineCalls,
    actualRequests,
    retries: telemetry.retries || 0,
    splits: batchSplits,
    compensations: batchCompensations,
    committedCount: Math.max(0, generated.length - skippedCached),
    failedCount: failures.length,
    usageTokens: telemetry.usageReported ? telemetry.usageTokens : null,
    savedCalls,
    savedPct,
  };
  await withWorldCommitLock(async () => {
    assertTaskNotAborted(wfTaskId);
    if (isChatChanged()) return;
    const liveW = getWorld();
    if (liveW?.meta) liveW.meta.lastBatchLedger = { at: now(), ...ledger };
    const tokenNote = ledger.usageTokens != null ? `，实耗 ${ledger.usageTokens} Token` : '，Token 未提供';
    const ledgerNote = useSmartBatch
      ? `（合批账本：原预计 ${baselineCalls} 次 → 实际 ${actualRequests} 次，省 ${savedPct}%${batchCompensations ? `，补偿 ${batchCompensations} 次` : ''}${tokenNote}）`
      : `（${isDedicated ? '独立API' : '主API回退'}）`;
    audit(liveW || w, 'npc-theater-run', `推演 ${generated.length - skippedCached} 名新 NPC 幕后，复用缓存 ${skippedCached} 名，跳过失败 ${failures.length} 名${unpersistedCount ? `，未持久化 ${unpersistedCount} 条` : ''}${ledgerNote}`);
    try {
      await saveWorld();
      if (liveW?.meta) liveW.meta.lastSaveError = '';
      // If final save succeeded, previously unpersisted in-memory logs are now safely persisted!
      if (unpersistedCount > 0) {
        for (const lg of generated) if (lg.persisted === false) lg.persisted = true;
        unpersistedCount = 0;
        saveWarnings.length = 0;
      }
    } catch (saveErr) {
      const msg = String(saveErr?.message || saveErr).slice(0, 160);
      console.warn('[ORIGIN] final saveWorld failed:', saveErr);
      if (liveW?.meta) liveW.meta.lastSaveError = msg;
      saveWarnings.push({ entityId: '', entityName: '全局审计/账本', error: msg });
    }
  });
  const persistedCount = generated.filter(lg => lg.persisted !== false).length;
  unpersistedCount = generated.filter(lg => lg.persisted === false).length;
  const finalSaveFailed = saveWarnings.some(wItem => !wItem.entityId);
  return { count: generated.length, persistedCount, unpersistedCount, finalSaveFailed, saveWarnings, skippedCached, failures, logs: generated, selectionMeta, isDedicated, model, ledger };
  } finally {
    endTask(wfTaskId);
  }
}

export function deleteTheaterLog(w, logId) {
  if (!w?.npcTheaterLogs) return false;
  const idx = w.npcTheaterLogs.findIndex(x => x.id === logId);
  if (idx < 0) return false;
  w.npcTheaterLogs.splice(idx, 1);
  return true;
}
