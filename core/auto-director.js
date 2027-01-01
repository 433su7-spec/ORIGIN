/**
 * ORIGIN v4.5.1 — Native Autonomous Director Engine (core/auto-director.js)
 *
 * Strictly read-isolated from NPC private cognition, unseen events, and privateGoal.
 * Offers 1-3 ranked dramatic opportunities (or explicit keep_blank) without overriding player agency
 * or manual directives. Maintains its own private `vault` never injected into chat or NPC theater.
 */

import { uid, now, normalizeAutoDirector, isCharacterEntity, isPlayerEntity, matchEntityInText, bumpWorldRev, bumpSimRev } from './store.js';
import { isSameScopeLocation, resolveVisibility } from './knowledge-access.js';
import { callModel as defaultCallModel } from './llm.js';
import {
  addDirective,
  fadeOutDirective,
  sanitizePublicInjection,
  selectLocalAvoidanceAnchors,
  addManualAvoidanceAnchor,
  resolveStageRouting,
} from './director.js';

export const AUTO_DIRECTOR_DEFAULT_BUDGET = 2600;
export const AUTO_DIRECTOR_MAX_BUDGET = 3600;
export const AUTO_DIRECTOR_MAX_TOKENS = 1500;

export const PROPOSAL_RANK_LABELS = Object.freeze({
  primary: '首选推荐',
  alt: '备选方向',
  fallback: '温和退路',
});

export const PROPOSAL_STYLES = Object.freeze({
  character_intimate: { key: 'character_intimate', badge: '💞 情感拉扯', label: '情感细腻派', pillClass: 'rose' },
  plot_momentum: { key: 'plot_momentum', badge: '🧭 局势推进', label: '局势推进派', pillClass: 'sapphire' },
  twist_contrast: { key: 'twist_contrast', badge: '⚡ 反差破局', label: '反差破局派', pillClass: 'amber' },
  general: { key: 'general', badge: '🎬 综合构思', label: '综合导演', pillClass: 'muted' },
});
export const PROPOSAL_STYLE_ORDER = Object.freeze(['character_intimate', 'plot_momentum', 'twist_contrast']);

const GLOBAL_PUBLIC_VIS = new Set(['public']);
const SCENE_PERCEPTIONS = new Set(['in_scene', 'witnessed']);

const TENSION_CEILING_RULES = Object.freeze({
  calm: '低烈度天花板（日常铺垫）：只允许温存延展、轻试探、日常小插曲或轻量外部契机（一通消息、门外访客、一件小委托），严禁强行制造车祸、暗杀、背叛或生死危机。',
  rising: '中烈度天花板（暗流升温）：允许疑点浮现、立场摩擦、第三方试探或旧伏笔松动，保持克制递进，不一步跳到终极决战。',
  climax: '高烈度天花板（冲突高潮）：紧扣核心冲突、立场摊牌、护短拷问、势力入局或破局反转，严禁强行切回无关日常水剧情。',
  aftermath: '余韵收束天花板（余波收束）：聚焦情绪消化、信任修复、善后线索或轻反差缓和，严禁立刻叠加新一轮高压危机。',
});

function clean(s, max = 200) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function cleanTailPreserving(s, maxChars = 1100, headChars = 200) {
  const norm = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (!norm || norm.length <= maxChars) return norm;
  const marker = '……（中段略）……';
  const head = Math.max(0, Math.min(headChars, Math.floor(maxChars * 0.35)));
  const tail = Math.max(60, maxChars - head - marker.length);
  return `${norm.slice(0, head)}${marker}${norm.slice(-tail)}`;
}

