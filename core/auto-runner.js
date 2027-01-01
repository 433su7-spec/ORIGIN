import { getWorld, getCtx, getSettings, saveWorld, now, withWorldCommitLock } from './store.js';
import { countAssistantMessages, chatMessages, stripPromptNoise, looksLikeErrorReply } from './adapter.js';
import { simulateWorld } from './engine.js';
import { runNpcTheater } from './npc-theater.js';
import { resolveStageRouting } from './director.js';
import { getAutoDirector, getActiveRejected, runAutoDirector, applyAutoDirectorResult, dedupAndSanitizeProposals, charOverlapRatio } from './auto-director.js';
import { isSameScopeLocation, resolveVisibility } from './knowledge-access.js';
import { getCircuitState, createTaskId, beginTask, endTask, assertTaskNotAborted, isTaskAborted } from './llm.js';

/**
 * Dual-channel isolated auto-runner (clean-room design inspired by Auto-Rewrite-Studio's
 * mvu-defer/stream-guard and st-npc-life's async post-reply hooks).
 *
 * - Channel A (`world`): 世界总览 / 导演与暗示 / 世界要素 / 计划与行动 / 事件与因果 / 认知与传闻
 *   Uses unified main API (`circuitScope: 'main'`).
 * - Channel B (`npc`): NPC 幕后 (`runNpcTheater`)
 *   Uses independent NPC API when enabled (`circuitScope: 'npc'`).
 *
 * Both channels are strictly isolated in locks, intervals, watermarks, errors, and circuit breakers,
 * while freely reading each other's latest persisted world state.
 */

const withCommitLock = withWorldCommitLock;

const state = {
  world: { running: false, taskId: null, lastRunAt: '', lastError: '', lastSource: '', timer: null },
  npc: { running: false, taskId: null, lastRunAt: '', lastError: '', lastSource: '', timer: null },
  director: { running: false, taskId: null, lastRunAt: '', lastError: '', lastSkipReason: '', lastSkipAt: '', lastSource: '', lastFloor: -1, timer: null },
};

export function getAutoRunStatus() {
  return {
    world: {
      running: state.world.running,
      lastRunAt: state.world.lastRunAt,
      lastError: state.world.lastError,
    },
    npc: {
      running: state.npc.running,
      lastRunAt: state.npc.lastRunAt,
      lastError: state.npc.lastError,
    },
    director: {
      running: state.director.running,
      lastRunAt: state.director.lastRunAt,
      lastError: state.director.lastError,
      lastSkipReason: state.director.lastSkipReason,
      lastSkipAt: state.director.lastSkipAt,
    },
  };
}

export function clearAutoRunTimers({ resetStatus = false } = {}) {
  for (const k of ['world', 'npc', 'director']) {
    if (state[k].timer) {
      clearTimeout(state[k].timer);
      state[k].timer = null;
    }
    if (resetStatus) {
      state[k].lastError = '';
      state[k].lastRunAt = '';
    }
  }
  state.director.lastSkipReason = '';
  state.director.lastSkipAt = '';
  if (resetStatus) {
    state.director.lastFloor = -1;
  }
}

export function clearDirectorSkipReason() {
  state.director.lastSkipReason = '';
  state.director.lastSkipAt = '';
}

export function clampAutoRunWatermarks(assistantCount = countAssistantMessages()) {
  const w = getWorld();
  if (!w) return;
  w.meta ||= {};
  if (Number(w.meta.autoWorldLastMsgCount) > assistantCount) {
    w.meta.autoWorldLastMsgCount = assistantCount;
  }
  if (Number(w.meta.autoNpcLastMsgCount) > assistantCount) {
    w.meta.autoNpcLastMsgCount = assistantCount;
  }
  const visFloor = Math.max(0, chatMessages().filter(m => m && !m.hidden).length - 1);
  if (w.meta.autoDirector && Number(w.meta.autoDirector.lastRunFloor) > visFloor) {
    w.meta.autoDirector.lastRunFloor = visFloor;
  }
}

