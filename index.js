import { getWorld, getCtx, migrateLegacy, saveWorld, VERSION, now, getSettings } from './core/store.js';
import { mountPanel, refreshPanel, resetBusyLanes, openOriginPanel, resetOrbPosition, unmountPanel } from './ui/panel.js';
import { abortAll } from './core/llm.js';
import { chatMessages, countAssistantMessages } from './core/adapter.js';
import { handleBranchChange, buildInjectedPromptPreview, syncRoundFromChat, getEffectiveAssistantCount } from './core/engine.js';
import { scheduleAutoRunAfterReply, clearAutoRunTimers, clampAutoRunWatermarks } from './core/auto-runner.js';
import { syncAutoDirectorLifecycle } from './core/auto-director.js';

let lastHandled = '';
let lastObservedAssistantCount = -1;
let isGenerating = false;
let isGeneratingSince = 0;
let lastStoppedAt = 0;
let pollTimer = null;
let lastAssistantReplyText = '';
const registeredListeners = [];

/**
 * Three-layer isolated prompt injection (v1.4.5) with live verification telemetry:
 *   - Layer 1 (`origin_world_bg`, Depth 3): compact off-screen NPC overview + active orgs + public/rumor events + dormant/deceased index
 *   - Layer 2 (`origin_world_state`, Depth 1): active in-scene NPC current state, mood, location & movedFrom clue
 *   - Layer 3 (`origin_world_continuity`, Depth 0): active public commitments + strictly scoped director hints (per-type template)
 */
export function injectContext() {
  const w = getWorld();
  const c = getCtx();
  if (!w || !c) return null;

  const sr = syncRoundFromChat(w, getEffectiveAssistantCount(w));
  if (sr.advanced > 0 || sr.activated > 0 || sr.expired > 0) {
    saveWorld().catch(() => {});
  }
  const visibleMsgs = chatMessages().filter(m => !m.hidden);
  const recentText = visibleMsgs.slice(-8).map(m => `${m.name} ${m.text}`).join('\n');
  const tailTwo = visibleMsgs.slice(-2);
  const latestUserMsg = [...tailTwo].reverse().find(m => m.role === 'user');
  const latestAiMsg = [...visibleMsgs].reverse().find(m => m.role === 'assistant');
  if (latestAiMsg?.text) lastAssistantReplyText = latestAiMsg.text;
  const preview = buildInjectedPromptPreview(w, recentText, { maxChars: 1350, lastUserText: latestUserMsg?.text || '' });
  try {
    const adChanged = syncAutoDirectorLifecycle(w, visibleMsgs, preview.injectedDirectiveIds || []);
    if (adChanged > 0) saveWorld().catch(() => {});
  } catch {}

  let method = 'unavailable';
  const setPrompt = (key, text, depth) => {
    try {
      if (typeof c.setExtensionPrompt === 'function') {
        method = 'ctx.setExtensionPrompt';
        c.setExtensionPrompt(key, text, 1, depth);
      } else if (typeof globalThis.setExtensionPrompt === 'function') {
        method = 'global.setExtensionPrompt';
        globalThis.setExtensionPrompt(key, text, 1, depth);
      }
    } catch (e) {
      method = `error:${String(e?.message || e).slice(0, 60)}`;
      console.warn('[ORIGIN] prompt injection unavailable', key, e);
    }
  };

  const injectEnabled = getSettings()?.injectEnabled !== false;
  if (!injectEnabled) {
    setPrompt('origin_world_bg', '', 3);
    setPrompt('origin_world_state', '', 1);
    setPrompt('origin_world_continuity', '', 0);
  } else {
    setPrompt('origin_world_bg', preview.backgroundLayer || '', 3);
    setPrompt('origin_world_state', preview.immediateLayer || '', 1);
    setPrompt('origin_world_continuity', preview.continuityLayer || '', 0);
  }

  w.meta ||= {};
  w.meta.lastInjection = {
    at: now(),
    method,
    disabled: !injectEnabled,
    bgChars: injectEnabled ? preview.backgroundLayer.length : 0,
    sceneChars: injectEnabled ? preview.immediateLayer.length : 0,
    contChars: injectEnabled ? preview.continuityLayer.length : 0,
    activeHintsCount: injectEnabled ? preview.activeHintsCount : 0,
    injectedTitles: injectEnabled ? preview.injectedTitles : [],
    skippedCount: preview.skippedDirectives.length,
    stageMode: preview.stageMode || 'normal',
    oocPreempted: Boolean(preview.routing?.oocPreempted),
    firewallStrippedCount: Number(preview.firewallStrippedCount) || 0,
  };
  return w.meta.lastInjection;
}