function cleanMultiline(s, max = 2200) {
  const lines = String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(l => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
  return lines.join('\n').slice(0, max);
}

function approxTokens(str) {
  const s = String(str || '');
  // Conservative estimate for mixed Chinese/ASCII
  return Math.ceil(s.length * 0.75);
}

function _normSimText(s) {
  return String(s || '').replace(/[\s，。！？；：、“”‘’（）()【】《》·\-_,.!?;:'"]/g, '').toLowerCase();
}

export function charOverlapRatio(a, b) {
  const na = _normSimText(a);
  const nb = _normSimText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  // For longer phrases (>=4 chars), use bigram Dice similarity (prevents Chinese single-char false positives)
  if (na.length >= 4 && nb.length >= 4) {
    const mapA = new Map();
    const totalA = na.length - 1;
    for (let i = 0; i < totalA; i++) {
      const bg = na.slice(i, i + 2);
      mapA.set(bg, (mapA.get(bg) || 0) + 1);
    }
    let inter = 0;
    const totalB = nb.length - 1;
    for (let i = 0; i < totalB; i++) {
      const bg = nb.slice(i, i + 2);
      const cnt = mapA.get(bg) || 0;
      if (cnt > 0) {
        inter++;
        mapA.set(bg, cnt - 1);
      }
    }
    return (2 * inter) / (totalA + totalB);
  }
  const sa = new Set(na);
  const sb = new Set(nb);
  let common = 0;
  for (const ch of sa) {
    if (sb.has(ch)) common++;
  }
  return common / Math.min(sa.size, sb.size);
}

export function getActiveRejected(ad, currentFloor = 0) {
  const cur = Number.isFinite(Number(currentFloor)) ? Math.floor(Number(currentFloor)) : 0;
  return (Array.isArray(ad?.rejected) ? ad.rejected : []).filter(r => {
    if (!r || (!r.title && !r.hookSnippet)) return false;
    const ttl = Number.isFinite(Number(r.ttl)) ? Math.max(1, Math.floor(Number(r.ttl))) : 8;
    const fl = Number.isFinite(Number(r.floor)) ? Math.floor(Number(r.floor)) : 0;
    return (cur - fl) <= ttl;
  });
}

function retireLinkedDirective(w, proposal, nextStatus = 'completed') {
  if (!w || !proposal?.linkedDirectiveId) return false;
  const ld = (w.directives || []).find(d => d && d.id === proposal.linkedDirectiveId && d.source === 'auto_director');
  if (!ld) return false;
  if (ld.status === 'completed' || ld.status === 'expired' || ld.status === 'cancelled') return false;
  ld.status = nextStatus;
  ld.updatedAt = now();
  return true;
}

export function getAutoDirector(w) {
  if (!w) return normalizeAutoDirector(null);
  w.meta ||= {};
  const cur = w.meta.autoDirector;
  if (cur && typeof cur === 'object' && Array.isArray(cur.proposals) && Array.isArray(cur.rejected) && cur.vault && typeof cur.vault === 'object' && (cur.mode === 'off' || cur.mode === 'review' || cur.mode === 'auto') && typeof cur.blankAdvisory === 'string') {
    return cur;
  }
  w.meta.autoDirector = normalizeAutoDirector(cur);
  return w.meta.autoDirector;
}

/**
 * Unified default-deny public fact projector for the Autonomous Director.
 * Explicitly gates NPC location/doing/publicGoal, pendingInitiatives, commitments,
 * events, and directives so private/unseen/local/participant/backend_only facts NEVER enter the prompt.
 */
export function projectWorldFactsForDirector(w, visibleMsgs = []) {
  // Index newest backstage log per entity (npcTheaterLogs uses unshift -> index 0 is newest)
  const latestLogById = new Map();
  const latestLogByName = new Map();
  for (const lg of (w?.npcTheaterLogs || [])) {
    if (!lg) continue;
    if (lg.entityId && !latestLogById.has(lg.entityId)) latestLogById.set(lg.entityId, lg);
    if (lg.entityName && !latestLogByName.has(lg.entityName)) latestLogByName.set(lg.entityName, lg);
  }

  const INVALID_LOCS = new Set(['', '未知', '未明确', '无', '暂无']);
  const playerEnt = (w?.entities || []).find(e => isPlayerEntity(e, w));
  const rawPlayerLoc = String(playerEnt?.state?.location || '').trim();
  const playerLoc = INVALID_LOCS.has(rawPlayerLoc) ? '' : rawPlayerLoc;

  const msgs = Array.isArray(visibleMsgs) ? visibleMsgs.filter(m => m && !m.hidden) : [];
  const recentSpeakerNames = new Set(
    msgs.slice(-2)
      .filter(m => m.role === 'assistant' && m.name)
      .map(m => String(m.name).trim())
      .filter(Boolean)
  );

  const activeChars = (w?.entities || []).filter(e => isCharacterEntity(e) && !isPlayerEntity(e, w) && e.status === 'active');
  // Strict separation of "mentioned in chat" vs "verified in scene":
  // Merely mentioning an offscreen local NPC's name in dialogue NEVER grants them verifiedInSceneIds or leaks their location!
  // Location authorization ALWAYS uses full-precision isSameScopeLocation() — NEVER truncated strings.
  // Separate physically verified in-scene entities from direct-speaker-only entities (v4.5.11 P2-2):
  // A direct speaker in recent chat confirms dialogue presence, but NEVER expands currentSceneLocs
  // or unlocks offscreen local NPCs / local initiatives without physical scene/location proof.
  const inSceneIds = new Set();
  const inSceneNames = new Set();
  const directSpeakerIds = new Set();
  const currentSceneLocs = [];
  if (playerLoc) currentSceneLocs.push(playerLoc);

  for (const e of activeChars) {
    const lg = latestLogById.get(e.id) || latestLogByName.get(e.name) || null;
    const entVis = String(e.visibility || '');
    const lgVis = lg ? (lg.perception || lg.visibility || '') : '';
    const lgWorldVis = lg ? String(lg.worldVisibility || '') : '';
    if (entVis === 'private' || entVis === 'unseen') continue;
    if (lg && (lgVis === 'unseen' || lgVis === 'offscreen_secret' || lgWorldVis === 'private')) continue;
    const rawLoc = String(e.state?.location || '').trim();
    const validLoc = INVALID_LOCS.has(rawLoc) ? '' : rawLoc;
    const logInScene = Boolean(lg && (lgVis === 'in_scene' || lgVis === 'witnessed') && lgWorldVis !== 'private');
    const sameLocAsPlayer = Boolean(playerLoc && validLoc && isSameScopeLocation(playerLoc, validLoc));
    const isDirectSpeaker = Boolean(
      lgWorldVis !== 'local' &&
      (recentSpeakerNames.has(e.name) || (Array.isArray(e.aliases) && e.aliases.some(al => recentSpeakerNames.has(al))))
    );
    if (logInScene || sameLocAsPlayer) {
      inSceneIds.add(e.id);
      inSceneNames.add(e.name);
      if (validLoc && !currentSceneLocs.some(sl => isSameScopeLocation(sl, validLoc))) {
        currentSceneLocs.push(validLoc);
      }
    } else if (isDirectSpeaker) {
      directSpeakerIds.add(e.id);
    }
  }

  // 1. Public NPCs (default-deny per field: NEVER leaks nextStep, private/unseen locations, or unverified offscreen states)
  const publicNpcs = [];
  for (const e of activeChars.slice(0, 16)) {
    const lg = latestLogById.get(e.id) || latestLogByName.get(e.name) || null;
    const lgVis = lg ? (lg.perception || lg.visibility || '') : '';
    const lgWorldVis = lg ? String(lg.worldVisibility || '') : '';
    const entVis = String(e.visibility || '');

    // Hard deny if explicitly private or latest backstage log is unseen/private
    if (entVis === 'private' || entVis === 'unseen') continue;
    if (lg && (lgVis === 'unseen' || lgVis === 'offscreen_secret' || lgWorldVis === 'private')) continue;

    // Require positive visibility evidence (default-deny when no visibility basis exists)
    const isExplicitPublic = entVis === 'public' || lgWorldVis === 'public';
    const isInScene = inSceneIds.has(e.id);
    const isSpeakerOnly = directSpeakerIds.has(e.id);
    const isLogScenePublic = Boolean(lg && SCENE_PERCEPTIONS.has(lgVis) && lgWorldVis !== 'private');
    const rawLoc = String(e.state?.location || '').trim();
    const validLoc = INVALID_LOCS.has(rawLoc) ? '' : rawLoc;
    const isLocalMatch = Boolean(lgWorldVis === 'local' && (isInScene || (validLoc && currentSceneLocs.some(sl => isSameScopeLocation(sl, validLoc)))));

    if (!isExplicitPublic && !isInScene && !isSpeakerOnly && !isLogScenePublic && !isLocalMatch) continue;

    const entry = { id: e.id, name: e.name, location: '', doing: '', publicGoal: '' };
    // Truncate only when rendering display text for prompt — never during authorization.
    // Speaker-only entities without public/scene/local proof do NOT expose unverified backstage location OR backstage doing (v4.5.12 P2-4).
    const hasVerifiedPublicState = isExplicitPublic || isInScene || isLogScenePublic || isLocalMatch;
    if (validLoc && hasVerifiedPublicState) entry.location = clean(validLoc, 32);
    const doing = clean(e.state?.doing || '', 40);
    const pubGoal = clean(e.state?.publicGoal || '', 40);
    if (doing && hasVerifiedPublicState) entry.doing = doing;
    if (pubGoal && hasVerifiedPublicState) entry.publicGoal = pubGoal;
    publicNpcs.push(entry);
    if (publicNpcs.length >= 12) break;
  }

  // 2. Public pendingInitiatives (strict visibility check + observableSignal required; denies 'participants'/'private'/'unseen'/unset)
  const publicInitiatives = (w?.pendingInitiatives || [])
    .filter(pi => {
      if (!pi || (pi.status !== 'pending' && pi.status !== 'delivered_unresolved')) return false;
      const obs = clean(pi.observableSignal || '', 50);
      if (!obs) return false;
      const vis = String(pi.visibility || '');
      if (GLOBAL_PUBLIC_VIS.has(vis)) return true;
      if (vis === 'local') {
        const actorIn = (pi.fromId && inSceneIds.has(pi.fromId)) || (pi.fromName && inSceneNames.has(pi.fromName));
        const targetIn = (pi.targetId && inSceneIds.has(pi.targetId)) || (pi.targetName && inSceneNames.has(pi.targetName));
        return Boolean(actorIn || targetIn);
      }
      return false; // default-deny: 'participants', 'private', 'unseen', '', undefined
    })
    .slice(0, 6)
    .map(pi => ({
      actor: pi.fromName || pi.entityName || '',
      target: pi.targetName || '',
      observableSignal: clean(pi.observableSignal || '', 50),
    }));

  // 3. Global public commitments ONLY (strict 'public' whitelist; denies 'local', 'participants', 'private', 'unseen', unset)
  const publicCommitments = (w?.commitments || [])
    .filter(c => c && (c.status === 'active' || c.status === 'delayed') && GLOBAL_PUBLIC_VIS.has(c.visibility))
    .slice(0, 6)
    .map(c => ({
      owner: c.owner || c.ownerName || '',
      content: clean(c.content, 50),
    }));

  // 4. Directives: strictly exclude scope === 'backend_only' from BOTH manualDirs and activeDirTitles
  const manualDirectives = (w?.directives || [])
    .filter(d => d && d.status === 'active' && d.source !== 'auto_director' && d.scope !== 'backend_only')
    .map(d => ({ id: d.id, title: clean(d.title || d.type, 30), content: clean(d.content, 80) }));

  const activeDirectiveTitles = (w?.directives || [])
    .filter(d => d && d.status === 'active' && d.scope !== 'backend_only')
    .slice(0, 8)
    .map(d => clean(d.title, 40))
    .filter(Boolean);

  // 5. Public/rumor events ONLY
  const publicEvents = (w?.events || [])
    .filter(e => e && (e.visibility === 'public' || e.visibility === 'rumor'))
    .slice(-3)
    .map(e => ({
      visibility: e.visibility,
      title: clean(e.title, 30),
      description: clean(e.description, 60),
    }));

  return {
    publicNpcs,
    publicInitiatives,
    publicCommitments,
    manualDirectives,
    activeDirectiveTitles,
    publicEvents,
    inSceneIds,
  };
}

/**
 * Strictly whitelisted, priority-tiered context assembler for Autonomous Director.
 * Delegates all world-fact visibility filtering to projectWorldFactsForDirector().
 */
export function buildAutoDirectorContext(w, visibleMsgs = [], { inputTokenBudget = AUTO_DIRECTOR_DEFAULT_BUDGET } = {}) {
  const budget = Math.max(400, Math.min(AUTO_DIRECTOR_MAX_BUDGET, Number(inputTokenBudget) || AUTO_DIRECTOR_DEFAULT_BUDGET));
  const ad = getAutoDirector(w);
  const msgs = Array.isArray(visibleMsgs) ? visibleMsgs.filter(m => m && !m.hidden) : [];
  const sections = [];
  let usedTokens = 0;

  const pushSection = (tier, title, body, required = false) => {
    const text = cleanMultiline(body, 2600);
    if (!text) return false;
    const block = `【${title}】\n${text}`;
    const cost = approxTokens(block);
    if (!required && usedTokens + cost > budget) return false;
    sections.push({ tier, text: block });
    usedTokens += cost;
    return true;
  };

  // P0 (never truncated): worldPremise + hard underlying intensity anchor
  const wp = w?.meta?.worldPremise || {};
  const lastUserMsg = [...msgs.slice(-2)].reverse().find(m => m.role === 'user');
  const routing = resolveStageRouting(w, lastUserMsg?.text || '');
  const ceilingRule = TENSION_CEILING_RULES[routing.tension] || TENSION_CEILING_RULES.calm;
  const p0Parts = [];
  if (wp.primaryGenre) p0Parts.push(`主题材: ${wp.primaryGenre}`);
  if (Array.isArray(wp.excludedGenres) && wp.excludedGenres.length) p0Parts.push(`硬排雷禁止: ${wp.excludedGenres.join(' / ')}`);
  if (wp.coreConflictOrTheme) p0Parts.push(`核心冲突: ${clean(wp.coreConflictOrTheme, 100)}`);
  p0Parts.push(`当前底层强度锚点: 张力档位=${routing.tensionLabel}（${routing.tension}）｜情绪基调=${routing.moodLabel}（${routing.mood}）｜路由=${routing.modeLabel}`);
  p0Parts.push(`强度硬红线: ${ceilingRule}`);
  pushSection('P0', '世界主轴与底层强度锚点（全员硬约束）', p0Parts.join('\n'), true);

  const projected = projectWorldFactsForDirector(w, msgs);

  // P1: last 2 visible chat messages (tail-preserving up to 1100 chars each, never cutting off the latest ending)
  const latestSlice = msgs.slice(-2);
  const lastTwo = latestSlice.map((m, idx) => {
    const isLatest = idx === latestSlice.length - 1;
    const speaker = m.role === 'user' ? '玩家' : (m.name || '角色');
    const body = cleanTailPreserving(m.text, 1100, 200);
    return isLatest
      ? `【当前最新正文结尾，下一步必须紧接此处推进】\n${speaker}: ${body}`
      : `${speaker}: ${body}`;
  }).join('\n\n');
  const manualDirs = projected.manualDirectives
    .map(d => `- ${d.title}: ${d.content}`)
    .join('\n');
  pushSection('P1', '最近 2 轮公开对话（保尾完整版）', lastTwo, true);
  if (manualDirs) pushSection('P1', '玩家手动导演指令（最高优先，不得覆盖）', manualDirs, true);

  // P2: local avoidance anchors + active (unexpired) rejected proposal titles
  const curFloor = Math.max(0, msgs.length - 1);
  const avd = selectLocalAvoidanceAnchors(w, curFloor).map(a => `- ${clean(a.reason, 60)}`).join('\n');
  const rej = getActiveRejected(ad, curFloor).map(r => `- ${clean(r.title, 40)}`).join('\n');
  if (avd || rej) {
    pushSection('P2', '避雷与近期打回废案', [avd, rej ? `近期打回:\n${rej}` : ''].filter(Boolean).join('\n'));
  }

  // P3 (dedup core): strictly projected public-only facts (default-deny)
  const publicNpcs = projected.publicNpcs
    .map(n => {
      const parts = [`- ${n.name}`];
      if (n.location) parts.push(`位置:${n.location}`);
      if (n.doing) parts.push(`在做:${n.doing}`);
      if (n.publicGoal) parts.push(`公开动向:${n.publicGoal}`);
      return parts.join('｜');
    })
    .join('\n');
  const pendingInits = projected.publicInitiatives
    .map(pi => `- ${pi.actor}${pi.target ? `→${pi.target}` : ''}可观察动议: ${pi.observableSignal}`)
    .join('\n');
  const pubCommitments = projected.publicCommitments
    .map(c => `- ${c.owner}承诺: ${c.content}`)
    .join('\n');
  const activeDirTitles = projected.activeDirectiveTitles
    .map(t => `- ${t}`)
    .join('\n');
  const p3Body = [publicNpcs, pendingInits, pubCommitments, activeDirTitles ? `已有生效引导:\n${activeDirTitles}` : ''].filter(Boolean).join('\n');
  if (p3Body) pushSection('P3', '仅公开人物态势与去重清单', p3Body);

  // P4: director's own private vault + adopted/active proposals to verify fulfillment
  const v = ad.vault || {};
  const vaultLines = [];
  if (v.actFocus) vaultLines.push(`本幕焦点: ${v.actFocus}`);
  if (v.hiddenThreads?.length) vaultLines.push(`暗线后手: ${v.hiddenThreads.join('；')}`);
  if (v.dormantSeeds?.length) vaultLines.push(`休眠闲笔: ${v.dormantSeeds.join('；')}`);
  const activeProps = ad.proposals
    .filter(p => p.status === 'adopted' || p.status === 'active')
    .map(p => `- [${p.id}] ${p.title}（${p.status}）: ${clean(p.hook, 60)}`)
    .join('\n');
  if (vaultLines.length || activeProps) {
    pushSection('P4', '导演私密备忘录与待核销方案（严禁外泄）', [vaultLines.join('\n'), activeProps].filter(Boolean).join('\n'));
  }

  // P5 (dropped first when over budget): earlier 3-4 turns public dialogue (tail-preserving) + up to 3 public/rumor events
  const earlier = msgs.slice(-6, -2).map(m => `${m.role === 'user' ? '玩家' : (m.name || '角色')}: ${cleanTailPreserving(m.text, 180, 60)}`).join('\n');
  const pubEvents = projected.publicEvents
    .map(e => `- [${e.visibility === 'public' ? '公开' : '传闻'}] ${e.title}: ${e.description}`)
    .join('\n');
  if (earlier || pubEvents) {
    pushSection('P5', '更早公开脉络与传闻', [earlier, pubEvents].filter(Boolean).join('\n'));
  }

  return {
    text: sections.map(s => s.text).join('\n\n'),
    estimatedTokens: usedTokens,
    tiersIncluded: [...new Set(sections.map(s => s.tier))],
    routing,
  };
}

/**
 * Filter out proposals that duplicate active pendingInitiatives / directives or hit rejected titles.
 * Preserves private pendingInitiatives in code-level dedup without ever exposing them to the LLM prompt.
 */
export function dedupAndSanitizeProposals(w, rawProposals = [], currentFloor = 0, batchId = '', { defaultIntensityAnchor = '', forcePropose = false, recommendedStyle = '' } = {}) {
  const ad = getAutoDirector(w);
  const existingTitles = [
    ...(w?.directives || []).filter(d => d && d.status === 'active').map(d => ({ title: `${d.title || ''} ${d.content || ''}`.trim(), npcs: d.targetNames || [] })),
    ...(w?.pendingInitiatives || [])
      .filter(pi => pi && (pi.status === 'pending' || pi.status === 'delivered_unresolved'))
      .flatMap(pi => {
        const npcs = [pi.fromName, pi.targetName, pi.entityName].filter(Boolean);
        return [...new Set([pi.action, pi.observableSignal, pi.summary, pi.intent].filter(Boolean))]
          .map(title => ({ title, npcs }));
      }),
    ...(w?.commitments || [])
      .filter(c => c && (c.status === 'active' || c.status === 'delayed'))
      .map(c => ({ title: c.content || '', npcs: [c.owner, c.ownerName, c.partner, c.partnerName].filter(Boolean) })),
  ].filter(x => x.title);
  const rejectedTitles = getActiveRejected(ad, currentFloor).map(r => r.title).filter(Boolean);
  const ranks = ['primary', 'alt', 'fallback'];

  const runPass = (overlapThreshold) => {
    const kept = [];
    const usedStyles = new Set();
    for (let i = 0; i < rawProposals.length && kept.length < 3; i++) {
      const rp = rawProposals[i];
      if (!rp || typeof rp !== 'object') continue;
      const title = clean(rp.title, 60);
      const rawHook = clean(rp.hook, 260);
      if (!title || !rawHook) continue;

      // Rejected-title guard (always enforced)
      if (rejectedTitles.some(rt => charOverlapRatio(title, rt) >= 0.7)) continue;

      const involvedNpcs = (Array.isArray(rp.involvedNpcs) ? rp.involvedNpcs : [])
        .map(x => clean(x, 24)).filter(Boolean).slice(0, 4);

      // Cross-system dedup: high overlap on title or title+hook AND shares lead NPC
      const isDup = existingTitles.some(ex => {
        const ov = Math.max(charOverlapRatio(title, ex.title), charOverlapRatio(`${title}${rawHook}`, ex.title), charOverlapRatio(rawHook, ex.title));
        if (ov < overlapThreshold) return false;
        if (!involvedNpcs.length || !ex.npcs.length) return true;
        return involvedNpcs.some(n => ex.npcs.includes(n));
      });
      if (isDup) continue;

      // Anti-White-Bear firewall sanitization on all public-facing proposal fields
      const hook = sanitizePublicInjection(rawHook).text;
      const npcAttitude = sanitizePublicInjection(clean(rp.npcAttitude, 100)).text;
      const beats = (Array.isArray(rp.beats) ? rp.beats : [])
        .map(b => sanitizePublicInjection(clean(b, 60)).text)
        .filter(Boolean)
        .slice(0, 4);
      if (!hook) continue;

      // Honest style validation: NEVER spoof a duplicate core style into another style badge!
      const isCoreStyle = PROPOSAL_STYLE_ORDER.includes(rp.style);
      if (isCoreStyle && usedStyles.has(rp.style)) {
        continue; // Drop duplicate core style instead of relabeling it as another style
      }
      // Also prevent near-identical content masquerading under different style tags
      if (kept.some(prev => charOverlapRatio(`${title}${hook}`, `${prev.title}${prev.hook}`) >= 0.55)) {
        continue;
      }
      const style = isCoreStyle ? rp.style : 'general';
      if (isCoreStyle) usedStyles.add(style);
      const styleMeta = PROPOSAL_STYLES[style] || PROPOSAL_STYLES.general;
      const styleLabel = isCoreStyle
        ? (clean(rp.styleLabel || styleMeta.badge, 24) || styleMeta.badge)
        : PROPOSAL_STYLES.general.badge;
      const intensityAnchor = clean(rp.intensityAnchor || defaultIntensityAnchor || '', 24);

      const requiredOutcomes = (Array.isArray(rp.requiredOutcomes) ? rp.requiredOutcomes : [])
        .map(x => sanitizePublicInjection(clean(x, 60)).text)
        .filter(Boolean)
        .slice(0, 6);
      kept.push({
        id: uid('prop'),
        batchId,
        createdFloor: currentFloor,
        rank: ranks.includes(rp.rank) ? rp.rank : ranks[kept.length] || 'alt',
        style,
        styleLabel,
        intensityAnchor,
        title,
        hook,
        triggerCondition: clean(rp.triggerCondition, 60),
        involvedNpcs,
        npcAttitude,
        beats,
        ...(requiredOutcomes.length ? { requiredOutcomes } : {}),
        status: 'ready',
        linkedDirectiveId: '',
        createdAt: now(),
        updatedAt: now(),
      });
    }
    return kept;
  };

  let kept = runPass(0.6);
  if (forcePropose && kept.length === 0 && rawProposals.length > 0) {
    kept = runPass(0.85);
  }
  const recStyle = PROPOSAL_STYLE_ORDER.includes(recommendedStyle) ? recommendedStyle : '';
  if (recStyle && kept.some(p => p.style === recStyle)) {
    let otherIdx = 0;
    const otherRanks = ['alt', 'fallback'];
    for (const p of kept) {
      if (p.style === recStyle) {
        p.rank = 'primary';
      } else {
        p.rank = otherRanks[otherIdx++] || 'fallback';
      }
    }
  }
  return kept;
}

/**
 * Execute one Autonomous Director cycle.
 * Rejects truncated output or invalid JSON without overwriting existing proposals or advancing lastRunFloor.
 */
export async function runAutoDirector(w, {
  visibleMsgs = [],
  callModelFn = defaultCallModel,
  apiOverride = null,
  taskId = '',
  priority = 2,
  telemetry = null,
  inputTokenBudget = AUTO_DIRECTOR_DEFAULT_BUDGET,
  forcePropose = false,
  maxTokens = null,
} = {}) {
  if (!w) throw Error('世界状态未就绪');
  const ad = getAutoDirector(w);
  const msgs = Array.isArray(visibleMsgs) ? visibleMsgs.filter(m => m && !m.hidden) : [];
  const currentFloor = Math.max(0, msgs.length - 1);
  const ctx = buildAutoDirectorContext(w, msgs, { inputTokenBudget });
  const intensityLabel = ctx.routing?.tensionLabel || '日常铺垫';

  const modeRule = forcePropose
    ? `2. 强制出卡模式（玩家主动请求）：本轮 decision 必须为 "propose"，严禁输出 "keep_blank" 或空方案！必须稳定输出正好 3 条分属 character_intimate / plot_momentum / twist_contrast 的差异化方案。若你判断当前正值温存或适合留白，请在顶层 blankAdvisory 写一句温和提醒（例如「当前温存余韵正浓，也可不采纳直接继续互动」），但下面 3 张风格卡片照常全部输出。`
    : `2. 留白是一等方案（后台按需唤醒）：若当前正在亲密温存、高潮推进或刚解决冲突余波期，直接输出 decision="keep_blank" 并简述 reason；若需要提案，则输出分属 character_intimate / plot_momentum / twist_contrast 的 3 条差异化方案。`;

  const sys = `你是 ORIGIN 的「原生三风格自主导演」。你负责观察公开剧情态势，在严格遵守【当前底层强度锚点】的前提下，同时派出三位风格迥异的导演同台提案：
- character_intimate（💞 情感拉扯）：聚焦明确的情感推进节点——心防松动后的直球试探、具体表态、吃醋质询、亲密逾矩、共同秘密或信任拷问。
- plot_momentum（🧭 局势推进）：聚焦外部变量、旧伏笔回收、第三方来信/登门/介入、明确条件交换或势力入局。
- twist_contrast（⚡ 反差破局）：聚焦意外插曲、身份/立场反差、黑色幽默、错位误会或出人意料的破局反转。
核心红线：
1. 供机而不决果：只提供契机、引子与 NPC 态度倾向，绝不替玩家做决定。
${modeRule}
3. 紧接最新正文结尾、严禁纯微动作水剧情：禁止把「微表情、叹气、端茶、手指微动、眼神闪躲、若有所思」当作方案核心！每条方案必须紧接【当前最新正文结尾】，给出能实质推动剧情向前的具体节点（信息揭露、人物介入、明确提议、立场碰撞、条件交换或具体事件转折）。
4. 底层强度镣铐：三位导演必须在【当前底层强度锚点（${intensityLabel}）】允许的烈度天花板内发挥风格，每条方案须标注 intensityAnchor="${intensityLabel}"；严禁在「日常铺垫」里强行制造车祸/暗杀/背叛，也严禁在「冲突高潮」里强行水日常。
5. 严禁重复：对照【仅公开人物态势与去重清单】，绝不重复 NPC 已经在做的事或已有生效引导。
6. 核销必须附正文原文证据：只有当最近公开对话明确演出了旧方案，才在 fulfilledProposals 中填入 {"id":"方案id","evidence":"直接摘自最近公开对话的原文片段（≥4字）"}；仅提及地点/名词或无原文证据不得核销。
7. 反白熊防火墙：所有 hook / npcAttitude / beats / blankAdvisory / selectionReason 必须采用正向自然描述，严禁出现“严禁泄露/不要提前暴露”等否定剧透句。
8. 自主横向择优（严禁机械默认第一个）：先独立构思三条差异化方案，再结合【当前最新正文结尾】的局势自主横向评比，在顶层填入 recommendedStyle（三选一）与 selectionReason（1 句择优理由），并把该方案标为 rank="primary"，禁止机械默认选数组第 1 项；同时严守世界主轴 excludedGenres 与玩家避雷/废案。
只输出单个合法 JSON 对象：
{"decision":"propose|keep_blank","reason":"","recommendedStyle":"character_intimate|plot_momentum|twist_contrast","selectionReason":"","blankAdvisory":"","fulfilledProposals":[{"id":"","evidence":""}],"microTrace":"","vault":{"actFocus":"","hiddenThreads":[],"dormantSeeds":[]},"proposals":[{"rank":"primary|alt|fallback","style":"character_intimate|plot_momentum|twist_contrast","styleLabel":"💞 情感拉扯|🧭 局势推进|⚡ 反差破局","intensityAnchor":"${intensityLabel}","title":"","hook":"","triggerCondition":"","involvedNpcs":[],"npcAttitude":"","beats":[],"requiredOutcomes":[]}]}`;

  const rawResp = await callModelFn('auto-director', [
    { role: 'system', content: sys },
    { role: 'user', content: ctx.text },
  ], {
    apiOverride,
    ...(Number(maxTokens) > 0 ? { maxTokens: Math.max(400, Number(maxTokens)) } : {}),
    temperature: 0.5,
    target: 'auto-director',
    taskId,
    priority,
    telemetry,
  });

  if (!rawResp || typeof rawResp !== 'object' || Array.isArray(rawResp)) {
    throw Error('自主导演返回格式异常，已保留现有方案');
  }
  if (rawResp.finish_reason === 'length' || rawResp._truncated) {
    throw Error('自主导演输出被截断，已拒写并保留现有方案');
  }
  let decision = rawResp.decision === 'keep_blank' ? 'keep_blank' : rawResp.decision === 'propose' ? 'propose' : '';
  if (!decision) {
    throw Error('自主导演缺少有效 decision 字段，已保留现有方案');
  }

  let blankAdvisory = sanitizePublicInjection(clean(rawResp.blankAdvisory || '', 120)).text;
  const rawList = Array.isArray(rawResp.proposals) ? rawResp.proposals : [];
  if (forcePropose && decision === 'keep_blank') {
    if (!blankAdvisory && rawResp.reason) {
      blankAdvisory = sanitizePublicInjection(clean(rawResp.reason, 120)).text;
    }
    decision = 'propose';
  }

  const rawRecStyle = PROPOSAL_STYLE_ORDER.includes(String(rawResp.recommendedStyle || '').trim())
    ? String(rawResp.recommendedStyle).trim()
    : '';
  const selectionReason = sanitizePublicInjection(clean(rawResp.selectionReason || '', 120)).text;
  const batchId = uid('adbatch');
  const nextProposals = decision === 'propose'
    ? dedupAndSanitizeProposals(w, rawList, currentFloor, batchId, {
        defaultIntensityAnchor: intensityLabel,
        forcePropose: Boolean(forcePropose),
        recommendedStyle: rawRecStyle,
      })
    : [];
  const resolvedRecStyle = (rawRecStyle && nextProposals.some(p => p.style === rawRecStyle))
    ? rawRecStyle
    : (nextProposals.find(p => p.rank === 'primary')?.style || nextProposals[0]?.style || '');

  if (forcePropose && nextProposals.length === 0) {
    throw Error('自主导演未能生成有效新方案，请重试（已保留现有方案）');
  }

  // Evidence-backed fulfillment verification:
  // 1) Must appear verbatim (normalized) in recent 4 visible messages
  // 2) Rejects generic conversational filler ("我知道了", "好的", "没问题", etc.)
  // 3) Must hit >= 1 concrete >=2-char NPC/alias or title/hook/beats anchor from that specific proposal
  const GENERIC_FILLER_RE = /^(?:我知道了?|明白了?|好的?|好吧|行吧|可以|没问题|谢谢你?|多谢|嗯+|哦+|太好了?|是的?|对啊|当然|没事|放心吧?|收到|了解|知道了|那好吧|随你|随便|不客气|再见|晚安)$/;
  const FULFILL_STOPWORDS = new Set(['玩家', '角色', '目前', '当前', '可以', '一个', '什么', '如果', '不要', '开始', '继续', '进行', '突然', '逐渐', '似乎', '仿佛', '这里', '那里', '时候', '之后', '之前', '他们', '她们', '我们', '你们', '自己', '对方', '方案', '剧情', '推进', '触发', '已经', '正在']);
  const GENERIC_ACTION_VERBS = new Set([
    '找到', '发现', '看到', '看见', '听到', '听见', '来到', '到达', '离开', '拿到', '得到',
    '交给', '交出', '告诉', '告知', '问起', '询问', '收到', '接到', '出现', '发生', '前往',
    '回到', '进入', '走出', '遇到', '碰见', '遇见', '提起', '说起', '谈起', '提到', '面对',
    '试探', '接近', '接触', '寻找', '调查', '查看', '打开', '关闭', '准备', '决定', '完成',
    '带着', '拿着', '给出', '拿出', '取出', '留下', '带来', '带走', '送来', '送走',
  ]);
  const _escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const recentVisibleNorm = msgs.slice(-4).map(m => _normSimText(m.text || '')).filter(Boolean);
  const recentPublicEventNorm = (Array.isArray(w?.events) ? w.events : [])
    .filter(ev => ev && ['public', 'rumor'].includes(resolveVisibility(ev.visibility, 'private')))
    .slice(-6)
    .map(ev => _normSimText(`${ev.title || ''} ${ev.description || ev.detail || ''}`))
    .filter(Boolean);
  const evidenceCorpusNorm = [...recentVisibleNorm, ...recentPublicEventNorm];
  const activePropById = new Map(ad.proposals.filter(p => p && (p.status === 'adopted' || p.status === 'active')).map(p => [p.id, p]));
  const entByNameForFulfill = new Map();
  for (const e of (w.entities || [])) {
    if (!e?.name) continue;
    entByNameForFulfill.set(e.name, e);
    for (const al of (Array.isArray(e.aliases) ? e.aliases : [])) {
      if (al && !entByNameForFulfill.has(al)) entByNameForFulfill.set(al, e);
    }
  }
  const countNonOverlappingHits = (text, tokenSet) => {
    const tokens = [...tokenSet].filter(t => t && text.includes(t)).sort((a, b) => b.length - a.length);
    const used = [];
    let count = 0;
    for (const tok of tokens) {
      let from = 0;
      while (from < text.length) {
        const idx = text.indexOf(tok, from);
        if (idx < 0) break;
        const end = idx + tok.length;
        const overlaps = used.some(([s, e]) => idx < e && end > s);
        if (!overlaps) {
          used.push([idx, end]);
          count += 1;
          break;
        }
        from = idx + 1;
      }
    }
    return count;
  };
  const extractProposalAnchors = (prop) => {
    const npcAnchors = new Set();
    const actionAnchors = new Set();
    const specificAnchors = new Set();
    for (const npc of (Array.isArray(prop.involvedNpcs) ? prop.involvedNpcs : [])) {
      const n = _normSimText(npc);
      if (n.length >= 2) npcAnchors.add(n);
      const ent = entByNameForFulfill.get(npc);
      if (ent) {
        const en = _normSimText(ent.name);
        if (en.length >= 2) npcAnchors.add(en);
        for (const al of (Array.isArray(ent.aliases) ? ent.aliases : [])) {
          const an = _normSimText(al);
          if (an.length >= 2) npcAnchors.add(an);
        }
      }
    }
    const isNpcToken = (tok) => [...npcAnchors].some(n => n === tok || n.includes(tok) || tok.includes(n));
    const sortedGenericVerbs = [...GENERIC_ACTION_VERBS].sort((a, b) => b.length - a.length);
    const textSources = [prop.title, prop.hook, ...(Array.isArray(prop.beats) ? prop.beats : [])];
    for (const src of textSources) {
      let cleaned = String(src || '');
      // Case-insensitive strip of NPC names/aliases so mixed CJK/Latin aliases never satisfy actionAnchors
      for (const npcTok of [...npcAnchors].sort((a, b) => b.length - a.length)) {
        if (npcTok.length >= 2) cleaned = cleaned.replace(new RegExp(_escapeRe(npcTok), 'gi'), ' ');
      }
      for (const m of cleaned.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{3,}/g) || []) {
        const lw = m.toLowerCase();
        if (!isNpcToken(lw)) {
          actionAnchors.add(lw);
          specificAnchors.add(lw);
        }
      }
      for (const chunk of cleaned.match(/[\u4e00-\u9fff]{2,}/g) || []) {
        if (chunk.length <= 4 && !FULFILL_STOPWORDS.has(chunk) && !isNpcToken(chunk)) actionAnchors.add(chunk);
        for (let i = 0; i <= chunk.length - 2; i++) {
          const bg = chunk.slice(i, i + 2);
          if (!FULFILL_STOPWORDS.has(bg) && !isNpcToken(bg)) actionAnchors.add(bg);
        }
      }
      // Strip generic verbs & stopwords before extracting concrete object/proper-noun specificAnchors
      let specCleaned = cleaned;
      for (const gv of sortedGenericVerbs) {
        specCleaned = specCleaned.split(gv).join(' ');
      }
      for (const sw of FULFILL_STOPWORDS) {
        specCleaned = specCleaned.split(sw).join(' ');
      }
      for (const chunk of specCleaned.match(/[\u4e00-\u9fff]{2,}/g) || []) {
        if (chunk.length <= 4 && !FULFILL_STOPWORDS.has(chunk) && !GENERIC_ACTION_VERBS.has(chunk) && !isNpcToken(chunk)) {
          specificAnchors.add(chunk);
        }
        for (let i = 0; i <= chunk.length - 2; i++) {
          const bg = chunk.slice(i, i + 2);
          if (!FULFILL_STOPWORDS.has(bg) && !GENERIC_ACTION_VERBS.has(bg) && !isNpcToken(bg)) {
            specificAnchors.add(bg);
          }
        }
      }
    }
    return { npcAnchors, actionAnchors, specificAnchors };
  };
  const extractClauseSpecificGroups = (prop, npcAnchors) => {
    const isNpcToken = (tok) => [...npcAnchors].some(n => n === tok || n.includes(tok) || tok.includes(n));
    const sortedGenericVerbs = [...GENERIC_ACTION_VERBS].sort((a, b) => b.length - a.length);
    const rawClauses = [];
    if (Array.isArray(prop.beats) && prop.beats.length >= 2) {
      for (const b of prop.beats.slice(0, 3)) {
        const s = String(b || '').trim();
        if (s) rawClauses.push(s);
      }
    } else {
      const primaryText = String(prop.title || prop.hook || '').trim();
      const parts = primaryText.split(/(?:并且|并|同时|以及|随后|然后|[，,；;、])+/).map(x => x.trim()).filter(Boolean);
      if (parts.length >= 2) rawClauses.push(...parts.slice(0, 3));
    }
    const groups = [];
    for (const clause of rawClauses) {
      let cleaned = clause;
      for (const npcTok of [...npcAnchors].sort((a, b) => b.length - a.length)) {
        if (npcTok.length >= 2) cleaned = cleaned.replace(new RegExp(_escapeRe(npcTok), 'gi'), ' ');
      }
      const gSet = new Set();
      for (const m of cleaned.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{3,}/g) || []) {
        const lw = m.toLowerCase();
        if (!isNpcToken(lw)) gSet.add(lw);
      }
      let specCleaned = cleaned;
      for (const gv of sortedGenericVerbs) specCleaned = specCleaned.split(gv).join(' ');
      for (const sw of FULFILL_STOPWORDS) specCleaned = specCleaned.split(sw).join(' ');
      for (const chunk of specCleaned.match(/[\u4e00-\u9fff]{2,}/g) || []) {
        if (chunk.length <= 4 && !FULFILL_STOPWORDS.has(chunk) && !GENERIC_ACTION_VERBS.has(chunk) && !isNpcToken(chunk)) gSet.add(chunk);
        for (let i = 0; i <= chunk.length - 2; i++) {
          const bg = chunk.slice(i, i + 2);
          if (!FULFILL_STOPWORDS.has(bg) && !GENERIC_ACTION_VERBS.has(bg) && !isNpcToken(bg)) gSet.add(bg);
        }
      }
      if (gSet.size > 0) {
        const overlapsExisting = groups.some(prev => [...gSet].some(tok => prev.has(tok)));
        if (!overlapsExisting) groups.push(gSet);
      }
    }
    return groups;
  };
  const _extractOutcomeTokens = (outcomeText, npcAnchors) => {
    const isNpcToken = (tok) => [...npcAnchors].some(n => n === tok || n.includes(tok) || tok.includes(n));
    const sortedGenericVerbs = [...GENERIC_ACTION_VERBS].sort((a, b) => b.length - a.length);
    let cleaned = String(outcomeText || '');
    for (const npcTok of [...npcAnchors].sort((a, b) => b.length - a.length)) {
      if (npcTok.length >= 2) cleaned = cleaned.replace(new RegExp(_escapeRe(npcTok), 'gi'), ' ');
    }
    const specSet = new Set();
    const actSet = new Set();
    for (const m of cleaned.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{3,}/g) || []) {
      const lw = m.toLowerCase();
      if (!isNpcToken(lw)) { specSet.add(lw); actSet.add(lw); }
    }
    let specCleaned = cleaned;
    for (const gv of sortedGenericVerbs) specCleaned = specCleaned.split(gv).join(' ');
    for (const sw of FULFILL_STOPWORDS) specCleaned = specCleaned.split(sw).join(' ');
    for (const chunk of specCleaned.match(/[一-鿿]{2,}/g) || []) {
      if (chunk.length <= 4 && !FULFILL_STOPWORDS.has(chunk) && !GENERIC_ACTION_VERBS.has(chunk) && !isNpcToken(chunk)) specSet.add(chunk);
      for (let i = 0; i <= chunk.length - 2; i++) {
        const bg = chunk.slice(i, i + 2);
        if (!FULFILL_STOPWORDS.has(bg) && !GENERIC_ACTION_VERBS.has(bg) && !isNpcToken(bg)) specSet.add(bg);
      }
    }
    for (const chunk of cleaned.match(/[一-鿿]{2,}/g) || []) {
      if (chunk.length <= 4 && !FULFILL_STOPWORDS.has(chunk) && !isNpcToken(chunk)) actSet.add(chunk);
      for (let i = 0; i <= chunk.length - 2; i++) {
        const bg = chunk.slice(i, i + 2);
        if (!FULFILL_STOPWORDS.has(bg) && !isNpcToken(bg)) actSet.add(bg);
      }
    }
    return { specSet, actSet };
  };
  const verifyEvidenceForProposal = (prop, ev) => {
    const normEv = _normSimText(ev);
    if (normEv.length < 4 || GENERIC_FILLER_RE.test(normEv)) return { fulfilled: false };
    if (!evidenceCorpusNorm.some(msgNorm => msgNorm.includes(normEv))) return { fulfilled: false };
    const { npcAnchors, actionAnchors, specificAnchors } = extractProposalAnchors(prop);
    const hitsNpc = [...npcAnchors].some(tok => normEv.includes(tok));
    if (normEv.length < 6 && !hitsNpc) return { fulfilled: false };

    // Primary path (v4.5.14): prioritize remainingOutcomes so multi-turn progress never regresses when earlier chat rolls out of the 4-msg window
    const reqOutcomes = (Array.isArray(prop.remainingOutcomes) && prop.remainingOutcomes.length > 0)
      ? prop.remainingOutcomes.map(x => String(x || '').trim()).filter(Boolean)
      : (Array.isArray(prop.requiredOutcomes) ? prop.requiredOutcomes.map(x => String(x || '').trim()).filter(Boolean) : []);
    if (reqOutcomes.length > 0) {
      const matchedOutcomes = [];
      const remainingOutcomes = [];
      for (const outText of reqOutcomes) {
        const { specSet, actSet } = _extractOutcomeTokens(outText, npcAnchors);
        let ok = false;
        if (specSet.size > 0) {
          ok = [...specSet].some(tok => normEv.includes(tok));
        } else if (actSet.size > 0) {
          ok = countNonOverlappingHits(normEv, actSet) >= 2 || [...actSet].some(tok => !GENERIC_ACTION_VERBS.has(tok) && normEv.includes(tok));
        } else {
          ok = normEv.includes(_normSimText(outText));
        }
        if (ok) matchedOutcomes.push(outText);
        else remainingOutcomes.push(outText);
      }
      return {
        fulfilled: remainingOutcomes.length === 0,
        matchedOutcomes,
        remainingOutcomes,
      };
    }

    // Fallback for legacy proposals without requiredOutcomes: verify ALL extracted clause groups (no arbitrary cap)
    const clauseGroups = extractClauseSpecificGroups(prop, npcAnchors);
    if (clauseGroups.length >= 2) {
      const allMet = clauseGroups.every(gSet => [...gSet].some(tok => normEv.includes(tok)));
      return { fulfilled: allMet };
    }
    if (specificAnchors.size > 0) {
      return { fulfilled: [...specificAnchors].some(tok => normEv.includes(tok)) };
    }
    if (actionAnchors.size > 0) {
      const ok = countNonOverlappingHits(normEv, actionAnchors) >= 2 || [...actionAnchors].some(tok => !GENERIC_ACTION_VERBS.has(tok) && normEv.includes(tok));
      return { fulfilled: ok };
    }
    return { fulfilled: hitsNpc && normEv.length >= 8 };
  };
  const verifiedFulfilledIds = [];
  const partialProgressById = {};
  const rawFulfilledList = Array.isArray(rawResp.fulfilledProposals) ? rawResp.fulfilledProposals : [];
  for (const item of rawFulfilledList) {
    if (!item || typeof item !== 'object') continue;
    const pid = String(item.id || '').trim();
    const ev = clean(item.evidence || '', 160);
    if (!pid || !ev) continue;
    const targetProp = activePropById.get(pid);
    if (!targetProp) continue;
    const check = verifyEvidenceForProposal(targetProp, ev);
    if (check.fulfilled) {
      verifiedFulfilledIds.push(pid);
    } else if (Array.isArray(check.remainingOutcomes) && check.remainingOutcomes.length > 0 && Array.isArray(check.matchedOutcomes) && check.matchedOutcomes.length > 0) {
      partialProgressById[pid] = {
        fulfilledOutcomes: check.matchedOutcomes,
        remainingOutcomes: check.remainingOutcomes,
      };
    }
  }

  // Return a clean candidate payload so caller can merge safely against live mode & rejected state
  return {
    decision: (decision === 'propose' && nextProposals.length === 0) ? 'keep_blank' : decision,
    reason: clean(rawResp.reason || (decision === 'propose' && nextProposals.length === 0 ? '候选方案与现有剧情重复或被避雷过滤，本轮保持留白' : ''), 60),
    recommendedStyle: nextProposals.length ? resolvedRecStyle : '',
    selectionReason: nextProposals.length ? selectionReason : '',
    blankAdvisory,
    fulfilledProposalIds: verifiedFulfilledIds,
    partialFulfillment: partialProgressById,
    microTrace: sanitizePublicInjection(clean(rawResp.microTrace, 100)).text,
    vault: {
      actFocus: clean(rawResp.vault?.actFocus ?? ad.vault.actFocus, 120),
      hiddenThreads: (Array.isArray(rawResp.vault?.hiddenThreads) ? rawResp.vault.hiddenThreads : ad.vault.hiddenThreads)
        .map(x => clean(x, 80)).filter(Boolean).slice(0, 4),
      dormantSeeds: (Array.isArray(rawResp.vault?.dormantSeeds) ? rawResp.vault.dormantSeeds : ad.vault.dormantSeeds)
        .map(x => clean(x, 60)).filter(Boolean).slice(0, 4),
    },
    proposals: nextProposals,
    runFloor: currentFloor,
    runAt: now(),
  };
}