export async function runWorldChannel(assistantCount, onStateChange, { onBeforeCommit = null } = {}) {
  const w = getWorld();
  const s = getSettings();
  if (!w || !s.autoRun?.worldEnabled || state.world.running) return;
  if (!s.api?.baseUrl || !s.api?.model) { state.world.lastError = '尚未配置统一 API 地址或模型'; onStateChange?.('world-done', `世界总览自动更新未执行：${state.world.lastError}`); return; }
  if (getCircuitState('main').open) return;

  const interval = Math.max(1, Math.min(10, Number(s.autoRun.worldInterval) || 1));
  w.meta ||= {};
  const last = Number.isFinite(Number(w.meta.autoWorldLastMsgCount)) ? Number(w.meta.autoWorldLastMsgCount) : -1;
  if (last >= 0 && assistantCount - last < interval) return;

  const wfTaskId = createTaskId('auto-world');
  const startChatId = getCtx()?.chatId ?? null;
  const startWorldRef = w;
  beginTask(wfTaskId, { scope: 'main', kind: 'auto-world', priority: 0 });
  state.world.running = true;
  state.world.taskId = wfTaskId;
  state.world.lastError = '';
  let skippedReason = '';
  let abortedOut = false;
  onStateChange?.('world-start', '世界总览正在随正文自动更新…');
  try {
    assertTaskNotAborted(wfTaskId);
    const r = await simulateWorld({ force: false, taskId: wfTaskId, priority: 0 });
    if (typeof onBeforeCommit === 'function') await onBeforeCommit(wfTaskId);
    assertTaskNotAborted(wfTaskId);
    await withCommitLock(async () => {
      assertTaskNotAborted(wfTaskId);
      const curChatId = getCtx()?.chatId ?? null;
      if ((startChatId !== null && curChatId !== startChatId) || getWorld() !== startWorldRef) {
        const err = Error('已切换聊天，放弃旧自动推演写入');
        err.code = 'ABORTED';
        throw err;
      }
      const worldFailed = Boolean(r?.aborted || r?.failed || ((r?.count || 0) === 0 && ((Array.isArray(r?.errors) && r.errors.length > 0) || (Array.isArray(r?.failures) && r.failures.length > 0))));
      if (!worldFailed) {
        w.meta.autoWorldLastMsgCount = assistantCount;
      }
      if (r?.skipped) {
        skippedReason = String(r.reason || '无新增变更');
      } else if (!worldFailed) {
        state.world.lastRunAt = now();
      }
      await saveWorld();
    });
  } catch (e) {
    if (e?.code === 'ABORTED' || isTaskAborted(wfTaskId)) {
      abortedOut = true;
      state.world.lastError = '';
      skippedReason = '已取消';
    } else {
      state.world.lastError = String(e?.message || e).slice(0, 160);
      console.warn('[ORIGIN] auto-run world channel failed:', e);
    }
  } finally {
    endTask(wfTaskId);
    state.world.running = false;
    if (state.world.taskId === wfTaskId) state.world.taskId = null;
    const msg = state.world.lastError
      ? `世界总览自动更新失败：${state.world.lastError}`
      : ((abortedOut || skippedReason) ? '' : '世界总览已随正文自动更新');
    if (!abortedOut) onStateChange?.('world-done', msg);
  }
}

