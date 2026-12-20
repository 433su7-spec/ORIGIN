import { getWorld, getCtx, migrateLegacy, saveWorld, VERSION, now } from './core/store.js';
import { mountPanel, refreshPanel } from './ui/panel.js';
import { chatMessages, countAssistantMessages } from './core/adapter.js';
import { handleBranchChange, buildInjectedPromptPreview, syncRoundFromChat } from './core/engine.js';
import { scheduleAutoRunAfterReply, clearAutoRunTimers, clampAutoRunWatermarks } from './core/auto-runner.js';

let lastHandled = '';
let lastObservedAssistantCount = -1;
let isGenerating = false;
let isGeneratingSince = 0;
let pollTimer = null;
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

  const sr = syncRoundFromChat(w, countAssistantMessages());
  if (sr.advanced > 0 || sr.activated > 0 || sr.expired > 0) {
    saveWorld().catch(() => {});
  }
  const recentText = chatMessages().filter(m => !m.hidden).slice(-8).map(m => `${m.name} ${m.text}`).join('\n');
  const preview = buildInjectedPromptPreview(w, recentText, { maxChars: 1350 });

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

  setPrompt('origin_world_bg', preview.backgroundLayer || '', 3);
  setPrompt('origin_world_state', preview.immediateLayer || '', 1);
  setPrompt('origin_world_continuity', preview.continuityLayer || '', 0);

  w.meta ||= {};
  w.meta.lastInjection = {
    at: now(),
    method,
    bgChars: preview.backgroundLayer.length,
    sceneChars: preview.immediateLayer.length,
    contChars: preview.continuityLayer.length,
    activeHintsCount: preview.activeHintsCount,
    injectedTitles: preview.injectedTitles,
    skippedCount: preview.skippedDirectives.length,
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
    clearAutoRunTimers();
    setTimeout(() => { getWorld(); mountPanel(); injectContext(); refreshPanel(); }, 100);
  });
  on('APP_READY', () => { setTimeout(() => { mountPanel(); injectContext(); refreshPanel(); }, 200); });
  on('GENERATION_STARTED', () => { isGenerating = true; isGeneratingSince = Date.now(); injectContext(); });

  const onAssistantReply = (source = 'event') => {
    const w = getWorld();
    const assistantCount = countAssistantMessages();
    if (w) {
      const sr = syncRoundFromChat(w, assistantCount);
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
    setTimeout(() => onAssistantReply('generation_ended'), 250);
  });
  on('GENERATION_STOPPED', () => {
    isGenerating = false; isGeneratingSince = 0;
  });

  on('MESSAGE_SWIPED', (floor) => {
    lastHandled = '';
    clearAutoRunTimers();
    clampAutoRunWatermarks();
    const r = handleBranchChange('swipe', typeof floor === 'number' ? floor : undefined);
    if (r?.rolledBack) saveWorld().catch(() => {});
    injectContext();
    refreshPanel();
  });

  on('MESSAGE_DELETED', () => {
    lastHandled = '';
    clearAutoRunTimers();
    clampAutoRunWatermarks();
    const r = handleBranchChange('delete');
    if (r?.rolledBack) saveWorld().catch(() => {});
    injectContext();
    refreshPanel();
  });

  on('MESSAGE_EDITED', (floor) => {
    lastHandled = '';
    const lastIdx = Math.max(0, chatMessages().length - 1);
    if (typeof floor === 'number' && floor >= lastIdx) handleBranchChange('edit', floor);
    injectContext();
    refreshPanel();
  });

  if (pollTimer) clearInterval(pollTimer);
  lastObservedAssistantCount = countAssistantMessages();
  pollTimer = setInterval(() => {
    try {
      if (!document.getElementById('origin-orb')) mountPanel();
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
  clearListeners();
  globalThis.__ORIGIN_V3_LOADED = false;
  delete globalThis.__ORIGIN_DESTROY;
  delete globalThis.__ORIGIN_FORCE_INJECT;
}

function boot() {
  if (globalThis.__ORIGIN_V3_LOADED) return;
  globalThis.__ORIGIN_V3_LOADED = true;
  globalThis.__ORIGIN_DESTROY = destroyOrigin;
  globalThis.__ORIGIN_FORCE_INJECT = injectContext;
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