export function applyAutoDirectorResult(w, result) {
  if (!w || !result) return null;
  const ad = getAutoDirector(w);
  // Preserve live user mode & rejected list unconditionally
  const keepMode = ad.mode;
  const keepRejected = ad.rejected;

  // Fulfill ONLY proposals explicitly verified by the LLM against real chat text, and retire linked directives
  const fulfilledSet = new Set(result.fulfilledProposalIds || []);
  const partialMap = (result.partialFulfillment && typeof result.partialFulfillment === 'object') ? result.partialFulfillment : {};
  const historical = ad.proposals
    .filter(p => p.status !== 'ready')
    .map(p => {
      if (fulfilledSet.has(p.id) && (p.status === 'adopted' || p.status === 'active')) {
        retireLinkedDirective(w, p, 'completed');
        const allDone = Array.isArray(p.requiredOutcomes) && p.requiredOutcomes.length
          ? [...new Set([...(p.fulfilledOutcomes || []), ...p.requiredOutcomes])]
          : (p.fulfilledOutcomes || []);
        return { ...p, status: 'fulfilled', fulfilledOutcomes: allDone, remainingOutcomes: [], updatedAt: now() };
      }
      if (partialMap[p.id] && (p.status === 'adopted' || p.status === 'active')) {
        const mergedFulfilled = [...new Set([...(p.fulfilledOutcomes || []), ...(partialMap[p.id].fulfilledOutcomes || [])])];
        return {
          ...p,
          fulfilledOutcomes: mergedFulfilled,
          remainingOutcomes: partialMap[p.id].remainingOutcomes || [],
          updatedAt: now(),
        };
      }
      return p;
    });

  ad.vault = result.vault;
  ad.lastDecision = result.decision;
  ad.lastReason = result.reason;
  ad.recommendedStyle = PROPOSAL_STYLE_ORDER.includes(result.recommendedStyle) ? result.recommendedStyle : '';
  ad.selectionReason = String(result.selectionReason || '').slice(0, 120);
  ad.blankAdvisory = String(result.blankAdvisory || '').slice(0, 120);
  ad.microTrace = result.microTrace;
  ad.lastRunFloor = result.runFloor;
  ad.lastRunAt = result.runAt;
  ad.proposals = [...historical, ...(result.proposals || [])].slice(-9);
  ad.mode = keepMode;
  // Prune expired rejected records on write-back
  ad.rejected = getActiveRejected({ rejected: keepRejected }, result.runFloor);

  // Auto mode: adopt director's autonomous recommendedStyle (fallback to primary rank) without touching manual directives
  if (keepMode === 'auto' && result.decision === 'propose' && result.proposals?.length) {
    const primary = (ad.recommendedStyle && result.proposals.find(p => p.style === ad.recommendedStyle))
      || result.proposals.find(p => p.rank === 'primary')
      || result.proposals[0];
    if (primary) {
      adoptProposal(w, primary.id, { autoReplaceExpired: true });
    }
  }
  return ad;
}