export async function runNpcChannel(assistantCount, onStateChange, { onBeforeCommit = null } = {}) {
  const w = getWorld();
  const s = getSettings();
  if (!w || !s.autoRun?.npcEnabled || state.npc.running) return;
  const npcReady = s.npcApi?.enabled && s.npcApi?.baseUrl && s.npcApi?.model;
  const mainReady = s.api?.baseUrl && s.api?.model;
  if (!npcReady && !mainReady) { state.npc.lastError = '尚未配置 NPC 幕后或统一 API'; onStateChange?.('npc-done', `NPC 幕后自动同步未执行：${state.npc.lastError}`); return; }
  const scope = npcReady ? 'npc' : 'main';
  if (getCircuitState(scope).open) return;

  const interval = Math.max(1, Math.min(10, Number(s.autoRun.npcInterval) || 1));
  w.meta ||= {};
  const last = Number.isFinite(Number(w.meta.autoNpcLastMsgCount)) ? Number(w.meta.autoNpcLastMsgCount) : -1;
  if (last >= 0 && assistantCount - last < interval) return;

  const wfTaskId = createTaskId('auto-npc');
  const startChatId = getCtx()?.chatId ?? null;
  const startWorldRef = w;
  beginTask(wfTaskId, { scope, kind: 'auto-npc', priority: 0 });
  state.npc.running = true;
  state.npc.taskId = wfTaskId;
  state.npc.lastError = '';
  let npcUpdated = false;
  let abortedOut = false;
  onStateChange?.('npc-start', 'NPC 幕后正在随正文自动同步…');
  try {
    assertTaskNotAborted(wfTaskId);
    const r = await runNpcTheater({ force: false, taskId: wfTaskId, priority: 0 });
    if (typeof onBeforeCommit === 'function') await onBeforeCommit(wfTaskId);
    assertTaskNotAborted(wfTaskId);
    await withCommitLock(async () => {
      assertTaskNotAborted(wfTaskId);
      const curChatId = getCtx()?.chatId ?? null;
      if ((startChatId !== null && curChatId !== startChatId) || getWorld() !== startWorldRef) {
        const err = Error('已切换聊天，放弃旧自动 NPC 幕后写入');
        err.code = 'ABORTED';
        throw err;
      }
      const npcFailed = Boolean(r?.aborted || r?.failed || ((r?.count || 0) === 0 && ((Array.isArray(r?.failures) && r.failures.length > 0) || (Array.isArray(r?.errors) && r.errors.length > 0))));
      if (!npcFailed) {
        w.meta.autoNpcLastMsgCount = assistantCount;
      }
      if ((r?.count || 0) > 0) {
        npcUpdated = true;
        state.npc.lastRunAt = now();
      }
      await saveWorld();
    });
  } catch (e) {
    if (e?.code === 'ABORTED' || isTaskAborted(wfTaskId)) {
      abortedOut = true;
      state.npc.lastError = '';
    } else {
      state.npc.lastError = String(e?.message || e).slice(0, 160);
      console.warn('[ORIGIN] auto-run npc channel failed:', e);
    }
  } finally {
    endTask(wfTaskId);
    state.npc.running = false;
    if (state.npc.taskId === wfTaskId) state.npc.taskId = null;
    const msg = state.npc.lastError
      ? `NPC 幕后自动同步失败：${state.npc.lastError}`
      : ((!abortedOut && npcUpdated) ? 'NPC 幕后已随正文自动同步' : '');
    if (!abortedOut) onStateChange?.('npc-done', msg);
  }
}

/**
 * Schedule isolated post-reply auto runs with a short debounce so streaming renders
 * and external memory plugins finish committing the final assistant message first.
 */
