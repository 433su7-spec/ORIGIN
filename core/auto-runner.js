import { getWorld, getSettings, saveWorld, now } from './store.js';
import { countAssistantMessages, chatMessages, stripPromptNoise } from './adapter.js';
import { simulateWorld } from './engine.js';
import { runNpcTheater } from './npc-theater.js';
import { getCircuitState } from './llm.js';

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

let commitChain = Promise.resolve();
const withCommitLock = (fn) => { const p = commitChain.then(fn, fn); commitChain = p.catch(() => {}); return p; };

const state = {
  world: { running: false, lastRunAt: '', lastError: '', lastSource: '', timer: null },
  npc: { running: false, lastRunAt: '', lastError: '', lastSource: '', timer: null },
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

async function runWorldChannel(assistantCount, onStateChange) {
  const w = getWorld();
  const s = getSettings();
  if (!w || !s.autoRun?.worldEnabled || state.world.running) return;
  if (!s.api?.baseUrl || !s.api?.model) { state.world.lastError = '尚未配置统一 API 地址或模型'; onStateChange?.('world-done', `世界总览自动更新未执行：${state.world.lastError}`); return; }
  if (getCircuitState('main').open) return;

  const interval = Math.max(1, Math.min(10, Number(s.autoRun.worldInterval) || 1));
  w.meta ||= {};
  const last = Number.isFinite(Number(w.meta.autoWorldLastMsgCount)) ? Number(w.meta.autoWorldLastMsgCount) : -1;
  if (last >= 0 && assistantCount - last < interval) return;

  state.world.running = true;
  state.world.lastError = '';
  onStateChange?.('world-start', '世界总览正在随正文自动更新…');
  try {
    await withCommitLock(() => simulateWorld({ force: false }));
    w.meta.autoWorldLastMsgCount = assistantCount;
    state.world.lastRunAt = now();
    await saveWorld();
  } catch (e) {
    state.world.lastError = String(e?.message || e).slice(0, 160);
    console.warn('[ORIGIN] auto-run world channel failed:', e);
  } finally {
    state.world.running = false;
    onStateChange?.('world-done', state.world.lastError ? `世界总览自动更新失败：${state.world.lastError}` : '世界总览已随正文自动更新');
  }
}

async function runNpcChannel(assistantCount, onStateChange) {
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

  state.npc.running = true;
  state.npc.lastError = '';
  onStateChange?.('npc-start', 'NPC 幕后正在随正文自动同步…');
  try {
    await withCommitLock(() => runNpcTheater({ force: false }));
    w.meta.autoNpcLastMsgCount = assistantCount;
    state.npc.lastRunAt = now();
    await saveWorld();
  } catch (e) {
    state.npc.lastError = String(e?.message || e).slice(0, 160);
    console.warn('[ORIGIN] auto-run npc channel failed:', e);
  } finally {
    state.npc.running = false;
    onStateChange?.('npc-done', state.npc.lastError ? `NPC 幕后自动同步失败：${state.npc.lastError}` : 'NPC 幕后已随正文自动同步');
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
  const latestAssistant = [...msgs].reverse().find(m => m.role === 'assistant');
  if (latestAssistant) {
    const cleanLen = stripPromptNoise(latestAssistant.text || '').length;
    if (cleanLen < 100) {
      onStateChange?.('skip', `最新回复有效内容仅 ${cleanLen} 字（<100 字），已跳过自动推演以省 Token`);
      return;
    }
  }

  if (s.autoRun?.worldEnabled) {
    if (state.world.timer) clearTimeout(state.world.timer);
    state.world.timer = setTimeout(() => {
      state.world.timer = null;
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
      state.npc.lastSource = source;
      const cNow = countAssistantMessages();
      if (cNow > 0) runNpcChannel(cNow, onStateChange).catch(() => {});
    }, Math.max(800, (Number(delayMs) || 1400) + 500));
  }
}