export function adoptProposal(w, proposalId, { autoReplaceExpired = false } = {}) {
  const ad = getAutoDirector(w);
  const p = ad.proposals.find(x => x.id === proposalId);
  if (!p) throw Error('找不到该导演方案');
  if (p.status === 'adopted' || p.status === 'active') return { proposal: p, directive: null };

  // In auto mode, clean out ONLY expired/fulfilled auto_director directives — never touch manual ones!
  if (autoReplaceExpired) {
    for (const d of w.directives || []) {
      if (d && d.source === 'auto_director' && (d.status === 'expired' || d.status === 'completed')) {
        d.status = 'cancelled';
      }
    }
  }

  // Match involvedNpcs to active character entities so NPC backstage perceives relevant adopted proposals
  // and entity merges cleanly remap directive.targetIds/targetNames.
  const matchedTargetIds = [];
  const activeChars = (w.entities || []).filter(e => isCharacterEntity(e) && !isPlayerEntity(e, w) && e.status !== 'dead');
  for (const npcName of (Array.isArray(p.involvedNpcs) ? p.involvedNpcs : [])) {
    const cleanName = String(npcName || '').trim();
    if (!cleanName) continue;
    const exact = activeChars.find(e => e.name === cleanName || (Array.isArray(e.aliases) && e.aliases.includes(cleanName)));
    const hit = exact || activeChars.find(e => matchEntityInText(e, cleanName));
    if (hit && !matchedTargetIds.includes(hit.id)) matchedTargetIds.push(hit.id);
  }

  const created = addDirective(w, {
    type: 'direction',
    source: 'auto_director',
    title: p.title,
    content: p.hook,
    targetIds: matchedTargetIds,
    intensity: 'subtle',
    scope: 'always_public',
    permanent: false,
    delayTicks: 0,
    ttlTicks: 5,
    triggerCondition: p.triggerCondition,
    beats: p.beats,
  });

  p.status = 'adopted';
  p.linkedDirectiveId = created.id;
  p.updatedAt = now();
  bumpWorldRev(w);
  return { proposal: p, directive: created };
}

