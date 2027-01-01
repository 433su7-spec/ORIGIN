import { getWorld, getSettings, saveSettings, saveWorld, withWorldCommitLock, snapshot, restoreSnapshot, restoreCheckpoint, audit, runDataHealthCheck, isCharacterEntity, isOrgEntity, isLocationEntity, isResourceEntity, isPlayerEntity, isCoreEntity, setEntityCore, selectActiveTargetNpcs, matchEntityInText, isPendingBypassEnabled, bumpWorldRev, VERSION } from '../core/store.js';
import { looksLikeWorldOrTitleName, chatMessages, countAssistantMessages } from '../core/adapter.js';
import { scanWorld, parseSingleCharacter, removeEntityById, mergeEntityInto, runManualDeduplicateEntities, cleanOutsideCurrentChat, addEntity, kindLabel, simulateWorld, reasonModules, simulateSingleEntity, extractOrgsFromWorld, REASONING_MODULES, setEntityStatus, setManualField, exportWorld, importWorld, addCommitment, updateCommitmentStatus, estimateWorldSimCalls } from '../core/engine.js';
import { DIRECTIVE_TYPES, DIRECTIVE_PLACEHOLDERS, FADE_OUT_ROUNDS, TIME_SCALES, TIME_SCALE_REASON_LABELS, TENSION_LEVELS, TENSION_MOODS, STAGE_MODES, DECELERATE_LENSES, getIntensityOptions, getIntensityLabel, addDirective, setDirectiveStatus, setDirectivePermanent, fadeOutDirective, isDirectiveFading, syncDirectivesForRound, syncRoundFromChat, getDirectiveRemaining, buildInjectedPromptPreview, detectDirectiveConflicts, getDirectorState, updateDirectorState, resolveStageRouting, addManualAvoidanceAnchor, removeAvoidanceAnchor, selectLocalAvoidanceAnchors, advanceDirectiveBeat, getDirectiveBeatSummary } from '../core/director.js';
import { auditCognitionConsistency, projectRelationChainsForNpc, isSameActorIdentity } from '../core/cognition.js';
import { runNpcTheater, deleteTheaterLog, getEffectiveNpcApi, estimateNpcTheaterCalls, PERCEPTION_META } from '../core/npc-theater.js';
import { getNextTheaterClock, getEffectivePacing, isInitiativeActiveAt, normalizeWorldPremise, normalizeMasterGoal, normalizeNtrMode, PACING_PROFILES, GENRE_LABELS, NTR_MODE_LABELS } from '../core/npc-momentum.js';
import { ensureWorldPremise } from '../core/world-premise.js';
import { getAutoRunStatus, runDirectorChannel, clearDirectorSkipReason } from '../core/auto-runner.js';
import { getAutoDirector, adoptProposal, rejectProposal, ignoreProposal, markProposalFulfilled, PROPOSAL_RANK_LABELS, PROPOSAL_STYLES } from '../core/auto-director.js';
import { callModel, discoverModels, getCircuitState, resetCircuit, abortTask, abortAll } from '../core/llm.js';

