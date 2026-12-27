import { getWorld, getCtx, getSettings, saveWorld, now, withWorldCommitLock } from './store.js';
import { countAssistantMessages, chatMessages, stripPromptNoise, looksLikeErrorReply } from './adapter.js';
import { simulateWorld } from './engine.js';
import { runNpcTheater } from './npc-theater.js';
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
  };
}

export function clearAutoRunTimers() {
  for (const k of ['world', 'npc']) {
    if (state[k].timer) {
      clearTimeout(state[k].timer);
      state[k].timer = null;
    }
  }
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
  if (!s.autoRun?.worldEnabled && !s.autoRun?.npcEnabled) return;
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
}