export function rejectProposal(w, proposalId, { floor = 0 } = {}) {
  const ad = getAutoDirector(w);
  const p = ad.proposals.find(x => x.id === proposalId);
  if (!p) throw Error('找不到该导演方案');
  const prevStatus = p.status;
  p.status = 'rejected';
  p.updatedAt = now();

  // If already adopted/active, smoothly fade out ONLY its linked auto_director directive
  if ((prevStatus === 'adopted' || prevStatus === 'active') && p.linkedDirectiveId) {
    const linked = (w.directives || []).find(d => d.id === p.linkedDirectiveId && d.source === 'auto_director');
    if (linked && linked.status === 'active') {
      fadeOutDirective(w, linked.id, 2);
    }
  }

  ad.rejected.push({
    id: uid('adrej'),
    title: p.title,
    hookSnippet: clean(p.hook, 80),
    floor: Number.isFinite(Number(floor)) ? Math.floor(Number(floor)) : 0,
    ttl: 8,
    at: now(),
  });
  if (ad.rejected.length > 8) ad.rejected = ad.rejected.slice(-8);

  // Sync a ±10-floor scoped avoidance anchor (never bans the whole genre permanently)
  addManualAvoidanceAnchor(w, `避开方案「${p.title}」`, floor);
  bumpWorldRev(w);
  return p;
}