const sameOriginUrl = (a, b) => {
  try { return new URL(a).origin === new URL(b).origin; } catch { return false; }
};
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICON_CLOSE = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
const ICON_CHEVRON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;
const ICON_BRAND = `<svg viewBox="0 0 38 38" width="38" height="38" fill="none" aria-hidden="true">
  <polygon points="19,1.8 33.9,10.4 33.9,27.6 19,36.2 4.1,27.6 4.1,10.4" fill="currentColor" fill-opacity="0.10" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
  <polygon points="19,4.8 31.3,11.9 31.3,26.1 19,33.2 6.7,26.1 6.7,11.9" stroke="currentColor" stroke-width="0.7" stroke-opacity="0.34" stroke-linejoin="round"/>
  <polygon points="19,9.6 27.6,14.5 19,19.4 10.4,14.5" fill="currentColor" fill-opacity="0.30" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/>
  <polygon points="10.4,14.5 19,19.4 19,28.8 10.4,23.9" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/>
  <polygon points="27.6,14.5 19,19.4 19,28.8 27.6,23.9" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/>
  <polygon points="19,16.5 21.5,19.2 19,21.9 16.5,19.2" fill="currentColor"/>
</svg>`;
const ICON_ORB = `<svg viewBox="0 0 52 52" width="52" height="52" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="ogHexBg" x1="8" y1="3" x2="44" y2="49" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#2e3d4f"/>
      <stop offset="56%" stop-color="#141b25"/>
      <stop offset="100%" stop-color="#0b1017"/>
    </linearGradient>
    <linearGradient id="ogHexGold" x1="8" y1="4" x2="44" y2="48" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#fae8bf"/>
      <stop offset="50%" stop-color="#d8a956"/>
      <stop offset="100%" stop-color="#9a6c22"/>
    </linearGradient>
    <linearGradient id="ogCubeTop" x1="15" y1="13" x2="37" y2="26" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#fff2d2" stop-opacity="0.92"/>
      <stop offset="100%" stop-color="#d6a54f" stop-opacity="0.62"/>
    </linearGradient>
    <linearGradient id="ogCubeLeft" x1="14" y1="20" x2="26" y2="39" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#c99640" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#6b4a18" stop-opacity="0.32"/>
    </linearGradient>
  </defs>
  <polygon points="26,2.2 46.6,14.1 46.6,37.9 26,49.8 5.4,37.9 5.4,14.1" fill="url(#ogHexBg)" stroke="url(#ogHexGold)" stroke-width="1.75" stroke-linejoin="round"/>
  <polygon points="26,6.1 43.2,16.0 43.2,36.0 26,45.9 8.8,36.0 8.8,16.0" stroke="url(#ogHexGold)" stroke-width="0.75" stroke-opacity="0.38" stroke-linejoin="round"/>
  <polygon points="26,13.4 37.3,19.9 26,26.4 14.7,19.9" fill="url(#ogCubeTop)" stroke="url(#ogHexGold)" stroke-width="1.35" stroke-linejoin="round"/>
  <polygon points="14.7,19.9 26,26.4 26,38.9 14.7,32.4" fill="url(#ogCubeLeft)" stroke="url(#ogHexGold)" stroke-width="1.35" stroke-linejoin="round"/>
  <polygon points="37.3,19.9 26,26.4 26,38.9 37.3,32.4" fill="#0d131b" fill-opacity="0.58" stroke="url(#ogHexGold)" stroke-width="1.35" stroke-linejoin="round"/>
  <polygon points="26,22.9 29.2,26.2 26,29.5 22.8,26.2" fill="#fff3d4" stroke="#9e7128" stroke-width="0.6"/>
</svg>`;
const ICON_SEARCH = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>`;

const IMPORTANCE_META = {
  core: { label: '核心', cls: 'gold', rank: 0 },
  supporting: { label: '常驻', cls: 'sapphire', rank: 1 },
  minor: { label: '边缘', cls: 'muted', rank: 2 },
};

const SCOPE_LABELS = {
  in_scene_only: '仅在场注入',
  backend_only: '仅后台与 NPC 幕后',
  always_public: '公开常驻',
};

const DIR_STATUS_META = {
  active: { label: '生效中', cls: 'emerald' },
  scheduled: { label: '待激活', cls: 'amber' },
  fulfilled: { label: '已兑现', cls: 'sapphire' },
  expired: { label: '已过期', cls: 'muted' },
  cancelled: { label: '已取消', cls: 'rose' },
};

let tab = 'overview';
let archiveSubTab = 'people';    // 'people' | 'orgs' | 'plans' | 'events' | 'cognition'
let settingsSubTab = 'workflow'; // 'workflow' | 'history' | 'diagnostics'
const ARCHIVE_SUBTABS = [
  ['people', '人物档案'],
  ['orgs', '世界要素'],
  ['plans', '计划与行动'],
  ['events', '事件与因果'],
  ['cognition', '认知与传闻'],
];
const SETTINGS_SUBTABS = [
  ['workflow', '模型与自动'],
  ['history', '回溯与快照'],
  ['diagnostics', '健康与日志'],
];
function navigateTo(target) {
  if (ARCHIVE_SUBTABS.some(([k]) => k === target)) {
    tab = 'archive';
    archiveSubTab = target;
  } else if (SETTINGS_SUBTABS.some(([k]) => k === target)) {
    tab = 'settings';
    settingsSubTab = target;
  } else {
    tab = target;
  }
}
const busyLanes = new Map();
let laneTokenSeq = 0;
const isBusy = (lane) => (lane ? busyLanes.has(lane) : busyLanes.size > 0);
export function acquireLane(lane) {
  if (busyLanes.has(lane)) return null;
  const token = `${lane}:${++laneTokenSeq}:${Date.now()}`;
  busyLanes.set(lane, { token, startedAt: Date.now(), cancelling: false, cancellingAt: 0, cancelTimer: null });
  return token;
}
export function releaseLane(lane, token) {
  const cur = busyLanes.get(lane);
  if (!cur) return false;
  if (token && cur.token !== token) return false;
  if (cur.cancelTimer) { clearTimeout(cur.cancelTimer); cur.cancelTimer = null; }
  busyLanes.delete(lane);
  return true;
}
export function markLaneCancelling(lane, { fallbackMs = 15000, onFallback = null } = {}) {
  const cur = busyLanes.get(lane);
  if (!cur) return null;
  if (cur.cancelling) return cur.token;
  cur.cancelling = true;
  cur.cancellingAt = Date.now();
  const expectedToken = cur.token;
  cur.cancelTimer = setTimeout(() => {
    const live = busyLanes.get(lane);
    if (live && live.token === expectedToken) {
      live.cancelTimer = null;
      busyLanes.delete(lane);
      try { onFallback?.(); } catch { /* noop */ }
    }
  }, Math.max(1000, Number(fallbackMs) || 15000));
  return expectedToken;
}
export function getLaneState(lane) {
  const cur = busyLanes.get(lane);
  return cur ? { token: cur.token, startedAt: cur.startedAt, cancelling: cur.cancelling } : null;
}
const getBusyStartedAt = () => {
  const vals = [...busyLanes.values()].map(x => x.startedAt);
  return vals.length ? Math.min(...vals) : 0;
};
const LANE_NAMES = { profile: '人物解析', world: '世界推演', npc: 'NPC幕后' };
const getBusyLabel = () => [...busyLanes.entries()].map(([k, v]) => v.cancelling ? `${LANE_NAMES[k] || k}正在取消` : `${LANE_NAMES[k] || k}中`).join(' / ');
const renderLaneAbortButtons = () => {
  if (busyLanes.size <= 1) return '';
  return [...busyLanes.entries()].map(([k, v]) => v.cancelling
    ? ` <button class="og-unlock-btn" disabled>${LANE_NAMES[k] || k}正在取消…</button>`
    : ` <button data-abort-lane="${k}" class="og-unlock-btn">取消${LANE_NAMES[k] || k}</button>`).join('');
};
const hasAnyCancelling = () => [...busyLanes.values()].some(v => v.cancelling);
// Clear all lanes (used strictly by global force cancel / force unlock / chat switch / uninstall)
export function resetBusyLanes() {
  for (const cur of busyLanes.values()) {
    if (cur.cancelTimer) { clearTimeout(cur.cancelTimer); cur.cancelTimer = null; }
  }
  busyLanes.clear();
}
function setBusy(v) { if (!v) resetBusyLanes(); else acquireLane('world'); }
let modalState = null;
let peopleFilter = 'all';
let importanceFilter = 'all';
let peopleQuery = '';
let dirDraft = { type: 'direction', title: '', content: '', intensity: 'subtle', scope: 'always_public', delayTicks: 0, ttlTicks: 6, permanent: true, targetIds: [], triggerCondition: '', beatsText: '' };
let hintDraft = { type: 'hint', title: '', content: '', intensity: 'subtle', scope: 'in_scene_only', delayTicks: 0, ttlTicks: 6, permanent: false, targetIds: [], triggerCondition: '' };
let hintShowHistory = false;
let orgCategoryFilter = 'all';
let dirShowHistory = false;
let jointModules = new Set(['people', 'orgs', 'plans', 'events', 'cognition']);
let theaterSelectedNpc = 'all';
let theaterShowGlobalGuide = false;
let theaterShowNpcGuide = false;
let plansViewMode = 'by_person';
let plansOwnerFilter = 'all';
let eventsViewMode = 'by_person';
let eventsActorFilter = 'all';
let plansOpenGroups = new Set();
let eventsOpenGroups = new Set();

const toast = (m, t = 'info') => {
  try { globalThis.toastr?.[t]?.(m, 'ORIGIN'); } catch { /* noop */ }
  console[t === 'error' ? 'error' : 'log']('[ORIGIN]', m);
};
const toastErr = (e, prefix = '') => {
  if (e?.code === 'ABORTED') {
    if (e.partialCount > 0) toast(`已取消任务，已保留此前完成的 ${e.partialCount} 条记录`, 'info');
    return;
  }
  toast(`${prefix}${e?.message || String(e)}`, 'error');
};

function avatarHue(name) {
  let h = 0;
  const s = String(name || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

function monogram(name) {
  const s = String(name || '?').trim();
  return s ? s.slice(0, 1).toUpperCase() : '?';
}

function safeVisibleRecentMsgs() {
  try { return chatMessages().filter(m => m && !m.hidden).slice(-6); } catch { return []; }
}

function safeRecentText() {
  try { return safeVisibleRecentMsgs().map(m => m.text).join('\n'); } catch { return ''; }
}

function shell() {
  let root = $('#origin-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'origin-root';
    document.body.append(root);
  }
  return root;
}

function syncOrbVisibility() {
  const orb = $('#origin-orb');
  const root = $('#origin-root');
  if (!orb || !root) return;
  // NEVER hide the orb unless the panel is actually open AND rendered into DOM!
  const hasVisiblePanel = root.classList.contains('open') && !!root.querySelector('.og-panel');
  orb.classList.toggle('og-hidden', hasVisiblePanel);
}

function openModal(config) { modalState = config; render(); }
function closeModal() { modalState = null; render(); }

export function renderSceneStatusBar(list, maxCap = 4) {
  const chars = (Array.isArray(list) ? list : []).filter(Boolean);
  if (!chars.length) return '';
  const cap = Math.max(1, Math.min(12, Number(maxCap) || 4));
  return `<div class="og-scene-status-bar">
    <div class="og-scene-status-head">
      <b>在场角色状态栏</b>
      <small>共 ${chars.length} 人在场 · 按最近对话中的角色名与别名筛选（优先最新 2 楼，最多 ${cap} 人）</small>
    </div>
    <div class="og-scene-status-grid">
      ${chars.slice(0, 8).map(c => {
        const attire = String(c.state?.attire || c.profile?.aiParsed?.core?.attire || '').trim();
        const mood = String(c.state?.mood || '平静').trim();
        const doing = String(c.state?.doing || '').trim();
        return `<div class="og-scene-card">
          <div class="og-scene-card-top">
            <span class="og-scene-name">${isCoreEntity(c) ? '★ ' : ''}${esc(c.name)}</span>
            <div class="og-scene-tags">
              <span class="og-pill og-pill-sapphire">心情：${esc(mood)}</span>
              <button type="button" class="og-attire-edit-btn" data-edit-attire="${esc(c.id)}" title="手动编辑并锁定当前着装">改着装</button>
            </div>
          </div>
          <div class="og-scene-attire ${attire ? '' : 'is-empty'}">
            <span class="og-attire-tag">着装</span>
            <span>${attire ? esc(attire) : '尚未记录（点「改着装」填写）'}</span>
          </div>
          ${doing ? `<div class="og-scene-meta">状态：${esc(doing.slice(0, 32))}</div>` : ''}
        </div>`;
      }).join('')}
    </div>
  </div>`;
}

function renderModal() {
  if (!modalState) return '';
  const fieldsHtml = (modalState.fields || []).map(f => {
    if (f.type === 'select') {
      return `<label>${esc(f.label)}</label><select data-mf="${esc(f.key)}">${f.options.map(o => `<option value="${esc(o.value)}" ${String(f.value) === String(o.value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
    }
    if (f.type === 'textarea') {
      return `<label>${esc(f.label)}</label><textarea data-mf="${esc(f.key)}" rows="3" placeholder="${esc(f.placeholder || '')}">${esc(f.value || '')}</textarea>`;
    }
    if (f.type === 'checkbox') {
      return `<label class="og-check"><input type="checkbox" data-mf="${esc(f.key)}" ${f.checked ? 'checked' : ''}><span>${esc(f.label)}</span></label>`;
    }
    return `<label>${esc(f.label)}</label><input data-mf="${esc(f.key)}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}">`;
  }).join('');

  return `<div class="og-modal-backdrop" data-modal-close="1"><div class="og-modal" role="dialog" aria-modal="true"><div class="og-modal-head"><b>${esc(modalState.title)}</b><button class="og-icon-btn" data-modal-close="1" aria-label="关闭">${ICON_CLOSE}</button></div>${modalState.body ? `<p class="og-modal-body">${esc(modalState.body)}</p>` : ''}${fieldsHtml ? `<div class="og-form">${fieldsHtml}</div>` : ''}<div class="og-modal-actions"><button data-modal-close="1">${esc(modalState.cancelText || '取消')}</button><button class="og-primary" data-modal-confirm="1">${esc(modalState.confirmText || '确定')}</button></div></div></div>`;
}

function render() {
  const root = shell();
  const prevMainScroll = root.querySelector('.og-main')?.scrollTop ?? 0;
  const prevTabsScroll = root.querySelector('.og-tabs')?.scrollLeft ?? 0;
  const activeId = document.activeElement?.id || '';
  const activeSelStart = document.activeElement?.selectionStart ?? null;
  const draftInputs = {};
  for (const sel of ['#og-backstage-guide', '#og-npc-url', '#og-npc-model', '#og-url', '#og-model']) {
    const el = root.querySelector(sel);
    if (el) draftInputs[sel] = el.value;
  }
  const draftNpcGuides = {};
  root.querySelectorAll('[data-npc-guide-input]').forEach(el => {
    draftNpcGuides[el.dataset.npcGuideInput] = el.value;
  });
  const w = getWorld();
  const s = getSettings();
  if (!w) {
    root.innerHTML = `<div class="og-panel" style="max-width:460px;inset:20vh 6vw auto;">
      <header class="og-head">
        <div class="og-brand"><span class="og-mark">${ICON_BRAND}</span><div><b class="og-title">ORIGIN</b><small class="og-subtitle">独立世界模拟引擎</small></div></div>
        <button class="og-icon-btn" data-act="close" aria-label="关闭控制台">${ICON_CLOSE}</button>
      </header>
      <main class="og-main" style="padding:20px 18px;">
        <p style="margin:0 0 12px;color:var(--og-text);">当前还没检测到已打开的聊天会话，请先在酒馆里打开任意角色聊天后再点开 ORIGIN。</p>
        <button class="og-primary" data-act="close">知道了</button>
      </main>
    </div>`;
    root.querySelectorAll('[data-act="close"]').forEach(el => el.addEventListener('click', () => {
      root.classList.remove('open');
      syncOrbVisibility();
    }));
    syncOrbVisibility();
    return;
  }
  const __sr = syncRoundFromChat(w, countAssistantMessages());
  if (__sr.advanced > 0 || __sr.activated > 0 || __sr.expired > 0) { saveWorld().catch(() => {}); }
  syncOrbVisibility();

  const pendingInitCount = (w.pendingInitiatives || []).filter(pi => pi && (pi.status === 'pending' || pi.status === 'delivered_unresolved')).length;
  const activeDirCount = (w.directives || []).filter(d => d.status === 'active' && d.type !== 'hint').length;
  const activeHintCount = (w.directives || []).filter(d => d.status === 'active' && d.type === 'hint').length;
  const tabs = [
    ['overview', '总览'],
    ['archive', '世界档案'],
    ['npc_theater', `NPC幕后${w.npcTheaterLogs?.length ? ` (${w.npcTheaterLogs.length})` : ''}${pendingInitCount ? ` · 待${pendingInitCount}` : ''}`],
    ['director', `自主导演${activeDirCount ? ` (${activeDirCount})` : ''}`],
    ['hints', `潜意识暗示${activeHintCount ? ` (${activeHintCount})` : ''}`],
    ['settings', '设置'],
  ];

  const activeTheme = s?.ui?.theme || 'obsidian';
  root.dataset.theme = activeTheme;
  root.innerHTML = `<div class="og-panel">
    <header class="og-head">
      <div class="og-brand">
        <span class="og-mark">${ICON_BRAND}</span>
        <div>
          <b class="og-title">ORIGIN</b>
          <small class="og-subtitle">独立世界模拟引擎 · v${esc(w.version)}</small>
        </div>
      </div>
      <div class="og-head-actions">
        <select id="og-theme-select" class="og-theme-select" aria-label="切换配色主题">
          <option value="obsidian" ${activeTheme === 'obsidian' ? 'selected' : ''}>曜石金</option>
          <option value="jade" ${activeTheme === 'jade' ? 'selected' : ''}>青瓷玉</option>
          <option value="aurora" ${activeTheme === 'aurora' ? 'selected' : ''}>极光紫</option>
          <option value="parchment" ${activeTheme === 'parchment' ? 'selected' : ''}>羊皮昼</option>
        </select>
        <span class="og-tick-pill">WORLD ${w.tick}</span>
        <button class="og-icon-btn" data-act="close" aria-label="关闭控制台">${ICON_CLOSE}</button>
      </div>
    </header>
    <nav class="og-tabs">${tabs.map(([k, v]) => `<button data-tab="${k}" class="${tab === k ? 'active' : ''}${(k === 'npc_theater' || k === 'director' || k === 'hints') ? ' og-tab-featured' : ''}${k === 'npc_theater' ? ' og-tab-npc' : k === 'director' ? ' og-tab-dir' : k === 'hints' ? ' og-tab-hint' : ''}">${v}</button>`).join('')}</nav>
    <main class="og-main">${tab === 'archive' ? `<div class="og-subtabs" role="tablist">${ARCHIVE_SUBTABS.map(([k, v]) => `<button type="button" data-tab="${k}" class="og-mod-chip ${archiveSubTab === k ? 'active' : ''}">${v}</button>`).join('')}</div>` : tab === 'settings' ? `<div class="og-subtabs" role="tablist">${SETTINGS_SUBTABS.map(([k, v]) => `<button type="button" data-tab="${k}" class="og-mod-chip ${settingsSubTab === k ? 'active' : ''}">${v}</button>`).join('')}</div>` : ''}${renderView(w, s)}</main>
    <footer class="og-footer">
      <span class="og-status"><i class="${isBusy() ? 'busy' : ''}"></i>${isBusy() ? `${getBusyLabel()}…${renderLaneAbortButtons()} ${busyLanes.size === 1 && hasAnyCancelling() ? '<button data-act="force-unlock" class="og-unlock-btn">强制解锁</button>' : `<button data-act="abort-request" class="og-unlock-btn">${busyLanes.size > 1 ? '强制取消全部' : '取消请求'}</button>`}` : '世界引擎就绪'}${isBusy() && !(busyLanes.size === 1 && hasAnyCancelling()) && getBusyStartedAt() && (Date.now() - getBusyStartedAt() > 45000) ? ' <button data-act="force-unlock" class="og-unlock-btn">解除锁定</button>' : ''}</span>
      <span>${w.entities.length} 实体 · ${activeDirCount} 引导 · ${activeHintCount} 暗示 · ${w.plans.length} 计划 · ${w.events.length} 事件</span>
    </footer>
    ${renderModal()}
  </div>`;
  bind(root);
  const nextMain = root.querySelector('.og-main');
  if (nextMain && prevMainScroll > 0) nextMain.scrollTop = prevMainScroll;
  const nextTabs = root.querySelector('.og-tabs');
  if (nextTabs && prevTabsScroll > 0) nextTabs.scrollLeft = prevTabsScroll;
  for (const [sel, val] of Object.entries(draftInputs)) {
    const el = root.querySelector(sel);
    if (el && activeId === el.id) {
      el.value = val;
      try { el.focus(); if (activeSelStart != null) el.setSelectionRange(activeSelStart, activeSelStart); } catch {}
    }
  }
  for (const [id, val] of Object.entries(draftNpcGuides)) {
    const el = root.querySelector(`[data-npc-guide-input="${id}"]`);
    if (el && document.activeElement !== el && el.value !== val && val.length > 0 && el.value === '') {
      el.value = val;
    }
  }
  syncOrbVisibility();
}

function renderView(w, s) {
  const arr = v => (Array.isArray(v) ? v.join('；') : typeof v === 'string' ? v : '');
  const formatInlineSubhead = (raw) => {
    const safe = esc(String(raw || '').trim());
    return safe.replace(/^([^：:，。！？；]{2,14}[：:])\s*/, '<b class="og-subkey">$1</b> ');
  };
  const splitProfileItems = (val) => {
    const list = Array.isArray(val)
      ? val.flatMap(x => String(x || '').split(/\n+|；|;(?=(?:\s*[^\s]))/))
      : typeof val === 'string'
        ? val.split(/\n+|；|;(?=(?:\s*[^\s]))/)
        : [];
    return list.map(x => x.trim()).filter(Boolean);
  };
  const renderProfileItems = (val, fallback = '未知') => {
    const items = splitProfileItems(val);
    if (!items.length) return `<span class="og-kv-empty">${esc(fallback)}</span>`;
    if (items.length === 1) return `<span class="og-kv-text">${formatInlineSubhead(items[0])}</span>`;
    return `<ul class="og-kv-items">${items.map(it => `<li>${formatInlineSubhead(it)}</li>`).join('')}</ul>`;
  };
  const renderProfileKV = (label, val, tone = 'gold', fallback = '未知') =>
    `<div class="og-kv-row"><span class="og-kv-key og-kv-${tone}">${esc(label)}</span><div class="og-kv-val">${renderProfileItems(val, fallback)}</div></div>`;
  const renderNaturalParas = (raw, fallback = '暂无背景记录') => {
    const text = String(raw || '').trim();
    if (!text) return `<p class="og-para og-kv-empty">${esc(fallback)}</p>`;
    const rawParas = text.split(/\n{1,}/).map(x => x.trim()).filter(Boolean);
    const out = [];
    for (const block of rawParas) {
      if (block.length <= 105) {
        out.push(block);
        continue;
      }
      // Split long prose naturally every 2-3 sentences at CJK/ASCII terminal punctuation
      const sents = block.match(/[^。！？!?]+[。！？!?]?/g) || [block];
      let buf = '';
      let sentCount = 0;
      for (const s of sents) {
        buf += s;
        sentCount += 1;
        if ((sentCount >= 2 && buf.length >= 68) || sentCount >= 3 || buf.length >= 130) {
          out.push(buf.trim());
          buf = '';
          sentCount = 0;
        }
      }
      if (buf.trim()) out.push(buf.trim());
    }
    return out.map(pg => `<p class="og-para">${esc(pg)}</p>`).join('');
  };

  if (tab === 'overview') {
    const activeChars = w.entities.filter(x => x.status === 'active' && isCharacterEntity(x)).length;
    const ovAllNpcs = w.entities.filter(x => x.status === 'active' && isCharacterEntity(x) && !isPlayerEntity(x, w));
    const tsWorld = s.tokenSaving || {};
    const worldScopeMode = (tsWorld.worldScopeMode === 'core' || tsWorld.worldScopeMode === 'scene' || tsWorld.worldScopeMode === 'all')
      ? tsWorld.worldScopeMode
      : (tsWorld.coreOnlyWorld !== false ? 'core' : 'all');
    const ovPicked = selectActiveTargetNpcs(w, { coreOnly: worldScopeMode === 'core', scopeMode: worldScopeMode, strictCore: worldScopeMode === 'core', fallbackRecentText: safeRecentText(), recentMessages: safeVisibleRecentMsgs(), maxFallback: tsWorld.maxAutoFallbackChars || 4 });
    const ovScopeLabel = worldScopeMode === 'core' ? '核心' : worldScopeMode === 'scene' ? '在场' : '全部';
    const pendingInitCount = (w.pendingInitiatives || []).filter(pi => pi && (pi.status === 'pending' || pi.status === 'delivered_unresolved')).length;
    const dirOnlyCnt = (w.directives || []).filter(x => x.status === 'active' && x.type !== 'hint').length;
    const hintOnlyCnt = (w.directives || []).filter(x => x.status === 'active' && x.type === 'hint').length;
    const ovRt = resolveStageRouting(w, '');
    const avdCnt = selectLocalAvoidanceAnchors(w).length;

    const isEmptyWorld = !w.entities.length;
    const wpN = normalizeWorldPremise(w.meta?.worldPremise || {});
    const effP = getEffectivePacing(w, s);
    const showRecPacing = Boolean(wpN.recommendedPacing && wpN.recommendedPacing !== effP);
    const detLabel = wpN.detectedBy === 'llm' ? 'LLM 识别' : wpN.detectedBy === 'heuristic' ? '规则识别' : wpN.detectedBy === 'manual' ? '手动编辑' : wpN.detectedBy === 'profile' ? '建档提取' : '未识别';
    const confLabel = wpN.confidence === 'high' ? '高置信' : wpN.confidence === 'medium' ? '中置信' : wpN.confidence === 'low' ? '低置信' : '';
    const ovEst = estimateWorldSimCalls(w, { worldScopeMode });
    const ar = s.autoRun || {};
    const st = getAutoRunStatus();
    const td = w.meta?.lastTickDiff;
    const tm = w.meta?.timeMeta;
    const curTsKey = td?.timeScale || tm?.lastTimeScale || w.meta?.timeScale || 'scene';
    const curTsLabel = TIME_SCALES.find(x => x.key === curTsKey)?.label || curTsKey;
    const curReasonKey = td?.timeScaleReason || tm?.lastReason || '';
    const curReasonLabel = TIME_SCALE_REASON_LABELS[curReasonKey] || '';

    return `${isEmptyWorld ? `<section class="og-section og-empty-onboarding">
        <span class="og-eyebrow">ORIGIN · 独立世界模拟引擎</span>
        <h2>从你的角色卡开始</h2>
        <p>可先在下方识别并锁定「世界主轴」与推演范围，再提取角色卡与世界书人物开局。</p>
        <div class="og-inline-btns" style="margin-top:8px;">
          <button class="og-primary og-hero-btn" data-act="scan" ${isBusy('profile') ? 'disabled' : ''}>${isBusy('profile') ? '解析中…' : '提取角色卡人物开局'}</button>
          <button data-tab="workflow">配置 API</button>
          <button data-act="add-entity">手动新增条目</button>
        </div>
      </section>` : `<div class="og-pillar-strip" role="navigation" aria-label="三大核心引擎">
      <button type="button" class="og-pillar-seg og-pillar-npc" data-tab="npc_theater">
        <b>NPC幕后</b>
        <span>${(w.npcTheaterLogs || []).length} 篇${pendingInitCount ? ` · 待${pendingInitCount}` : ''}</span>
      </button>
      <button type="button" class="og-pillar-seg og-pillar-dir" data-tab="director">
        <b>自主导演</b>
        <span>${esc(ovRt.tensionLabel)} · 引导 ${dirOnlyCnt}${avdCnt ? ` · 避雷 ${avdCnt}` : ''}</span>
      </button>
      <button type="button" class="og-pillar-seg og-pillar-hint" data-tab="hints">
        <b>潜意识暗示</b>
        <span>生效 ${hintOnlyCnt} 条</span>
      </button>
    </div>

    <section class="og-hero">
      <div class="og-row-top" style="align-items:flex-start;gap:10px;flex-wrap:wrap;">
        <div>
          <span class="og-eyebrow">TICK ${w.tick} · 对话 ${Number(w.chatRound) || 0} 轮 · 自动流速：${esc(curTsLabel)}${curReasonLabel ? `（${esc(curReasonLabel)}）` : ''}</span>
          <h2>推进世界</h2>
          <p>当前范围：<b>仅${ovScopeLabel}（${ovPicked.list.length}/${ovAllNpcs.length} 人）</b>，预计 <span class="og-api-est">${esc(ovEst.label)}</span>。</p>
        </div>
        <span class="og-pill og-pill-${st.world.running ? 'gold' : st.world.lastError ? 'rose' : ar.worldEnabled ? 'emerald' : 'muted'}">${st.world.running ? '运行中' : st.world.lastError ? '上次失败' : ar.worldEnabled ? `自动每 ${ar.worldInterval || 1} 轮` : '手动模式'}</span>
      </div>
      <div class="og-inline-btns" style="flex-wrap:wrap;align-items:center;">
        <button class="og-primary og-hero-btn" data-act="simulate" ${isBusy('world') ? 'disabled' : ''}>${isBusy('world') ? '推演中…' : `推进世界 (+1 · 约 ${esc(ovEst.label)})`}</button>
        <button data-act="scan" ${isBusy('profile') ? 'disabled' : ''}>${isBusy('profile') ? '解析中…' : '重新提取人物'}</button>
        <span class="og-pill og-pill-muted">时间流速已全自动推断</span>
      </div>
      ${td ? (() => {
        const tsLabel = TIME_SCALES.find(x => x.key === td.timeScale)?.label || td.timeScale || '场景';
        const rLabel = TIME_SCALE_REASON_LABELS[td.timeScaleReason] || '';
        const tLabel = TENSION_LEVELS.find(x => x.key === td.tension)?.label || td.tension || '日常铺垫';
        const mLabel = STAGE_MODES.find(x => x.key === td.stageMode)?.label || td.stageMode || '正常引导';
        return `<div class="og-auto-strip" style="margin-top:8px;font-size:12px;">
          <span><b>上次推进（Tick ${td.tick} · 自动：${esc(tsLabel)}${rLabel ? `/${esc(rLabel)}` : ''}）：</b>人物 ${td.updated} / 计划 ${td.plans} / 承诺 ${td.commitments} / 事件 ${td.events}${td.firedDelayed ? `(到期触发 ${td.firedDelayed})` : ''} / 认知 ${td.cognition}</span>
          <span class="og-pill og-pill-violet">${esc(tLabel)} · ${esc(mLabel)}</span>
        </div>`;
      })() : ''}
    </section>`}

    <details class="og-section og-advanced-fold" style="padding:12px 14px;">
      <summary><span>选定更新角色（当前：仅${ovScopeLabel} · ${ovPicked.list.length}/${ovAllNpcs.length} 人）</span></summary>
      <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
        <div class="og-scope-bar">
          <div class="og-scope-seg" role="group" aria-label="世界推演范围">
            <button type="button" data-world-scope="core" class="${worldScopeMode === 'core' ? 'active' : ''}">仅核心</button>
            <button type="button" data-world-scope="scene" class="${worldScopeMode === 'scene' ? 'active' : ''}">仅在场</button>
            <button type="button" data-world-scope="all" class="${worldScopeMode === 'all' ? 'active' : ''}">全部</button>
          </div>
          <div class="og-inline-btns">
            <button data-act="core-pick-scene">标亮在场★</button>
            <button data-act="core-clear">清空★</button>
          </div>
        </div>
        ${worldScopeMode === 'scene' ? renderSceneStatusBar(ovPicked.list, tsWorld.maxAutoFallbackChars || 4) : ''}
        <div class="og-module-picker">
          ${ovAllNpcs.map(c => `<button data-toggle-core="${esc(c.id)}" class="og-mod-chip ${isCoreEntity(c) ? 'active og-core-chip' : ''}">${isCoreEntity(c) ? '★ ' : '☆ '}${esc(c.name)}</button>`).join('') || `<small class="og-muted">${isEmptyWorld ? '提取角色后可在此勾选核心人物★。' : '暂无活跃 NPC。'}</small>`}
        </div>
      </div>
    </details>

    <details class="og-section og-advanced-fold" style="padding:12px 14px;">
      <summary><span>高级推演：强制重推与按模块自选推理</span></summary>
      <div style="margin-top:10px;display:flex;flex-direction:column;gap:10px;">
        <div class="og-inline-btns" style="flex-wrap:wrap;">
          <button data-act="simulate-force" ${isBusy('world') ? 'disabled' : ''}>强制重推本楼层</button>
          ${(() => {
            const jEst = estimateWorldSimCalls(w, { modules: [...jointModules], worldScopeMode });
            return `<button class="og-primary" data-act="run-joint-selected" ${isBusy('world') ? 'disabled' : ''} title="${esc(jEst.breakdown.join(' · ') || '未勾选可推理模块')}">${isBusy('world') ? '推理中…' : `仅推所选 (${jointModules.size}模块 · 约 ${esc(jEst.label)})`}</button>`;
          })()}
        </div>
        <div class="og-module-picker">
          ${REASONING_MODULES.map(m => `<button data-jmod="${m.key}" class="og-mod-chip ${jointModules.has(m.key) ? 'active' : ''}">${jointModules.has(m.key) ? '✓ ' : ''}${esc(m.label)}</button>`).join('')}
        </div>
      </div>
    </details>

    <details class="og-section og-advanced-fold og-premise-card" style="padding:12px 14px;" ${isEmptyWorld && !wpN.primaryGenre ? 'open' : ''}>
      <summary><span>世界主轴（${esc(GENRE_LABELS[wpN.primaryGenre] || '未识别')}${wpN.userLocked ? ' · 已锁定' : ''}${w.meta?.worldPremiseStale ? ' · 建议重识' : ''}）</span></summary>
      <div style="margin-top:10px;">
        <div class="og-row-top">
          <div class="og-premise-badges">
            ${wpN.primaryGenre ? `<span class="og-pill og-pill-gold">${esc(GENRE_LABELS[wpN.primaryGenre] || wpN.primaryGenre)}</span>` : '<span class="og-pill og-pill-muted">尚未自动识别题材</span>'}
            ${wpN.ntrMode && wpN.ntrMode !== 'none' ? `<span class="og-pill og-pill-${wpN.ntrMode === 'forbidden' ? 'emerald' : wpN.ntrMode === 'core' ? 'rose' : 'amber'}">NTR：${esc(NTR_MODE_LABELS[wpN.ntrMode] || wpN.ntrMode)}</span>` : ''}
            ${wpN.subGenres.map(g => `<span class="og-pill og-pill-sky">${esc(GENRE_LABELS[g] || g)}</span>`).join('')}
            ${wpN.detectedBy ? `<span class="og-pill og-pill-muted">${detLabel}${confLabel ? ` · ${confLabel}` : ''}</span>` : ''}
            ${showRecPacing ? `<button type="button" class="og-premise-rec-btn" id="og-wp-apply-pacing" data-rec-pacing="${esc(wpN.recommendedPacing)}">建议节奏：${esc(PACING_PROFILES[wpN.recommendedPacing]?.label || wpN.recommendedPacing)}（一键应用）</button>` : ''}
          </div>
          <label class="og-check-inline"><input type="checkbox" id="og-wp-locked" ${wpN.userLocked ? 'checked' : ''}><span>锁定防覆盖</span></label>
        </div>
        <div class="og-premise-grid" style="margin-top:8px;">
          <label class="og-premise-field"><span>主题材（primaryGenre）</span><select id="og-wp-primary-genre">${Object.entries(GENRE_LABELS).map(([k, v]) => `<option value="${k}" ${(wpN.primaryGenre || 'other') === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
          <label class="og-premise-field"><span>NTR 设定</span><select id="og-wp-ntr-mode">${Object.entries(NTR_MODE_LABELS).map(([k, v]) => `<option value="${k}" ${(wpN.ntrMode || 'none') === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
          <label class="og-premise-field og-span-2"><span>题材基调（逗号分隔）</span><input id="og-wp-genre" type="text" value="${esc(wpN.genreTone.join('，'))}" placeholder="如：校园纯爱，轻喜剧"></label>
          <label class="og-premise-field og-span-2"><span>核心主线 / 冲突</span><input id="og-wp-conflict" type="text" value="${esc(wpN.coreConflictOrTheme)}" placeholder="一句话概括世界核心看点"></label>
          <label class="og-premise-field og-span-2"><span>世界硬规则（每行一条）</span><textarea id="og-wp-rules" rows="2" placeholder="如：境界分为练气/筑基/金丹">${esc(wpN.worldRules.join('\n'))}</textarea></label>
          <label class="og-premise-field og-span-2"><span>势力 / 格局地图（逗号分隔）</span><input id="og-wp-factions" type="text" value="${esc(wpN.factionsOrPowerMap.join('，'))}" placeholder="如：青云宗，天魔教，散修联盟"></label>
        </div>
        <div class="og-actions" style="margin-top:8px;">
          <button type="button" class="og-primary" id="og-wp-save">保存世界主轴</button>
          <button type="button" class="og-mini-btn" id="og-wp-redetect">重新识别世界书</button>
        </div>
      </div>
    </details>

    ${isEmptyWorld ? '' : `<section class="og-section">
      <h3>最近世界动态</h3>
      ${(w.events || []).slice(-6).reverse().map(e => `<article class="og-row">
        <div class="og-row-top"><b>${esc(e.title)}</b><span class="og-pill og-pill-${e.visibility === 'public' ? 'emerald' : e.visibility === 'rumor' ? 'amber' : 'muted'}">${e.visibility === 'public' ? '公开' : e.visibility === 'rumor' ? '传闻' : e.visibility === 'local' ? '同地可见' : e.visibility === 'private' ? '私密' : '可见性未知/已隔离'}</span></div>
        <p>${esc(e.description)}</p>
        <small>tick ${e.tick ?? w.tick} · 叙事筛选：${esc(e.narrativeLevel || 'db_only')}</small>
      </article>`).join('') || '<p class="og-empty">还没有世界事件。点击上方「推进世界」即可开始推演。</p>'}
    </section>`}`;
  }

  const activeArchiveSub = tab === 'archive' ? archiveSubTab : tab;
  if (activeArchiveSub === 'people') {
    const allPeople = w.entities.filter(e => e.kind === 'character');
    const report = w.meta?.lastScanReport;
    const hasTitleJunk = allPeople.some(e => e.source?.type !== 'manual' && looksLikeWorldOrTitleName(e.name));
    const effectiveImp = (e) => (isCoreEntity(e) ? 'core' : (e?.importance === 'minor' ? 'minor' : 'supporting'));
    const filtered = allPeople
      .filter(e => {
        if (peopleFilter !== 'all' && e.status !== peopleFilter) return false;
        const imp = effectiveImp(e);
        if (importanceFilter !== 'all' && imp !== importanceFilter) return false;
        if (peopleQuery.trim()) {
          const q = peopleQuery.trim().toLowerCase();
          const traits = (e.profile?.aiParsed?.personality?.surfaceTraits || []).join(' ');
          const oneLine = e.profile?.aiParsed?.core?.oneLine || '';
          return `${e.name} ${e.identity?.storyRole || ''} ${oneLine} ${traits}`.toLowerCase().includes(q);
        }
        return true;
      })
      .sort((a, b) => {
        const sA = a.status === 'active' ? 0 : a.status === 'sleeping' ? 1 : 2;
        const sB = b.status === 'active' ? 0 : b.status === 'sleeping' ? 1 : 2;
        if (sA !== sB) return sA - sB;
        const rA = IMPORTANCE_META[effectiveImp(a)]?.rank ?? 1;
        const rB = IMPORTANCE_META[effectiveImp(b)]?.rank ?? 1;
        return rA - rB;
      });

    const coreCnt = allPeople.filter(x => effectiveImp(x) === 'core').length;
    const supCnt = allPeople.filter(x => effectiveImp(x) === 'supporting').length;
    const minCnt = allPeople.filter(x => effectiveImp(x) === 'minor').length;

    return `<section class="og-section">
      <div class="og-section-head">
        <div>
          <h3>人物档案（纯静态设定库）</h3>
          <small>仅保留身份、世界观决定属性（境界/灵能/阶位等）、性格与矛盾、行为与语言风格、经历；动态情绪与行为推演已全部移至「NPC幕后」。</small>
          <small style="display:block;margin-top:3px;opacity:.82;">提示：老存档首次安装建议先点「极速建档」快速出名册、省 Token；需要完整详细人设时再用「全量解析真实人物」。若某位角色信息不全或想单独刷新，直接<b>展开该角色卡片后点击「单独解析」</b>即可（只重解析这 1 人，省 Token）。</small>
        </div>
        <div class="og-people-tools">
          <button class="og-primary" data-act="scan" ${isBusy('profile') ? 'disabled' : ''}>${isBusy('profile') ? '解析中…' : '全量解析真实人物'}</button>
          <button data-act="scan-fast" ${isBusy('profile') ? 'disabled' : ''} title="省 60%~80% Token：先快速建立人物名册，适合老存档首次安装">极速建档</button>
          <button data-act="retry-scan" ${isBusy('profile') || !report?.failed?.length ? 'disabled' : ''}>重试失败</button>
          <button data-act="dedupe-people" ${isBusy('profile') ? 'disabled' : ''} title="零 Token 自动扫描并合并拆碎的外文名/简称重复条目（合并前自动保存回滚快照）">合并重复人物</button>
          <button data-tab="npc_theater">前往 NPC幕后</button>
          <button data-act="clean-roster" ${isBusy('profile') ? 'disabled' : ''}>清理杂项</button>
        </div>
      </div>

      ${hasTitleJunk ? `<div class="og-note og-warn-note"><b>检测到旧版误登记的世界/作品标题</b><p>点击右上角「全量解析真实人物」即可自动归档该标题并从角色卡和世界书中提取真正的具名人物。</p></div>` : ''}
      ${w.meta?.activeWorldCard?.title ? `<div class="og-world-banner"><span class="og-badge-gold">来源世界卡</span><b>${esc(w.meta.activeWorldCard.title)}</b><small>${w.meta.activeWorldCard.worldbookName ? `世界书：${esc(w.meta.activeWorldCard.worldbookName)} · ` : ''}已登记 ${allPeople.length} 人</small></div>` : ''}

      <div class="og-roster-summary">
        <span>玩家：${esc(w.meta?.player?.name || '未扫描')}</span>
        <span>总数：${allPeople.length}</span>
        <span><b>重要度</b>：核心 ${coreCnt} / 常驻 ${supCnt} / 边缘 ${minCnt}</span>
        <span>待确认：${w.pendingCleanup?.length || 0}</span>
      </div>

      <div class="og-filter-bar">
        <label class="og-search">${ICON_SEARCH}<input id="og-people-search" placeholder="搜索人物姓名、性格或身份…" value="${esc(peopleQuery)}"></label>
        <div class="og-filter-pills">
          ${[['all', '全部'], ['active', '活跃'], ['sleeping', '休眠'], ['dead', '已故']].map(([k, v]) => `<button data-pfilter="${k}" class="${peopleFilter === k ? 'active' : ''}">${v}</button>`).join('')}
        </div>
      </div>
      <div class="og-filter-pills og-imp-filter">
        ${[['all', '全部重要度'], ['core', '核心角色'], ['supporting', '常驻配角'], ['minor', '边缘人物']].map(([k, v]) => `<button data-impfilter="${k}" class="${importanceFilter === k ? 'active' : ''}">${v}</button>`).join('')}
      </div>

      ${w.meta?.activeScope && !w.meta.activeScope.rosterComplete ? `<div class="og-note og-error-note"><b>群聊名单提示</b><p>未匹配到角色卡的群成员引用：${esc((w.meta.activeScope.missingRefs || []).join('、'))}。旧档案已移入待确认区。</p></div>` : ''}
      ${w.pendingCleanup?.length ? `<div class="og-note"><b>待确认清理（${w.pendingCleanup.length} 条）</b><p>以下条目来源不明，请确认后再移除。</p><button data-act="review-pending">选择并清理待确认项</button></div>` : ''}
      ${report?.failed?.length ? `<div class="og-note og-error-note"><b>上次解析失败（${report.failed.length}）</b>${report.failed.map(x => `<p><b>${esc(x.name)}</b>：${esc(x.error)}</p>`).join('')}</div>` : ''}

      <div class="og-char-list">
      ${filtered.map(e => {
        const a = e.profile?.aiParsed || {};
        const locks = Object.keys(e.manualLocks || {});
        const hue = avatarHue(e.name);
        const statusClass = e.status === 'active' ? 'emerald' : e.status === 'sleeping' ? 'amber' : 'rose';
        const statusText = e.status === 'active' ? '活跃' : e.status === 'sleeping' ? '休眠' : '已故';
        const impKey = effectiveImp(e);
        const impMeta = IMPORTANCE_META[impKey] || IMPORTANCE_META.supporting;
        const stagnant = Number(e.stagnantTicks || 0);
        const boundHints = (w.directives || []).filter(d => d.status === 'active' && d.type === 'hint' && (d.targetIds || []).includes(e.id)).length;
        const traits = [...(a.personality?.surfaceTraits || []), ...(a.personality?.deepTraits || [])].slice(0, 4);
        const originLabel = e.profile?.extractOrigin === 'worldbook' ? '嵌入世界书' : e.profile?.extractOrigin === 'chat' ? '聊天正文' : '角色卡原文';
        const displayAttire = String(e.state?.attire || a.core?.attire || '').trim();
        const openByDefault = filtered.length <= 2;
        return `<details class="og-person og-imp-${impKey}" ${openByDefault ? 'open' : ''}>
          <summary>
            <div class="og-person-head">
              <span class="og-avatar" style="--av-hue:${hue}">${esc(monogram(e.name))}</span>
              <div class="og-person-meta">
                <div class="og-person-title">
                  <b>${esc(e.name)}</b>
                  <span class="og-pill og-pill-${impMeta.cls}">${impMeta.label}</span>
                  <span class="og-pill og-pill-${statusClass}">${statusText}</span>
                  <span class="og-pill og-pill-gold">${esc(e.identity?.storyRole || '未明确')}</span>
                  ${boundHints ? `<span class="og-pill og-pill-violet">暗示 ${boundHints}</span>` : ''}
                  ${Number(e.prepStreak) >= 1 ? `<span class="og-pill og-pill-sky">铺垫 ${Number(e.prepStreak)} 轮</span>` : ''}
                  ${stagnant >= 3 ? `<span class="og-pill og-pill-warn">停滞 ${stagnant} 轮</span>` : ''}
                  ${locks.length ? `<span class="og-pill og-pill-muted">已锁定</span>` : ''}
                </div>
                <p class="og-person-oneliner">${esc(a.core?.oneLine || e.profile?.description?.slice(0, 100) || a.history?.background?.slice(0, 80) || '尚未提取简介')}</p>
                <div class="og-trait-row">
                  <span class="og-chip-sub">${originLabel}</span>
                  ${displayAttire ? `<span class="og-chip-sub">着装：${esc(displayAttire.slice(0, 24))}</span>` : ''}
                  ${(a.worldAttributes || a.core?.worldAttributes) ? `<span class="og-chip-sub">世界观属性：${esc(String(a.worldAttributes || a.core?.worldAttributes).slice(0, 36))}</span>` : ''}
                  ${traits.map(t => `<span class="og-chip-trait">${esc(t)}</span>`).join('')}
                </div>
              </div>
            </div>
            <span class="og-chevron">${ICON_CHEVRON}</span>
          </summary>
          <div class="og-person-body">
            <div class="og-field og-span-2 og-mg-box">
              <div class="og-row-top">
                <label>总目标（masterGoal）${e.masterGoal?.status === 'achieved' ? ' · 已达成' : ''}</label>
                <button type="button" class="og-mini-btn" data-edit-mg="${esc(e.id)}">编辑总目标</button>
              </div>
              <div class="og-mg-summary">${esc(e.masterGoal?.summary || '尚未设置（可点右侧编辑，或全量建档自动提取）')}</div>
              <div class="og-mg-bar-row">
                <div class="og-mg-bar"><span style="width:${Math.max(0, Math.min(100, Number(e.masterGoal?.progress) || 0))}%"></span></div>
                <small>${Math.max(0, Math.min(100, Number(e.masterGoal?.progress) || 0))}%${Array.isArray(e.masterGoal?.targetRefs) && e.masterGoal.targetRefs.length ? ` · 关联：${esc(e.masterGoal.targetRefs.join('、'))}` : ''}</small>
              </div>
              <div class="og-mg-edit-form" data-mg-form="${esc(e.id)}" hidden>
                <div class="og-mg-edit-row">
                  <input type="text" data-mg-summary="${esc(e.id)}" value="${esc(e.masterGoal?.summary || '')}" placeholder="总目标描述（summary）">
                  <input type="number" min="0" max="100" data-mg-progress="${esc(e.id)}" value="${Math.max(0, Math.min(100, Number(e.masterGoal?.progress) || 0))}" placeholder="0~100">
                </div>
                <input type="text" data-mg-refs="${esc(e.id)}" value="${esc((Array.isArray(e.masterGoal?.targetRefs) ? e.masterGoal.targetRefs : []).join('，'))}" placeholder="关联目标对象（逗号分隔，用于空间可达判断）">
                <div class="og-actions">
                  <button type="button" class="og-primary og-mini-btn" data-save-mg="${esc(e.id)}">保存</button>
                  <button type="button" class="og-mini-btn" data-cancel-mg="${esc(e.id)}">取消</button>
                </div>
              </div>
            </div>
            <div class="og-field"><label>四层身份与着装</label><div class="og-kv-list">${renderProfileKV('酒馆', e.identity?.tavernRole || 'unknown', 'muted')}${renderProfileKV('故事', `${e.identity?.storyRole || '未明确'}（置信度 ${e.identity?.confidence ?? '未知'}）`, 'gold')}${renderProfileKV('重要度', impMeta.label, 'sky')}${renderProfileKV('真实性', e.identity?.realityStatus || 'confirmed', 'emerald')}${renderProfileKV('当前着装', displayAttire || '尚未记录（可点下方「改着装」填写）', displayAttire ? 'amber' : 'muted')}</div></div>
            <div class="og-field"><label>世界观决定属性（境界 / 灵能 / 体系）</label><div class="og-kv-body">${renderProfileItems(a.worldAttributes || a.core?.worldAttributes || a.behavior?.skills, '未提取（可点「手动编辑/锁定」补充）')}</div></div>
            <div class="og-field"><label>性格与矛盾</label><div class="og-kv-list">${renderProfileKV('表层', a.personality?.surfaceTraits, 'sky')}${renderProfileKV('深层', a.personality?.deepTraits, 'violet')}${renderProfileKV('价值观', a.personality?.values, 'emerald')}${renderProfileKV('恐惧', a.personality?.fears, 'amber')}${renderProfileKV('矛盾', a.personality?.contradictions, 'rose', '无')}</div></div>
            <div class="og-field"><label>行为与语言风格</label><div class="og-kv-list">${renderProfileKV('语言风格', a.behavior?.speechStyle, 'gold')}${renderProfileKV('习惯', a.behavior?.dailyHabits, 'sky')}${renderProfileKV('技能', a.behavior?.skills, 'emerald')}</div></div>
            <div class="og-field og-span-2"><label>经历与证据（来源：${originLabel}）</label><div class="og-long og-paras">${renderNaturalParas(a.history?.background, '暂无背景记录')}</div><small class="og-kv-meta">证据 ${a.evidence?.length || 0} 条 · 完整度 ${esc(a.completeness?.score ?? 0)}/100</small></div>
            ${Array.isArray(a.lockedStages) && a.lockedStages.length ? `<div class="og-field og-span-2 og-note" style="padding:8px 10px;"><label>🔒 已隔离未解锁阶段（${a.lockedStages.length} 条 · 不进默认推演与正文）</label><div style="display:flex;flex-direction:column;gap:4px;margin-top:4px;">${a.lockedStages.map(st => `<small><b>[${esc(st.condition || '条件未达成')}]</b> ${esc(st.note || '')}</small>`).join('')}</div></div>` : ''}
            <div class="og-actions og-span-2">
              ${isPlayerEntity(e, w)
                ? '<span class="og-pill og-pill-gold">玩家主角 · 由你掌控</span>'
                : `<button data-toggle-core="${e.id}" class="${isCoreEntity(e) ? 'og-primary' : ''}">${isCoreEntity(e) ? '★ 核心角色' : '☆ 设为核心'}</button><button data-hint-for="${e.id}">给Ta加潜意识暗示</button>`}
              <button data-parse-one="${e.id}" ${isBusy('profile') ? 'disabled' : ''} title="仅重解析该角色，固定调用 1 次 API">单独解析 (1次)</button>
              <button data-edit-attire="${esc(e.id)}">改着装</button>
              <button data-edit="${e.id}">手动编辑/锁定</button>
              ${isPlayerEntity(e, w) ? '' : `<button data-merge-person="${e.id}">合并到…</button>`}
              <button data-status="active" data-id="${e.id}">唤醒</button>
              <button data-status="sleeping" data-id="${e.id}">休眠</button>
              <button data-status="dead" data-id="${e.id}">已故</button>
              ${isPlayerEntity(e, w) ? '' : `<button data-delete-person="${e.id}" class="og-delete-btn">手动删除</button>`}
            </div>
          </div>
        </details>`;
      }).join('') || '<p class="og-empty">没有符合当前筛选条件的人物。点击「全量解析真实人物」开始扫描。</p>'}
      </div>
    </section>`;
  }
  if (tab === 'npc_theater') {
    const rawActiveNpcs = (w.entities || []).filter(e => isCharacterEntity(e) && e.status === 'active' && !isPlayerEntity(e, w));
    const activeNpcs = rawActiveNpcs.slice().sort((a, b) => (isCoreEntity(b) ? 1 : 0) - (isCoreEntity(a) ? 1 : 0));
    const tsNpc = s.tokenSaving || {};
    const npcScopeMode = (tsNpc.npcScopeMode === 'core' || tsNpc.npcScopeMode === 'scene' || tsNpc.npcScopeMode === 'all')
      ? tsNpc.npcScopeMode
      : (tsNpc.coreOnlyNpc !== false ? 'core' : 'all');
    const allowPendingBypass = isPendingBypassEnabled(tsNpc);
    const thPicked = selectActiveTargetNpcs(w, { coreOnly: npcScopeMode === 'core', scopeMode: npcScopeMode, strictCore: npcScopeMode === 'core', fallbackRecentText: safeRecentText(), recentMessages: safeVisibleRecentMsgs(), maxFallback: tsNpc.maxAutoFallbackChars || 4 });
    const thPickedIds = new Set(thPicked.list.map(x => x.id));
    const thClock = getNextTheaterClock(w);
    const thBypassList = (npcScopeMode === 'core' && allowPendingBypass)
      ? activeNpcs
          .filter(ent => !thPickedIds.has(ent.id))
          .filter(ent => (Number(ent.bypassCooldownUntilTick) || 0) <= thClock)
          .filter(ent => (w.pendingInitiatives || []).some(pi => isInitiativeActiveAt(pi, thClock, 2) && (Number(pi.cascadeDepth) || 0) < 1 && !isSameActorIdentity(pi.fromId, pi.fromName, ent.id, ent.name) && isSameActorIdentity(pi.targetId, pi.targetName, ent.id, ent.name)))
          .slice(0, 2)
      : [];
    const thFinalList = [...thPicked.list, ...thBypassList];
    const thScopeLabel = npcScopeMode === 'core' ? '核心' : npcScopeMode === 'scene' ? '在场' : '全部';
    const logs = Array.isArray(w.npcTheaterLogs) ? w.npcTheaterLogs : [];
    const archiveLogs = Array.isArray(w.npcTheaterArchive) ? w.npcTheaterArchive : [];
    const eff = getEffectiveNpcApi();
    const logCountByNpc = new Map();
    const archCountByNpc = new Map();
    for (const l of logs) logCountByNpc.set(l.entityId, (logCountByNpc.get(l.entityId) || 0) + 1);
    for (const l of archiveLogs) archCountByNpc.set(l.entityId, (archCountByNpc.get(l.entityId) || 0) + 1);
    const activeIdSet = new Set(activeNpcs.map(c => c.id));
    const inactiveWithLogs = (w.entities || [])
      .filter(e => isCharacterEntity(e) && !activeIdSet.has(e.id) && !isPlayerEntity(e, w) && ((logCountByNpc.get(e.id) || 0) + (archCountByNpc.get(e.id) || 0) > 0));
    const selectableNpcs = [...activeNpcs, ...inactiveWithLogs];

    if (theaterSelectedNpc !== 'all' && !selectableNpcs.some(c => c.id === theaterSelectedNpc)) {
      theaterSelectedNpc = 'all';
    }
    const selectedNpc = theaterSelectedNpc === 'all' ? null : selectableNpcs.find(c => c.id === theaterSelectedNpc) || null;
    const selectedIsActive = selectedNpc ? activeIdSet.has(selectedNpc.id) : false;
    const visibleLogs = selectedNpc ? logs.filter(l => l.entityId === selectedNpc.id) : logs;
    const visibleArchive = selectedNpc ? archiveLogs.filter(l => l.entityId === selectedNpc.id) : archiveLogs;
    const globalGuideText = String(w.npcBackstageGuide || '').trim();
    const ar = s.autoRun || {};
    const st = getAutoRunStatus();

    const renderLogCard = (l) => {
      const pKey = l.perception || (l.visibility === 'offscreen_secret' ? 'unseen' : l.visibility === 'in_scene' ? 'in_scene' : 'witnessed');
      const pm = PERCEPTION_META[pKey] || PERCEPTION_META.unseen;
      const shortWarn = (Number(l.charCount) || 0) < 60;
      const q = l.quality && typeof l.quality === 'object' ? l.quality : null;
      const qSkipped = Boolean(q && (q.skipped || q.grade === 'skipped' || q.score == null));
      const qCls = q && !qSkipped ? (q.score >= 8 ? 'emerald' : q.score >= 6 ? 'muted' : 'amber') : 'muted';
      const qTitle = q?.issues?.length ? q.issues.join('；') : (q ? `时间档位：${q.timeTierLabel || ''}（建议 ${q.targetRange || ''}）` : '');
      const hasMeta = !!(l.endStateMatchCheck || l.goal || l.motive || l.schemes || l.capabilityCheck || l.affectedActors?.length || l.awareActors?.length || l.links?.length || l.perceptionReason || l.stateSnapshot || l.locationSnapshot || l.apiUsed || q || l.waitReason);
      return `<article class="og-th-article og-th-card og-th-${esc(pKey)}">
        <div class="og-row-top og-th-article-head">
          <div class="og-person-title">
            ${selectedNpc ? `<b>${esc(l.timeSpan || '幕后片段')}</b>` : `<b>${esc(l.entityName)}</b>${l.timeSpan ? `<span class="og-chip-sub">${esc(l.timeSpan)}</span>` : ''}`}
            <span class="og-pill og-pill-${pm.cls}">${pm.label}</span>
            <span class="og-pill og-pill-${shortWarn ? 'amber' : 'muted'}">${Number(l.charCount) || 0} 字${shortWarn ? ' · 过短' : ''}</span>
            ${q ? (qSkipped ? `<span class="og-pill og-pill-muted" title="非中文叙述已跳过中文关键词质检">跳过质检</span>` : `<span class="og-pill og-pill-${qCls}" title="${esc(qTitle)}">剧情 ${q.score}/10${q.rewritten ? ' · 已补写' : ''}${l.qualityFlag ? ' · 偏弱' : ''}</span>`) : ''}
          </div>
          ${l.moodSnapshot ? `<span class="og-pill og-pill-sapphire">情绪：${esc(l.moodSnapshot)}</span>` : ''}
        </div>
        <div class="og-theater-prose og-th-prose-v4">${esc(l.narrative)}</div>
        ${l.mainChatBridge && pm.injects ? `<div class="og-note og-th-bridge"><small><b>时间先后双向管制（${l.governingRule === 'npc_controls_main' ? '幕后先发生·正文必须继承' : '在场同步·正文优先'}）：</b>${esc(l.mainChatBridge)}</small></div>` : ''}
        ${hasMeta ? `<details class="og-th-meta-fold">
          <summary>内心剖析与元数据</summary>
          <div class="og-th-meta-body">
            ${l.stateSnapshot ? `<p><b>状态快照：</b>${esc(l.stateSnapshot)}</p>` : ''}
            ${l.locationSnapshot ? `<p><b>位置快照：</b>${esc(l.locationSnapshot)}</p>` : ''}
            ${l.perceptionReason ? `<p><b>认知判定：</b>${esc(l.perceptionReason)}</p>` : ''}
            ${l.endStateMatchCheck ? `<p><b>结尾对齐校验：</b>${esc(l.endStateMatchCheck)}</p>` : ''}
            ${l.goal ? `<p><b>目的：</b>${esc(l.goal)}</p>` : ''}
            ${l.motive ? `<p><b>深层动机：</b>${esc(l.motive)}</p>` : ''}
            ${l.schemes ? `<p><b>心里的小算盘：</b>${esc(l.schemes)}</p>` : ''}
            ${l.capabilityCheck ? `<p><b>能力与耗时边界：</b>${esc(l.capabilityCheck)}</p>` : ''}
            ${l.affectedActors?.length ? `<p><b>客观受影响角色：</b>${esc(l.affectedActors.join('、'))}</p>` : ''}
            ${l.awareActors?.length ? `<p><b>当下真正知情角色：</b>${esc(l.awareActors.join('、'))}</p>` : ''}
            ${l.links?.length ? `<p><b>跨人物/势力关联：</b>${esc(l.links.join('；'))}</p>` : ''}
            ${l.actionOutcome ? `<p><b>行动结果：</b>${esc(l.actionOutcome)}${l.waitReason ? `（等待原因：${esc(l.waitReason)}）` : ''}</p>` : ''}
            ${q ? `<p><b>剧情质检：</b>${q.score}/10（${esc(q.timeTierLabel || '')} · 建议 ${esc(q.targetRange || '')}）${q.issues?.length ? ` · 提示：${esc(q.issues.join('；'))}` : ''}</p>` : ''}
            ${l.apiUsed ? `<p class="og-muted"><b>调用来源：</b>${esc(l.apiUsed)}</p>` : ''}
          </div>
        </details>` : ''}
        <div class="og-actions og-th-actions">
          <button data-theater-one="${esc(l.entityId)}" data-theater-replace="${esc(l.id)}" ${isBusy('npc') ? 'disabled' : ''} title="原地覆盖重推该角色，约 1 次 API">重推「${esc(l.entityName)}」 (1次)</button>
          <button data-th-del="${l.id}">删除此篇</button>
        </div>
      </article>`;
    };

    const selectedLastLog = selectedNpc ? logs.find(l => l.entityId === selectedNpc.id) : null;
    const selectedGuideText = selectedNpc ? String(w.npcBackstageGuides?.[selectedNpc.id] || '').trim() : '';
    const thEst = estimateNpcTheaterCalls(w, thFinalList, s);
    const lastLedger = w.meta?.lastBatchLedger && w.meta.lastBatchLedger.type === 'npc' ? w.meta.lastBatchLedger : null;

    return `<section class="og-section">
      <div class="og-section-head">
        <div>
          <h3>NPC 幕后${w.meta?.latestWorldTime ? ` · 截止至 ${esc(w.meta.latestWorldTime)}` : ''}</h3>
          <small>补全上次幕后至最新正文结尾的同期剧情，不预测未来；按人切换阅读更清爽。</small>
        </div>
        <div class="og-inline-btns">
          <span class="og-pill og-pill-${eff.isDedicated ? 'violet' : 'muted'}">${eff.isDedicated ? `独立API · ${esc(eff.model)}` : `主API · ${esc(eff.model || '未配置')}`}</span>
          <button class="og-primary" data-act="run-theater-all" ${isBusy('npc') || !thFinalList.length ? 'disabled' : ''} title="${thEst.savedCalls > 0 ? `合批模式：原需 ${thEst.baselineCalls} 次，合批后预计 ${thEst.estimatedCalls} 次` : '按人数每人调用 1 次 API'}">${isBusy('npc') ? '同步中…' : `同步${thScopeLabel} (${thFinalList.length}人 · 约${thEst.estimatedCalls}次API)`}</button>
        </div>
      </div>
      <div class="og-scope-bar">
        <div class="og-scope-seg" role="group" aria-label="NPC 幕后同步范围">
          <button type="button" data-npc-scope="core" class="${npcScopeMode === 'core' ? 'active' : ''}">仅核心</button>
          <button type="button" data-npc-scope="scene" class="${npcScopeMode === 'scene' ? 'active' : ''}">仅在场</button>
          <button type="button" data-npc-scope="all" class="${npcScopeMode === 'all' ? 'active' : ''}">全部</button>
        </div>
        ${npcScopeMode === 'core' ? `<label class="og-check-inline" title="开启后，有待回应互动的非核心角色最多可插队 2 人"><input type="checkbox" id="og-allow-pending-bypass" ${allowPendingBypass ? 'checked' : ''}><span>允许待回应插队（≤2）</span></label>` : ''}
        <label class="og-check-inline" title="节省请求模式（默认关闭）：private 承诺与部分参与承诺物理分组隔离，常规合批共享 privateGoal 以省 Token；开启严格隔离后：携带 privateGoal/privateDesire 或 owner 私有知识的 NPC 全部拆单人隔离"><input type="checkbox" id="og-strict-private-iso" ${(tsNpc.strictIsolation || tsNpc.strictPrivateIsolation) ? 'checked' : ''}><span>严格单人私密推演</span></label>
        <div class="og-pacing-bar">
          <label class="og-check-inline" title="控制 NPC 幕后从铺垫迈向实质行动的推进速度"><span>节奏</span>
            <select id="og-theater-pacing">
              ${Object.entries(PACING_PROFILES).map(([k, v]) => `<option value="${k}" ${getEffectivePacing(w, s) === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
            </select>
          </label>
          <label class="og-check-inline" title="勾选后仅对当前存档生效；未勾选则读写全局默认节奏">
            <input type="checkbox" id="og-theater-pacing-override" ${w.settings?.theater?.override === true ? 'checked' : ''}>
            <span>仅本存档</span>
          </label>
        </div>
      </div>
      <div class="og-scope-preview ${!thFinalList.length ? 'is-empty' : ''}">
        ${thFinalList.length
          ? `<span>本次将同步 <b>${thFinalList.length}/${activeNpcs.length}</b> 人（预计 <span class="og-api-est">${thEst.label}</span> · ${thEst.mode === 'step' ? '精细分步' : (thEst.mode === 'light_batch' ? `轻量小批≤${thEst.batchSize}人` : `省次合批≤${thEst.batchSize}人`)}${thEst.isolatedCount ? ` · ${thEst.isolatedCount}人独立隔离` : ''} · ${eff.isDedicated ? '副API' : '主API'}）：</span>${thFinalList.slice(0, 8).map(c => `<span class="og-chip-sub${thBypassList.some(b => b.id === c.id) ? ' og-chip-bypass' : ''}">${thBypassList.some(b => b.id === c.id) ? '↻ ' : ''}${esc(c.name)}</span>`).join('')}${thFinalList.length > 8 ? `<span class="og-chip-sub">等 ${thFinalList.length} 人</span>` : ''}${thEst.estimatedCalls >= 8 ? `<span class="og-pill og-pill-warn">预计次数较多，建议切「仅核心」或开启「省次数合批」</span>` : ''}${lastLedger ? `<span class="og-chip-sub" title="上次合批真实请求账本（含重试与补偿）">上次账本：原${lastLedger.baselineCalls}次→实发${lastLedger.actualRequests}次（省${lastLedger.savedPct}% · Token：${lastLedger.usageTokens != null ? lastLedger.usageTokens : '未提供'}）</span>` : ''}`
          : (npcScopeMode === 'core'
              ? `<span>当前「仅核心」未勾选任何 ★ 角色，不会静默更新（0 次 API）。请到「世界总览」点亮 ★，或切换至「仅在场 / 全部」。</span>`
              : `<span>当前正文未检测到在场 NPC（0 次 API），可切换至「仅核心」或「全部」。</span>`)}
      </div>
      ${npcScopeMode === 'scene' ? renderSceneStatusBar(thFinalList, tsNpc.maxAutoFallbackChars || 4) : ''}
      <div class="og-auto-strip">
        <span>随正文自动同步：<b>${ar.npcEnabled ? `已开启（每 ${ar.npcInterval || 1} 轮 · 约 ${thEst.estimatedCalls} 次 API）` : `未开启（开启后每轮约 ${thEst.estimatedCalls} 次 API）`}</b>${st.npc.lastError ? ` · <span style="color:var(--og-rose);">${esc(st.npc.lastError.slice(0, 60))}</span>` : ''}</span>
        <span class="og-pill og-pill-${st.npc.running ? 'violet' : st.npc.lastError ? 'rose' : ar.npcEnabled ? 'emerald' : 'muted'}">${st.npc.running ? '同步中' : st.npc.lastError ? '上次失败' : ar.npcEnabled ? '待命' : '已关闭'}</span>
      </div>
      <details class="og-fold-bar" data-th-fold="global" ${theaterShowGlobalGuide ? 'open' : ''}>
        <summary>
          <span><b>总体导向</b> <small class="og-fold-preview">${globalGuideText ? esc(globalGuideText.slice(0, 36) + (globalGuideText.length > 36 ? '…' : '')) : '未设置（点击展开添加全局约束）'}</small></span>
          <span class="og-pill og-pill-${globalGuideText ? 'gold' : 'muted'}">${globalGuideText ? '已设' : '未设'}</span>
        </summary>
        <div class="og-fold-body">
          <textarea id="og-backstage-guide" rows="2" placeholder="例如：全员优先保住自身底牌与体面；暗线势力开始收拢人手；严禁任何角色越过正文当前时间节点……">${esc(w.npcBackstageGuide || '')}</textarea>
          <div class="og-inline-btns" style="margin-top:8px;justify-content:flex-end;">
            <button data-act="clear-backstage-guide">清空</button>
            <button class="og-primary" data-act="save-backstage-guide">保存总体导向</button>
          </div>
        </div>
      </details>
      <div class="og-switcher" role="tablist" aria-label="切换 NPC 幕后角色">
        <button class="og-switcher-chip ${!selectedNpc ? 'active' : ''}" data-th-select="all">全部 <span class="og-count-badge">${logs.length}</span></button>
        ${activeNpcs.map(c => {
          const cnt = logCountByNpc.get(c.id) || 0;
          const hasG = !!(w.npcBackstageGuides?.[c.id] || '').trim();
          const isSel = selectedNpc?.id === c.id;
          return `<button class="og-switcher-chip ${isSel ? 'active' : ''} ${isCoreEntity(c) ? 'is-core' : ''}" data-th-select="${esc(c.id)}">${isCoreEntity(c) ? '★ ' : ''}${esc(c.name)}${hasG ? '<i class="og-dot-guide" title="已设单独导向"></i>' : ''}${cnt ? ` <span class="og-count-badge">${cnt}</span>` : ''}</button>`;
        }).join('') || '<small class="og-muted">暂无活跃 NPC，请先在「人物档案」提取人物。</small>'}
        ${inactiveWithLogs.map(c => {
          const cnt = (logCountByNpc.get(c.id) || 0) + (archCountByNpc.get(c.id) || 0);
          const isSel = selectedNpc?.id === c.id;
          return `<button class="og-switcher-chip ${isSel ? 'active' : ''}" data-th-select="${esc(c.id)}" title="${c.status === 'dead' ? '已故' : '休眠'}角色历史记录">${c.status === 'dead' ? '† ' : ''}${esc(c.name)} <span class="og-count-badge">${cnt}</span></button>`;
        }).join('')}
      </div>
    </section>
    ${selectedNpc ? `<section class="og-section og-th-focus-card">
      <div class="og-th-focus-head">
        <div class="og-person-head">
          <span class="og-avatar" style="--av-hue:${avatarHue(selectedNpc.name)}">${esc(monogram(selectedNpc.name))}</span>
          <div class="og-person-meta">
            <div class="og-person-title">
              <b>${esc(selectedNpc.name)}</b>
              <button data-toggle-core="${esc(selectedNpc.id)}" class="og-core-btn ${isCoreEntity(selectedNpc) ? 'active' : ''}">${isCoreEntity(selectedNpc) ? '★ 核心' : '☆ 设为核心'}</button>
            </div>
            <div class="og-trait-row">
              <span class="og-pill og-pill-sapphire">情绪：${esc(selectedNpc.state?.mood || '平静')}</span>
              <span class="og-pill og-pill-muted">位置：${esc(selectedNpc.state?.location || '未知')}</span>
              ${selectedNpc.state?.attire ? `<span class="og-pill og-pill-amber">着装：${esc(String(selectedNpc.state.attire).slice(0, 28))}</span>` : ''}
              <span class="og-pill og-pill-muted">起点：${esc(selectedLastLog?.endTimeLabel || '新剧情开始')}</span>
            </div>
            <small>状态：${esc(selectedNpc.state?.doing || '待推演')} · 目的：${esc(selectedNpc.state?.publicGoal || selectedNpc.state?.goal || '未设')}${selectedNpc.state?.nextStep ? ` · 下一步：${esc(selectedNpc.state.nextStep)}` : ''}</small>
            ${(() => {
              const arc = selectedNpc.personalArc || {};
              const parts = [];
              if (arc.coreGoal) parts.push(`核心目标：${arc.coreGoal}`);
              if (arc.dilemma) parts.push(`当前困境：${arc.dilemma}`);
              if (arc.lastChange) parts.push(`近期变化：${arc.lastChange}`);
              if (selectedNpc.state?.waitReason) parts.push(`暂缓等待：${selectedNpc.state.waitReason}`);
              else if ((Number(selectedNpc.stagnantTicks) || 0) >= 2) parts.push(`停滞 ${selectedNpc.stagnantTicks} 轮（下轮将强制推进）`);
              const chains = projectRelationChainsForNpc(w, selectedNpc, 4).filter(c => c.status !== 'resolved').slice(0, 2);
              if (chains.length) {
                parts.push(`连续互动：${chains.map(c => {
                  const safeFollow = c.sharedFollowUp || c.myPrivateFollowUp || c.myFollowUp || '';
                  return `${c.counterpart}(${c.targetReaction || c.status}${safeFollow ? `·${safeFollow.slice(0, 18)}` : ''})`;
                }).join('；')}`);
              }
              return parts.length ? `<small class="og-muted" style="display:block;margin-top:4px;">${esc(parts.join(' ｜ '))}</small>` : '';
            })()}
          </div>
        </div>
        ${selectedIsActive ? `<button class="og-primary og-th-focus-btn" data-theater-one="${esc(selectedNpc.id)}" ${isBusy('npc') ? 'disabled' : ''}>${isBusy('npc') ? '推演中…' : `推演「${esc(selectedNpc.name)}」`}</button>` : `<span class="og-pill og-pill-muted">${selectedNpc.status === 'dead' ? '已故 · 仅阅历史' : '休眠 · 仅阅历史'}</span>`}
      </div>
      <details class="og-fold-bar" data-th-fold="npc" ${theaterShowNpcGuide ? 'open' : ''} style="margin-top:10px;">
        <summary>
          <span><b>单独幕后导向</b> <small class="og-fold-preview">${selectedGuideText ? esc(selectedGuideText.slice(0, 34) + (selectedGuideText.length > 34 ? '…' : '')) : '次级优先（若与总体导向冲突以总体为准）'}</small></span>
          <span class="og-pill og-pill-${selectedGuideText ? 'gold' : 'muted'}">${selectedGuideText ? '已设' : '可选'}</span>
        </summary>
        <div class="og-fold-body">
          <textarea data-npc-guide-input="${esc(selectedNpc.id)}" rows="2" placeholder="可选：单独约束「${esc(selectedNpc.name)}」这段幕后的倾向与动线……">${esc(w.npcBackstageGuides?.[selectedNpc.id] || '')}</textarea>
          <div class="og-inline-btns" style="margin-top:8px;justify-content:space-between;align-items:center;flex-wrap:wrap;">
            <label class="og-check-inline" style="font-size:12px;" title="开启后，合批推演时该角色强制拆为 1 人单批，实现物理隔离"><input type="checkbox" data-toggle-isolate-batch="${esc(selectedNpc.id)}" ${selectedNpc.isolateBatch ? 'checked' : ''} /> 合批独立隔离（1人单批）</label>
            <div class="og-inline-btns">
              ${selectedGuideText ? `<button data-clear-npc-guide="${esc(selectedNpc.id)}">清空</button>` : ''}
              <button class="og-primary" data-save-npc-guide="${esc(selectedNpc.id)}">保存单独导向</button>
            </div>
          </div>
        </div>
      </details>
    </section>` : ''}
    <section class="og-section og-th-reader">
      <div class="og-section-head">
        <h3>${selectedNpc ? `「${esc(selectedNpc.name)}」幕后正文（${visibleLogs.length} 篇）` : `全部幕后正文（${visibleLogs.length} 篇）`}</h3>
        ${selectedNpc && logs.length > visibleLogs.length ? `<button data-th-select="all">查看全部 (${logs.length})</button>` : ''}
      </div>
      ${visibleLogs.map(renderLogCard).join('') || `<p class="og-empty">${selectedNpc ? `「${esc(selectedNpc.name)}」还没有幕后正文，点上方「推演「${esc(selectedNpc.name)}」」即可生成。` : '还没有 NPC 幕后正文。点上方「同步核心 / 同步全部」或切换单个角色开始生成。'}</p>`}
    </section>
    ${visibleArchive.length ? `<section class="og-section">
      <details class="og-advanced-fold">
        <summary><span>${selectedNpc ? `「${esc(selectedNpc.name)}」历史归档` : '历史归档幕后记录'}（${visibleArchive.length} 篇${selectedNpc && archiveLogs.length > visibleArchive.length ? ` / 共 ${archiveLogs.length} 篇` : ''}）</span></summary>
        <div style="margin-top:10px;">
          ${visibleArchive.slice(0, 60).map(l => `<article class="og-row" style="padding:10px 12px;margin-bottom:8px;">
            <div class="og-row-top"><b>${esc(l.entityName)}</b><small>${esc(l.timeSpan || '')}</small></div>
            <p style="white-space:pre-wrap;font-size:13px;margin:4px 0 0;color:var(--og-text);">${esc(l.narrative || '')}</p>
          </article>`).join('')}
        </div>
      </details>
    </section>` : ''}
    ${(() => {
      const allChains = Array.isArray(w.relationChains) ? w.relationChains : [];
      const archivedChains = Array.isArray(w.meta?.relationChainArchive) ? w.meta.relationChainArchive : [];
      if (!allChains.length && !archivedChains.length) return '';
      const visLabel = (c) => {
        if (c?.visibilityCorrupted) return '可见性未知/已隔离';
        const v = c?.visibility;
        if (v === 'private') return '仅发起者私密';
        if (v === 'participants') return '仅双方可见';
        if (v === 'local') return `同地可见${c?.scopeLocation ? ' · ' + c.scopeLocation : ''}`;
        if (v === 'public') return '公开可见';
        return '可见性未知/已隔离';
      };
      return `<section class="og-section">
        <details class="og-fold">
          <summary><span>跨轮关系链管理（活跃/现役 ${allChains.length} 条${archivedChains.length ? ` · 历史归档 ${archivedChains.length} 条` : ''}）</span></summary>
          <div style="margin-top:10px;">
            ${allChains.slice(0, 40).map(c => `<article class="og-row" style="padding:10px 12px;margin-bottom:8px;">
              <div class="og-row-top">
                <b>${esc(c.initiatorName || c.initiatorId || '?')} → ${esc(c.targetName || c.targetId || '?')}</b>
                <div class="og-inline-btns">
                  <span class="og-pill og-pill-${c.visibilityCorrupted ? 'rose' : (c.visibility === 'public' ? 'emerald' : 'muted')}">${esc(visLabel(c))}</span>
                  <span class="og-pill og-pill-muted">${esc(c.action || 'contact')} · ${esc(c.status || 'active')}</span>
                  ${c.status !== 'resolved' ? `<button data-act="resolve-relation-chain" data-id="${esc(c.id)}">完结</button>` : ''}
                  <button data-act="delete-relation-chain" data-id="${esc(c.id)}">删除</button>
                </div>
              </div>
              <p style="font-size:12px;margin:4px 0 0;color:var(--og-muted);">${esc(c.actualOutcome || c.observableSignal || c.cause || '暂无进展摘要')}${c.relationImpact ? ` · 影响：${esc(c.relationImpact)}` : ''}</p>
            </article>`).join('')}
          </div>
        </details>
      </section>`;
    })()}`;
  }


    if (tab === 'director') {
    const aliveChars = (w.entities || []).filter(e => e.kind === 'character' && e.status !== 'dead');
    if (dirDraft.type === 'hint') dirDraft.type = 'direction';
    const allDirs = (w.directives || []).filter(d => d.type !== 'hint');
    const shownDirs = dirShowHistory
      ? allDirs
      : allDirs.filter(d => d.status === 'active' || d.status === 'scheduled');
    const _visMsgs = (() => { try { return chatMessages().filter(m => !m.hidden); } catch { return []; } })();
    const _latestUser = [..._visMsgs.slice(-2)].reverse().find(m => m.role === 'user');
    const preview = buildInjectedPromptPreview(w, safeRecentText(), { lastUserText: _latestUser?.text || '' });
    const curPh = DIRECTIVE_PLACEHOLDERS[dirDraft.type] || DIRECTIVE_PLACEHOLDERS.direction;
    const curIntOpts = getIntensityOptions(dirDraft.type);
    const curIntDesc = curIntOpts.find(o => o.key === dirDraft.intensity)?.desc || '';
    const lastInj = w.meta?.lastInjection;
    const injOk = Boolean(lastInj && !String(lastInj.method || '').startsWith('error') && lastInj.method !== 'unavailable');

    return `${(() => {
      const ad = getAutoDirector(w);
      const adSt = getAutoRunStatus().director || {};
      const rt0 = preview.routing || resolveStageRouting(w, safeRecentText());
      const avd0 = selectLocalAvoidanceAnchors(w);
      const readyProps = (ad.proposals || []).filter(p => p.status === 'ready');
      const liveProps = (ad.proposals || []).filter(p => p.status === 'adopted' || p.status === 'active');
      const showProps = [...readyProps, ...liveProps];
      return `<section class="og-section og-director-hero">
        <div class="og-section-head">
          <div>
            <h3>自主导演方案区</h3>
            <small>当前节奏：${esc(rt0.tensionLabel)} · ${esc(rt0.moodLabel)} · 路由「${esc(rt0.modeLabel)}」${rt0.oocPreempted ? '（玩家 OOC 优先退让）' : ''} · 避雷 ${avd0.length} 条${(!adSt.running && !adSt.lastError && adSt.lastSkipReason) ? ` · 上次静默：${esc(adSt.lastSkipReason)}` : ''}</small>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
            <div class="og-inline-btns">
              <button type="button" data-ad-mode="off" class="og-mod-chip ${ad.mode === 'off' ? 'active-violet' : ''}">关闭</button>
              <button type="button" data-ad-mode="review" class="og-mod-chip ${ad.mode === 'review' ? 'active-violet' : ''}">审阅模式</button>
              <button type="button" data-ad-mode="auto" class="og-mod-chip ${ad.mode === 'auto' ? 'active-violet' : ''}">全自动托管</button>
              <button type="button" class="og-primary" data-act="run-auto-director" ${adSt.running ? 'disabled' : ''}>${adSt.running ? '构思中…' : '构思新方案'}</button>
            </div>
            <small style="opacity:.78;font-size:11px;">关闭：停用自动构思（再点已选模式也可取消）｜审阅模式：最多出 3 张差异化方案卡供挑选采纳｜全自动托管：自动采纳首选，不碰手动指令</small>
          </div>
        </div>
        ${adSt.lastError ? `<div class="og-note og-warn-note"><small>上次构思失败（已保留现有方案）：${esc(adSt.lastError)}</small></div>` : ''}
        ${rt0.yieldReason ? `<div class="og-note og-note-inline"><span><b>自动让戏：</b>${esc(rt0.yieldReason)}</span></div>` : ''}
        ${ad.selectionReason && showProps.length ? `<div class="og-note og-note-inline"><span><b>🎯 导演自主首推理由：</b>${esc(ad.selectionReason)}</span></div>` : ''}
        ${ad.blankAdvisory && showProps.length ? `<div class="og-note og-note-inline"><span>💡 ${esc(ad.blankAdvisory)}</span></div>` : ''}
        ${ad.lastDecision === 'keep_blank' && !showProps.length ? `<div class="og-note og-note-inline"><span><b>本轮建议留白：</b>${esc(ad.lastReason || '当前适合自由互动与情绪沉淀。')}</span><button type="button" data-act="run-auto-director-force">仍然构思一版</button></div>` : ''}
        ${showProps.length ? `<div class="og-dir-list" style="margin-top:8px;">
          ${showProps.map(p => {
            const stMeta = PROPOSAL_STYLES[p.style] || null;
            const styleBadge = p.styleLabel || stMeta?.badge || '';
            const stylePillCls = stMeta?.pillClass || 'muted';
            const intAnchor = p.intensityAnchor || rt0.tensionLabel;
            const isRecommended = p.status === 'ready' && Boolean((ad.recommendedStyle && p.style === ad.recommendedStyle) || (!ad.recommendedStyle && p.rank === 'primary'));
            return `<article class="og-dir-card og-dir-${p.status}">
            <div class="og-row-top">
              <div class="og-person-title">
                ${styleBadge ? `<span class="og-pill og-pill-${stylePillCls}">${esc(styleBadge)}</span>` : ''}
                <b>${esc(p.title)}</b>
                <span class="og-pill og-pill-${isRecommended ? 'violet' : 'muted'}">${isRecommended ? '🎯 导演自主首推' : esc(PROPOSAL_RANK_LABELS[p.rank] || p.rank)}</span>
                <span class="og-pill og-pill-${p.status === 'active' ? 'emerald' : p.status === 'adopted' ? 'gold' : 'muted'}">${p.status === 'active' ? '已注入' : p.status === 'adopted' ? '已采纳' : '待审阅'}</span>
              </div>
              <small class="og-dir-tick">${intAnchor ? `强度：${esc(intAnchor)}` : ''}${intAnchor && p.involvedNpcs?.length ? ' · ' : ''}${p.involvedNpcs?.length ? esc(p.involvedNpcs.join('、')) : ''}</small>
            </div>
            <p class="og-dir-content">${esc(p.hook)}</p>
            ${(p.triggerCondition || p.npcAttitude) ? `<div class="og-trait-row">${p.triggerCondition ? `<span class="og-chip-sub">时机：${esc(p.triggerCondition)}</span>` : ''}${p.npcAttitude ? `<span class="og-chip-trait">态度：${esc(p.npcAttitude)}</span>` : ''}</div>` : ''}
            <div class="og-actions">
              ${p.status === 'ready' ? `<button class="og-primary" data-prop-adopt="${esc(p.id)}">采纳</button>` : `<button data-prop-done="${esc(p.id)}">已演完</button>`}
              <button data-prop-reject="${esc(p.id)}">打回重编</button>
              <button data-prop-ignore="${esc(p.id)}">忽略</button>
            </div>
          </article>`;
          }).join('')}
        </div>` : (ad.lastDecision !== 'keep_blank' ? '<p class="og-empty">点击「构思新方案」，三位不同风格的导演会严守当前底层强度给出最多 3 张差异化剧情方案卡（自动过滤重复与同质方案）。</p>' : '')}
      </section>`;
    })()}

    <details class="og-section og-advanced-fold" style="padding:12px 14px;margin:0 0 10px 0;">
      <summary><span>实际生效验证与淡出状态（${lastInj?.disabled ? '已关闭注入' : injOk ? `已注入 ${lastInj.activeHintsCount} 条引导` : '待验证'} · 第 ${Number(w.chatRound) || 0} 轮）</span></summary>
      <div style="margin-top:10px;display:flex;flex-direction:column;gap:10px;">
        <div class="og-section-head">
          <div>
            <h3>实际生效验证</h3>
            <small>${lastInj ? `上次注入：${new Date(lastInj.at).toLocaleTimeString()} · 通道 ${esc(lastInj.method)} · 背景 ${lastInj.bgChars} 字 / 场景 ${lastInj.sceneChars} 字 / 引导 ${lastInj.contChars} 字` : '尚未检测到本轮注入记录，可点击右侧按钮立即强制注入并验证。'}</small>
          </div>
          <div class="og-inline-btns">
            <label class="og-check" style="margin:0;"><input id="og-inject-enabled" type="checkbox" ${s.injectEnabled !== false ? 'checked' : ''}><span><b>启用正文注入</b>（关闭后仅后台模拟）</span></label>
            <span class="og-pill og-pill-${lastInj?.disabled ? 'muted' : injOk ? 'emerald' : 'amber'}">${lastInj?.disabled ? '已关闭注入（纯后台）' : injOk ? `已注入 ${lastInj.activeHintsCount} 条引导` : '待验证'}</span>
            <button class="og-primary" data-act="force-inject">刷新注入并验证</button>
          </div>
        </div>
        ${preview.injectedTitles.length ? `<div class="og-trait-row"><span class="og-chip-sub">本轮会注入正文：</span>${preview.injectedTitles.map(t => `<span class="og-chip-trait">✓ ${esc(t)}</span>`).join('')}</div>` : ''}
        ${preview.skippedDirectives.length ? `<div class="og-trait-row">${preview.skippedDirectives.slice(0, 4).map(sd => `<span class="og-chip-sub">未进正文：${esc(sd.title)}（${esc(sd.reason)}）</span>`).join('')}</div>` : ''}
        <div class="og-note og-note-inline"><span><b>平滑淡出总提示：</b>非永久引导在<b>最后 ${FADE_OUT_ROUNDS} 轮</b>会自动切换为「平滑淡出」注入模式——提示词会实际降档为淡出余韵（仍可能保留轻微影响，随后自然退场，避免角色突然反差）。已记录对话 <b>${Number(w.chatRound) || 0}</b> 轮 · 当前酒馆 AI 回复数 <b>${countAssistantMessages()}</b> 条</span><button data-act="step-round">手动推进 1 轮</button></div>
      </div>
    </details>

    ${(() => {
      const ds = getDirectorState(w);
      const rt = preview.routing || resolveStageRouting(w, safeRecentText());
      const avdList = selectLocalAvoidanceAnchors(w);
      return `<details class="og-section og-advanced-fold" style="padding:12px 14px;">
        <summary><span>高级：手动覆盖张力、情绪与让戏镜头${ds.userLocked ? '（已锁定）' : ''}</span></summary>
        <section class="og-section og-director-hero" style="margin-top:10px;">
        <div class="og-section-head">
          <div>
            <h3>因果导演中枢（手动覆盖）</h3>
            <small>导演只做引力不做傀儡师：掌控场景张力、四态智能让戏、反白熊防剧透防火墙与零成本局部避雷，绝不越权代决。</small>
          </div>
          <div class="og-inline-btns">
            <span class="og-pill og-pill-violet">${esc(rt.tensionLabel)} · ${esc(rt.moodLabel)}</span>
            <span class="og-pill og-pill-${rt.effectiveMode === 'climax_blank' ? 'gold' : rt.effectiveMode === 'decelerate' ? 'emerald' : 'muted'}">路由：${esc(rt.modeLabel)}</span>
            ${rt.oocPreempted ? '<span class="og-pill og-pill-amber">玩家 OOC 优先退让中</span>' : ''}
            ${preview.firewallStrippedCount ? `<span class="og-pill og-pill-emerald">防白熊已拦截 ${preview.firewallStrippedCount} 处</span>` : '<span class="og-pill og-pill-emerald">防白熊防火墙开启</span>'}
          </div>
        </div>
        ${rt.yieldReason ? `<div class="og-note og-note-inline"><span><b>当前自动让戏说明：</b>${esc(rt.yieldReason)}</span></div>` : ''}
        <div class="og-form">
          <div class="og-two">
            <div>
              <label>场景张力档位</label>
              <select id="og-ds-tension">${TENSION_LEVELS.map(x => `<option value="${x.key}" ${ds.tension === x.key ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
            </div>
            <div>
              <label>当前情绪基调（防疲劳与亲密让戏依据）</label>
              <select id="og-ds-mood">${TENSION_MOODS.map(x => `<option value="${x.key}" ${ds.tensionMood === x.key ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
            </div>
          </div>
          <div class="og-two">
            <div>
              <label>台前四态让戏路由</label>
              <select id="og-ds-mode">${STAGE_MODES.map(x => `<option value="${x.key}" ${ds.stageMode === x.key ? 'selected' : ''} title="${esc(x.desc)}">${esc(x.label)}</option>`).join('')}</select>
            </div>
            <div>
              <label>减速收束镜头（仅减速模式生效）</label>
              <select id="og-ds-lens">
                <option value="air_aftermath" ${ds.decelerateLens === 'air_aftermath' ? 'selected' : ''}>余韵留白（消化情绪）</option>
                <option value="inward_trace" ${ds.decelerateLens === 'inward_trace' ? 'selected' : ''}>内在暗流（细微神态）</option>
                <option value="tabletop_profile" ${ds.decelerateLens === 'tabletop_profile' ? 'selected' : ''}>日常侧写（等待玩家）</option>
              </select>
            </div>
          </div>
          <label>当前节拍提示（可选，<=60 字，将与暗示/幕后同级注入正文与后台）</label>
          <input id="og-ds-beat" maxlength="60" placeholder="例如：适合让旧线索自然露头，暂不引爆冲突" value="${esc(ds.beatNote)}">
          <div class="og-inline-btns" style="justify-content:space-between;flex-wrap:wrap;">
            <label class="og-check" style="margin:0;"><input id="og-ds-lock" type="checkbox" ${ds.userLocked ? 'checked' : ''}><span>手动锁定当前档位（世界推演不自动覆盖）</span></label>
            <button class="og-primary" data-act="save-director-state">保存因果导演状态</button>
          </div>
        </div>
        <div style="margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.08);">
          <div class="og-section-head" style="margin-bottom:6px;">
            <div><b>零成本局部避雷锚点（${avdList.length}/8）</b><small style="display:block;">同楼连刷重 Roll ≥3 次或删楼重改会自动记录，约束世界推演与 NPC 幕后不再塞回被否决桥段。</small></div>
          </div>
          <div class="og-inline-btns" style="margin-bottom:8px;">
            <input id="og-avd-input" placeholder="手动记一条避雷（如：不要安排突然刺杀或强行抢亲）" style="flex:1;">
            <button data-act="add-avoidance">添加避雷</button>
          </div>
          ${avdList.length ? `<div class="og-dir-list">${avdList.map(a => `<div class="og-note og-note-inline" style="margin:4px 0;"><span><span class="og-pill og-pill-${a.strength === 'strong' ? 'amber' : 'muted'}">${a.source === 'manual' ? '手动强避雷' : `自动(${a.source})`} · 余${a.ttl}轮</span> ${esc(a.reason)}</span><button data-rm-avd="${esc(a.id)}">移除</button></div>`).join('')}</div>` : '<small class="og-muted">暂无局部避雷锚点。</small>'}
        </div>
      </section>
      </details>`;
    })()}

    <section class="og-section og-director-hero">
      <div class="og-section-head">
        <div>
          <h3>剧情伏笔与氛围引导（导演指令）</h3>
          <small>专注世界级伏笔推进、轻节拍序列与氛围节奏；需要给指定角色单独下达「潜意识暗示」请前往顶栏独立的「潜意识暗示」标签页。</small>
        </div>
        <div class="og-inline-btns">
          <span class="og-pill og-pill-violet">当前生效 ${allDirs.filter(d => d.status === 'active').length}</span>
          <button data-tab="hints">前往潜意识暗示</button>
        </div>
      </div>
      <div class="og-dir-types">
        ${DIRECTIVE_TYPES.filter(dt => dt.key !== 'hint').map(dt => `<button data-dtype="${dt.key}" class="og-mod-chip ${dirDraft.type === dt.key ? 'active-violet' : ''}">${esc(dt.label)}</button>`).join('')}
      </div>
      <div class="og-form">
        <label>标题（可选）</label>
        <input id="og-dir-title" placeholder="${esc(curPh.title)}" value="${esc(dirDraft.title)}">
        <label>${esc(curPh.contentLabel)}</label>
        <textarea id="og-dir-content" rows="3" placeholder="${esc(curPh.content)}">${esc(dirDraft.content)}</textarea>
        <div class="og-two">
          <div>
            <label>${dirDraft.type === 'hint' ? '暗示强度' : dirDraft.type === 'direction' ? '伏笔推进力度' : '氛围渲染强度'}</label>
            <select id="og-dir-intensity">
              ${curIntOpts.map(o => `<option value="${o.key}" ${dirDraft.intensity === o.key ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
            </select>
            ${curIntDesc ? `<small class="og-muted">${esc(curIntDesc)}</small>` : ''}
          </div>
          <div>
            <label>作用域（防剧透隔离）</label>
            <select id="og-dir-scope">
              ${Object.entries(SCOPE_LABELS).map(([k, v]) => `<option value="${k}" ${dirDraft.scope === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}
            </select>
          </div>
        </div>
        <label class="og-check"><input id="og-dir-perm" type="checkbox" ${dirDraft.permanent ? 'checked' : ''}><span>永久常驻（不自动过期，需手动取消）</span></label>
        <div class="og-two">
          <div><label>延迟几轮激活（0=立即）</label><input id="og-dir-delay" type="number" min="0" max="20" value="${esc(dirDraft.delayTicks)}"></div>
          <div><label>持续几轮后自动过期</label><input id="og-dir-ttl" type="number" min="1" max="60" value="${esc(dirDraft.permanent ? 0 : dirDraft.ttlTicks)}" ${dirDraft.permanent ? 'disabled placeholder="永久常驻"' : ''}></div>
        </div>
        <label>条件触发（可选，满足才注入，如：地点:城北药庐 或 人物:苏清雪）</label>
        <input id="og-dir-cond" maxlength="60" placeholder="留空则按轮次立即/延迟生效" value="${esc(dirDraft.triggerCondition || '')}">
        ${dirDraft.type === 'direction' ? `
          <label>轻节拍序列（可选，每行 1 拍，填 2~4 拍；支持向前跳拍与落地自动淡出）</label>
          <textarea id="og-dir-beats" rows="2" placeholder="例如：&#10;集市里听见灵符涨价的零星议论&#10;掌柜神色异样地收起旧符箓">${esc(dirDraft.beatsText || '')}</textarea>
        ` : ''}
        <small class="og-muted">当前已记录对话 ${Number(w.chatRound) || 0} 轮；每次收到新 AI 回复后，非永久条目的剩余轮数会自动减 1。</small>
        <button class="og-primary" data-act="add-directive">创建并绑定此引导</button>
      </div>
    </section>

    <section class="og-section">
      <div class="og-section-head">
        <div><h3>已登记的导演引导（${shownDirs.length} / ${allDirs.length}）</h3><small>仅含剧情伏笔与氛围节奏；角色「潜意识暗示」已独立管理</small></div>
        <button data-act="toggle-dir-history">${dirShowHistory ? '仅看生效/待激活' : '查看全部历史'}</button>
      </div>
      <div class="og-dir-list">
        ${shownDirs.map(d => {
          const st = DIR_STATUS_META[d.status] || DIR_STATUS_META.expired;
          const typeLabel = DIRECTIVE_TYPES.find(x => x.key === d.type)?.label || d.type;
          const remInfo = getDirectiveRemaining(d, w);
          const fading = isDirectiveFading(d, w);
          return `<article class="og-dir-card og-dir-${d.status}">
            <div class="og-row-top">
              <div class="og-person-title">
                <b>${esc(d.title)}</b>
                <span class="og-pill og-pill-${fading ? 'amber' : st.cls}">${fading ? '平滑淡出' : st.label}</span>
                <span class="og-pill og-pill-violet">${esc(typeLabel)}</span>
                <span class="og-pill og-pill-muted">${esc(SCOPE_LABELS[d.scope] || d.scope)}</span>
                ${d.permanent ? '<span class="og-pill og-pill-gold">常驻</span>' : ''}
              </div>
              <small class="og-dir-tick">${esc(remInfo.label)}</small>
            </div>
            <p class="og-dir-content">${esc(d.content)}</p>
            <div class="og-trait-row">
              <span class="og-chip-sub">强度：${esc(getIntensityLabel(d.type, d.intensity))}${fading ? ' · 已切换淡出余韵提示词' : ''}</span>
              ${d.targetNames?.length ? `<span class="og-chip-trait">目标：${esc(d.targetNames.join('、'))}</span>` : ''}
              ${d.triggerCondition ? `<span class="og-chip-sub">触发条件：${esc(d.triggerCondition)}</span>` : ''}
              ${d.pausedByDetour ? `<span class="og-pill og-pill-amber">已自动暂停（回归自由生态）</span>` : ''}
            </div>
            ${(() => {
              const bs = getDirectiveBeatSummary(d);
              if (!bs) return '';
              return `<div class="og-trait-row"><span class="og-pill og-pill-violet">轻节拍 ${esc(bs.label)}</span>${d.beats.map((b, bi) => {
                const canJump = (d.status === 'active') && !d.pausedByDetour && b.status === 'pending' && bi > bs.activeIndex;
                const icon = b.status === 'completed' ? '✓' : b.status === 'skipped_satisfied' ? '↷' : b.status === 'active' ? '▶' : '○';
                return canJump
                  ? `<button type="button" class="og-chip-sub" data-dirjump="${esc(d.id)}:${bi}" title="点击向前跳拍到此节拍（跳过中间拍）" style="cursor:pointer;">${icon} 拍${bi + 1}: ${esc(b.text)} ↷</button>`
                  : `<span class="og-chip-${b.status === 'active' ? 'trait' : 'sub'}">${icon} 拍${bi + 1}: ${esc(b.text)}</span>`;
              }).join('')}</div>`;
            })()}
            <div class="og-actions">
              ${d.status === 'active' || d.status === 'scheduled'
                ? `${Array.isArray(d.beats) && d.beats.length && d.beats.some(b => b.status === 'active' || b.status === 'pending') ? `<button data-dirbeat="${d.id}">${d.pausedByDetour ? '恢复节拍' : '推进下一拍'}</button>${!d.pausedByDetour ? `<button data-dirdefer="${d.id}" title="玩家抽身转向时延后一拍，连延 2 次自动暂停回归自由生态">抽身延后</button>` : ''}` : ''}${fading ? `<button data-dirstat="cancelled" data-dirid="${d.id}">立即终止</button>` : `<button data-dirfade="${d.id}">取消(平滑淡出${FADE_OUT_ROUNDS}轮)</button>`}<button data-dirperm="${d.permanent ? '0' : '1'}" data-dirid="${d.id}">${d.permanent ? '改为限时(6轮)' : '设为永久常驻'}</button>`
                : `<button data-dirperm="1" data-dirid="${d.id}">常驻并启用</button><button data-dirstat="active" data-dirid="${d.id}">重新启用</button>`}
            </div>
          </article>`;
        }).join('') || '<p class="og-empty">当前没有生效中或待激活的导演引导。</p>'}
      </div>
    </section>

    <details class="og-section og-advanced-fold" style="padding:12px 14px;">
      <summary><span>调试：三层防泄密注入预览（${preview.charCount} 字 · ${preview.activeHintsCount} 条引导）</span></summary>
      <section class="og-section" style="margin-top:10px;">
      <div class="og-section-head">
        <div><h3>下一轮实际注入预览（三层防泄密）</h3><small>背景层（Depth 3）/ 场景层（Depth 1）/ 连续性与暗示层（Depth 0），绝不包含「仅后台与 NPC 幕后」条目</small></div>
        <span class="og-pill og-pill-gold">${preview.charCount} 字 · ${preview.activeHintsCount} 条引导</span>
      </div>
      <div class="og-preview-grid">
        <div class="og-preview-box">
          <label>Layer 1 · 世界背景层（Depth 3）</label>
          <pre>${esc(preview.backgroundLayer || '（当前无离场背景或公开动态）')}</pre>
        </div>
        <div class="og-preview-box">
          <label>Layer 2 · 当前场景层（Depth 1）</label>
          <pre>${esc(preview.immediateLayer || '（当前无在场人物）')}</pre>
        </div>
        <div class="og-preview-box">
          <label>Layer 3 · 连续性与引导层（Depth 0）</label>
          <pre>${esc(preview.continuityLayer || '（当前无未完承诺或可见引导）')}</pre>
        </div>
      </div>
      </section>
    </details>`;
  }

  if (tab === 'hints') {
    const aliveChars = (w.entities || []).filter(e => e.kind === 'character' && e.status !== 'dead');
    const allHints = (w.directives || []).filter(d => d.type === 'hint');
    const shownHints = hintShowHistory
      ? allHints
      : allHints.filter(d => d.status === 'active' || d.status === 'scheduled');
    const _visMsgsH = (() => { try { return chatMessages().filter(m => !m.hidden); } catch { return []; } })();
    const _latestUserH = [..._visMsgsH.slice(-2)].reverse().find(m => m.role === 'user');
    const preview = buildInjectedPromptPreview(w, safeRecentText(), { lastUserText: _latestUserH?.text || '' });
    const dirConflicts = detectDirectiveConflicts(w);
    const hPh = DIRECTIVE_PLACEHOLDERS.hint;
    const hIntOpts = getIntensityOptions('hint');
    const hIntDesc = hIntOpts.find(o => o.key === hintDraft.intensity)?.desc || '';
    return `<section class="og-section og-director-hero">
      <div class="og-section-head">
        <div>
          <h3>潜意识暗示（与 NPC 幕后 · 因果导演同级）</h3>
          <small>强绑定存活角色 ID 防串人，只影响目标角色的内心倾斜与潜意识反应（允许按人设犹豫或抗拒），与全局「因果导演」完全解耦。</small>
        </div>
        <div class="og-inline-btns">
          <span class="og-pill og-pill-gold">当前生效 ${allHints.filter(d => d.status === 'active').length}</span>
          <button data-tab="director">前往自主导演</button>
        </div>
      </div>
      <div class="og-form">
        <label>绑定目标人物（至少选 1 人，防止错灌）</label>
        <div class="og-target-picker">
          ${aliveChars.map(c => {
            const checked = hintDraft.targetIds.includes(c.id);
            return `<button type="button" data-htarget="${esc(c.id)}" class="og-target-chip ${checked ? 'active' : ''}">${checked ? '✓ ' : ''}${esc(c.name)}</button>`;
          }).join('') || '<small class="og-muted">暂无存活人物，请先在「人物档案」提取或添加人物。</small>'}
        </div>
        <label>暗示标题（可选）</label>
        <input id="og-hint-title" placeholder="${esc(hPh.title)}" value="${esc(hintDraft.title)}">
        <label>${esc(hPh.contentLabel)}</label>
        <textarea id="og-hint-content" rows="3" placeholder="${esc(hPh.content)}">${esc(hintDraft.content)}</textarea>
        <div class="og-two">
          <div>
            <label>暗示强度</label>
            <select id="og-hint-intensity">
              ${hIntOpts.map(o => `<option value="${o.key}" ${hintDraft.intensity === o.key ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
            </select>
            ${hIntDesc ? `<small class="og-muted">${esc(hIntDesc)}</small>` : ''}
          </div>
          <div>
            <label>作用域（防剧透隔离）</label>
            <select id="og-hint-scope">
              ${Object.entries(SCOPE_LABELS).map(([k, v]) => `<option value="${k}" ${hintDraft.scope === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}
            </select>
          </div>
        </div>
        <label class="og-check"><input id="og-hint-perm" type="checkbox" ${hintDraft.permanent ? 'checked' : ''}><span>永久常驻（不自动过期，需手动取消）</span></label>
        <div class="og-two">
          <div><label>延迟几轮激活（0=立即）</label><input id="og-hint-delay" type="number" min="0" max="20" value="${esc(hintDraft.delayTicks)}"></div>
          <div><label>持续几轮后自动过期</label><input id="og-hint-ttl" type="number" min="1" max="60" value="${esc(hintDraft.permanent ? 0 : hintDraft.ttlTicks)}" ${hintDraft.permanent ? 'disabled placeholder="永久常驻"' : ''}></div>
        </div>
        <label>条件触发（可选，满足才注入，如：地点:城北药庐 或 人物:苏清雪）</label>
        <input id="og-hint-cond" maxlength="60" placeholder="留空则按轮次立即/延迟生效" value="${esc(hintDraft.triggerCondition || '')}">
        <small class="og-muted">当前已记录对话 ${Number(w.chatRound) || 0} 轮；每次收到新 AI 回复后，非永久暗示的剩余轮数会自动减 1。</small>
        <button class="og-primary" data-act="add-hint">创建并绑定潜意识暗示</button>
      </div>
    </section>

    ${dirConflicts.length ? `<div class="og-note og-warn-note"><b>检测到同角色暗示冲突（${dirConflicts.length}）</b>${dirConflicts.map(c => `<p><b>${esc(c.targetName)}</b>：${esc(c.note)}（${esc(c.titles.join(' / '))}）</p>`).join('')}</div>` : ''}

    <section class="og-section">
      <div class="og-section-head">
        <div><h3>已登记的潜意识暗示（${shownHints.length} / ${allHints.length}）</h3><small>严格按目标角色绑定，仅后台与在场注入互相隔离</small></div>
        <button data-act="toggle-hint-history">${hintShowHistory ? '仅看生效/待激活' : '查看全部历史'}</button>
      </div>
      <div class="og-dir-list">
        ${shownHints.map(d => {
          const st = DIR_STATUS_META[d.status] || DIR_STATUS_META.expired;
          const remInfo = getDirectiveRemaining(d, w);
          const fading = isDirectiveFading(d, w);
          return `<article class="og-dir-card og-dir-${d.status}">
            <div class="og-row-top">
              <div class="og-person-title">
                <b>${esc(d.title)}</b>
                <span class="og-pill og-pill-${fading ? 'amber' : st.cls}">${fading ? '平滑淡出' : st.label}</span>
                <span class="og-pill og-pill-gold">潜意识暗示</span>
                <span class="og-pill og-pill-muted">${esc(SCOPE_LABELS[d.scope] || d.scope)}</span>
                ${d.permanent ? '<span class="og-pill og-pill-gold">常驻</span>' : ''}
              </div>
              <small class="og-dir-tick">${esc(remInfo.label)}</small>
            </div>
            <p class="og-dir-content">${esc(d.content)}</p>
            <div class="og-trait-row">
              <span class="og-chip-sub">强度：${esc(getIntensityLabel('hint', d.intensity))}${fading ? ' · 已切换淡出余韵提示词' : ''}</span>
              ${d.targetNames?.length ? `<span class="og-chip-trait">目标：${esc(d.targetNames.join('、'))}</span>` : ''}
              ${d.triggerCondition ? `<span class="og-chip-sub">触发条件：${esc(d.triggerCondition)}</span>` : ''}
            </div>
            <div class="og-actions">
              ${d.status === 'active' || d.status === 'scheduled'
                ? `${fading ? `<button data-dirstat="cancelled" data-dirid="${d.id}">立即终止</button>` : `<button data-dirfade="${d.id}">取消(平滑淡出${FADE_OUT_ROUNDS}轮)</button>`}<button data-dirperm="${d.permanent ? '0' : '1'}" data-dirid="${d.id}">${d.permanent ? '改为限时(6轮)' : '设为永久常驻'}</button>`
                : `<button data-dirperm="1" data-dirid="${d.id}">常驻并启用</button><button data-dirstat="active" data-dirid="${d.id}">重新启用</button>`}
            </div>
          </article>`;
        }).join('') || '<p class="og-empty">当前没有生效中或待激活的潜意识暗示。</p>'}
      </div>
    </section>

    <details class="og-section og-advanced-fold" style="padding:12px 14px;">
      <summary><span>调试：下一轮 Layer 3 注入预览（${preview.charCount} 字 · ${preview.activeHintsCount} 条引导）</span></summary>
      <div class="og-preview-box" style="margin-top:10px;">
        <label>Layer 3 · 连续性、因果导演与潜意识暗示（Depth 0）</label>
        <pre>${esc(preview.continuityLayer || '（当前无未完承诺、导演引导或潜意识暗示）')}</pre>
      </div>
    </details>`;
  }

  if (activeArchiveSub === 'orgs') {
    const orgList = w.entities.filter(isOrgEntity);
    const locList = w.entities.filter(isLocationEntity);
    const resList = w.entities.filter(isResourceEntity);
    const renderItem = (o, nonSentient = false) => {
      const isRes = o.kind === 'resource';
      const detailHtml = isRes
        ? `拥有者：<b>${esc(o.profile?.owner || o.state?.location || '未知/流通中')}</b> · 功能：${esc(o.profile?.itemFunction || o.state?.publicGoal || o.profile?.description || '待补充')}`
        : nonSentient
          ? `${esc(o.state?.doing || '地点场景')}${o.state?.location ? ` · 位置：${esc(o.state.location)}` : ''}${o.state?.publicGoal ? ` · 说明：${esc(o.state.publicGoal)}` : ''}`
          : `行动：${esc(o.state?.doing || '持续运转')} · 态势：${esc(o.state?.mood || '稳定')}${o.state?.location ? ` · 位置：${esc(o.state.location)}` : ''}${o.state?.publicGoal ? ` · 目标：${esc(o.state.publicGoal)}` : ''}${o.state?.nextStep ? ` · 下一步：${esc(o.state.nextStep)}` : ''}`;
      return `<article class="og-row"><div class="og-row-top"><b>[${esc(kindLabel(o.kind))}] ${esc(o.name)}</b><span class="og-pill og-pill-${nonSentient ? 'muted' : o.status === 'active' ? 'emerald' : 'amber'}">${nonSentient ? (isRes ? '物品资源' : '地点场景') : o.status === 'active' ? '活跃' : o.status === 'sleeping' ? '休眠' : '消亡'}</span></div><p>${detailHtml}</p><div class="og-actions">${nonSentient ? '' : `<button class="og-primary" data-reason-org="${o.id}" ${isBusy('world') || o.status !== 'active' ? 'disabled' : ''}>仅推理「${esc(o.name)}」</button>`}<button data-edit="${o.id}">编辑/锁定</button><button data-remove-entity="${o.id}">移除</button>${nonSentient ? '' : `<button data-status="${o.status === 'active' ? 'sleeping' : 'active'}" data-id="${o.id}">${o.status === 'active' ? '休眠' : '唤醒'}</button>`}</div></article>`;
    };
    const showOrg = orgCategoryFilter === 'all' || orgCategoryFilter === 'org';
    const showLoc = orgCategoryFilter === 'all' || orgCategoryFilter === 'loc';
    const showRes = orgCategoryFilter === 'all' || orgCategoryFilter === 'res';
    return `<section class="og-section">
      <div class="og-section-head"><div><h3>世界要素（势力 / 地点 / 资源已严格分栏）</h3><small>只有「势力与阵营」会参与群体演进推理；地点与物品资源仅作世界设定引用，不会拥有认知。</small></div><div class="og-inline-btns"><button class="og-primary" data-act="extract-orgs" ${isBusy('world') ? 'disabled' : ''}>从世界书分类提取</button><button data-act="reason-orgs" ${isBusy('world') ? 'disabled' : ''}>推理全部有影响势力 (${orgList.filter(o => o.status === 'active').length})</button><button data-act="add-entity">新增条目</button></div></div>
      <div class="og-filter-bar">
        <button data-orgfilter="all" class="og-mod-chip ${orgCategoryFilter === 'all' ? 'active' : ''}">全部 (${orgList.length + locList.length + resList.length})</button>
        <button data-orgfilter="org" class="og-mod-chip ${orgCategoryFilter === 'org' ? 'active' : ''}">势力与阵营 (${orgList.length})</button>
        <button data-orgfilter="loc" class="og-mod-chip ${orgCategoryFilter === 'loc' ? 'active' : ''}">地点与场所 (${locList.length})</button>
        <button data-orgfilter="res" class="og-mod-chip ${orgCategoryFilter === 'res' ? 'active' : ''}">物品与资源 (${resList.length})</button>
      </div>
    </section>
    ${showOrg ? `<section class="og-section">
      <div class="og-section-head"><div><h3>势力与阵营（宗门 / 派系 / 国家 · ${orgList.length}）</h3><small><b>组织</b>=有架构职能的机构/社团（警局、公司、球队、宗门）；<b>势力</b>=有对抗目标的阵营派系；不含社交平台/网站/口号标签</small></div></div>
      ${orgList.map(o => renderItem(o, false)).join('') || '<p class="og-empty">暂无组织/势力/国家。点击上方「从世界书分类提取」或「新增条目」。</p>'}
    </section>` : ''}
    ${showLoc ? `<section class="og-section">
      <div class="og-section-head"><div><h3>地点与场所（${locList.length}）</h3><small>非活物地理设定，不参与个人认知与组织推演</small></div></div>
      ${locList.map(o => renderItem(o, true)).join('') || '<p class="og-empty">暂无地点记录。</p>'}
    </section>` : ''}
    ${showRes ? `<section class="og-section">
      <div class="og-section-head"><div><h3>物品与资源（${resList.length}）</h3><small>非活物道具/货币/材料，不参与个人认知与组织推演</small></div></div>
      ${resList.map(o => renderItem(o, true)).join('') || '<p class="og-empty">暂无物品或资源记录。</p>'}
    </section>` : ''}`;
  }
  if (activeArchiveSub === 'plans') {
    const allPlans = Array.isArray(w.plans) ? w.plans : [];
    const allComms = Array.isArray(w.commitments) ? w.commitments : [];
    const UNASSIGNED = '未指定主体';
    const canonByRef = new Map();
    for (const ent of (w.entities || [])) {
      if (!isCharacterEntity(ent)) continue;
      canonByRef.set(ent.id, ent.name);
      if (ent.name) canonByRef.set(ent.name.trim(), ent.name);
      for (const al of (Array.isArray(ent.aliases) ? ent.aliases : [])) {
        if (al && String(al).trim()) canonByRef.set(String(al).trim(), ent.name);
      }
    }
    const resolveCanon = (idOrName, fallback) => {
      const idStr = String(idOrName || '').trim();
      if (idStr && canonByRef.has(idStr)) return canonByRef.get(idStr);
      const fbStr = String(fallback || '').trim();
      if (fbStr && canonByRef.has(fbStr)) return canonByRef.get(fbStr);
      return fbStr || UNASSIGNED;
    };
    const ownerNameOfPlan = (p) => resolveCanon(p?.ownerId, p?.owner);
    const ownerCounts = new Map();
    const bumpOwner = (name) => {
      const k = String(name || '').trim() || UNASSIGNED;
      ownerCounts.set(k, (ownerCounts.get(k) || 0) + 1);
    };
    for (const p of allPlans) bumpOwner(ownerNameOfPlan(p));
    for (const c of allComms) {
      const o = String(c?.ownerName || '').trim() || UNASSIGNED;
      bumpOwner(o);
      if (c?.partnerName && String(c.partnerName).trim() && String(c.partnerName).trim() !== o) {
        bumpOwner(String(c.partnerName).trim());
      }
    }
    const owners = [...ownerCounts.keys()].sort((a, b) => (a === UNASSIGNED ? 1 : b === UNASSIGNED ? -1 : ownerCounts.get(b) - ownerCounts.get(a)));
    if (plansOwnerFilter !== 'all' && !ownerCounts.has(plansOwnerFilter)) plansOwnerFilter = 'all';

    const matchPlan = (p) => plansOwnerFilter === 'all' || ownerNameOfPlan(p) === plansOwnerFilter;
    const matchComm = (c) => {
      if (plansOwnerFilter === 'all') return true;
      const o = String(c?.ownerName || '').trim() || UNASSIGNED;
      const pt = String(c?.partnerName || '').trim();
      return o === plansOwnerFilter || pt === plansOwnerFilter;
    };
    const renderPlanItem = (p) => `<article class="og-plan"><div class="og-row-top"><b>${esc(p.title)}</b><span class="og-pill og-pill-muted">${esc(p.status)}</span></div><p>主体：${esc(p.owner || '未知')} · 下一步：${esc(p.nextStep || '未明确')}</p><div class="og-bar"><i style="width:${Math.max(0, Math.min(100, p.progress || 0))}%"></i></div><small>${Math.round(p.progress || 0)}% · ${p.visibility === 'public' ? '公开' : '私密'}</small></article>`;
    const renderCommItem = (c) => `<article class="og-row"><div class="og-row-top"><b>[${esc(c.id)}] ${esc(c.ownerName)}${c.partnerName ? ` → ${esc(c.partnerName)}` : ''}</b><span class="og-pill og-pill-gold">${esc(c.status)}</span></div><p>${esc(c.content)}</p><div class="og-actions"><button data-comm="${c.id}" data-cst="fulfilled">已完成</button><button data-comm="${c.id}" data-cst="delayed">延期</button><button data-comm="${c.id}" data-cst="broken">违约</button></div></article>`;

    const filteredPlans = allPlans.filter(matchPlan);
    const filteredComms = allComms.filter(matchComm);
    const targetOwners = plansOwnerFilter === 'all' ? owners : [plansOwnerFilter];

    const groupedHtml = targetOwners.map(name => {
      const ps = allPlans.filter(p => ownerNameOfPlan(p) === name);
      const cs = allComms.filter(c => {
        const o = String(c?.ownerName || '').trim() || UNASSIGNED;
        const pt = String(c?.partnerName || '').trim();
        return o === name || pt === name;
      });
      if (!ps.length && !cs.length) return '';
      const isOpen = plansOwnerFilter !== 'all' || plansOpenGroups.has(name);
      return `<details class="og-group-card" data-plans-group="${esc(name)}" ${isOpen ? 'open' : ''}>
        <summary class="og-group-head">
          <div class="og-person-head" style="align-items:center;">
            <span class="og-avatar og-avatar-sm" style="--av-hue:${avatarHue(name)}">${esc(monogram(name))}</span>
            <b>${esc(name)}</b>
          </div>
          <span class="og-pill og-pill-muted">计划 ${ps.length} · 承诺 ${cs.length}</span>
        </summary>
        <div class="og-group-body">
          ${ps.length ? `<div class="og-group-sublabel">持续计划（${ps.length}）</div>${ps.map(renderPlanItem).join('')}` : ''}
          ${cs.length ? `<div class="og-group-sublabel">相关承诺（${cs.length}）</div>${cs.map(renderCommItem).join('')}` : ''}
        </div>
      </details>`;
    }).filter(Boolean).join('');

    return `<section class="og-section">
      <div class="og-section-head">
        <div><h3>持续行动与计划</h3><small>支持按人物归类查看，也可切回列表视图</small></div>
        <div class="og-inline-btns">
          <div class="og-seg" role="group" aria-label="计划视图切换">
            <button class="${plansViewMode === 'by_person' ? 'active' : ''}" data-plans-view="by_person">按人物</button>
            <button class="${plansViewMode === 'timeline' ? 'active' : ''}" data-plans-view="timeline">列表</button>
          </div>
          <button data-act="add-commitment">新增承诺</button>
          <button class="og-primary" data-act="reason-plans" ${isBusy('world') ? 'disabled' : ''}>推理计划与承诺</button>
        </div>
      </div>
      ${owners.length ? `<div class="og-switcher">
        <button class="og-switcher-chip ${plansOwnerFilter === 'all' ? 'active' : ''}" data-plans-owner="all">全部 <span class="og-count-badge">${allPlans.length + allComms.length}</span></button>
        ${owners.map(name => `<button class="og-switcher-chip ${plansOwnerFilter === name ? 'active' : ''}" data-plans-owner="${esc(name)}">${esc(name)} <span class="og-count-badge">${ownerCounts.get(name)}</span></button>`).join('')}
      </div>` : ''}
    </section>
    ${plansViewMode === 'by_person'
      ? (groupedHtml || '<section class="og-section"><p class="og-empty">暂无计划或承诺记录。推进世界后自动生成。</p></section>')
      : `<section class="og-section">
          <h3>计划列表（${filteredPlans.length}）</h3>
          ${filteredPlans.map(renderPlanItem).join('') || '<p class="og-empty">暂无符合条件的计划。</p>'}
        </section>
        <section class="og-section">
          <h3>承诺台账（${filteredComms.length} · 内容冻结）</h3>
          ${filteredComms.map(renderCommItem).join('') || '<p class="og-empty">暂无符合条件的承诺记录。</p>'}
        </section>`}`;
  }

  if (activeArchiveSub === 'events') {
    const allEvents = (Array.isArray(w.events) ? w.events : []).slice().reverse();
    const WORLD_BUCKET = '世界 / 公共';
    const evCanon = new Map();
    for (const ent of (w.entities || [])) {
      if (!isCharacterEntity(ent)) continue;
      evCanon.set(ent.id, ent.name);
      if (ent.name) evCanon.set(ent.name.trim(), ent.name);
      for (const al of (Array.isArray(ent.aliases) ? ent.aliases : [])) {
        if (al && String(al).trim()) evCanon.set(String(al).trim(), ent.name);
      }
    }
    const actorListOf = (e) => {
      const ids = Array.isArray(e?.participantIds) ? e.participantIds : [];
      const names = Array.isArray(e?.participants) ? e.participants : [];
      const resolved = [];
      for (const id of ids) { const r = evCanon.get(String(id || '').trim()); if (r) resolved.push(r); }
      for (const n of names) {
        const s = String(n || '').trim();
        if (s) resolved.push(evCanon.get(s) || s);
      }
      return resolved.length ? [...new Set(resolved)] : [WORLD_BUCKET];
    };
    const actorCounts = new Map();
    for (const e of allEvents) {
      for (const a of actorListOf(e)) actorCounts.set(a, (actorCounts.get(a) || 0) + 1);
    }
    const actors = [...actorCounts.keys()].sort((a, b) => (a === WORLD_BUCKET ? 1 : b === WORLD_BUCKET ? -1 : actorCounts.get(b) - actorCounts.get(a)));
    if (eventsActorFilter !== 'all' && !actorCounts.has(eventsActorFilter)) eventsActorFilter = 'all';

    const renderEventItem = (e) => `<article class="og-row"><div class="og-row-top"><b>[${esc(e.id)}] ${esc(e.title)}</b><span class="og-pill og-pill-${e.visibility === 'public' ? 'emerald' : (e.visibility === 'rumor' || e.visibility === 'local') ? 'amber' : 'muted'}">${esc(e.visibility === 'local' && e.scopeLocation ? `local · ${e.scopeLocation}` : (['public', 'rumor', 'local', 'private'].includes(e.visibility) ? e.visibility : '可见性未知/已隔离'))}</span></div><p>${esc(e.description || e.detail || '')}</p><small>tick ${e.tick ?? w.tick} · 叙事筛选：${esc(e.narrativeLevel || 'db_only')} · 参与者：${esc((e.participants || []).join('、') || '世界/公共')} · 来源：${esc(e.source)}</small><p class="og-cause">因果依据：${esc(e.cause || '未注明')}</p></article>`;

    const filteredEvents = allEvents.filter(e => eventsActorFilter === 'all' || actorListOf(e).includes(eventsActorFilter));
    const targetActors = eventsActorFilter === 'all' ? actors : [eventsActorFilter];
    const groupedEventsHtml = targetActors.map(name => {
      const evs = allEvents.filter(e => actorListOf(e).includes(name));
      if (!evs.length) return '';
      const isOpen = eventsActorFilter !== 'all' || eventsOpenGroups.has(name);
      return `<details class="og-group-card" data-events-group="${esc(name)}" ${isOpen ? 'open' : ''}>
        <summary class="og-group-head">
          <div class="og-person-head" style="align-items:center;">
            <span class="og-avatar og-avatar-sm" style="--av-hue:${name === WORLD_BUCKET ? 42 : avatarHue(name)}">${name === WORLD_BUCKET ? '🌍' : esc(monogram(name))}</span>
            <b>${esc(name)}</b>
          </div>
          <span class="og-pill og-pill-muted">${evs.length} 条事件</span>
        </summary>
        <div class="og-group-body">
          ${evs.map(renderEventItem).join('')}
        </div>
      </details>`;
    }).filter(Boolean).join('');

    return `<section class="og-section">
      <div class="og-section-head">
        <div><h3>事件与因果链</h3><small>支持按人物归类（多人事件归入各方）或按时间倒序查看</small></div>
        <div class="og-inline-btns">
          <div class="og-seg" role="group" aria-label="事件视图切换">
            <button class="${eventsViewMode === 'by_person' ? 'active' : ''}" data-events-view="by_person">按人物</button>
            <button class="${eventsViewMode === 'timeline' ? 'active' : ''}" data-events-view="timeline">按时间</button>
          </div>
          <button class="og-primary" data-act="reason-events" ${isBusy('world') ? 'disabled' : ''}>推理事件与因果</button>
        </div>
      </div>
      ${actors.length ? `<div class="og-switcher">
        <button class="og-switcher-chip ${eventsActorFilter === 'all' ? 'active' : ''}" data-events-actor="all">全部 <span class="og-count-badge">${allEvents.length}</span></button>
        ${actors.map(name => `<button class="og-switcher-chip ${eventsActorFilter === name ? 'active' : ''}" data-events-actor="${esc(name)}">${esc(name)} <span class="og-count-badge">${actorCounts.get(name)}</span></button>`).join('')}
      </div>` : ''}
    </section>
    ${eventsViewMode === 'by_person'
      ? (groupedEventsHtml || '<section class="og-section"><p class="og-empty">暂无事件。</p></section>')
      : `<section class="og-section">
          <h3>事件时间流（${filteredEvents.length}）</h3>
          ${filteredEvents.map(renderEventItem).join('') || '<p class="og-empty">暂无符合条件的事件。</p>'}
        </section>`}
    <section class="og-section">
      <h3>延迟后果队列（${w.delayedQueue?.length || 0}）</h3>
      ${(w.delayedQueue || []).map(d => `<article class="og-row"><b>${esc(d.title)}</b><p>${esc(d.description)}</p><small>预计于 tick ${d.dueTick} 触发（创建于 tick ${d.createdTick}）</small></article>`).join('') || '<p class="og-empty">当前没有潜伏中的延迟后果。</p>'}
    </section>`;
  }


  if (activeArchiveSub === 'cognition') {
    return `<section class="og-section">
      <div class="og-section-head"><div><h3>世界真相与玩家认知隔离</h3><small>可单独推演传闻扩散与信息边界</small></div><button class="og-primary" data-act="reason-cognition" ${isBusy('world') ? 'disabled' : ''}>单独推理认知与传闻</button></div>
      <details class="og-knowledge" open><summary>世界真实记录（后台真相 · ${w.knowledge?.world?.length || 0} 条）</summary>${(w.knowledge?.world || []).slice(-12).reverse().map(k => `<p><span class="og-chip-sub">${esc(k.publicStatus)}</span> ${esc(k.fact)} <small>${esc(k.source)}</small></p>`).join('') || '<small>暂无</small>'}</details>
      <details class="og-knowledge" open><summary>玩家已知信息（${w.knowledge?.player?.length || 0} 条）</summary>${(w.knowledge?.player || []).slice(-12).reverse().map(k => `<p>${esc(k.fact)} <small>${esc(k.certainty)} / ${esc(k.source)}</small></p>`).join('') || '<small>暂无</small>'}</details>
    </section>
    <section class="og-section">
      <h3>各人物独立知情账本（仅活物/具名角色）</h3>
      <small class="og-muted">组织、地点、物品与资源属于非活物/非个人设定，已从个人知情账本中隔离排除。</small>
      ${(w.entities || []).filter(isCharacterEntity).map(e => `<details class="og-knowledge"><summary>${esc(e.name)} · ${e.knowledge?.length || 0} 条认知 · ${e.relationships?.length || 0} 条关系</summary>${(e.knowledge || []).map(k => `<p><span class="og-chip-sub">${esc(k.certainty)}</span> ${esc(k.fact)} <small>来源：${esc(k.source)}</small></p>`).join('') || '<small>暂无知情记录</small>'}</details>`).join('') || '<p class="og-empty">暂无人物知情记录。</p>'}
    </section>`;
  }

  const activeSettingsSub = tab === 'settings' ? settingsSubTab : tab;
  if (activeSettingsSub === 'workflow') {
    const curBatchMode = s.batch?.mode || 'step';
    const curBatchLabel = curBatchMode === 'save_calls' ? '省次数合批（已开启）' : (curBatchMode === 'light_batch' ? '轻量小批（已开启）' : '精细分步（未合批）');
    return `<section class="og-section og-batch-hero">
      <div class="og-batch-hero-head">
        <div>
          <span class="og-eyebrow">★ 省 API 次数核心开关</span>
          <h3>模型调用策略（智能合批调度）</h3>
        </div>
        <span class="og-pill ${curBatchMode === 'step' ? 'og-pill-muted' : 'og-pill-emerald'}">${curBatchLabel}</span>
      </div>
      <p class="og-muted">默认保留「精细分步」兼容弱模型；切换为<b>「省次数合批」</b>或<b>「轻量小批」</b>并保存后，世界总览与 NPC 幕后的预计调用次数会立即下降。</p>
      <div class="og-form">
        <label class="og-batch-label">调用模式</label>
        <select id="og-batch-mode" class="og-batch-select">
          <option value="step" ${curBatchMode === 'step' ? 'selected' : ''}>精细分步（默认 · 逐人/分模块独立调用，最稳兼容弱模型）</option>
          <option value="save_calls" ${curBatchMode === 'save_calls' ? 'selected' : ''}>省次数合批（反代/限次推荐 · 世界层合并 + NPC 关联分批）</option>
          <option value="light_batch" ${curBatchMode === 'light_batch' ? 'selected' : ''}>轻量小批（手机/云酒馆折中 · 每批上限 2~3 人防超时）</option>
        </select>
        <div class="og-two">
          <div><label>NPC 每批人数上限（2~6）</label><input id="og-batch-npc-size" type="number" min="2" max="6" step="1" value="${esc(s.batch?.npcBatchSize ?? 4)}"></div>
          <div><label>单批输入估算预算（Token）</label><input id="og-batch-token-budget" type="number" min="3000" max="24000" step="1000" value="${esc(s.batch?.inputTokenBudget ?? 9000)}"></div>
        </div>
        <label class="og-check"><input id="og-batch-world" type="checkbox" ${s.batch?.worldLayerBatch !== false ? 'checked' : ''}><span>非分步模式下，将世界层 4 模块（势力/计划/事件/认知）按需合批为 1 次（在场/离场人物仍物理隔离）</span></label>
        <label class="og-check"><input id="og-batch-isolate" type="checkbox" ${s.batch?.isolateSensitiveNpc !== false ? 'checked' : ''}><span>高机密 / 强暗示 / 有单独导向的 NPC 自动独立成批（防同批串味）</span></label>
        <div class="og-actions"><button data-act="save-batch" class="og-primary">保存调用策略</button></div>
      </div>
    </section>
    <section class="og-section">
      <h3>统一模型中枢（只需 1 套独立 API）</h3>
      <p class="og-muted">分块提取、广域世界书扫描、聊天正文新 NPC 发现、双通道推演与逻辑审查均复用同一套 API。</p>
      <div class="og-form">
        <label>API Base URL</label><input id="og-url" placeholder="https://api.deepseek.com" value="${esc(s.api.baseUrl)}">
        <label>API Key</label><input id="og-key" type="password" autocomplete="off" placeholder="${s.api.key ? '已保存（留空保留，输入则覆盖）' : '请输入 API Key'}">
        <label>选择已发现的模型</label><select id="og-model-select"><option value="">选择模型（也可手动填写）</option>${(s.api.models || []).map(m => `<option value="${esc(m)}" ${s.api.model === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
        <label>模型 ID（可手动填写）</label><input id="og-model" value="${esc(s.api.model)}" placeholder="例如 deepseek-chat">
        <div class="og-actions"><button data-act="load-models">获取模型列表</button><button data-act="test-api">测试统一 API</button></div>
        <div class="og-two">
          <div><label>Temperature</label><input id="og-temp" type="number" min="0" max="2" step="0.1" value="${esc(s.api.temperature ?? 0.7)}"></div>
          <div><label>最大输出 Token</label><input id="og-tokens" type="number" min="500" max="32000" step="500" value="${esc(s.api.maxTokens ?? 5000)}"></div>
        </div>
        <div class="og-two">
          <div><label>超时（秒）</label><input id="og-timeout" type="number" min="10" max="180" step="5" value="${esc(Math.round((s.api.timeoutMs || 60000) / 1000))}"></div>
          <div><label>长卡分块字符</label><input id="og-chunk" type="number" min="4000" max="24000" step="1000" value="${esc(s.api.chunkSize || 10000)}"></div>
        </div>
        <label class="og-check"><input id="og-include-wb" type="checkbox" ${s.api.includeWorldbookCharacters !== false ? 'checked' : ''}><span>解析世界卡时，同步从嵌入世界书词条提取真实 NPC 人物</span></label>
        <label class="og-check"><input id="og-broad-wb" type="checkbox" ${s.api.broadWorldbookScan !== false ? 'checked' : ''}><span>广域扫描世界书非规则词条（按相关度精准排序，上限 28 条 / 9000 字，兼顾速度与配角覆盖）</span></label>
        <label class="og-check"><input id="og-include-chat" type="checkbox" ${s.api.includeChatCharacters !== false ? 'checked' : ''}><span>从近期聊天正文中自动发现新出现的具名 NPC</span></label>
        <label>推演质量</label>
        <select id="og-quality">
          <option value="balanced" ${s.api.qualityMode !== 'fast' ? 'selected' : ''}>均衡（推演后同模型独立逻辑审查）</option>
          <option value="fast" ${s.api.qualityMode === 'fast' ? 'selected' : ''}>快速（跳过审查，省 Token）</option>
        </select>
        <label class="og-check"><input id="og-quality-polish" type="checkbox" ${s.quality?.polish ? 'checked' : ''}><span>NPC 幕后质检未达标时自动触发 1 次单人定向润色（默认关闭，仅记录偏弱标记；开启将多耗 1 次 API）</span></label>
        <button data-act="save-api" class="og-primary">保存统一模型设置</button>
      </div>
    </section>
    <section class="og-section">
      <h3>NPC 幕后 · 独立专用 API（可选）</h3>
      <p class="og-muted">启用后，「NPC幕后」的 自适应篇幅自主推演（日常 180~300 / 冲突转折 500~900 字）会单独走这套 API（推荐选文笔好、输出长的模型）；未启用时自动回退使用上方统一 API。</p>
      <div class="og-form">
        <label class="og-check"><input id="og-npc-enabled" type="checkbox" ${s.npcApi?.enabled ? 'checked' : ''}><span>启用 NPC 幕后独立 API</span></label>
        <label>NPC API Base URL</label><input id="og-npc-url" placeholder="https://api.deepseek.com" value="${esc(s.npcApi?.baseUrl || '')}">
        <label>NPC API Key（留空则复用主 API Key）</label><input id="og-npc-key" type="password" autocomplete="off" placeholder="${s.npcApi?.key ? '已保存（留空保留，输入则覆盖）' : '可选，留空在同源下复用主 Key'}">
        <label>选择已发现的模型</label><select id="og-npc-model-select"><option value="">选择模型（也可手动填写）</option>${(s.npcApi?.models || []).map(m => `<option value="${esc(m)}" ${s.npcApi?.model === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
        <label>模型 ID（可手动填写）</label><input id="og-npc-model" value="${esc(s.npcApi?.model || '')}" placeholder="例如 deepseek-chat">
        <div class="og-actions"><button data-act="load-npc-models">获取模型列表</button><button data-act="test-npc-api">测试 NPC 幕后 API</button></div>
        <div class="og-two">
          <div><label>Temperature</label><input id="og-npc-temp" type="number" min="0" max="2" step="0.05" value="${esc(s.npcApi?.temperature ?? 0.85)}"></div>
          <div><label>最大输出 Token</label><input id="og-npc-tokens" type="number" min="2000" max="32000" step="500" value="${esc(s.npcApi?.maxTokens ?? 6000)}"></div>
        </div>
        <div><label>超时（秒）</label><input id="og-npc-timeout" type="number" min="20" max="240" step="10" value="${esc(Math.round((s.npcApi?.timeoutMs || 90000) / 1000))}"></div>
        <button data-act="save-npc-api" class="og-primary">保存 NPC 幕后 API 设置</button>
      </div>
    </section>
    <section class="og-section">
      <h3>随正文自动推演（双通道彻底隔离）</h3>
      <p class="og-muted">两个通道<b>独立开关、独立间隔、独立运行锁与独立熔断器</b>（互不拖累、互不阻塞）；但仍可自由读取对方已保存的最新状态、导向、事件与幕后结果。</p>
      ${(() => {
        const ar = s.autoRun || {};
        const st = getAutoRunStatus();
        return `<div class="og-form">
          <div class="og-note" style="padding:10px 12px;">
            <div class="og-row-top">
              <label class="og-check" style="margin:0;"><input id="og-auto-world" type="checkbox" ${ar.worldEnabled ? 'checked' : ''}><span><b>通道 A · 世界总览随正文自动推演</b></span></label>
              <span class="og-pill og-pill-${st.world.running ? 'gold' : st.world.lastError ? 'rose' : 'muted'}">${st.world.running ? '运行中' : st.world.lastError ? '上次失败' : '空闲'}</span>
            </div>
            <small class="og-muted">涵盖：人物档案 / 导演与暗示 / 世界要素 / 计划与行动 / 事件与因果 / 认知与传闻（走上方统一 API）</small>
            <div class="og-two" style="margin-top:6px;">
              <div><label>每 N 条新 AI 正文触发 1 次</label><input id="og-auto-world-int" type="number" min="1" max="10" step="1" value="${esc(ar.worldInterval ?? 1)}"></div>
              <div style="display:flex;align-items:flex-end;"><small class="og-muted">${st.world.lastError ? `错误：${esc(st.world.lastError)}` : (st.world.lastRunAt ? `上次完成：${esc(st.world.lastRunAt.slice(11, 19))}` : '尚未自动触发')}</small></div>
            </div>
          </div>
          <div class="og-note" style="padding:10px 12px;">
            <div class="og-row-top">
              <label class="og-check" style="margin:0;"><input id="og-auto-npc" type="checkbox" ${ar.npcEnabled ? 'checked' : ''}><span><b>通道 B · NPC 幕后随正文自动推演</b></span></label>
              <span class="og-pill og-pill-${st.npc.running ? 'violet' : st.npc.lastError ? 'rose' : 'muted'}">${st.npc.running ? '运行中' : st.npc.lastError ? '上次失败' : '空闲'}</span>
            </div>
            <small class="og-muted">涵盖：NPC 幕后 自适应篇幅独立推演（优先走 NPC 独立 API，未启用时自动回退主 API）</small>
            <div class="og-two" style="margin-top:6px;">
              <div><label>每 N 条新 AI 正文触发 1 次</label><input id="og-auto-npc-int" type="number" min="1" max="10" step="1" value="${esc(ar.npcInterval ?? 1)}"></div>
              <div style="display:flex;align-items:flex-end;"><small class="og-muted">${st.npc.lastError ? `错误：${esc(st.npc.lastError)}` : (st.npc.lastRunAt ? `上次完成：${esc(st.npc.lastRunAt.slice(11, 19))}` : '尚未自动触发')}</small></div>
            </div>
          </div>
          <div class="og-note" style="margin-top:8px;">
            <div class="og-row-top">
              <label class="og-check-inline"><input id="og-auto-director" type="checkbox" ${ar.directorEnabled ? 'checked' : ''}><span><b>通道 C：自主导演（按需唤醒）</b></span></label>
              <span class="og-pill og-pill-${st.director?.running ? 'gold' : st.director?.lastError ? 'rose' : ar.directorEnabled ? 'emerald' : 'muted'}">${st.director?.running ? '运行中' : st.director?.lastError ? '上次失败' : ar.directorEnabled ? '待命' : '已关闭'}</span>
            </div>
            <small class="og-muted">涵盖：观察公开态势产 1~3 个剧情机会或建议留白（与世界/NPC 物理隔离，高潮留白期静默不打扰）</small>
            <div class="og-two" style="margin-top:6px;">
              <div><label>常规冷却轮数（默认 4 轮）</label><input id="og-auto-director-cd" type="number" min="1" max="20" step="1" value="${esc(ar.directorCooldown ?? 4)}"></div>
              <div style="display:flex;align-items:flex-end;"><small class="og-muted">${st.director?.lastError ? `错误：${esc(st.director.lastError)}` : (st.director?.lastRunAt ? `上次完成：${esc(st.director.lastRunAt.slice(11, 19))}` : '尚未自动触发')}</small></div>
            </div>
          </div>
          <button data-act="save-auto-run" class="og-primary">保存自动推演设置</button>
        </div>`;
      })()}
    </section>
    <section class="og-section">
      <h3>最近工作流执行记录（${w.workflowRuns?.length || 0}）</h3>
      ${(w.workflowRuns || []).slice(0, 8).map(run => `<details class="og-knowledge"><summary><b>${esc(run.name)}</b> · ${esc(run.status)} · tick ${run.tick} <small>${new Date(run.startedAt).toLocaleString()}</small></summary>${(run.nodes || []).map(n => `<div class="og-node"><span>${n.status === 'completed' ? '✓' : n.status === 'failed' ? '!' : '·'}</span><div><b>${esc(n.label)} <small>${n.durationMs}ms</small></b><small>${esc(n.outputSummary || n.error || n.inputSummary)}</small></div><em>${esc(n.status)}</em></div>`).join('')}</details>`).join('') || '<p class="og-empty">暂无执行记录。</p>'}
    </section>`;
  }

  if (activeSettingsSub === 'history') {
    return `<section class="og-section">
      <h3>楼层分支检查点（Swipe/删楼自动对齐）</h3>
      ${(w.checkpoints || []).slice().reverse().slice(0, 12).map(cp => `<article class="og-row"><div class="og-row-top"><b>楼层 ${cp.floor} (swipe ${cp.swipe}) · tick ${cp.tick}</b><button data-restore-cp="${cp.id}">恢复</button></div><small>${esc(cp.reason)} · ${new Date(cp.at).toLocaleString()}</small></article>`).join('') || '<p class="og-empty">暂无楼层检查点。</p>'}
    </section>
    <section class="og-section">
      <h3>手动与操作前快照</h3>
      <div class="og-actions">
        <button data-act="snapshot">创建快照</button>
        <button data-act="export">导出 JSON</button>
        <label class="og-file">导入 JSON<input id="og-import" type="file" accept="application/json"></label>
      </div>
      ${(w.snapshots || []).slice().reverse().map(x => `<article class="og-row"><div class="og-row-top"><b>${esc(x.reason)}</b><button data-restore="${x.id}">恢复</button></div><small>tick ${x.tick} · ${new Date(x.at).toLocaleString()}</small></article>`).join('') || '<p class="og-empty">暂无快照。</p>'}
    </section>`;
  }

  const cs = getCircuitState();
  const stats = w.meta?.lastApiStats || {};
  const health = runDataHealthCheck(w);
  const cogIssues = auditCognitionConsistency(w);
  const allIssues = [
    ...health.issues,
    ...cogIssues.map(ci => ({ level: 'warn', category: ci.type, message: `${ci.entityName}：${ci.detail}` })),
  ];
  return `<section class="og-section">
    <div class="og-section-head">
      <div><h3>数据健康检查（本地零 Token 审计）</h3><small>自动检测悬空引用、同名存活角色、身份冲突、已故角色残留计划与二手认知缺来源</small></div>
      <span class="og-pill og-pill-${allIssues.length === 0 ? 'emerald' : 'amber'}">${allIssues.length === 0 ? '健康' : `${allIssues.length} 项提醒`}</span>
    </div>
    ${allIssues.length ? allIssues.slice(0, 12).map(it => `<div class="og-health-item"><span class="og-pill og-pill-${it.level === 'error' ? 'rose' : 'amber'}">${it.level === 'error' ? '引用异常' : '建议核对'}</span><span>${esc(it.message)}</span></div>`).join('') : '<p class="og-empty">世界状态健康，未检测到悬空引用、身份冲突或认知来源异常。</p>'}
  </section>
  <section class="og-section">
    <h3>环境与 API 诊断</h3>
    ${Object.entries({
      VERSION: w.version,
      Schema: w.schema,
      玩家名_name1: globalThis.SillyTavern?.getContext?.()?.name1 || '未读取到',
      当前卡名_name2: globalThis.SillyTavern?.getContext?.()?.name2 || '未读取到',
      来源世界卡: w.meta?.activeWorldCard?.title || '无（单人/群聊卡）',
      广域世界书扫描: s.api.broadWorldbookScan !== false ? '开启（上限 64 条）' : '关闭',
      聊天正文NPC发现: s.api.includeChatCharacters !== false ? '开启' : '关闭',
      导演引导数: `${(w.directives || []).filter(d => d.status === 'active').length} 生效 / ${(w.directives || []).length} 总计`,
      Swipe缓存数: w.swipeCache?.length || 0,
      API已配置: Boolean(s.api.baseUrl && s.api.model),
      API累计调用: stats.calls || 0,
      API失败次数: stats.failures || 0,
      估算Token用量: stats.estimatedTokens || 0,
      熔断器状态: cs.open ? `熔断中（${cs.retryAfterSec}s）` : `正常（连续失败 ${cs.consecutiveFailures}）`,
      墓碑黑名单数: w.tombstones?.length || 0,
      归档旧档案数: w.meta?.outOfScopeArchive?.length || 0,
    }).map(([k, v]) => `<div class="og-diagnostic"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}
    <div class="og-actions">
      <button data-act="reset-circuit">复位熔断器</button>
      <button data-act="purge-archive">清空归档</button>
      <button data-act="clear-tombstones">清空墓碑</button>
    </div>
  </section>
  <section class="og-section">
    <h3>失败草稿（${w.rejectedDrafts?.length || 0}）</h3>
    ${(w.rejectedDrafts || []).slice(0, 10).map(d => `<details class="og-knowledge"><summary><b>${esc(d.task)}</b> ${d.target ? `· ${esc(d.target)}` : ''}</summary><p>${esc(d.reason)}</p>${d.rawOutput ? `<pre>${esc(d.rawOutput.slice(0, 2000))}</pre>` : ''}</details>`).join('') || '<p class="og-empty">暂无失败草稿。</p>'}
  </section>
  <section class="og-section">
    <h3>审计日志</h3>
    ${(w.audit || []).slice(0, 30).map(a => `<p class="og-log"><b>${esc(a.type)}</b> · ${esc(a.detail)} <small>${new Date(a.at).toLocaleString()}</small></p>`).join('') || '<p class="og-empty">暂无日志。</p>'}
  </section>`;
}

function bind(root) {
  root.querySelector('#og-theme-select')?.addEventListener('change', async e => {
    const val = e.target.value || 'obsidian';
    const s = getSettings();
    s.ui ||= {};
    s.ui.theme = val;
    root.dataset.theme = val;
    await saveSettings().catch(() => {});
    const labelMap = { obsidian: '曜石金', jade: '青瓷玉', aurora: '极光紫', parchment: '羊皮昼' };
    toast(`已切换主题：${labelMap[val] || val}`, 'info');
  });
  root.querySelector('#og-model-select')?.addEventListener('change', e => {
    const input = root.querySelector('#og-model');
    if (input && e.target.value) input.value = e.target.value;
  });
  root.querySelector('#og-npc-model-select')?.addEventListener('change', e => {
    const inp = root.querySelector('#og-npc-model');
    if (inp && e.target.value) inp.value = e.target.value;
  });
  root.querySelector('#og-people-search')?.addEventListener('input', e => {
    peopleQuery = e.target.value;
    const caret = e.target.selectionStart;
    render();
    const next = root.querySelector('#og-people-search');
    if (next) { next.focus(); try { next.setSelectionRange(caret, caret); } catch {} }
  });
  root.querySelectorAll('[data-pfilter]').forEach(b => {
    b.onclick = () => { peopleFilter = b.dataset.pfilter; render(); };
  });
  root.querySelectorAll('[data-impfilter]').forEach(b => {
    b.onclick = () => { importanceFilter = b.dataset.impfilter; render(); };
  });
  root.querySelectorAll('[data-jmod]').forEach(b => {
    b.onclick = () => {
      const k = b.dataset.jmod;
      if (jointModules.has(k) && jointModules.size > 1) jointModules.delete(k);
      else jointModules.add(k);
      render();
    };
  });

  // Director draft bindings
  root.querySelector('#og-dir-title')?.addEventListener('input', e => { dirDraft.title = e.target.value; });
  root.querySelector('#og-dir-content')?.addEventListener('input', e => { dirDraft.content = e.target.value; });
  root.querySelector('#og-dir-intensity')?.addEventListener('change', e => { dirDraft.intensity = e.target.value; render(); });
  root.querySelector('#og-dir-scope')?.addEventListener('change', e => {
    dirDraft.scope = e.target.value;
    dirDraft.permanent = (dirDraft.scope === 'always_public');
    render();
  });
  root.querySelector('#og-dir-perm')?.addEventListener('change', e => {
    dirDraft.permanent = e.target.checked;
    render();
  });
  root.querySelector('#og-dir-delay')?.addEventListener('input', e => { dirDraft.delayTicks = Number(e.target.value) || 0; });
  root.querySelector('#og-dir-ttl')?.addEventListener('input', e => { dirDraft.ttlTicks = Number(e.target.value) || 6; });
  root.querySelector('#og-dir-cond')?.addEventListener('input', e => { dirDraft.triggerCondition = e.target.value; });
  root.querySelector('#og-dir-beats')?.addEventListener('input', e => { dirDraft.beatsText = e.target.value; });

  // Hints draft bindings (strictly separated from director draft)
  root.querySelector('#og-hint-title')?.addEventListener('input', e => { hintDraft.title = e.target.value; });
  root.querySelector('#og-hint-content')?.addEventListener('input', e => { hintDraft.content = e.target.value; });
  root.querySelector('#og-hint-intensity')?.addEventListener('change', e => { hintDraft.intensity = e.target.value; render(); });
  root.querySelector('#og-hint-scope')?.addEventListener('change', e => {
    hintDraft.scope = e.target.value;
    hintDraft.permanent = (hintDraft.scope === 'always_public');
    render();
  });
  root.querySelector('#og-hint-perm')?.addEventListener('change', e => {
    hintDraft.permanent = e.target.checked;
    render();
  });
  root.querySelector('#og-hint-delay')?.addEventListener('input', e => { hintDraft.delayTicks = Number(e.target.value) || 0; });
  root.querySelector('#og-hint-ttl')?.addEventListener('input', e => { hintDraft.ttlTicks = Number(e.target.value) || 6; });
  root.querySelector('#og-hint-cond')?.addEventListener('input', e => { hintDraft.triggerCondition = e.target.value; });
  root.querySelectorAll('[data-htarget]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.htarget;
      const i = hintDraft.targetIds.indexOf(id);
      if (i >= 0) hintDraft.targetIds.splice(i, 1);
      else hintDraft.targetIds.push(id);
      render();
    };
  });
  root.querySelectorAll('[data-orgfilter]').forEach(b => {
    b.onclick = () => { orgCategoryFilter = b.dataset.orgfilter; render(); };
  });
  root.querySelectorAll('[data-dtype]').forEach(b => {
    b.onclick = () => {
      dirDraft.type = b.dataset.dtype;
      const meta = DIRECTIVE_TYPES.find(x => x.key === dirDraft.type);
      if (meta?.defaultScope) {
        dirDraft.scope = meta.defaultScope;
        dirDraft.permanent = (dirDraft.scope === 'always_public');
      }
      render();
    };
  });
  root.querySelectorAll('[data-ad-mode]').forEach(b => {
    b.onclick = async () => {
      const w = getWorld();
      if (!w) return;
      const ad = getAutoDirector(w);
      const prevMode = ad.mode;
      const clicked = b.dataset.adMode;
      // Clicking 'off' OR re-clicking the already-selected 'review'/'auto' mode toggles back to 'off'
      const nextMode = (clicked === 'off' || (clicked === ad.mode && (clicked === 'review' || clicked === 'auto')))
        ? 'off'
        : (clicked === 'auto' ? 'auto' : 'review');
      ad.mode = nextMode;
      const s = getSettings();
      s.autoRun ||= {};
      if (nextMode === 'off') {
        s.autoRun.directorEnabled = false;
        await saveSettings();
      } else if (prevMode === 'off' || nextMode === 'auto') {
        // Symmetric re-enable: restoring review/auto from off (or enabling full-auto) re-enables Channel C & clears stale skip reason
        s.autoRun.directorEnabled = true;
        clearDirectorSkipReason();
        await saveSettings();
      }
      await saveWorld();
      const labelMap = { off: '已关闭（已同步停用通道 C 自动运行）', review: '审阅模式（已同步启用通道 C，最多出 3 种风格方案供挑选）', auto: '全自动托管（已同步启用通道 C，自动采纳首选）' };
      toast(`自主导演已切换为：${labelMap[nextMode]}`, 'info');
      render();
    };
  });
  root.querySelectorAll('[data-prop-adopt]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        const res = adoptProposal(w, b.dataset.propAdopt);
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        toast(`已采纳方案：${res.proposal.title}`, 'success');
        render();
      } catch (err) { toastErr(err); }
    };
  });
  root.querySelectorAll('[data-prop-reject]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        const fl = Math.max(0, chatMessages().filter(m => !m.hidden).length - 1);
        rejectProposal(w, b.dataset.propReject, { floor: fl });
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        toast('已打回并记录局部避雷，正在重新构思…', 'info');
        render();
        const res = await runDirectorChannel(() => render(), { force: true, forcePropose: true, reason: 'reject-replan' });
        if (res?.error) {
          toast(`重新构思失败：${res.error}`, 'warning');
        } else if (res?.skipped) {
          toast(`重新构思已跳过：${res.reason || '当前无法执行'}`, 'info');
        } else if (res?.result?.decision === 'keep_blank') {
          toast(`已重编：本轮建议留白（${res.result.reason || '保持当前自由节奏'}）`, 'info');
        } else {
          globalThis.__ORIGIN_FORCE_INJECT?.();
          toast(`已重新构思 ${res?.result?.proposals?.length || 0} 个新方案`, 'success');
        }
        render();
      } catch (err) { toastErr(err); }
    };
  });
  root.querySelectorAll('[data-prop-done]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        markProposalFulfilled(w, b.dataset.propDone);
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        toast('已标记该方案演完并停止注入', 'success');
        render();
      } catch (err) { toastErr(err); }
    };
  });
  root.querySelectorAll('[data-prop-ignore]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        ignoreProposal(w, b.dataset.propIgnore);
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        toast('已忽略该方案并撤下引导', 'info');
        render();
      } catch (err) { toastErr(err); }
    };
  });
  root.querySelectorAll('[data-hint-for]').forEach(b => {
    b.onclick = () => {
      hintDraft = { type: 'hint', title: '', content: '', intensity: 'subtle', scope: 'in_scene_only', delayTicks: 0, ttlTicks: 6, permanent: false, targetIds: [b.dataset.hintFor], triggerCondition: '' };
      tab = 'hints';
      render();
    };
  });
  root.querySelectorAll('[data-rm-avd]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        if (removeAvoidanceAnchor(w, b.dataset.rmAvd)) {
          await saveWorld();
          toast('已移除局部避雷锚点', 'info');
          render();
        }
      } catch (err) { toastErr(err); }
    };
  });
  root.querySelectorAll('[data-dirbeat]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        const d = (w?.directives || []).find(x => x.id === b.dataset.dirbeat);
        const wasPaused = Boolean(d?.pausedByDetour);
        const res = advanceDirectiveBeat(w, b.dataset.dirbeat, { action: wasPaused ? 'resume' : 'complete' });
        if (!res.updated) return;
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        toast(res.completed ? '全部节拍已落地，自动进入平滑淡出' : (wasPaused ? '已恢复轻节拍' : '已推进到下一节拍'), 'success');
        render();
      } catch (err) { toastErr(err); }
    };
  });
  root.querySelectorAll('[data-dirdefer]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        const res = advanceDirectiveBeat(w, b.dataset.dirdefer, { action: 'defer' });
        if (!res.updated) return;
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        toast(res.paused ? '已连续抽身 2 次，轻节拍自动暂停并回归自由生态' : '已延后当前节拍（再延 1 次将自动暂停）', 'info');
        render();
      } catch (err) { toastErr(err); }
    };
  });
  root.querySelectorAll('[data-dirjump]').forEach(b => {
    b.onclick = async () => {
      try {
        const [dirId, idxStr] = String(b.dataset.dirjump || '').split(':');
        const w = getWorld();
        const res = advanceDirectiveBeat(w, dirId, { action: 'jump', targetIndex: Number(idxStr) });
        if (res.updated) {
          await saveWorld();
          globalThis.__ORIGIN_FORCE_INJECT?.();
          toast(`已向前跳拍至第 ${Number(idxStr) + 1} 拍`, 'success');
          render();
        }
      } catch (err) { toastErr(err); }
    };
  });
  root.querySelectorAll('[data-dirfade]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        fadeOutDirective(w, b.dataset.dirfade, FADE_OUT_ROUNDS);
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        toast(`已转为 ${FADE_OUT_ROUNDS} 轮平滑淡出（如需立刻移除，再点「立即终止」）`, 'success');
        render();
      } catch (e) { toast(e.message || String(e), 'error'); }
    };
  });
  root.querySelectorAll('[data-dirperm]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        const perm = b.dataset.dirperm === '1';
        setDirectivePermanent(w, b.dataset.dirid, perm, 6);
        await saveWorld();
        toast(perm ? '已设为永久常驻（不会自动过期）' : '已改为限时 6 轮', 'success');
        render();
      } catch (e) { toast(e.message || String(e), 'error'); }
    };
  });
  root.querySelectorAll('[data-dirstat]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        setDirectiveStatus(w, b.dataset.dirid, b.dataset.dirstat);
        await saveWorld();
        render();
      } catch (e) { toast(e.message, 'error'); }
    };
  });

  root.querySelectorAll('[data-reason-one]').forEach(b => b.onclick = async () => {
    const _tok = acquireLane('world');
    if (!_tok) return;
    const id = b.dataset.reasonOne;
    render();
    try {
      const r = await simulateSingleEntity(id, { taskId: _tok, priority: 2 });
      if (r.skipped) { toast(r.reason, 'warning'); return; }
      const ent = getWorld()?.entities?.find(x => x.id === id);
      if (ent) {
        toast(`「${ent.name}」已更新｜行为：${String(ent.state?.doing || '日常').slice(0, 28)}｜情绪：${ent.state?.mood || '平静'}｜目的：${String(ent.state?.publicGoal || ent.state?.goal || '未设').slice(0, 24)}`, 'success');
      } else {
        toast(`单独推演完成：更新 ${r.updated} 条，计划 ${r.plans}，认知 ${r.cognition}`, 'success');
      }
    } catch (e) { toastErr(e); }
    finally { releaseLane('world', _tok); render(); }
  });
  root.querySelectorAll('[data-reason-org]').forEach(b => b.onclick = async () => {
    const _tok = acquireLane('world');
    if (!_tok) return;
    const id = b.dataset.reasonOrg;
    render();
    try {
      const r = await simulateSingleEntity(id, { taskId: _tok, priority: 2 });
      if (r.skipped) { toast(r.reason, 'warning'); return; }
      const org = getWorld()?.entities?.find(x => x.id === id);
      if (org) {
        toast(`势力「${org.name}」已更新｜行动：${String(org.state?.doing || '运转中').slice(0, 28)}｜态势：${org.state?.mood || '稳定'}｜目标：${String(org.state?.publicGoal || '未设').slice(0, 24)}`, 'success');
      } else {
        toast(`势力单独推演完成：更新 ${r.updated} 条`, 'success');
      }
    } catch (e) { toastErr(e); }
    finally { releaseLane('world', _tok); render(); }
  });
  root.querySelectorAll('[data-save-npc-guide]').forEach(b => {
    b.onclick = async () => {
      const id = b.dataset.saveNpcGuide;
      const safeId = globalThis.CSS?.escape ? CSS.escape(id) : id;
      const inp = root.querySelector(`[data-npc-guide-input="${safeId}"]`) || root.querySelector(`[data-npc-guide-input="${id}"]`);
      const val = String(inp?.value || '').trim().slice(0, 600);
      const w = getWorld();
      w.npcBackstageGuides ||= {};
      if (val) w.npcBackstageGuides[id] = val;
      else delete w.npcBackstageGuides[id];
      await saveWorld();
      toast(val ? '已保存单独幕后导向（服从总体导向）' : '已清空该角色单独导向', 'success');
      render();
    };
  });
  root.querySelectorAll('[data-toggle-isolate-batch]').forEach(inp => {
    inp.onchange = async () => {
      const id = inp.dataset.toggleIsolateBatch;
      const w = getWorld();
      const ent = (w?.entities || []).find(x => x.id === id);
      if (!ent) return;
      ent.isolateBatch = !!inp.checked;
      await saveWorld();
      toast(ent.isolateBatch ? `已开启「${ent.name}」合批独立隔离（1人单批）` : `已取消「${ent.name}」合批独立隔离`, 'success');
      render();
    };
  });
  root.querySelectorAll('[data-clear-npc-guide]').forEach(b => {
    b.onclick = async () => {
      const id = b.dataset.clearNpcGuide;
      const w = getWorld();
      if (!w) return;
      if (w.npcBackstageGuides) delete w.npcBackstageGuides[id];
      const safeId = globalThis.CSS?.escape ? CSS.escape(id) : id;
      const inp = root.querySelector(`[data-npc-guide-input="${safeId}"]`) || root.querySelector(`[data-npc-guide-input="${id}"]`);
      if (inp) inp.value = '';
      await saveWorld();
      toast('已清空该角色单独导向', 'info');
      render();
    };
  });
  root.querySelectorAll('[data-theater-one]').forEach(b => {
    b.onclick = async () => {
      const _tok = acquireLane('npc');
      if (!_tok) return;
      const id = b.dataset.theaterOne;
      const replaceLogId = b.dataset.theaterReplace || null;
      render();
      try {
        const r = await runNpcTheater({ targetEntityId: id, force: Boolean(replaceLogId), replaceLogId, taskId: _tok, priority: 2 });
        const log = r?.logs?.[0];
        tab = 'npc_theater';
        theaterSelectedNpc = id;
        if (log) {
          toast(r.unpersistedCount ? `「${log.entityName}」幕后已生成，但未保存到聊天存档，请检查存储空间或导出备份` : r.finalSaveFailed ? `「${log.entityName}」人物记录已保存，但全局审计或账本保存失败（请检查存储或稍后重试）` : `「${log.entityName}」幕后${replaceLogId ? '已重推并覆盖原记录' : r.skippedCached ? '复用本轮缓存' : '已生成'}（${log.charCount} 字${log.expandedRetry ? ' · 已自动扩写达标' : ''} · ${(PERCEPTION_META[log.perception] || PERCEPTION_META.unseen).label}）`, (r.unpersistedCount || r.finalSaveFailed) ? 'warning' : 'success');
        } else {
          toast('本轮未生成新的 NPC 幕后记录', 'info');
        }
      } catch (e) { toastErr(e); }
      finally { releaseLane('npc', _tok); render(); }
    };
  });
  root.querySelectorAll('[data-th-select]').forEach(b => {
    b.onclick = () => { theaterSelectedNpc = b.dataset.thSelect; render(); };
  });
  root.querySelectorAll('[data-th-fold]').forEach(d => {
    d.ontoggle = () => {
      if (d.dataset.thFold === 'global') theaterShowGlobalGuide = d.open;
      else if (d.dataset.thFold === 'npc') theaterShowNpcGuide = d.open;
    };
  });
  root.querySelectorAll('[data-plans-view]').forEach(b => {
    b.onclick = () => { plansViewMode = b.dataset.plansView; render(); };
  });
  root.querySelectorAll('[data-plans-owner]').forEach(b => {
    b.onclick = () => { plansOwnerFilter = b.dataset.plansOwner; render(); };
  });
  root.querySelectorAll('[data-events-view]').forEach(b => {
    b.onclick = () => { eventsViewMode = b.dataset.eventsView; render(); };
  });
  root.querySelectorAll('[data-plans-group]').forEach(d => {
    d.ontoggle = () => {
      const k = d.dataset.plansGroup;
      if (d.open) plansOpenGroups.add(k); else plansOpenGroups.delete(k);
    };
  });
  root.querySelectorAll('[data-events-group]').forEach(d => {
    d.ontoggle = () => {
      const k = d.dataset.eventsGroup;
      if (d.open) eventsOpenGroups.add(k); else eventsOpenGroups.delete(k);
    };
  });
  root.querySelectorAll('[data-events-actor]').forEach(b => {
    b.onclick = () => { eventsActorFilter = b.dataset.eventsActor; render(); };
  });
  root.querySelectorAll('[data-th-del]').forEach(b => {
    b.onclick = async () => {
      try {
        const w = getWorld();
        deleteTheaterLog(w, b.dataset.thDel);
        await saveWorld();
        toast('已删除该剧场记录', 'info');
        render();
      } catch (e) { toast(e.message || String(e), 'error'); }
    };
  });
  root.querySelectorAll('[data-tab]').forEach(b => {
    b.onclick = () => { navigateTo(b.dataset.tab); render(); };
  });
  root.querySelector('[data-act="close"]')?.addEventListener('click', () => {
    root.classList.remove('open');
    syncOrbVisibility();
  });

  root.querySelectorAll('[data-modal-close]').forEach(el => {
    el.addEventListener('click', e => {
      if (e.target === el || el.classList.contains('og-icon-btn') || el.tagName === 'BUTTON') closeModal();
    });
  });

  root.querySelector('[data-modal-confirm]')?.addEventListener('click', async () => {
    const vals = {};
    root.querySelectorAll('[data-mf]').forEach(el => { vals[el.dataset.mf] = el.type === 'checkbox' ? el.checked : el.value; });
    const cb = modalState?.onConfirm;
    closeModal();
    if (typeof cb === 'function') {
      try { await cb(vals); } catch (e) { toast(e.message || String(e), 'error'); }
      render();
    }
  });

  root.querySelectorAll('[data-abort-lane]').forEach(btn => btn.addEventListener('click', () => {
    const lane = btn.dataset.abortLane;
    const cur = busyLanes.get(lane);
    if (!cur || cur.cancelling) return;
    const tok = markLaneCancelling(lane, { fallbackMs: 15000, onFallback: () => render() });
    const n = abortTask(tok, `用户已取消${LANE_NAMES[lane] || lane}任务`);
    toast(`正在取消「${LANE_NAMES[lane] || lane}」通道任务${n ? `（已中断 ${n} 个请求，等待安全退出）` : ''}`, 'info');
    render();
  }));
  root.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', async () => {
    const act = b.dataset.act;
    try {
      if (act === 'resolve-relation-chain') {
        const w = getWorld();
        const cid = b.dataset.id || '';
        const item = (w?.relationChains || []).find(c => c.id === cid);
        if (item) {
          item.status = 'resolved';
          item.updatedAt = new Date().toISOString();
          await saveWorld();
          refreshPanel();
          toast('已完结该关系链');
        }
        return;
      }
      if (act === 'delete-relation-chain') {
        const w = getWorld();
        const cid = b.dataset.id || '';
        if (w && Array.isArray(w.relationChains)) {
          const before = w.relationChains.length;
          w.relationChains = w.relationChains.filter(c => c.id !== cid);
          if (w.relationChains.length !== before) {
            await saveWorld();
            refreshPanel();
            toast('已删除该关系链');
          }
        }
        return;
      }
      if (act === 'save-backstage-guide') {
        const w = getWorld();
        if (!w) return;
        const val = ($('#og-backstage-guide', root)?.value || '').trim().slice(0, 800);
        w.npcBackstageGuide = val;
        await saveWorld();
        toast(val ? '已保存 NPC 幕后总体导向（将同步约束幕后与正文）' : '已清空总体导向', 'success');
        render();
        return;
      }
      if (act === 'clear-backstage-guide') {
        const w = getWorld();
        if (!w) return;
        w.npcBackstageGuide = '';
        const inp = $('#og-backstage-guide', root);
        if (inp) inp.value = '';
        await saveWorld();
        toast('已清空 NPC 幕后总体导向', 'info');
        render();
        return;
      }
      if (act === 'abort-request') {
        if (busyLanes.size === 1) {
          const [lane, cur] = [...busyLanes.entries()][0];
          if (!cur.cancelling) {
            const tok = markLaneCancelling(lane, { fallbackMs: 15000, onFallback: () => render() });
            const n = abortTask(tok, `用户已取消${LANE_NAMES[lane] || lane}任务`);
            toast(`正在取消「${LANE_NAMES[lane] || lane}」通道任务${n ? `（已中断 ${n} 个请求，等待安全退出）` : ''}`, 'info');
            render();
          }
          return;
        }
        const n = abortAll('用户已全局强制取消当前所有请求');
        resetBusyLanes();
        toast(n ? `已全局强制取消 ${n} 个进行中的任务/请求并释放全部通道锁` : '已释放全部通道任务锁', 'info');
        render();
        return;
      }
      if (act === 'force-unlock') { abortAll('用户手动强制解锁'); setBusy(false); toast('已全局取消在途请求并解除全部通道锁', 'info'); render(); return; }
      if (act === 'run-theater-all') {
        const _tok = acquireLane('npc');
        if (!_tok) return;
        render();
        try {
          const r = await runNpcTheater({ taskId: _tok, priority: 2 });
          const sm = r.selectionMeta;
          const lg = r.ledger;
          const lgTxt = lg?.batched ? ` · 账本：原${lg.baselineCalls}次→实发${lg.actualRequests}次（省${lg.savedPct}% · Token：${lg.usageTokens != null ? lg.usageTokens : '未提供'}）` : '';
          toast(r.unpersistedCount ? `NPC 幕后生成 ${r.count} 篇，但 ${r.unpersistedCount} 篇未保存到聊天存档（请检查存储或导出备份）${r.finalSaveFailed ? ' · 全局审计/账本保存失败' : ''}${lgTxt}` : r.finalSaveFailed ? `NPC 幕后 ${r.count} 篇人物记录已保存，但全局审计或账本保存失败（请检查存储或稍后重试）${lgTxt}` : `NPC 幕后完成：${r.count} 篇${sm && sm.totalActive > sm.selectedCount ? `（核心/筛选 ${sm.selectedCount}/${sm.totalActive} 人）` : ''}${r.skippedCached ? ` · 缓存 ${r.skippedCached}` : ''}${r.failures?.length ? ` · 失败 ${r.failures.length}` : ''}${lgTxt}（${r.isDedicated ? '独立API' : '主API'}）`, (r.unpersistedCount || r.finalSaveFailed || r.failures?.length) ? 'warning' : 'success');
        } finally { releaseLane('npc', _tok); render(); }
        return;
      }
      if (act === 'save-auto-run') {
        const s = getSettings();
        s.autoRun ||= {};
        s.autoRun.worldEnabled = Boolean($('#og-auto-world', root)?.checked);
        s.autoRun.worldInterval = Math.max(1, Math.min(10, Number($('#og-auto-world-int', root)?.value) || 1));
        s.autoRun.npcEnabled = Boolean($('#og-auto-npc', root)?.checked);
        s.autoRun.npcInterval = Math.max(1, Math.min(10, Number($('#og-auto-npc-int', root)?.value) || 1));
        if ($('#og-auto-director', root)) {
        const nextDirEn = Boolean($('#og-auto-director', root).checked);
        s.autoRun.directorEnabled = nextDirEn;
        const _wAd = getWorld();
        if (nextDirEn && _wAd) {
          const _ad = getAutoDirector(_wAd);
          if (_ad.mode === 'off') { _ad.mode = 'review'; clearDirectorSkipReason(); await saveWorld(); }
        }
      }
        if ($('#og-auto-director-cd', root)) s.autoRun.directorCooldown = Math.max(1, Math.min(20, Number($('#og-auto-director-cd', root).value) || 4));
        await saveSettings();
        toast(`已保存自动推演设置（世界总览：${s.autoRun.worldEnabled ? '开' : '关'} · NPC 幕后：${s.autoRun.npcEnabled ? '开' : '关'} · 自主导演：${s.autoRun.directorEnabled ? '开' : '关'}）`, 'success');
        render();
        return;
      }
      if (act === 'save-npc-api') {
        const s = getSettings();
        s.npcApi ||= {};
        s.npcApi.enabled = Boolean($('#og-npc-enabled', root)?.checked);
        s.npcApi.baseUrl = String($('#og-npc-url', root)?.value || '').trim();
        const k = String($('#og-npc-key', root)?.value || '').trim();
        if (k) s.npcApi.key = k;
        s.npcApi.model = String($('#og-npc-model', root)?.value || $('#og-npc-model-select', root)?.value || '').trim();
        s.npcApi.temperature = Number($('#og-npc-temp', root)?.value ?? 0.85);
        s.npcApi.maxTokens = Math.max(256, Number($('#og-npc-tokens', root)?.value ?? 6000));
        s.npcApi.timeoutMs = Math.max(20000, (Number($('#og-npc-timeout', root)?.value ?? 90) || 90) * 1000);
        await saveSettings();
        toast('已保存 NPC 幕后独立 API 设置', 'success');
        render();
        return;
      }
      if (act === 'load-npc-models') {
        const s = getSettings();
        const baseUrl = String($('#og-npc-url', root)?.value || '').trim();
        const key = String($('#og-npc-key', root)?.value || '').trim() || s.npcApi?.key || (sameOriginUrl(baseUrl, s.api?.baseUrl || '') ? (s.api?.key || '') : '');
        const list = await discoverModels({ baseUrl, key });
        s.npcApi ||= {};
        s.npcApi.baseUrl = baseUrl;
        s.npcApi.models = list;
        if (!s.npcApi.model && list.length) s.npcApi.model = list[0];
        await saveSettings();
        toast(`已发现 ${list.length} 个 NPC 幕后可用模型`, 'success');
        render();
        return;
      }
      if (act === 'test-npc-api') {
        const s = getSettings();
        const baseUrl = String($('#og-npc-url', root)?.value || '').trim();
        const key = String($('#og-npc-key', root)?.value || '').trim() || s.npcApi?.key || (sameOriginUrl(baseUrl, s.api?.baseUrl || '') ? (s.api?.key || '') : '');
        const model = String($('#og-npc-model', root)?.value || $('#og-npc-model-select', root)?.value || s.npcApi?.model || '').trim();
        if (!baseUrl || !model) throw Error('请先填写 NPC API Base URL 并选择或填写模型 ID');
        await callModel('npc-api-test', [
          { role: 'system', content: '只返回 JSON：{"ok":true}' },
          { role: 'user', content: 'ping' },
        ], { apiOverride: { baseUrl, key, model, maxTokens: 120, timeoutMs: 30000 }, circuitScope: 'npc', ignoreCircuit: true });
        toast(`NPC 幕后 API 连通成功（${model}）`, 'success');
        return;
      }
      if (act === 'step-round') {
        const w = getWorld();
        if (!w) return;
        w.chatRound = (Number(w.chatRound) || 0) + 1;
        if (w.meta) w.meta.roundBaseMsgCount = Math.max(0, countAssistantMessages() - w.chatRound);
        for (const d of w.directives || []) {
          if (d.permanent !== true && d.endMsgCount != null && (d.status === 'active' || d.status === 'scheduled')) {
            d.endMsgCount = Number(d.endMsgCount) - 1;
            if (d.startMsgCount != null) d.startMsgCount = Number(d.startMsgCount) - 1;
          }
        }
        const { activated, expired } = syncDirectivesForRound(w, w.chatRound);
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        toast(`已推进至第 ${w.chatRound} 轮（新激活 ${activated} / 已过期 ${expired}）`, 'success');
        render();
        return;
      }
      if (act === 'force-inject') {
        const res = globalThis.__ORIGIN_FORCE_INJECT?.();
        if (!res) throw Error('注入函数未挂载，请刷新页面后重试');
        const ok = res.method !== 'unavailable' && !String(res.method).startsWith('error');
        toast(ok ? `注入成功（${res.method}）：背景 ${res.bgChars} 字 / 场景 ${res.sceneChars} 字 / 引导 ${res.contChars} 字` : `注入接口异常：${res.method}`, ok ? 'success' : 'error');
        render();
        return;
      }
      if (act === 'extract-orgs') {
        const _tok = acquireLane('world');
        if (!_tok) return;
        render();
        try {
          const r = await extractOrgsFromWorld({ taskId: _tok, priority: 2 });
          toast(r.added > 0 ? `分类提取完成：组织 ${r.orgsAdded} / 地点 ${r.locsAdded} / 资源 ${r.resAdded}` : '未发现新的组织、地点或资源条目', r.added > 0 ? 'success' : 'warning');
        } finally { releaseLane('world', _tok); render(); }
        return;
      }
      if (act === 'goto-director') { tab = 'director'; render(); return; }
      if (act === 'goto-hints') { tab = 'hints'; render(); return; }
      if (act === 'run-auto-director' || act === 'run-auto-director-force') {
        render();
        const res = await runDirectorChannel(() => render(), { force: true, forcePropose: true, reason: act === 'run-auto-director-force' ? 'manual-override-blank' : 'manual' });
        if (res?.error) toast(`自主导演构思失败：${res.error}`, 'warning');
        else if (!res?.skipped) toast(res.result.decision === 'keep_blank' ? '自主导演建议本轮留白' : `已生成 ${res.result.proposals.length} 张不同风格剧情方案`, 'success');
        render();
        return;
      }
      if (act === 'toggle-hint-history') { hintShowHistory = !hintShowHistory; render(); return; }
      if (act === 'quick-npc-theater') {
        const _tok = acquireLane('npc');
        if (!_tok) return;
        render();
        try {
          const r = await runNpcTheater({ taskId: _tok, priority: 2 });
          toast(r.unpersistedCount ? `NPC 幕后生成 ${r.count} 篇，但有 ${r.unpersistedCount} 篇未保存到聊天存档，请检查存储或导出备份` : r.finalSaveFailed ? `NPC 幕后 ${r.count} 篇人物记录已保存，但全局审计或账本保存失败（请检查存储或稍后重试）` : `NPC 幕后完成：${r.count} 篇${r.skippedCached ? ` · 缓存 ${r.skippedCached}` : ''}`, (r.unpersistedCount || r.finalSaveFailed) ? 'warning' : 'success');
          tab = 'npc_theater';
        } catch (err) { toastErr(err, '推演失败：'); }
        finally { releaseLane('npc', _tok); render(); }
        return;
      }
      if (act === 'toggle-dir-history') { dirShowHistory = !dirShowHistory; render(); return; }
      if (act === 'save-director-state') {
        const w = getWorld();
        updateDirectorState(w, {
          tension: $('#og-ds-tension', root)?.value,
          tensionMood: $('#og-ds-mood', root)?.value,
          stageMode: $('#og-ds-mode', root)?.value,
          decelerateLens: $('#og-ds-lens', root)?.value,
          beatNote: $('#og-ds-beat', root)?.value ?? '',
          userLocked: Boolean($('#og-ds-lock', root)?.checked),
        }, { respectLock: false });
        audit(w, 'director-state', `更新因果导演：${w.meta.directorState.tension}/${w.meta.directorState.tensionMood}/${w.meta.directorState.stageMode}`);
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        toast('因果导演状态已保存并同步注入', 'success');
        render();
        return;
      }
      if (act === 'add-avoidance') {
        const w = getWorld();
        const rawAvd = $('#og-avd-input', root)?.value?.trim();
        if (!rawAvd) { toast('请先输入要避雷的内容', 'warning'); return; }
        const fl = Math.max(0, countAssistantMessages());
        addManualAvoidanceAnchor(w, rawAvd, fl);
        audit(w, 'avoidance-anchor', `手动添加避雷：${rawAvd.slice(0, 40)}`);
        await saveWorld();
        toast('已记录局部避雷锚点（有效期 10 轮）', 'success');
        render();
        return;
      }
      if (act === 'add-hint') {
        const w = getWorld();
        const chosenScope = $('#og-hint-scope', root)?.value || hintDraft.scope;
        const chosenPerm = $('#og-hint-perm', root) ? $('#og-hint-perm', root).checked : (chosenScope === 'always_public');
        const item = addDirective(w, {
          type: 'hint',
          title: $('#og-hint-title', root)?.value ?? hintDraft.title,
          content: $('#og-hint-content', root)?.value ?? hintDraft.content,
          intensity: $('#og-hint-intensity', root)?.value || hintDraft.intensity,
          scope: chosenScope,
          permanent: chosenPerm,
          delayTicks: $('#og-hint-delay', root)?.value ?? hintDraft.delayTicks,
          ttlTicks: $('#og-hint-ttl', root)?.value ?? hintDraft.ttlTicks,
          targetIds: hintDraft.targetIds,
          triggerCondition: $('#og-hint-cond', root)?.value ?? hintDraft.triggerCondition,
          source: 'manual',
        });
        audit(w, 'hint-added', `${item.title}${item.permanent ? ' [永久常驻]' : ''}`);
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        hintDraft = { type: 'hint', title: '', content: '', intensity: 'subtle', scope: chosenScope, delayTicks: 0, ttlTicks: 6, permanent: chosenScope === 'always_public', targetIds: [], triggerCondition: '' };
        toast(`已添加潜意识暗示：${item.title}`, 'success');
        render();
        return;
      }
      if (act === 'add-directive') {
        const w = getWorld();
        const chosenScope = $('#og-dir-scope', root)?.value || dirDraft.scope;
        const chosenPerm = $('#og-dir-perm', root) ? $('#og-dir-perm', root).checked : (chosenScope === 'always_public');
        const item = addDirective(w, {
          type: dirDraft.type === 'hint' ? 'direction' : dirDraft.type,
          title: $('#og-dir-title', root)?.value ?? dirDraft.title,
          content: $('#og-dir-content', root)?.value ?? dirDraft.content,
          intensity: $('#og-dir-intensity', root)?.value || dirDraft.intensity,
          scope: chosenScope,
          permanent: chosenPerm,
          delayTicks: $('#og-dir-delay', root)?.value ?? dirDraft.delayTicks,
          ttlTicks: $('#og-dir-ttl', root)?.value ?? dirDraft.ttlTicks,
          targetIds: dirDraft.targetIds,
          triggerCondition: $('#og-dir-cond', root)?.value ?? dirDraft.triggerCondition,
          beats: ($('#og-dir-beats', root)?.value ?? dirDraft.beatsText ?? '').split(/\r?\n/).map(s => s.trim()).filter(Boolean),
          source: 'manual',
        });
        audit(w, 'directive-added', `${item.type}:${item.title}${item.permanent ? ' [永久常驻]' : ''}`);
        await saveWorld();
        globalThis.__ORIGIN_FORCE_INJECT?.();
        dirDraft = { type: dirDraft.type, title: '', content: '', intensity: 'subtle', scope: chosenScope, delayTicks: 0, ttlTicks: 6, permanent: chosenScope === 'always_public', targetIds: [], triggerCondition: '', beatsText: '' };
        toast(`已添加：${item.title}`, 'success');
        render();
        return;
      }
      if (act === 'scan' || act === 'scan-fast' || act === 'retry-scan') {
        const _tok = acquireLane('profile');
        if (!_tok) return;
        render();
        try {
          const r = await scanWorld({ onlyFailed: act === 'retry-scan', fastMode: act === 'scan-fast', taskId: _tok, priority: 2 });
          toast(`提取完成：真实人物 ${r.parsed} 名（新增 ${r.added}，更新 ${r.updated}，清理标题/旧杂项 ${r.removed}）`, r.partial ? 'error' : 'success');
          if (tab === 'overview') navigateTo('people');
        } finally { releaseLane('profile', _tok); render(); }
      }
      if (act === 'dedupe-people') {
        const res = await runManualDeduplicateEntities();
        if (res.removed > 0) {
          globalThis.__ORIGIN_FORCE_INJECT?.();
          const sample = (res.mergedPairs || []).slice(0, 3).map(p => `${p.from}→${p.to}`).join('、');
          const more = (res.mergedPairs || []).length > 3 ? ' 等' : '';
          toast(`已零 Token 合并 ${res.removed} 条重复/拆碎人物（${sample}${more}），已自动保存回滚快照`, 'success');
        } else {
          toast('未发现可自动合并的重复人物；如需合并异名角色，可点人物卡「合并到…」', 'info');
        }
        render();
        return;
      }
      if (act === 'clean-roster') {
        openModal({
          title: '清理杂项人物',
          body: '将自动清理非当前聊天条目及误登记的世界/书名标题；手动人物与锁定字段受保护，清理前自动快照。',
          confirmText: '执行清理',
          onConfirm: async () => {
            const r = await cleanOutsideCurrentChat();
            toast(`已清理 ${r.removed} 条杂项；待确认 ${r.pending} 条`, 'success');
          },
        });
      }
      if (act === 'review-pending') {
        const w = getWorld();
        const items = w.pendingCleanup || [];
        if (!items.length) return;
        openModal({
          title: '确认清理以下来源不明条目',
          body: '勾选要归档并加入墓碑黑名单的条目。',
          fields: items.map(it => ({ key: it.id, type: 'checkbox', label: `${it.name}（${it.sourceType} / ${it.reason}）`, checked: false })),
          confirmText: '清理勾选项',
          onConfirm: async vals => {
            const ids = Object.entries(vals).filter(([, checked]) => checked).map(([id]) => id);
            if (!ids.length) return;
            const r = await cleanOutsideCurrentChat({ includePendingIds: ids });
            toast(`已清理 ${r.removed} 条`, 'success');
          },
        });
      }
      if (act === 'add-entity') {
        openModal({
          title: '新增人物或世界实体',
          fields: [
            { key: 'name', label: '名称', placeholder: '例如：林砚 / 青云宗' },
            {
              key: 'kind', label: '类型', type: 'select', value: 'character',
              options: [
                { value: 'character', label: '个人 NPC' },
                { value: 'organization', label: '组织' },
                { value: 'faction', label: '势力/派系' },
                { value: 'nation', label: '国家/政权' },
                { value: 'location', label: '地点/区域' },
                { value: 'resource', label: '重要资源' },
              ],
            },
            { key: 'goal', label: '公开目标（可选）' },
            { key: 'location', label: '位置（可选）' },
          ],
          confirmText: '添加',
          onConfirm: async vals => { await addEntity(vals.name, vals.kind, vals.goal, { location: vals.location }); toast(`已添加：${vals.name}`, 'success'); },
        });
      }
      if (act === 'add-commitment') {
        const w = getWorld();
        const opts = w.entities.map(e => ({ value: e.id, label: e.name }));
        if (!opts.length) throw Error('请先提取或添加人物');
        openModal({
          title: '新增承诺（内容冻结）',
          fields: [
            { key: 'ownerId', label: '承诺方', type: 'select', value: opts[0].value, options: opts },
            { key: 'partnerName', label: '对象（可选）' },
            { key: 'content', label: '具体内容', type: 'textarea' },
          ],
          confirmText: '记入台账',
          onConfirm: async vals => {
            const owner = w.entities.find(e => e.id === vals.ownerId);
            if (!owner) return;
            const _addedC = addCommitment(w, { ownerId: owner.id, ownerName: owner.name, partnerName: vals.partnerName, content: vals.content, source: 'manual', visibility: 'public' });
            if (_addedC) bumpWorldRev(w);
            await saveWorld();
            toast('承诺已记录', 'success');
          },
        });
      }
      if (act === 'run-joint-selected') {
        const _tok = acquireLane('world');
        if (!_tok) return;
        render();
        try {
          const mods = [...jointModules];
          const r = await reasonModules(mods, { force: true, joint: mods.length > 1, taskId: _tok, priority: 2 });
          toast(r.skipped ? r.reason : (r.persisted === false ? `共同推理完成，但存档写入失败（仅存于内存，请检查存储或导出备份）：${r.saveError || ''}` : `共同推理完成（调用 ${r.apiCalls ?? 1} 次）：更新 ${r.updated} / 计划 ${r.plans} / 事件 ${r.events} / 认知 ${r.cognition}${r.skipNotes?.length ? `｜跳过：${r.skipNotes[0]}` : ''}`), (r.skipped || r.persisted === false) ? 'warning' : 'success');
        } finally { releaseLane('world', _tok); render(); }
      }
      if (act === 'reason-people' || act === 'reason-orgs' || act === 'reason-plans' || act === 'reason-events' || act === 'reason-cognition') {
        const _tok = acquireLane('world');
        if (!_tok) return;
        const mod = act.replace('reason-', '');
        render();
        try {
          const r = await reasonModules([mod], { force: true, joint: false, taskId: _tok, priority: 2 });
          toast(r.skipped ? r.reason : (r.persisted === false ? `单独推理完成，但存档写入失败（仅存于内存，请检查存储或导出备份）：${r.saveError || ''}` : `单独推理完成（调用 ${r.apiCalls ?? 1} 次）：更新 ${r.updated} / 计划 ${r.plans} / 承诺 ${r.commitments} / 事件 ${r.events} / 认知 ${r.cognition}${r.skipNotes?.length ? `｜提示：${r.skipNotes[0]}` : ''}`), (r.skipped || r.persisted === false) ? 'warning' : 'success');
        } finally { releaseLane('world', _tok); render(); }
      }
      if (act === 'simulate' || act === 'simulate-force') {
        const _tok = acquireLane('world');
        if (!_tok) return;
        render();
        try {
          const r = await simulateWorld({ force: act === 'simulate-force', taskId: _tok, priority: 2 });
          toast(r.skipped ? r.reason : (r.persisted === false ? `tick ${r.tick} 完成，但存档写入失败（仅存于内存，请检查存储或导出备份）：${r.saveError || ''}` : `tick ${r.tick} 完成（调用 ${r.apiCalls ?? 1} 次）：更新 ${r.updated} / 计划 ${r.plans} / 事件 ${r.events} / 认知 ${r.cognition}${r.skipNotes?.length ? `｜提示：${r.skipNotes[0]}` : ''}`), (r.skipped || r.persisted === false) ? 'warning' : 'success');
        } finally { releaseLane('world', _tok); render(); }
      }
      if (act === 'export') exportWorld();
      if (act === 'snapshot') { snapshot(getWorld(), '手动快照'); await saveWorld(); render(); toast('快照已保存', 'success'); }
      if (act === 'reset-circuit') { resetCircuit(); render(); toast('主 API 与 NPC 幕后独立 API 熔断器均已复位', 'success'); }
      if (act === 'purge-archive') {
        openModal({ title: '清空历史归档', body: '不影响当前活跃实体。', confirmText: '清空', onConfirm: async () => { const w = getWorld(); const n = w.meta?.outOfScopeArchive?.length || 0; if (w.meta) w.meta.outOfScopeArchive = []; audit(w, 'archive-purged', `清空 ${n} 条`); await saveWorld(); toast(`已清空 ${n} 条`, 'success'); } });
      }
      if (act === 'clear-tombstones') {
        openModal({ title: '清空墓碑黑名单', body: '清空后旧卡片重扫时可能重新进入解析。', confirmText: '清空', onConfirm: async () => { const w = getWorld(); const n = w.tombstones?.length || 0; w.tombstones = []; await saveWorld(); toast(`已清空 ${n} 条`, 'success'); } });
      }
      if (act === 'load-models') {
        const base = $('#og-url', root).value.trim();
        const key = $('#og-key', root).value.trim() || getSettings().api.key;
        const models = await discoverModels({ baseUrl: base, key });
        const st = getSettings();
        st.api.baseUrl = base;
        if (key) st.api.key = key;
        st.api.models = models;
        if (!st.api.model && models.length) st.api.model = models[0];
        await saveSettings();
        toast(`已获取 ${models.length} 个模型`, 'success');
        render();
      }
      if (act === 'save-batch') {
        const s = getSettings();
        s.batch = {
          ...(s.batch || {}),
          mode: $('#og-batch-mode', root)?.value || 'step',
          npcBatchSize: Math.max(2, Math.min(6, Math.round(Number($('#og-batch-npc-size', root)?.value) || 4))),
          inputTokenBudget: Math.max(3000, Math.min(24000, Math.round(Number($('#og-batch-token-budget', root)?.value) || 9000))),
          worldLayerBatch: Boolean($('#og-batch-world', root)?.checked),
          isolateSensitiveNpc: Boolean($('#og-batch-isolate', root)?.checked),
        };
        await saveSettings();
        const modeName = s.batch.mode === 'save_calls' ? '省次数合批' : (s.batch.mode === 'light_batch' ? '轻量小批' : '精细分步');
        toast(`调用策略已切换为「${modeName}」`, 'success');
        render();
        return;
      }
      if (act === 'save-api' || act === 'test-api') {
        const s = getSettings();
        s.api.baseUrl = $('#og-url', root).value.trim();
        const key = $('#og-key', root).value.trim();
        if (key) s.api.key = key;
        s.api.model = $('#og-model', root).value.trim();
        s.api.temperature = Number($('#og-temp', root).value);
        s.api.maxTokens = Number($('#og-tokens', root).value);
        s.api.timeoutMs = Math.max(10, Number($('#og-timeout', root).value) || 60) * 1000;
        s.api.chunkSize = Math.max(4000, Number($('#og-chunk', root).value) || 10000);
        s.api.includeWorldbookCharacters = Boolean($('#og-include-wb', root)?.checked);
        s.api.broadWorldbookScan = Boolean($('#og-broad-wb', root)?.checked);
        s.api.includeChatCharacters = Boolean($('#og-include-chat', root)?.checked);
        s.api.qualityMode = $('#og-quality', root)?.value || 'balanced';
        s.quality = { ...(s.quality || {}), polish: Boolean($('#og-quality-polish', root)?.checked) };
        s.batch = {
          ...(s.batch || {}),
          mode: $('#og-batch-mode', root)?.value || 'step',
          npcBatchSize: Math.max(2, Math.min(6, Math.round(Number($('#og-batch-npc-size', root)?.value) || 4))),
          inputTokenBudget: Math.max(3000, Math.min(24000, Math.round(Number($('#og-batch-token-budget', root)?.value) || 9000))),
          worldLayerBatch: Boolean($('#og-batch-world', root)?.checked),
          isolateSensitiveNpc: Boolean($('#og-batch-isolate', root)?.checked),
        };
        await saveSettings();
        if (act === 'test-api') {
          await callModel('api-test', [{ role: 'system', content: '只返回 JSON。' }, { role: 'user', content: '返回 {"ok":true}' }], { ignoreCircuit: true, repair: false });
          toast('统一 API 连接测试成功', 'success');
        } else {
          toast('设置已保存', 'success');
        }
        render();
      }
    } catch (e) {
      toastErr(e);
      render();
    }
  }));

  root.querySelectorAll('[data-edit-attire]').forEach(b => b.onclick = () => {
    const w = getWorld();
    const e = w?.entities?.find(x => x.id === b.dataset.editAttire);
    if (!e) return;
    openModal({
      title: `编辑当前着装：${e.name}`,
      body: '保存后将同步到在场状态栏与正文场景层，并自动加锁防误改（清空可解除自定义）。',
      fields: [
        { key: 'attire', label: '当前服装穿搭', value: e.state?.attire || '', placeholder: '例如：米白色针织开衫、浅蓝牛仔裤、帆布鞋' },
      ],
      confirmText: '保存着装',
      onConfirm: async vals => {
        const val = String(vals.attire || '').trim().slice(0, 160);
        setManualField(e, 'state.attire', val, Boolean(val));
        await saveWorld();
        toast(val ? `已更新「${e.name}」当前着装` : `已清空「${e.name}」着装记录`, 'success');
      },
    });
  });

  root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const w = getWorld();
    const e = w.entities.find(x => x.id === b.dataset.edit);
    if (!e) return;
    openModal({
      title: `手动编辑并锁定：${e.name}`,
      body: '保存修改的字段自动加锁，AI 刷新不会覆盖。',
      fields: [
        { key: 'name', label: '名称', value: e.name },
        { key: 'aliases', label: '别名/简称（逗号分隔）', value: (Array.isArray(e.aliases) ? e.aliases : []).join('，'), placeholder: '例如：清雪，苏师姐，Gaspard' },
        { key: 'storyRole', label: '故事身份', value: e.identity?.storyRole || '未明确' },
        { key: 'location', label: '位置', value: e.state?.location || '' },
        { key: 'attire', label: '当前着装/穿搭', value: e.state?.attire || '', placeholder: '例如：素白长裙配青玉发簪、深蓝风衣' },
        { key: 'doing', label: '正在做', value: e.state?.doing || '' },
        { key: 'mood', label: '情绪', value: e.state?.mood || '' },
        { key: 'publicGoal', label: '公开目标', value: e.state?.publicGoal || '' },
        { key: 'privateGoal', label: '私密目标', value: e.state?.privateGoal || '' },
      ],
      confirmText: '保存并锁定',
      onConfirm: async vals => {
        if (vals.name && vals.name !== e.name) setManualField(e, 'name', vals.name, true);
        const prevAliasesStr = (Array.isArray(e.aliases) ? e.aliases : []).join('，');
        if (String(vals.aliases ?? '').trim() !== prevAliasesStr) setManualField(e, 'aliases', vals.aliases, true);
        if (vals.storyRole !== e.identity?.storyRole) setManualField(e, 'identity.storyRole', vals.storyRole, true);
        for (const k of ['location', 'attire', 'doing', 'mood', 'publicGoal', 'privateGoal']) {
          if (vals[k] !== (e.state?.[k] || '')) setManualField(e, `state.${k}`, vals[k], true);
        }
        e.state.goal = e.state.publicGoal || e.state.goal;
        await saveWorld();
        toast('已保存并锁定', 'success');
      },
    });
  });

  root.querySelectorAll('[data-merge-person]').forEach(b => b.onclick = () => {
    const w = getWorld();
    const src = (w?.entities || []).find(x => x.id === b.dataset.mergePerson);
    if (!src) return;
    const targets = (w?.entities || []).filter(x =>
      isCharacterEntity(x) && x.id !== src.id && !isPlayerEntity(x, w)
    );
    if (!targets.length) {
      toast('当前没有其他可合并的目标人物', 'warning');
      return;
    }
    openModal({
      title: `合并人物：${src.name}`,
      body: `将「${src.name}」的档案、别名、导演引导、计划、承诺、幕后记录与关系链全部合并入目标人物，并在合并前自动保存回滚快照。`,
      fields: [
        {
          key: 'targetId',
          label: '合并到目标人物',
          type: 'select',
          value: targets[0].id,
          options: targets.map(t => ({ value: t.id, label: `${t.name}${t.aliases?.length ? `（${t.aliases.slice(0, 2).join('/')}）` : ''}` })),
        },
      ],
      confirmText: '确认合并',
      onConfirm: async vals => {
        const res = await mergeEntityInto(src.id, vals.targetId);
        if (res) {
          globalThis.__ORIGIN_FORCE_INJECT?.();
          toast(`已将「${res.sourceName}」合并到「${res.targetName}」`, 'success');
          render();
        }
      },
    });
  });

  root.querySelectorAll('[data-world-scope]').forEach(btn => btn.addEventListener('click', () => {
    const mode = btn.getAttribute('data-world-scope');
    if (!['core', 'scene', 'all'].includes(mode)) return;
    const st = getSettings();
    st.tokenSaving = { ...(st.tokenSaving || {}), worldScopeMode: mode, coreOnlyWorld: mode === 'core' };
    saveSettings();
    render();
  }));
  root.querySelectorAll('[data-npc-scope]').forEach(btn => btn.addEventListener('click', () => {
    const mode = btn.getAttribute('data-npc-scope');
    if (!['core', 'scene', 'all'].includes(mode)) return;
    const st = getSettings();
    st.tokenSaving = { ...(st.tokenSaving || {}), npcScopeMode: mode, coreOnlyNpc: mode === 'core' };
    saveSettings();
    render();
  }));
  root.querySelector('#og-allow-pending-bypass')?.addEventListener('change', e => {
    const st = getSettings();
    st.tokenSaving = { ...(st.tokenSaving || {}), allowPendingBypass: Boolean(e.target.checked) };
    saveSettings();
    render();
  });
  root.querySelector('#og-strict-private-iso')?.addEventListener('change', async e => {
    const st = getSettings();
    st.tokenSaving = { ...(st.tokenSaving || {}), strictIsolation: Boolean(e.target.checked), strictPrivateIsolation: Boolean(e.target.checked) };
    await saveSettings();
    render();
  });
  root.querySelector('#og-theater-pacing')?.addEventListener('change', async e => {
    const nextPacing = String(e.target.value || 'balanced');
    const w = getWorld();
    if (w?.settings?.theater?.override === true) {
      await withWorldCommitLock(async () => {
        w.settings.theater.pacing = nextPacing;
        w.settings.theater.updatedAt = Date.now();
        await saveWorld();
      });
    } else {
      const st = getSettings();
      st.theater = { ...(st.theater || {}), pacing: nextPacing };
      saveSettings();
    }
    toast(`已切换推进节奏：${PACING_PROFILES[nextPacing]?.label || nextPacing}`);
    render();
  });
  root.querySelector('#og-theater-pacing-override')?.addEventListener('change', async e => {
    const w = getWorld();
    if (!w) return;
    const isOn = Boolean(e.target.checked);
    // B1 fix: read current effective pacing BEFORE setting override = true!
    const cur = getEffectivePacing(w, getSettings());
    await withWorldCommitLock(async () => {
      w.settings ||= {};
      w.settings.theater ||= { pacing: '', override: false };
      w.settings.theater.override = isOn;
      if (isOn) w.settings.theater.pacing = cur;
      w.settings.theater.updatedAt = Date.now();
      await saveWorld();
    });
    render();
  });
  root.querySelector('#og-wp-apply-pacing')?.addEventListener('click', async e => {
    const rec = String(e.currentTarget?.dataset?.recPacing || '').trim();
    if (!rec || !PACING_PROFILES[rec]) return;
    const w = getWorld();
    if (!w) return;
    if (w.settings?.theater?.override === true) {
      await withWorldCommitLock(async () => {
        w.settings.theater.pacing = rec;
        w.settings.theater.updatedAt = Date.now();
        await saveWorld();
      });
    } else {
      const st = getSettings();
      st.theater = { ...(st.theater || {}), pacing: rec };
      saveSettings();
    }
    toast(`已应用建议节奏：${PACING_PROFILES[rec]?.label || rec}`);
    render();
  });
  root.querySelector('#og-wp-save')?.addEventListener('click', async () => {
    const w = getWorld();
    if (!w) return;
    const primaryGenre = String(root.querySelector('#og-wp-primary-genre')?.value || '').trim();
    const ntrMode = normalizeNtrMode(root.querySelector('#og-wp-ntr-mode')?.value, 'none');
    const genre = String(root.querySelector('#og-wp-genre')?.value || '').split(/[,，、]+/).map(x => x.trim()).filter(Boolean);
    const conflict = String(root.querySelector('#og-wp-conflict')?.value || '').trim();
    const rules = String(root.querySelector('#og-wp-rules')?.value || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const factions = String(root.querySelector('#og-wp-factions')?.value || '').split(/[,，、]+/).map(x => x.trim()).filter(Boolean);
    const locked = Boolean(root.querySelector('#og-wp-locked')?.checked);
    await withWorldCommitLock(async () => {
      w.meta ||= {};
      const prev = normalizeWorldPremise(w.meta.worldPremise || {});
      const nextPrimary = primaryGenre && GENRE_LABELS[primaryGenre] ? primaryGenre : prev.primaryGenre;
      let nextExcluded = (prev.excludedGenres || []).filter(g => g !== nextPrimary).filter(g => g !== 'ntr_drama');
      let nextSub = (prev.subGenres || []).filter(g => g !== nextPrimary && g !== 'ntr_drama');
      if (ntrMode === 'forbidden') nextExcluded = [...nextExcluded, 'ntr_drama'];
      else if (ntrMode === 'element' && nextPrimary !== 'ntr_drama') nextSub = [...nextSub, 'ntr_drama'];
      const nextGenreTone = genre.length ? genre : (nextPrimary && GENRE_LABELS[nextPrimary] ? [GENRE_LABELS[nextPrimary]] : prev.genreTone);
      w.meta.worldPremise = normalizeWorldPremise({
        ...prev,
        primaryGenre: nextPrimary,
        subGenres: nextSub,
        excludedGenres: nextExcluded,
        ntrMode,
        genreTone: nextGenreTone,
        coreConflictOrTheme: conflict,
        worldRules: rules,
        factionsOrPowerMap: factions,
        detectedBy: 'manual',
        userLocked: locked,
        updatedAt: new Date().toISOString(),
      });
      w.meta.worldPremiseStale = false;
      await saveWorld();
    });
    toast(locked ? '已保存并锁定世界主轴' : '已保存世界主轴');
    render();
  });
  root.querySelector('#og-wp-redetect')?.addEventListener('click', async e => {
    const w = getWorld();
    if (!w) return;
    const wasLocked = Boolean(w.meta?.worldPremise?.userLocked);
    if (wasLocked && typeof confirm === 'function' && !confirm('当前世界主轴已锁定，是否仍重新识别并更新？（将保留锁定状态）')) {
      return;
    }
    const btn = e.currentTarget;
    if (btn) {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = '识别中…';
    }
    toast('正在重新识别世界书题材与主轴…');
    try {
      // B5 fix: run LLM network call OUTSIDE withWorldCommitLock on a shallow draft copy
      const draftWorld = { meta: { ...(w.meta || {}), worldPremise: normalizeWorldPremise(w.meta?.worldPremise || {}) } };
      const r = await ensureWorldPremise(draftWorld, {
        chatKey: w.meta?.chatId || 'default',
        mode: 'force-llm',
        force: true,
      });
      await withWorldCommitLock(async () => {
        const liveW = getWorld();
        if (!liveW) return;
        liveW.meta ||= {};
        liveW.meta.worldPremise = normalizeWorldPremise({
          ...(r?.premise || {}),
          userLocked: wasLocked,
        });
        liveW.meta.worldPremiseStale = false;
        liveW.meta.premiseFailCooldownUntil = Number(draftWorld.meta.premiseFailCooldownUntil) || 0;
        await saveWorld();
      });
      const label = GENRE_LABELS[r?.premise?.primaryGenre] || r?.premise?.primaryGenre || '未确定';
      if (r?.premise?.detectedBy === 'llm') {
        toast(`已更新世界主轴：${label}（LLM 识别）`, 'success');
      } else {
        const reason = r?.error ? `：${String(r.error).slice(0, 80)}` : '';
        toast(`已更新世界主轴：${label}（规则兜底${reason}）`, 'warning');
      }
    } catch (err) {
      toastErr(err, '重新识别失败：');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '重新识别世界书';
      }
    }
    render();
  });
  root.querySelectorAll('[data-edit-mg]').forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.editMg;
    const form = root.querySelector(`[data-mg-form="${CSS?.escape ? CSS.escape(id) : id}"]`);
    if (form) form.hidden = !form.hidden;
  }));
  root.querySelectorAll('[data-cancel-mg]').forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.cancelMg;
    const form = root.querySelector(`[data-mg-form="${CSS?.escape ? CSS.escape(id) : id}"]`);
    if (form) form.hidden = true;
  }));
  root.querySelectorAll('[data-save-mg]').forEach(btn => btn.addEventListener('click', async () => {
    const id = btn.dataset.saveMg;
    const escId = CSS?.escape ? CSS.escape(id) : id;
    const summary = String(root.querySelector(`[data-mg-summary="${escId}"]`)?.value || '').trim();
    const progStr = root.querySelector(`[data-mg-progress="${escId}"]`)?.value;
    const refsStr = String(root.querySelector(`[data-mg-refs="${escId}"]`)?.value || '');
    const prog = Math.max(0, Math.min(100, Math.round(Number(progStr) || 0)));
    const w = getWorld();
    const ent = (w?.entities || []).find(x => x.id === id);
    if (!ent) return;
    await withWorldCommitLock(async () => {
      const cur = normalizeMasterGoal(ent.masterGoal || {});
      ent.masterGoal = normalizeMasterGoal({
        ...cur,
        summary,
        progress: prog,
        targetRefs: refsStr.split(/[,，、]+/).map(x => x.trim()).filter(Boolean),
        status: prog >= 100 ? 'achieved' : 'active',
        updatedTick: Math.max(Number(w.tick) || 0, Number(w.meta?.theaterRunSeq) || 0),
      });
      ent.momentumUpdatedAt = Date.now();
      await saveWorld();
    });
    toast(`已更新「${ent.name}」总目标`);
    render();
  }));
  root.querySelectorAll('[data-parse-one]').forEach(b => b.onclick = async () => {
    const id = b.dataset.parseOne;
    const w = getWorld();
    const target = (w?.entities || []).find(x => x.id === id);
    if (!target) return;
    const _tok = acquireLane('profile');
    if (!_tok) return;
    render();
    try {
      const r = await parseSingleCharacter(id, { taskId: _tok, priority: 2 });
      toast(`已单独解析「${r.name}」${r.retriedCompact ? '（自动精简重试成功）' : ''}（匹配词条 ${r.matchedWb} 条，隔离阶段 ${r.lockedStages} 条）`, 'success');
    } catch (err) {
      toastErr(err, '单独解析失败：');
    } finally {
      releaseLane('profile', _tok); render();
    }
  });
  root.querySelectorAll('[data-delete-person]').forEach(b => b.onclick = async () => {
    const id = b.dataset.deletePerson;
    const w = getWorld();
    const target = (w?.entities || []).find(x => x.id === id);
    if (!target) return;
    if (!confirm(`确定手动删除人物「${target.name}」吗？（删除前会自动保存快照，可在「数据回溯」中恢复）`)) return;
    const removed = await removeEntityById(id, 'manual-delete');
    if (removed) {
      toast(`已手动删除「${removed.name}」（已备份快照）`, 'info');
      render();
    }
  });
  $('#og-inject-enabled', root)?.addEventListener('change', async (ev) => {
    const cur = getSettings();
    cur.injectEnabled = Boolean(ev.target.checked);
    await saveSettings();
    globalThis.__ORIGIN_FORCE_INJECT?.();
    toast(cur.injectEnabled ? '已恢复三层正文注入' : '已关闭正文注入（保留后台模拟运行）', 'info');
    render();
  });
  root.querySelectorAll('[data-toggle-core]').forEach(b => b.onclick = async () => {
    const w = getWorld();
    const target = (w?.entities || []).find(x => x.id === b.dataset.toggleCore);
    if (!target) return;
    setEntityCore(w, target.id, !isCoreEntity(target));
    await saveWorld();
    toast(target.isCore ? `已将「${target.name}」设为核心角色` : `已取消「${target.name}」核心标记`, 'info');
    render();
  });
  root.querySelector('[data-act="core-pick-scene"]')?.addEventListener('click', async () => {
    const w = getWorld();
    const hay = safeRecentText();
    const npcs = (w?.entities || []).filter(x => isCharacterEntity(x) && x.status === 'active' && !isPlayerEntity(x, w));
    let n = 0;
    for (const c of npcs) {
      const hit = matchEntityInText(c, hay);
      setEntityCore(w, c.id, hit, { lock: false });
      if (hit) n++;
    }
    await saveWorld();
    toast(n ? `已自动勾选 ${n} 名在场核心角色` : '当前对话未检测到具名在场角色，请手动点击星标勾选', n ? 'success' : 'warning');
    render();
  });
  root.querySelector('[data-act="core-clear"]')?.addEventListener('click', async () => {
    const w = getWorld();
    for (const c of (w?.entities || [])) { setEntityCore(w, c.id, false, { lock: false }); }
    await saveWorld();
    toast('已清空核心角色标记（自动模式将只优先推演在场/前排角色）', 'info');
    render();
  });
  root.querySelectorAll('[data-remove-entity]').forEach(b => b.onclick = async () => {
    const w = getWorld();
    const id = b.dataset.removeEntity;
    const t = (w?.entities || []).find(x => x.id === id);
    if (!t) return;
    w.entities = w.entities.filter(x => x.id !== id);
    bumpWorldRev(w);
    await saveWorld();
    toast(`已移除「${t.name}」`, 'info');
    render();
  });
  root.querySelectorAll('[data-status]').forEach(b => b.onclick = async () => {
    try { await setEntityStatus(b.dataset.id, b.dataset.status); render(); } catch (e) { toast(e.message, 'error'); }
  });
  root.querySelectorAll('[data-comm]').forEach(b => b.onclick = async () => {
    try { const w = getWorld(); const _uc = updateCommitmentStatus(w, b.dataset.comm, b.dataset.cst); if (_uc) bumpWorldRev(w); await saveWorld(); render(); } catch (e) { toast(e.message, 'error'); }
  });
  root.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => {
    openModal({ title: '恢复快照', body: '当前世界状态将被替换。', confirmText: '恢复', onConfirm: async () => { restoreSnapshot(getWorld(), b.dataset.restore); await saveWorld(); toast('已恢复', 'success'); } });
  });
  root.querySelectorAll('[data-restore-cp]').forEach(b => b.onclick = () => {
    openModal({ title: '恢复检查点', body: '将世界恢复至该楼层状态。', confirmText: '恢复', onConfirm: async () => { restoreCheckpoint(getWorld(), b.dataset.restoreCp, '手动恢复检查点'); await saveWorld(); toast('已恢复', 'success'); } });
  });
  root.querySelector('#og-import')?.addEventListener('change', async e => {
    const f = e.target.files?.[0]; if (!f) return;
    openModal({ title: '导入世界 JSON', body: '系统会自动创建导入前备份快照。', confirmText: '导入', onConfirm: async () => { await importWorld(f); toast('导入完成', 'success'); } });
    e.target.value = '';
  });
}

let lastPanelToggleAt = 0;

function getSafeVH() {
  const ih = window.innerHeight || 800;
  const vvh = window.visualViewport?.height || ih;
  return Math.max(320, Math.min(ih, vvh));
}

function getSafeVW() {
  const iw = window.innerWidth || 400;
  const vvw = window.visualViewport?.width || iw;
  return Math.max(280, Math.min(iw, vvw));
}

function isTextInputFocused() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = String(el.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

function getOrbPosBucketKey() {
  return getSafeVW() <= 768 ? 'orbPosMobile' : 'orbPosDesktop';
}

function readSavedOrbPos(st) {
  const ui = st?.ui || {};
  const bucket = ui[getOrbPosBucketKey()];
  if (bucket && (bucket.side === 'left' || bucket.side === 'right')) {
    return { top: bucket.top, side: bucket.side };
  }
  return { top: ui.orbTop, side: ui.orbSide || 'right' };
}

function writeSavedOrbPos(top, side) {
  const st = getSettings();
  const key = getOrbPosBucketKey();
  st.ui = {
    ...(st.ui || {}),
    orbTop: top,
    orbSide: side,
    [key]: { top, side },
  };
  saveSettings();
}

function applyOrbPosition(orbEl, top, side) {
  if (!orbEl) return;
  const vh = getSafeVH();
  const vw = getSafeVW();
  const orbH = orbEl.offsetHeight || 50;
  const orbW = orbEl.offsetWidth || 50;
  const margin = vw <= 768 ? 8 : 10;
  const maxTop = Math.max(24, vh - orbH - 18);
  const rawTop = Number.isFinite(Number(top)) && Number(top) > 0 ? Number(top) : Math.round(vh * 0.62);
  const clampedTop = Math.max(16, Math.min(maxTop, rawTop));
  orbEl.style.top = `${clampedTop}px`;
  orbEl.style.bottom = 'auto';
  orbEl.style.right = 'auto';
  orbEl.style.left = side === 'left' ? `${margin}px` : `${Math.max(margin, vw - orbW - margin)}px`;
}

export function openOriginPanel() {
  const root = shell();
  root.classList.add('open');
  try {
    render();
  } catch (err) {
    console.error('[ORIGIN] 面板渲染失败:', err);
    root.classList.remove('open');
    syncOrbVisibility();
    toast(`打开面板失败：${err?.message || err}`, 'error');
    return false;
  }
  syncOrbVisibility();
  return true;
}

export function closeOriginPanel() {
  const root = $('#origin-root');
  if (!root) return;
  root.classList.remove('open');
  syncOrbVisibility();
}

export function toggleOriginPanel() {
  const nowMs = Date.now();
  if (nowMs - lastPanelToggleAt < 220) return;
  lastPanelToggleAt = nowMs;
  const root = shell();
  if (root.classList.contains('open')) closeOriginPanel();
  else openOriginPanel();
}

export function resetOrbPosition({ notify = true } = {}) {
  const defaultTop = Math.round(getSafeVH() * 0.62);
  writeSavedOrbPos(defaultTop, 'right');
  let orbEl = $('#origin-orb');
  if (!orbEl) {
    mountPanel();
    orbEl = $('#origin-orb');
  }
  if (orbEl) {
    orbEl.classList.remove('og-dragging', 'og-hidden');
    orbEl.style.transform = '';
    applyOrbPosition(orbEl, defaultTop, 'right');
  }
  syncOrbVisibility();
  if (notify) toast('ORIGIN 悬浮球已重置到右侧默认位置', 'info');
}

function mountHostEntries() {
  // 1) SillyTavern Extensions Settings drawer fallback (#extensions_settings2 / #extensions_settings)
  if (!$('#origin-ext-settings')) {
    const host = $('#extensions_settings2') || $('#extensions_settings');
    if (host) {
      const box = document.createElement('div');
      box.id = 'origin-ext-settings';
      box.className = 'origin-ext-settings';
      box.innerHTML = `<div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
          <b>ORIGIN · 独立世界模拟引擎 (${esc(VERSION)})</b>
          <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
          <div class="og-ext-btns">
            <button type="button" class="menu_button" data-og-host-open="1">打开 ORIGIN 控制台</button>
            <button type="button" class="menu_button" data-og-host-reset="1">重置悬浮球位置</button>
          </div>
          <small style="opacity:.75;display:block;margin-top:6px;">手机/平板/电脑如遇悬浮球被遮挡，可随时从此处一键打开控制台。</small>
        </div>
      </div>`;
      box.querySelector('[data-og-host-open]')?.addEventListener('click', () => openOriginPanel());
      box.querySelector('[data-og-host-reset]')?.addEventListener('click', () => resetOrbPosition({ notify: true }));
      host.append(box);
    }
  }

  // 2) SillyTavern Extensions quick menu fallback (#extensionsMenu)
  if (!$('#origin-ext-menu-btn')) {
    const menu = $('#extensionsMenu');
    if (menu) {
      const item = document.createElement('div');
      item.id = 'origin-ext-menu-btn';
      item.className = 'list-group-item flex-container flexGap5';
      item.style.cursor = 'pointer';
      item.setAttribute('role', 'button');
      item.tabIndex = 0;
      item.innerHTML = '<div class="fa-solid fa-globe extensionsMenuExtensionButton"></div><span>ORIGIN 世界控制台</span>';
      item.addEventListener('click', () => openOriginPanel());
      item.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openOriginPanel(); }
      });
      menu.append(item);
    }
  }
}

let _panelAbortCtrl = null;

export function unmountPanel() {
  try { _panelAbortCtrl?.abort?.(); } catch {}
  _panelAbortCtrl = null;
  globalThis.__ORIGIN_ORB_RESIZE_BOUND = false;
  for (const id of ['origin-orb', 'origin-root', 'origin-ext-settings', 'origin-ext-menu-btn']) {
    try { document.getElementById(id)?.remove?.(); } catch {}
  }
}

export function mountPanel() {
  if (!_panelAbortCtrl || _panelAbortCtrl.signal?.aborted) {
    _panelAbortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
  }
  const _sig = _panelAbortCtrl?.signal;
  const root = shell();
  mountHostEntries();

  if (!root.__ogBackdropBound) {
    root.__ogBackdropBound = true;
    root.addEventListener('click', ev => {
      if (ev.target === root) closeOriginPanel();
    });
    window.addEventListener?.('keydown', ev => {
      if (ev.key === 'Escape' && root.classList.contains('open')) closeOriginPanel();
    }, _sig ? { signal: _sig } : undefined);
  }

  if ($('#origin-orb')) {
    syncOrbVisibility();
    return;
  }

  const s = getSettings();
  const b = document.createElement('button');
  b.id = 'origin-orb';
  b.type = 'button';
  b.className = 'og-orb';
  b.innerHTML = `${ICON_ORB}<i></i>`;
  b.title = 'ORIGIN 世界控制台';
  b.setAttribute('aria-label', '打开 ORIGIN 世界控制台');

  const initPos = readSavedOrbPos(s);
  applyOrbPosition(b, initPos.top, initPos.side);
  document.body.append(b);
  syncOrbVisibility();

  if (!globalThis.__ORIGIN_ORB_RESIZE_BOUND) {
    globalThis.__ORIGIN_ORB_RESIZE_BOUND = true;
    const reclamp = () => {
      const orbEl = $('#origin-orb');
      if (!orbEl || orbEl.classList.contains('og-dragging')) return;
      if (isTextInputFocused()) return;
      const saved = readSavedOrbPos(getSettings());
      applyOrbPosition(orbEl, saved.top, saved.side);
      syncOrbVisibility();
    };
    const _ro = _sig ? { passive: true, signal: _sig } : { passive: true };
    window.addEventListener('resize', reclamp, _ro);
    window.addEventListener('orientationchange', () => setTimeout(reclamp, 180), _ro);
    window.visualViewport?.addEventListener?.('resize', reclamp, _ro);
  }

  let drag = null;
  let suppressClickUntil = 0;
  let rafId = 0;

  const cancelRaf = () => {
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const applyDragFrame = () => {
    rafId = 0;
    if (!drag || !drag.m) return;
    b.style.transform = `translate3d(${drag.curDx}px, ${drag.curDy}px, 0) scale(1.06)`;
  };

  const finishDragCleanup = (curDrag) => {
    cancelRaf();
    if (curDrag?.captured) {
      try { b.releasePointerCapture(curDrag.id); } catch {}
    }
    b.style.transform = '';
    b.classList.remove('og-dragging');
  };

  b.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (drag && drag.id !== e.pointerId) return;
    const rect = typeof b.getBoundingClientRect === 'function'
      ? b.getBoundingClientRect()
      : { left: b.offsetLeft || 0, top: b.offsetTop || 0, width: b.offsetWidth || 50, height: b.offsetHeight || 50 };
    drag = {
      id: e.pointerId,
      type: e.pointerType || 'touch',
      x: e.clientX,
      y: e.clientY,
      startLeft: rect.left,
      startTop: rect.top,
      w: rect.width || b.offsetWidth || 50,
      h: rect.height || b.offsetHeight || 50,
      curDx: 0,
      curDy: 0,
      m: false,
      captured: false,
    };
  });

  b.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const rawDx = e.clientX - drag.x;
    const rawDy = e.clientY - drag.y;
    const threshold = drag.type === 'mouse' ? 8 : 14;
    if (!drag.m && Math.hypot(rawDx, rawDy) > threshold) {
      drag.m = true;
      b.classList.add('og-dragging');
      b.style.left = `${drag.startLeft}px`;
      b.style.top = `${drag.startTop}px`;
      b.style.right = 'auto';
      b.style.bottom = 'auto';
      try { b.setPointerCapture(e.pointerId); drag.captured = true; } catch {}
    }
    if (drag.m) {
      const vw = getSafeVW();
      const vh = getSafeVH();
      const targetLeft = Math.max(4, Math.min(vw - drag.w - 4, drag.startLeft + rawDx));
      const targetTop = Math.max(8, Math.min(vh - drag.h - 8, drag.startTop + rawDy));
      drag.curDx = targetLeft - drag.startLeft;
      drag.curDy = targetTop - drag.startTop;
      if (typeof requestAnimationFrame === 'function') {
        if (!rafId) rafId = requestAnimationFrame(applyDragFrame);
      } else {
        applyDragFrame();
      }
    }
  });

  b.addEventListener('pointercancel', e => {
    if (!drag || (e?.pointerId !== undefined && e.pointerId !== drag.id)) return;
    const cur = drag;
    drag = null;
    finishDragCleanup(cur);
  });

  b.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const cur = drag;
    drag = null;
    suppressClickUntil = Date.now() + 360;
    if (!cur.m) {
      finishDragCleanup(cur);
      toggleOriginPanel();
    } else {
      cancelRaf();
      const finalLeft = cur.startLeft + cur.curDx;
      const finalTop = cur.startTop + cur.curDy;
      b.style.transform = '';
      b.style.left = `${finalLeft}px`;
      b.style.top = `${finalTop}px`;
      b.style.right = 'auto';
      if (cur.captured) {
        try { b.releasePointerCapture(cur.id); } catch {}
      }
      void b.offsetWidth;
      b.classList.remove('og-dragging');
      const side = (finalLeft + cur.w / 2) < getSafeVW() / 2 ? 'left' : 'right';
      const top = Math.max(16, Math.min(Math.max(24, getSafeVH() - cur.h - 18), Math.round(finalTop)));
      applyOrbPosition(b, top, side);
      writeSavedOrbPos(top, side);
    }
  });

  // Universal fallback for mobile WebViews, iOS Safari, keyboard activation & pointercancel recovery
  b.addEventListener('click', ev => {
    if (ev.detail !== 0 && Date.now() < suppressClickUntil) {
      ev.preventDefault();
      return;
    }
    toggleOriginPanel();
  });
}

export function refreshPanel() {
  syncOrbVisibility();
  const root = $('#origin-root');
  if (root?.classList.contains('open')) {
    try { render(); }
    catch (err) { console.error('[ORIGIN] 面板刷新失败:', err); syncOrbVisibility(); }
  }
}