export function scheduleAutoRunAfterReply(assistantCount = countAssistantMessages(), { delayMs = 1400, source = 'event', onStateChange = null } = {}) {
  const s = getSettings();
  if (!s.autoRun?.worldEnabled && !s.autoRun?.npcEnabled && !s.autoRun?.directorEnabled) return;
  const msgs = chatMessages();
  const latestAssistant = [...msgs].reverse().find(m => m.role === 'assistant' && !m.hidden);
  if (latestAssistant) {
    const rawReply = latestAssistant.text || '';
    if (looksLikeErrorReply(rawReply)) {
      onStateChange?.('skip', '最新回复疑似网关/接口报错页，已跳过自动推演以省 Token');
      return;
    }
    const cleanLen = stripPromptNoise(rawReply).length;
    if (cleanLen < 100) {
      onStateChange?.('skip', `最新回复有效内容仅 ${cleanLen} 字（<100 字），已跳过自动推演以省 Token`);
      return;
    }
  }

  const scheduledChatId = getCtx()?.chatId ?? null;

  if (s.autoRun?.worldEnabled) {
    if (state.world.timer) clearTimeout(state.world.timer);
    state.world.timer = setTimeout(() => {
      state.world.timer = null;
      if ((getCtx()?.chatId ?? null) !== scheduledChatId) return;
      state.world.lastSource = source;
      const cNow = countAssistantMessages();
      if (cNow > 0) runWorldChannel(cNow, onStateChange).catch(() => {});
    }, Math.max(400, Number(delayMs) || 1400));
  }

  if (s.autoRun?.npcEnabled) {
    if (state.npc.timer) clearTimeout(state.npc.timer);
    // Slight stagger prevents two simultaneous bursts on weaker mobile proxies
    state.npc.timer = setTimeout(() => {
      state.npc.timer = null;
      if ((getCtx()?.chatId ?? null) !== scheduledChatId) return;
      state.npc.lastSource = source;
      const cNow = countAssistantMessages();
      if (cNow > 0) runNpcChannel(cNow, onStateChange).catch(() => {});
    }, Math.max(800, (Number(delayMs) || 1400) + 500));
  }

  if (s.autoRun?.directorEnabled) {
    if (state.director.timer) clearTimeout(state.director.timer);
    // Stagger Channel C after Channel A & B so proxy rate limits stay calm
    state.director.timer = setTimeout(async () => {
      state.director.timer = null;
      if ((getCtx()?.chatId ?? null) !== scheduledChatId) return;
      if (!getSettings()?.autoRun?.directorEnabled) return;
      // Polite yield: if Channel A or B is currently running in this chat, wait up to 8s for fresh state
      const waitStart = Date.now();
      while ((state.world.running || state.npc.running) && (Date.now() - waitStart) < 8000) {
        await new Promise(r => setTimeout(r, 250));
        if ((getCtx()?.chatId ?? null) !== scheduledChatId) return;
        if (!getSettings()?.autoRun?.directorEnabled) return;
      }
      state.director.lastSource = source;
      if (countAssistantMessages() >= 2) {
        runDirectorChannel(onStateChange, { force: false, forcePropose: false, reason: source }).catch(() => {});
      } else {
        state.director.lastSkipReason = '开场白阶段留白（需 ≥2 条 AI 回复）';
        state.director.lastSkipAt = now();
        onStateChange?.('director', 'skipped');
      }
    }, Math.max(1200, (Number(delayMs) || 1400) + 1100));
  }
}