export function ignoreProposal(w, proposalId) {
  const ad = getAutoDirector(w);
  const p = ad.proposals.find(x => x.id === proposalId);
  if (!p) throw Error('找不到该导演方案');
  p.status = 'expired';
  p.updatedAt = now();
  retireLinkedDirective(w, p, 'expired');
  bumpWorldRev(w);
  return p;
}

export function markProposalFulfilled(w, proposalId) {
  const ad = getAutoDirector(w);
  const p = ad.proposals.find(x => x.id === proposalId);
  if (!p) throw Error('找不到该导演方案');
  p.status = 'fulfilled';
  p.updatedAt = now();
  retireLinkedDirective(w, p, 'completed');
  bumpWorldRev(w);
  return p;
}

/**
 * 6-state lifecycle sync called on prompt injection and assistant reply:
 * - adopted -> active ONLY when linkedDirectiveId actually appeared in injectedDirectiveIds
 * - NEVER jumps straight to fulfilled from injection
 * - adopted/active -> expired when linked directive expired/cancelled or involved NPCs absent > 2 turns
 */
export function syncAutoDirectorLifecycle(w, visibleMsgs = [], injectedDirectiveIds = []) {
  if (!w?.meta?.autoDirector) return 0;
  const ad = getAutoDirector(w);
  const injSet = new Set(Array.isArray(injectedDirectiveIds) ? injectedDirectiveIds : []);
  const dirById = new Map((w.directives || []).map(d => [d?.id, d]));
  const vis = Array.isArray(visibleMsgs) ? visibleMsgs.filter(m => m && !m.hidden) : [];
  const curFloor = Math.max(0, vis.length - 1);
  const lastTwoText = vis.slice(-2).map(m => String(m.text || '')).join('\n');
  const entByName = new Map();
  for (const e of (w.entities || [])) {
    if (!e?.name) continue;
    entByName.set(e.name, e);
    if (Array.isArray(e.aliases)) {
      for (const al of e.aliases) {
        if (al && !entByName.has(al)) entByName.set(al, e);
      }
    }
  }
  let changed = 0;

  for (const p of ad.proposals) {
    if (p.status === 'adopted' && p.linkedDirectiveId && injSet.has(p.linkedDirectiveId)) {
      p.status = 'active';
      p.updatedAt = now();
      changed++;
      continue;
    }
    if ((p.status === 'adopted' || p.status === 'active') && p.linkedDirectiveId) {
      const ld = dirById.get(p.linkedDirectiveId);
      if (!ld || ld.status === 'expired' || ld.status === 'cancelled' || ld.status === 'completed') {
        p.status = 'expired';
        p.updatedAt = now();
        changed++;
        continue;
      }
      if (p.status === 'active' && p.involvedNpcs?.length && lastTwoText) {
        const anyPresent = p.involvedNpcs.some(n => {
          const ent = entByName.get(n) || { name: n, aliases: [] };
          return matchEntityInText(ent, lastTwoText);
        });
        if (!anyPresent && (curFloor - (Number(p.createdFloor) || 0)) > 2) {
          p.status = 'expired';
          p.updatedAt = now();
          retireLinkedDirective(w, p, 'expired');
          changed++;
        }
      }
    }
  }
  if (changed > 0) bumpSimRev(w);
  return changed;
}