function clearListeners() {
  const c = getCtx();
  const ev = c?.eventSource;
  while (registeredListeners.length) {
    const { eventName, fn } = registeredListeners.pop();
    try {
      if (typeof ev?.removeListener === 'function') ev.removeListener(eventName, fn);
      else if (typeof ev?.off === 'function') ev.off(eventName, fn);
    } catch { /* noop */ }
  }
}

function listen() {
  const c = getCtx();
  const ev = c?.eventSource;
  const types = c?.event_types || {};
  if (!ev?.on) return;

  clearListeners();

  const on = (name, fn) => {
    const evName = types[name];
    if (!evName) return;
    try {
      ev.on(evName, fn);
      registeredListeners.push({ eventName: evName, fn });
    } catch (e) {
      console.warn('[ORIGIN] listener failed', name, e);
    }
  };

  on('CHAT_CHANGED', () => {
    lastHandled = '';
    lastObservedAssistantCount = -1;
    clearAutoRunTimers({ resetStatus: true });
    abortAll('已切换聊天，自动中止上一聊天的后台任务');
    resetBusyLanes();
    setTimeout(() => { getWorld(); mountPanel(); injectContext(); refreshPanel(); }, 100);
  });
  on('APP_READY', () => { setTimeout(() => { mountPanel(); injectContext(); refreshPanel(); }, 200); });
  on('GENERATION_STARTED', () => { isGenerating = true; isGeneratingSince = Date.now(); injectContext(); });

  let lastReplyBurstAt = 0;
  let lastReplyBurstCount = -1;
  const onAssistantReply = (source = 'event') => {
    const assistantCount = countAssistantMessages();
    const nowMs = Date.now();
    if (assistantCount === lastReplyBurstCount && (nowMs - lastReplyBurstAt) < 350) return;
    lastReplyBurstAt = nowMs;
    lastReplyBurstCount = assistantCount;
    const w = getWorld();
    if (w) {
      const sr = syncRoundFromChat(w, getEffectiveAssistantCount(w));
      if (sr.advanced > 0 || sr.activated > 0 || sr.expired > 0) saveWorld().catch(() => {});
    }
    injectContext();
    refreshPanel();
    lastObservedAssistantCount = assistantCount;
    scheduleAutoRunAfterReply(assistantCount, {
      delayMs: 1400,
      source,
      onStateChange: (phase, msg) => {
        injectContext();
        refreshPanel();
        if (msg && (phase === 'world-done' || phase === 'npc-done')) {
          try {
            const t = globalThis.toastr;
            if (t) {
              if (String(msg).includes('失败')) t.warning(msg, 'ORIGIN', { timeOut: 4500 });
              else t.info(msg, 'ORIGIN', { timeOut: 2200 });
            }
          } catch {}
        }
      },
    });
  };

  on('MESSAGE_RECEIVED', () => {
    setTimeout(() => onAssistantReply('message_received'), 180);
  });
  on('CHARACTER_MESSAGE_RENDERED', () => onAssistantReply('rendered'));
  on('GENERATION_ENDED', () => {
    isGenerating = false; isGeneratingSince = 0;
    if (lastStoppedAt && (Date.now() - lastStoppedAt) < 1500) return;
    setTimeout(() => onAssistantReply('generation_ended'), 250);
  });
  on('GENERATION_STOPPED', () => {
    isGenerating = false; isGeneratingSince = 0;
    lastStoppedAt = Date.now();
  });

  const notifyBranchRollback = (r, label) => {
    if (r?.rolledBack || r?.prunedLogs > 0) {
      saveWorld().catch(() => {});
      const parts = [];
      if (r.rolledBack) parts.push(`已回退至第 ${r.floor} 楼检查点`);
      if (r.prunedLogs > 0) parts.push(`旧分支幕后记录 ${r.prunedLogs} 条已移入历史归档`);
      try { globalThis.toastr?.info?.(`${label}：${parts.join('，')}`, 'ORIGIN 自动回滚'); } catch {}
    }
  };

  on('MESSAGE_SWIPED', (floor) => {
    lastHandled = '';
    clearAutoRunTimers();
    clampAutoRunWatermarks();
    const r = handleBranchChange('swipe', typeof floor === 'number' ? floor : undefined);
    notifyBranchRollback(r, '重 roll / 切换回复');
    injectContext();
    refreshPanel();
  });

  on('MESSAGE_DELETED', () => {
    lastHandled = '';
    clearAutoRunTimers();
    clampAutoRunWatermarks();
    const survivingLast = chatMessages().filter(m => !m.hidden).at(-1);
    const aiStillIntact = Boolean(lastAssistantReplyText && survivingLast?.role === 'assistant' && survivingLast.text === lastAssistantReplyText);
    const cachedDeleted = aiStillIntact ? '' : lastAssistantReplyText;
    if (!aiStillIntact) lastAssistantReplyText = '';
    const r = handleBranchChange('delete', undefined, { deletedText: cachedDeleted, skipAvoidance: aiStillIntact });
    notifyBranchRollback(r, '删除楼层');
    injectContext();
    refreshPanel();
  });

  on('MESSAGE_EDITED', (floor) => {
    lastHandled = '';
    const lastIdx = Math.max(0, chatMessages().length - 1);
    if (typeof floor === 'number' && floor >= lastIdx) {
      const r = handleBranchChange('edit', floor);
      notifyBranchRollback(r, '编辑最新楼层');
    }
    injectContext();
    refreshPanel();
  });

  if (pollTimer) clearInterval(pollTimer);
  lastObservedAssistantCount = countAssistantMessages();
  pollTimer = setInterval(() => {
    try {
      if (!document.getElementById('origin-orb') || !document.getElementById('origin-ext-settings') || (document.getElementById('extensionsMenu') && !document.getElementById('origin-ext-menu-btn'))) mountPanel();
      const cnt = countAssistantMessages();
      if (lastObservedAssistantCount < 0) {
        lastObservedAssistantCount = cnt;
        return;
      }
      if (isGenerating && isGeneratingSince && (Date.now() - isGeneratingSince > 120000)) { isGenerating = false; isGeneratingSince = 0; }
      if (!isGenerating && cnt > lastObservedAssistantCount) {
        onAssistantReply('floor_poll');
      } else if (cnt < lastObservedAssistantCount) {
        lastObservedAssistantCount = cnt;
        clampAutoRunWatermarks(cnt);
      }
    } catch { /* ignore */ }
  }, 2500);
}