export function evaluateDirectorWakeup(w, settings, assistantCount = 0, lastUserText = '') {
  if (!settings?.autoRun?.directorEnabled) {
    return { wake: false, urgent: false, reason: '自动导演未开启' };
  }
  const ad = getAutoDirector(w);
  if (ad.mode === 'off') {
    return { wake: false, urgent: false, reason: '自主导演已关闭' };
  }
  if ((Number(assistantCount) || 0) < 2) {
    return { wake: false, urgent: false, reason: '开场白阶段留白' };
  }
  const visMsgs = chatMessages().filter(m => m && !m.hidden);
  const curFloor = Math.max(0, visMsgs.length - 1);
  const lastRunFloor = Number.isFinite(Number(ad.lastRunFloor)) ? Number(ad.lastRunFloor) : -1;
  const elapsed = (lastRunFloor < 0 || curFloor < lastRunFloor) ? 999 : (curFloor - lastRunFloor);

  const routing = resolveStageRouting(w, lastUserText);
  if (routing.effectiveMode === 'climax_blank' && elapsed < 8) {
    return { wake: false, urgent: false, reason: '高潮留白期静默不打扰' };
  }

  const hasReadyOrActive = ad.proposals.some(p => p.status === 'ready' || p.status === 'adopted' || p.status === 'active');
  const hasRecentManualDir = (w?.directives || []).some(d => d && d.status === 'active' && d.source !== 'auto_director' && String(d.createdAt || '') > String(ad.lastRunAt || ''));
  const hasRecentReject = getActiveRejected(ad, curFloor).some(r => String(r.at || '') > String(ad.lastRunAt || ''));
  if (routing.oocPreempted && !hasRecentManualDir && !hasRecentReject) {
    return { wake: false, urgent: false, reason: '玩家显式 OOC 优先退让' };
  }
  if (!hasReadyOrActive || hasRecentManualDir || hasRecentReject) {
    return { wake: true, urgent: true, reason: '存在新指令/打回或当前无可用方案' };
  }

  const cooldown = Math.max(1, Math.min(20, Number(settings.autoRun?.directorCooldown) || 4));
  if (elapsed >= cooldown) {
    return { wake: true, urgent: false, reason: `距上次运行已满 ${cooldown} 轮` };
  }
  return { wake: false, urgent: false, reason: '冷静期内沿用现有方案' };
}

export async function runDirectorChannel(onStateChange, { force = false, forcePropose = false, reason = 'auto', apiOverride = null, onBeforeCommit = null } = {}) {
  const w = getWorld();
  const s = getSettings();
  if (!w || state.director.running) return { skipped: true, reason: state.director.running ? 'running' : 'no-world' };
  if (!apiOverride && (!s.api?.baseUrl || !s.api?.model)) {
    state.director.lastError = '尚未配置统一 API 地址或模型';
    onStateChange?.('director', 'error', state.director.lastError);
    return { skipped: true, reason: 'no-api', error: state.director.lastError };
  }
  if (!force && getCircuitState('main').open) {
    state.director.lastSkipReason = '统一 API 熔断冷却中';
    state.director.lastSkipAt = now();
    onStateChange?.('director', 'skipped');
    return { skipped: true, reason: 'circuit-open' };
  }

  const visMsgs = chatMessages().filter(m => m && !m.hidden);
  const lastUser = [...visMsgs.slice(-2)].reverse().find(m => m.role === 'user');
  if (!force) {
    const check = evaluateDirectorWakeup(w, s, countAssistantMessages(), lastUser?.text || '');
    if (!check.wake) {
      state.director.lastSkipReason = String(check.reason || '按需静默');
      state.director.lastSkipAt = now();
      onStateChange?.('director', 'skipped');
      return { skipped: true, reason: check.reason };
    }
  }

  const reqChatId = getCtx()?.chatId ?? null;
  const startFloor = Math.max(0, visMsgs.length - 1);
  const startTailHash = visMsgs.at(-1)?.textHash || '';
  const startRev = Number.isFinite(Number(w.meta?.stateRev)) ? Math.max(0, Math.floor(Number(w.meta.stateRev))) : 0;
  const startWorldRev = Number.isFinite(Number(w.meta?.worldRev)) ? Math.max(0, Math.floor(Number(w.meta.worldRev))) : 0;
  const startSimRev = Number.isFinite(Number(w.meta?.simRev)) ? Math.max(0, Math.floor(Number(w.meta.simRev))) : 0;
  // Lightweight snapshot for zero-token state-validity rescreening when simRev changes in flight (v4.5.10)
  const SIM_INVALID_LOCS = new Set(['', '未知', '未明确', '无', '暂无']);
  const startNpcStates = new Map();
  for (const ent of (w.entities || [])) {
    if (!ent || !ent.id) continue;
    const _entActivePlans = (w.plans || [])
      .filter(pl => pl && (pl.ownerId === ent.id || pl.owner === ent.name) && (pl.status === 'active' || pl.status === 'blocked') && resolveVisibility(pl.visibility, 'private') === 'public')
      .map(pl => ({ id: pl.id || '', title: String(pl.title || '').trim(), status: pl.status }));
    const _entRels = new Map();
    for (const r of (Array.isArray(ent.relationships) ? ent.relationships : [])) {
      if (!r) continue;
      const key = String(r.targetId || r.target || '').trim();
      if (key) _entRels.set(key, String(r.standing || '').trim());
      if (r.target) _entRels.set(String(r.target).trim(), String(r.standing || '').trim());
    }
    const snap = {
      id: ent.id,
      name: ent.name,
      status: String(ent.status || 'active'),
      visibility: String(ent.visibility || ''),
      location: String(ent.state?.location || '').trim(),
      publicGoal: String(ent.state?.publicGoal || '').trim(),
      coreGoal: String(ent.personalArc?.coreGoal || '').trim(),
      currentPursuit: String(ent.personalArc?.currentPursuit || '').trim(),
      activePlans: _entActivePlans,
      relationships: _entRels,
    };
    startNpcStates.set(ent.id, snap);
    if (ent.name) startNpcStates.set(ent.name, snap);
    for (const al of (Array.isArray(ent.aliases) ? ent.aliases : [])) {
      if (al && !startNpcStates.has(al)) startNpcStates.set(al, snap);
    }
  }
  const startEventIds = new Set((w.events || []).map(ev => ev?.id).filter(Boolean));
  const startEventCount = Array.isArray(w.events) ? w.events.length : 0;
  const taskId = createTaskId('auto-director');
  state.director.running = true;
  state.director.taskId = taskId;
  state.director.lastError = '';
  state.director.lastSource = reason;
  beginTask(taskId, { scope: 'director', kind: 'auto-director', priority: 2 });
  onStateChange?.('director', 'running');

  try {
    const candidate = await runAutoDirector(w, {
      visibleMsgs: visMsgs,
      apiOverride,
      taskId,
      priority: 2,
      forcePropose: Boolean(forcePropose),
    });
    if (typeof onBeforeCommit === 'function') await onBeforeCommit(taskId);
    assertTaskNotAborted(taskId);
    if ((getCtx()?.chatId ?? null) !== reqChatId) {
      return { skipped: true, reason: 'chat-switched' };
    }
    let drifted = false;
    let revDrifted = false;
    let worldRevDrifted = false;
    let simSuperseded = false;
    await withCommitLock(async () => {
      if ((getCtx()?.chatId ?? null) !== reqChatId) { drifted = true; return; }
      const liveVis = chatMessages().filter(m => m && !m.hidden);
      const liveFloor = Math.max(0, liveVis.length - 1);
      const liveTailHash = liveVis.at(-1)?.textHash || '';
      if (liveFloor < startFloor || (liveFloor === startFloor && startTailHash && liveTailHash && liveTailHash !== startTailHash)) {
        drifted = true;
        return;
      }
      const liveW = getWorld();
      if (!liveW) return;
      const liveRev = Number.isFinite(Number(liveW.meta?.stateRev)) ? Math.max(0, Math.floor(Number(liveW.meta.stateRev))) : 0;
      if (liveRev !== startRev) {
        revDrifted = true;
        return;
      }
      const liveWorldRev = Number.isFinite(Number(liveW.meta?.worldRev)) ? Math.max(0, Math.floor(Number(liveW.meta.worldRev))) : 0;
      if (liveWorldRev !== startWorldRev) {
        worldRevDrifted = true;
        return;
      }
      // Zero-token two-stage rescreen when Channel A/B landed while Channel C was in flight (liveSimRev drifted):
      // Stage 1: Pure local world-state validity check (NPC status/visibility/location drift + new public event overlap).
      // Stage 2: dedupAndSanitizeProposals against freshly landed initiatives/commitments/directives.
      const liveSimRev = Number.isFinite(Number(liveW.meta?.simRev)) ? Math.max(0, Math.floor(Number(liveW.meta.simRev))) : 0;
      let commitPayload = candidate;
      if (liveSimRev !== startSimRev && candidate.decision === 'propose' && Array.isArray(candidate.proposals) && candidate.proposals.length > 0) {
        const liveEntByKey = new Map();
        for (const ent of (liveW.entities || [])) {
          if (!ent) continue;
          if (ent.id) liveEntByKey.set(ent.id, ent);
          if (ent.name) liveEntByKey.set(ent.name, ent);
          for (const al of (Array.isArray(ent.aliases) ? ent.aliases : [])) {
            if (al && !liveEntByKey.has(al)) liveEntByKey.set(al, ent);
          }
        }
        const liveLatestLogById = new Map();
        for (const lg of (liveW.npcTheaterLogs || [])) {
          if (lg?.entityId && !liveLatestLogById.has(lg.entityId)) liveLatestLogById.set(lg.entityId, lg);
        }
        const newPublicEvents = (liveW.events || [])
          .filter((ev, idx) => {
            if (!ev || (ev.visibility !== 'public' && ev.visibility !== 'rumor')) return false;
            return ev.id ? !startEventIds.has(ev.id) : idx >= startEventCount;
          })
          .map(ev => `${ev.title || ''} ${ev.description || ev.detail || ''}`.trim())
          .filter(Boolean);

        const stateValidProposals = candidate.proposals.filter(prop => {
          const npcs = Array.isArray(prop?.involvedNpcs) ? prop.involvedNpcs : [];
          for (const npcName of npcs) {
            const snap = startNpcStates.get(npcName) || null;
            const liveEnt = (snap && liveEntByKey.get(snap.id)) || liveEntByKey.get(npcName) || null;
            if (snap && !liveEnt) return false;
            if (!liveEnt) continue;
            if (String(liveEnt.status || 'active') !== 'active') return false;
            const liveVis = String(liveEnt.visibility || '');
            if (liveVis === 'private' || liveVis === 'unseen') return false;
            const liveLg = liveLatestLogById.get(liveEnt.id);
            const liveLgVis = liveLg ? String(liveLg.perception || liveLg.visibility || '') : '';
            const liveLgWVis = liveLg ? String(liveLg.worldVisibility || '') : '';
            if (liveLgVis === 'unseen' || liveLgWVis === 'private') return false;
            if (snap && snap.location && !SIM_INVALID_LOCS.has(snap.location)) {
              const liveLoc = String(liveEnt.state?.location || '').trim();
              if (!liveLoc || SIM_INVALID_LOCS.has(liveLoc) || !isSameScopeLocation(snap.location, liveLoc)) {
                return false;
              }
            }
            // Zero-token hard-prerequisite check (v4.5.13):
            // Drops proposals ONLY when hard prerequisites break (death/archive/private/unseen, scene departure,
            // linked plan completed/abandoned, key relationship hostile rupture, or material goal reversal).
            // Routine `doing` progression and normal plan progress tweaks MUST NOT drop valid proposals!
            if (snap) {
              const HOSTILE_REL_RE = /(?:敌对|决裂|反目|仇敌|仇恨|死敌|断绝|背叛|翻脸|水火不容|hostile|enemy|estranged)/i;
              // 1) Linked plan completed or abandoned -> hard prerequisite invalidated
              if (Array.isArray(snap.activePlans) && snap.activePlans.length) {
                for (const sp of snap.activePlans) {
                  const livePl = (liveW.plans || []).find(pl =>
                    pl && ((sp.id && pl.id === sp.id) || (sp.title && pl.title === sp.title && (pl.ownerId === liveEnt.id || pl.owner === liveEnt.name)))
                  );
                  if (livePl && (livePl.status === 'completed' || livePl.status === 'abandoned')) {
                    return false;
                  }
                }
              }
              // 2) Key relationship rupture / hostile reversal
              if (snap.relationships && snap.relationships.size && Array.isArray(liveEnt.relationships)) {
                for (const lr of liveEnt.relationships) {
                  if (!lr) continue;
                  const rKey = String(lr.targetId || lr.target || '').trim();
                  const prevStanding = snap.relationships.get(rKey) ?? snap.relationships.get(String(lr.target || '').trim());
                  const liveStanding = String(lr.standing || '').trim();
                  if (prevStanding !== undefined && !HOSTILE_REL_RE.test(prevStanding) && HOSTILE_REL_RE.test(liveStanding)) {
                    return false;
                  }
                }
              }
              // 3) Material goal reversal (only when both non-empty and semantically flipped, never on routine doing/progress)
              const livePubGoal = String(liveEnt.state?.publicGoal || '').trim();
              if (snap.publicGoal && livePubGoal && snap.publicGoal !== livePubGoal && charOverlapRatio(snap.publicGoal, livePubGoal) < 0.35) {
                return false;
              }

            }
          }
          const pTitle = String(prop?.title || '');
          const pHook = String(prop?.hook || '');
          for (const evText of newPublicEvents) {
            const ov = Math.max(
              charOverlapRatio(pTitle, evText),
              charOverlapRatio(pHook, evText),
              charOverlapRatio(`${pTitle}${pHook}`, evText)
            );
            if (ov >= 0.55) return false;
          }
          return true;
        });

        const rescreened = stateValidProposals.length > 0
          ? dedupAndSanitizeProposals(
              liveW,
              stateValidProposals,
              candidate.runFloor,
              stateValidProposals[0]?.batchId || '',
              { defaultIntensityAnchor: stateValidProposals[0]?.intensityAnchor || '', forcePropose: false }
            )
          : [];
        if (rescreened.length === 0) {
          simSuperseded = true;
          return;
        }
        commitPayload = { ...candidate, proposals: rescreened };
      }
      // applyAutoDirectorResult preserves live mode & rejected unconditionally
      applyAutoDirectorResult(liveW, commitPayload);
      await saveWorld();
    });
    if (revDrifted) {
      state.director.lastSkipReason = '检测到存档回滚，已丢弃过期方案';
      state.director.lastSkipAt = now();
      onStateChange?.('director', 'skipped');
      return { skipped: true, reason: 'state-rev-drifted' };
    }
    if (worldRevDrifted) {
      state.director.lastSkipReason = '检测到世界/人物或指令状态已更新，已丢弃过期方案';
      state.director.lastSkipAt = now();
      onStateChange?.('director', 'skipped');
      return { skipped: true, reason: 'world-rev-drifted' };
    }
    if (simSuperseded) {
      state.director.lastSkipReason = '本轮后台推演已覆盖全部候选方案，已自动跳过';
      state.director.lastSkipAt = now();
      onStateChange?.('director', 'skipped');
      return { skipped: true, reason: 'sim-rev-superseded' };
    }
    if (drifted) {
      state.director.lastSkipReason = '检测到分支切换/回滚，已丢弃过期方案';
      state.director.lastSkipAt = now();
      onStateChange?.('director', 'skipped');
      return { skipped: true, reason: 'branch-drifted' };
    }
    state.director.lastRunAt = now();
    state.director.lastFloor = candidate.runFloor;
    state.director.lastError = '';
    state.director.lastSkipReason = '';
    state.director.lastSkipAt = '';
    onStateChange?.('director', 'done');
    return { skipped: false, result: candidate };
  } catch (err) {
    if (!isTaskAborted(taskId)) {
      state.director.lastError = String(err?.message || err || '未知错误');
      console.warn('[ORIGIN] auto-director channel failed (cooldown NOT advanced):', err);
    }
    onStateChange?.('director', 'error', state.director.lastError);
    return { skipped: true, error: state.director.lastError };
  } finally {
    state.director.running = false;
    if (state.director.taskId === taskId) state.director.taskId = null;
    endTask(taskId);
  }
}