export function destroyOrigin() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  clearAutoRunTimers();
  abortAll('扩展已卸载');
  resetBusyLanes();
  unmountPanel();
  clearListeners();
  globalThis.__ORIGIN_V3_LOADED = false;
  delete globalThis.__ORIGIN_DESTROY;
  delete globalThis.__ORIGIN_FORCE_INJECT;
  delete globalThis.__ORIGIN_OPEN;
  delete globalThis.__ORIGIN_RESET_ORB;
}

function boot() {
  if (globalThis.__ORIGIN_V3_LOADED) return;
  globalThis.__ORIGIN_V3_LOADED = true;
  globalThis.__ORIGIN_DESTROY = destroyOrigin;
  globalThis.__ORIGIN_FORCE_INJECT = injectContext;
  globalThis.__ORIGIN_OPEN = openOriginPanel;
  globalThis.__ORIGIN_RESET_ORB = () => resetOrbPosition({ notify: true });
  const c = getCtx();
  if (!c) {
    globalThis.__ORIGIN_V3_LOADED = false;
    globalThis.__ORIGIN_BOOT_RETRIES = (globalThis.__ORIGIN_BOOT_RETRIES || 0) + 1;
    if (globalThis.__ORIGIN_BOOT_RETRIES <= 20) {
      setTimeout(boot, 400);
    } else {
      console.warn('[ORIGIN] SillyTavern context not ready after retries');
    }
    return;
  }
  globalThis.__ORIGIN_BOOT_RETRIES = 0;
  try {
    const w = getWorld();
    if (migrateLegacy(w)) saveWorld().catch(() => {});
    mountPanel();
    listen();
    injectContext();
    console.info(`[ORIGIN] ${VERSION} ready`, { chat: Boolean(c.chat), characters: c.characters?.length || 0 });
  } catch (e) {
    console.error('[ORIGIN] boot failed', e);
    globalThis.__ORIGIN_V3_LOADED = false;
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
