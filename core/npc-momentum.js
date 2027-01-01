/**
 * ORIGIN v4.0 — Pure-function NPC Momentum, Pacing, Dual-Evidence Commit Verification,
 * Two-Level Location Zone Parsing & Smart Initiative Lifecycle Engine.
 *
 * Strictly genre-neutral: decouples Direction (worldPremise + masterGoal) from
 * Momentum (pacing + stepKind + prepStreak + consecutiveWaitTicks).
 * Shared by BOTH step and batch NPC Theater paths to eliminate dual-track drift.
 */

export const VALID_PACINGS = Object.freeze(['slow_burn', 'balanced', 'proactive', 'dramatic']);
export const VALID_STEP_KINDS = Object.freeze(['prep', 'approach', 'commit', 'resolve']);

export const PACING_PROFILES = Object.freeze({
  slow_burn: { label: '慢热日常', maxPrepStreak: 3, maxWaitTicks: 3, maxResolveStreak: 2 },
  balanced: { label: '均衡推进', maxPrepStreak: 2, maxWaitTicks: 2, maxResolveStreak: 1 },
  proactive: { label: '主动破局', maxPrepStreak: 1, maxWaitTicks: 1, maxResolveStreak: 1 },
  dramatic: { label: '高能强推', maxPrepStreak: 0, maxWaitTicks: 1, maxResolveStreak: 1 },
});

export function normalizePacing(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_PACINGS.includes(s) ? s : 'balanced';
}

export function getPacingProfile(pacing) {
  return PACING_PROFILES[normalizePacing(pacing)] || PACING_PROFILES.balanced;
}

export function normalizeStepKind(raw, fallback = 'prep') {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_STEP_KINDS.includes(s) ? s : fallback;
}

export const VALID_GENRES = Object.freeze([
  'pure_romance',
  'comedy',
  'cultivation',
  'healing_assist',
  'mystery_business',
  'revenge_scheme',
  'ntr_drama',
  'slice_of_life',
  'other',
]);

export const GENRE_LABELS = Object.freeze({
  pure_romance: '纯爱恋爱',
  comedy: '喜剧搞笑',
  cultivation: '修仙玄幻',
  healing_assist: '治愈日常',
  mystery_business: '悬疑商战',
  revenge_scheme: '复仇权谋',
  ntr_drama: '情感修罗场',
  slice_of_life: '轻松生活',
  other: '其他题材',
});

export const GENRE_RECOMMENDED_PACING = Object.freeze({
  pure_romance: 'balanced',
  healing_assist: 'slow_burn',
  slice_of_life: 'slow_burn',
  comedy: 'proactive',
  cultivation: 'proactive',
  mystery_business: 'balanced',
  revenge_scheme: 'proactive',
  ntr_drama: 'proactive',
  other: 'balanced',
});

export const VALID_NTR_MODES = Object.freeze(['none', 'element', 'core', 'forbidden']);

export const NTR_MODE_LABELS = Object.freeze({
  none: '无',
  element: '含元素',
  core: '主轴',
  forbidden: '排雷禁止',
});

export function normalizeNtrMode(raw, fallback = 'none') {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_NTR_MODES.includes(s) ? s : fallback;
}

export function normalizeGenre(raw, fallback = 'other') {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_GENRES.includes(s) ? s : fallback;
}

export function normalizeWorldPremise(raw) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const arrStr = (v, max, len = 120) =>
    (Array.isArray(v) ? v : [])
      .map(x => String(x || '').trim().slice(0, len))
      .filter(Boolean)
      .slice(0, max);
  const arrGenre = (v, max) =>
    [...new Set(
      (Array.isArray(v) ? v : [])
        .map(x => String(x || '').trim().toLowerCase())
        .filter(x => VALID_GENRES.includes(x))
    )].slice(0, max);

  let primaryGenre = obj.primaryGenre ? normalizeGenre(obj.primaryGenre, 'other') : '';
  let excludedGenres = arrGenre(obj.excludedGenres, 6);
  let excludedSet = new Set(excludedGenres);
  let subGenres = arrGenre(obj.subGenres, 4).filter(g => g !== primaryGenre && !excludedSet.has(g));

  const rawNtr = String(obj.ntrMode || '').trim().toLowerCase();
  let ntrMode = VALID_NTR_MODES.includes(rawNtr)
    ? rawNtr
    : (excludedSet.has('ntr_drama')
        ? 'forbidden'
        : primaryGenre === 'ntr_drama'
          ? 'core'
          : subGenres.includes('ntr_drama')
            ? 'element'
            : 'none');

  if (ntrMode === 'forbidden') {
    if (!excludedSet.has('ntr_drama')) {
      excludedGenres = [...excludedGenres, 'ntr_drama'].slice(0, 6);
      excludedSet = new Set(excludedGenres);
    }
    subGenres = subGenres.filter(g => g !== 'ntr_drama');
    if (primaryGenre === 'ntr_drama') primaryGenre = 'other';
  } else if (ntrMode === 'core') {
    excludedGenres = excludedGenres.filter(g => g !== 'ntr_drama');
    excludedSet = new Set(excludedGenres);
    if (primaryGenre && primaryGenre !== 'ntr_drama' && primaryGenre !== 'other' && !excludedSet.has(primaryGenre)) {
      subGenres = [...new Set([primaryGenre, ...subGenres])].filter(g => g !== 'ntr_drama').slice(0, 4);
    } else {
      subGenres = subGenres.filter(g => g !== 'ntr_drama');
    }
    primaryGenre = 'ntr_drama';
  } else if (ntrMode === 'element') {
    excludedGenres = excludedGenres.filter(g => g !== 'ntr_drama');
    excludedSet = new Set(excludedGenres);
    if (primaryGenre !== 'ntr_drama' && !subGenres.includes('ntr_drama')) {
      subGenres = [...subGenres, 'ntr_drama'].slice(0, 4);
    }
  } else if (primaryGenre === 'ntr_drama' && ntrMode === 'none') {
    ntrMode = 'core';
    excludedGenres = excludedGenres.filter(g => g !== 'ntr_drama');
    excludedSet = new Set(excludedGenres);
  }

  const confRaw = String(obj.confidence || '').trim().toLowerCase();
  const confidence = ['high', 'medium', 'low'].includes(confRaw) ? confRaw : '';
  const detRaw = String(obj.detectedBy || '').trim().toLowerCase();
  const detectedBy = ['heuristic', 'llm', 'manual', 'profile'].includes(detRaw) ? detRaw : '';
  const recPacing = obj.recommendedPacing ? normalizePacing(obj.recommendedPacing) : '';

  return {
    primaryGenre,
    subGenres,
    excludedGenres,
    ntrMode,
    genreTone: arrStr(obj.genreTone, 6, 30),
    coreConflictOrTheme: String(obj.coreConflictOrTheme || '').trim().slice(0, 180),
    protagonistDynamic: String(obj.protagonistDynamic || '').trim().slice(0, 160),
    worldRules: arrStr(obj.worldRules, 6, 120),
    factionsOrPowerMap: arrStr(obj.factionsOrPowerMap, 8, 120),
    recommendedPacing: recPacing,
    confidence,
    evidence: arrStr(obj.evidence, 4, 100),
    detectedBy,
    sourceHash: String(obj.sourceHash || '').trim().slice(0, 32),
    userLocked: Boolean(obj.userLocked),
    updatedAt: String(obj.updatedAt || '').trim(),
  };
}

export function normalizeMasterGoal(raw) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const status = ['active', 'achieved', 'pivoted', 'abandoned'].includes(obj.status) ? obj.status : 'active';
  const prog = Number(obj.progress);
  return {
    summary: String(obj.summary || '').trim().slice(0, 200),
    targetRefs: (Array.isArray(obj.targetRefs) ? obj.targetRefs : [])
      .map(x => String(x || '').trim().slice(0, 48))
      .filter(Boolean)
      .slice(0, 6),
    category: String(obj.category || '').trim().slice(0, 32),
    currentStage: String(obj.currentStage || '').trim().slice(0, 80),
    milestones: (Array.isArray(obj.milestones) ? obj.milestones : [])
      .map(x => String(x || '').trim().slice(0, 100))
      .filter(Boolean)
      .slice(0, 8),
    progress: Number.isFinite(prog) ? Math.max(0, Math.min(100, Math.round(prog))) : 0,
    status,
    updatedTick: Number(obj.updatedTick) || 0,
  };
}

// Genre-neutral prose evidence regexes for commit verification (strictly rejects pure planning/waiting)
const PURE_PLAN_FUTURE_RE = /(打算(?:明天|改日|日后|下次|之后)|准备(?:明天|改日|日后|等)|暗暗记下|默默记下|静观其变|按兵不动|暂且按下|先观察|先等等看|等待(?:更)?合适(?:的)?时机|等条件成熟)/;
const COMMIT_ACTION_PROSE_RE = /(表白|告白|牵起|握住|吻上|递出|交出|送出|赠送|摊牌|质问|当面|当众|发难|揭穿|曝光|举报|签约|签下|敲定|达成|结盟|联手|决裂|翻脸|救下|解围|替[^，。]{1,8}(?:还|挡|扛|垫)|担保|夺得|夺宝|炼成|突破|晋升|切磋|赌约|出战|迎战|赴约|堵住|拦住|撞见|挑衅|试探并|勾住|贴近|占便宜|塞进|换掉|调包|截胡|拦截|反击|出手|勾选|提交|报名|撕碎|撕毁|扔进|烧毁|锁死|离开|离开此地|动身前往|赶赴)/;

/**
 * Dual-evidence commit verifier: NEVER trusts model self-reported stepKind === 'commit' blindly.
 * Prevents fake "commit" labels from resetting prepStreak during pure inner-monologue/planning turns.
 */
export function verifyCommitEvidence(out = {}, { hasStructuralChange = false, actionOutcome = 'routine' } = {}) {
  const claimed = normalizeStepKind(out?.stepKind, '');
  const narrative = String(out?.narrative || '').trim();
  const hasInit = Array.isArray(out?.initiatedInteractions) && out.initiatedInteractions.some(ix => ix?.target && ix?.observableSignal);
  const hasVisibleEvent = Boolean(out?.worldVisibility && out.worldVisibility !== 'private' && Array.isArray(out?.observableEffects) && out.observableEffects.length > 0);
  const hasChainUpdate = Array.isArray(out?.relationChainUpdates) && out.relationChainUpdates.length > 0;
  const hasPlanDelta = Boolean(out?.planProgress && Number(out.planProgress.delta));
  // R1: masterGoalProgressDelta is auxiliary only; must NOT bypass dual-evidence commit verification on its own
  const structuralGrounded = Boolean(hasStructuralChange || hasInit || hasVisibleEvent || hasChainUpdate || hasPlanDelta);
  const hasProseCommit = COMMIT_ACTION_PROSE_RE.test(narrative);
  const isPureFuturePlan = PURE_PLAN_FUTURE_RE.test(narrative) && !hasProseCommit;

  if (claimed === 'commit') {
    if ((structuralGrounded && !isPureFuturePlan) || (hasProseCommit && !['routine', 'waiting_with_reason'].includes(actionOutcome))) {
      return { effectiveStepKind: 'commit', downgraded: false, reason: '' };
    }
    return {
      effectiveStepKind: 'prep',
      downgraded: true,
      reason: isPureFuturePlan ? '正文仍停留在计划/观望，已自动降级为 prep' : '缺少结构化与正文落地证据，已自动降级为 prep',
    };
  }

  if (claimed === 'approach') {
    if (hasInit || out?.stateUpdate?.location || /前往|赶往|出发|发消息|传话|邀约|约见|动身|敲门|前往|去找/.test(narrative)) {
      return { effectiveStepKind: 'approach', downgraded: false, reason: '' };
    }
    return { effectiveStepKind: 'prep', downgraded: true, reason: '缺少移动/邀约/联络证据，已自动降级为 prep' };
  }

  if (claimed === 'resolve') {
    return { effectiveStepKind: 'resolve', downgraded: false, reason: '' };
  }

  // If model omitted stepKind, infer conservatively from grounded evidence
  if (!claimed) {
    if (actionOutcome === 'waiting_with_reason') return { effectiveStepKind: 'prep', downgraded: false, reason: '' };
    if (structuralGrounded && hasProseCommit && ['progressed', 'completed', 'shifted', 'blocked'].includes(actionOutcome)) {
      return { effectiveStepKind: 'commit', downgraded: false, reason: '' };
    }
    if (hasInit || (actionOutcome === 'progressed' && hasProseCommit)) {
      return { effectiveStepKind: 'approach', downgraded: false, reason: '' };
    }
    return { effectiveStepKind: 'prep', downgraded: false, reason: '' };
  }

  return { effectiveStepKind: 'prep', downgraded: false, reason: '' };
}

/**
 * Unified momentum & wait-counter state update shared by step and batch commits.
 * Eliminates the waitReason rewording loophole by tracking consecutiveWaitTicks unconditionally.
 */
export function applyMomentumUpdate(entity, out = {}, {
  actionOutcome = 'routine',
  waitReason = '',
  hasStructuralChange = false,
  pacing = 'balanced',
  tick = 0,
} = {}) {
  if (!entity || typeof entity !== 'object') return { effectiveStepKind: 'prep', downgraded: false };
  const prof = getPacingProfile(pacing);
  const verdict = verifyCommitEvidence(out, { hasStructuralChange, actionOutcome });
  const eff = verdict.effectiveStepKind;

  const isWaiting = actionOutcome === 'waiting_with_reason' || (eff === 'prep' && Boolean(waitReason));
  if (isWaiting) {
    const cleanReason = String(waitReason || '').trim();
    const sameReason = Boolean(entity.lastWaitReason && cleanReason && entity.lastWaitReason === cleanReason);
    entity.consecutiveWaitTicks = Math.min(20, (Number(entity.consecutiveWaitTicks) || 0) + 1);
    entity.sameReasonWaitTicks = sameReason ? Math.min(20, (Number(entity.sameReasonWaitTicks) || 0) + 1) : 1;
    // R2: keep waitingTicks synchronized with the stricter of same-reason and consecutive wait streaks
    entity.waitingTicks = Math.max(entity.sameReasonWaitTicks, entity.consecutiveWaitTicks);
    entity.lastWaitReason = cleanReason;
  } else {
    entity.consecutiveWaitTicks = 0;
    entity.sameReasonWaitTicks = 0;
    entity.waitingTicks = 0;
    entity.lastWaitReason = '';
  }

  if (eff === 'commit') {
    entity.prepStreak = 0;
    entity.approachStreak = 0;
    entity.resolveStreak = 0;
    entity.stagnantTicks = 0;
  } else if (eff === 'approach') {
    entity.approachStreak = Math.min(10, (Number(entity.approachStreak) || 0) + 1);
    entity.resolveStreak = 0;
    // Only the 1st approach holds prepStreak steady; repeating approach counts as stalling
    if (entity.approachStreak >= 2) {
      entity.prepStreak = Math.min(20, (Number(entity.prepStreak) || 0) + 1);
      entity.stagnantTicks = Math.min(20, (Number(entity.stagnantTicks) || 0) + 1);
    }
  } else if (eff === 'resolve') {
    entity.resolveStreak = Math.min(10, (Number(entity.resolveStreak) || 0) + 1);
    if (entity.resolveStreak > prof.maxResolveStreak) {
      entity.prepStreak = Math.min(20, (Number(entity.prepStreak) || 0) + 1);
    }
  } else {
    entity.prepStreak = Math.min(20, (Number(entity.prepStreak) || 0) + 1);
    entity.approachStreak = 0;
    entity.resolveStreak = 0;
    if (entity.prepStreak >= Math.max(1, prof.maxPrepStreak) || entity.consecutiveWaitTicks >= prof.maxWaitTicks) {
      entity.stagnantTicks = Math.min(20, (Number(entity.stagnantTicks) || 0) + 1);
    }
  }

  entity.lastStepKind = eff;

  // Update masterGoal progress safely (dynamic field, NEVER stored in _profileMirror!)
  const deltaRaw = Number(out?.masterGoalProgressDelta);
  if (entity.masterGoal && typeof entity.masterGoal === 'object') {
    if (Number.isFinite(deltaRaw) && deltaRaw !== 0) {
      entity.masterGoal.progress = Math.max(0, Math.min(100, (Number(entity.masterGoal.progress) || 0) + Math.round(deltaRaw)));
      entity.masterGoal.updatedTick = Number(tick) || entity.masterGoal.updatedTick || 0;
      if (entity.masterGoal.progress >= 100 && entity.masterGoal.status === 'active') {
        entity.masterGoal.status = 'achieved';
      }
    }
    const mgStage = String(out?.masterGoalStage || '').trim().slice(0, 80);
    if (mgStage) {
      entity.masterGoal.currentStage = mgStage;
      entity.masterGoal.updatedTick = Number(tick) || entity.masterGoal.updatedTick || 0;
    }
  }

  return {
    effectiveStepKind: eff,
    downgraded: verdict.downgraded,
    downgradeReason: verdict.reason,
    needsEscalationNext: entity.prepStreak >= prof.maxPrepStreak || entity.consecutiveWaitTicks >= prof.maxWaitTicks,
  };
}

/**
 * Generate hard escalation directive injected at the TOP of the prompt when
 * prepStreak or consecutiveWaitTicks hits the pacing threshold.
 */
export function buildEscalationHint(entity, pacing = 'balanced', opportunity = 'ready') {
  if (!entity || typeof entity !== 'object') return '';
  const prof = getPacingProfile(pacing);
  const prep = Number(entity.prepStreak) || 0;
  const wait = Number(entity.consecutiveWaitTicks) || 0;
  const approach = Number(entity.approachStreak) || 0;
  if (prep < prof.maxPrepStreak && wait < prof.maxWaitTicks && approach < 2) return '';

  const targetAction = opportunity === 'ready'
    ? 'commit（直接落地可验证的实质一步，对人/对物/对局势产生真实变化）'
    : (opportunity === 'reachable'
      ? 'approach（主动创造条件：动身前往、发信约见或托人传话，避免原地干等）'
      : 'pivot/approach（原目标当前不可达，立即转向替代突破口或推进支线）');

  const reasons = [];
  if (prep >= prof.maxPrepStreak) {
    reasons.push(prep === 0 && prof.maxPrepStreak === 0 ? '高能强推模式：请直接推进实质行动' : `已连续铺垫 ${prep} 轮`);
  }
  if (wait >= prof.maxWaitTicks) reasons.push(`已连续观望/等待 ${wait} 轮`);
  if (approach >= 2) reasons.push(`已连续“在路上/接近” ${approach} 轮`);

  return `【节奏升级硬指令｜${prof.label}】${reasons.join('、')}。本轮禁止输出纯 prep / waiting_with_reason（禁止换词拖延），必须执行 ${targetAction}！`;
}

/**
 * Two-level location normalization: splits a raw Chinese/English location string into
 * { zone, subLocation, raw } for graduated local event propagation & co-location discovery.
 */
export function parseLocationZone(rawLoc = '') {
  const raw = String(rawLoc || '').trim();
  if (!raw || raw === '未知' || raw === 'unknown') return { zone: '', subLocation: '', raw };
  // Split on common delimiters (·, -, /, —, 空格)
  const sep = raw.split(/[·\-—\/｜|]+|\s+/).map(s => s.trim()).filter(Boolean);
  if (sep.length >= 2) {
    return { zone: sep[0].slice(0, 32), subLocation: sep.slice(1).join('·').slice(0, 40), raw };
  }
  // Heuristic Chinese building/floor split (e.g. "教学楼二楼走廊" -> zone "教学楼", sub "二楼走廊")
  const m = raw.match(/^(.{2,8}?(?:楼|馆|殿|阁|宗|派|院|府|宅|寓|酒店|庄园|大厦|公寓|城堡|学院|学校|医院|基地|宫))(.{2,})$/);
  if (m) {
    return { zone: m[1], subLocation: m[2], raw };
  }
  return { zone: raw.slice(0, 32), subLocation: raw.slice(0, 40), raw };
}

/**
 * Compute spatial opportunity relative to entity.masterGoal.targetRefs.
 * Returns 'ready' | 'reachable' | 'blocked'.
 */
const CN_DIGIT_MAP = { '零': '0', '一': '1', '二': '2', '两': '2', '三': '3', '四': '4', '五': '5', '六': '6', '七': '7', '八': '8', '九': '9' };
function normCnNum(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s === '十') return '10';
  if (/^十[一二三四五六七八九]$/.test(s)) return `1${CN_DIGIT_MAP[s[1]]}`;
  if (/^[一二两三四五六七八九]十$/.test(s)) return `${CN_DIGIT_MAP[s[0]]}0`;
  if (/^[一二两三四五六七八九]十[一二三四五六七八九]$/.test(s)) return `${CN_DIGIT_MAP[s[0]]}${CN_DIGIT_MAP[s[2]]}`;
  return s.replace(/[零一二两三四五六七八九]/g, ch => CN_DIGIT_MAP[ch] || ch);
}
function normSubLoc(raw = '') {
  return String(raw || '').trim().replace(/(?:十[一二三四五六七八九]|[一二两三四五六七八九]十[一二三四五六七八九]?|[零一二两三四五六七八九十])/g, m => normCnNum(m)).toLowerCase();
}

function extractLocationHierarchy(rawLoc = '') {
  const s = String(rawLoc || '').trim();
  const parsed = parseLocationZone(s);
  const campus = (s.match(/(东|西|南|北|新|老|主|分)校区/) || [])[1] || '';
  const bMatch = s.match(/([A-Za-z0-9一二两三四五六七八九十]+)\s*(?:栋|号楼|幢|座|期)/);
  const building = bMatch ? normCnNum(bMatch[1]).toUpperCase() : '';
  const fMatch = s.match(/(?:第?\s*([0-9一二两三四五六七八九十负B]+)\s*(?:层|楼|F)|地下\s*([0-9一二两三四五六七八九十]+))/i);
  const floor = fMatch ? normCnNum(fMatch[1] || `B${fMatch[2]}`).toUpperCase() : '';
  const rMatch = s.match(/(?<!\d)([0-9]{3,4})\s*(?:室|房|号)?(?!\d)/);
  const room = rMatch ? rMatch[1] : '';
  return { ...parsed, campus, building, floor, room };
}

function hasHardZoneConflict(locA = '', locB = '') {
  const a = extractLocationHierarchy(locA);
  const b = extractLocationHierarchy(locB);
  if (a.campus && b.campus && a.campus !== b.campus) return true;
  if (a.building && b.building && a.building !== b.building) return true;
  return false;
}

export function computeSpatialOpportunity(entity, allEntities = []) {
  const refs = Array.isArray(entity?.masterGoal?.targetRefs) ? entity.masterGoal.targetRefs : [];
  if (!refs.length) return 'ready';
  const myH = extractLocationHierarchy(entity?.state?.location || '');
  let foundAny = false;
  let anyBlocked = false;
  let anyReachable = false;
  for (const ref of refs) {
    const t = (allEntities || []).find(x => x && (x.id === ref || x.name === ref || (Array.isArray(x.aliases) && x.aliases.includes(ref))));
    if (!t) continue;
    foundAny = true;
    if (t.status === 'dead' || t.status === 'sleeping') { anyBlocked = true; continue; }
    const tH = extractLocationHierarchy(t.state?.location || '');
    if (!myH.zone || !tH.zone) { anyReachable = true; continue; }
    if (myH.zone === tH.zone) {
      if (hasHardZoneConflict(myH.raw, tH.raw)) { anyReachable = true; continue; }
      if (myH.floor && tH.floor && myH.floor !== tH.floor) { anyReachable = true; continue; }
      if (myH.room && tH.room && myH.room !== tH.room) { anyReachable = true; continue; }
      if (myH.subLocation && tH.subLocation && normSubLoc(myH.subLocation) !== normSubLoc(tH.subLocation)) { anyReachable = true; continue; }
      return 'ready';
    }
    anyReachable = true;
  }
  if (!foundAny) return 'reachable';
  return anyReachable ? 'reachable' : (anyBlocked ? 'blocked' : 'reachable');
}

/**
 * Expire pendingInitiatives older than ttlTicks into 'expired_ignored' so initiators
 * receive closure feedback instead of hanging indefinitely.
 */
export function expireStaleInitiatives(pendingInitiatives = [], currentTick = 0, defaultTtlTicks = 2) {
  const expired = [];
  if (!Array.isArray(pendingInitiatives)) return expired;
  for (const pi of pendingInitiatives) {
    if (!pi || (pi.status !== 'pending' && pi.status !== 'delivered_unresolved')) continue;
    const ttl = Math.max(1, Number(pi.ttlTicks) || defaultTtlTicks);
    const createdTick = Number(pi.createdTick ?? pi.tick ?? currentTick);
    if (currentTick - createdTick >= ttl) {
      pi.status = 'expired_ignored';
      pi.expiredAtTick = currentTick;
      expired.push(pi);
    }
  }
  return expired;
}

/**
 * Build external-visible-only co-located actor summaries (STRICTLY excludes inner thoughts / motives / private goals).
 */
export function buildCoLocatedActors(entity, allEntities = []) {
  const myLoc = parseLocationZone(entity?.state?.location || '');
  if (!myLoc.zone) return [];
  const res = [];
  for (const other of allEntities || []) {
    if (!other || other.id === entity.id || other.status !== 'active') continue;
    if (other.kind && other.kind !== 'character') continue;
    const oLoc = parseLocationZone(other.state?.location || '');
    if (!oLoc.zone || oLoc.zone !== myLoc.zone) continue;
    if (hasHardZoneConflict(myLoc.raw, oLoc.raw)) continue;
    const sameSub = Boolean(myLoc.subLocation && oLoc.subLocation && myLoc.subLocation === oLoc.subLocation);
    res.push({
      name: other.name,
      proximity: sameSub ? 'same_room' : 'same_zone',
      visibleMood: String(other.state?.mood || '').slice(0, 24),
      apparentActivity: String(other.state?.doing || '').slice(0, 48),
      location: String(other.state?.location || '').slice(0, 48),
    });
    if (res.length >= 6) break;
  }
  return res;
}

/**
 * Shared monotonic next-run theater clock used by BOTH runtime and UI preview (v4.1.0 B2).
 */
export function getNextTheaterClock(w) {
  return Math.max(Number(w?.tick) || 0, (Number(w?.meta?.theaterRunSeq) || 0) + 1);
}

/**
 * Effective pacing resolver (v4.1.0 R2).
 * Only uses per-world pacing when explicitly overridden (`override === true`),
 * so legacy v4.0.0/v4.0.1 saves carrying default 'balanced' still inherit global settings.
 */
export function getEffectivePacing(worldRef, globalSettings) {
  const wt = worldRef?.settings?.theater;
  if (wt && wt.override === true && wt.pacing) return normalizePacing(wt.pacing);
  return normalizePacing(globalSettings?.theater?.pacing || 'balanced');
}

/**
 * Two-level zone match (v4.1.0 O1): matches "教学楼" and "教学楼二楼走廊" as same zone,
 * while strictly isolating distinct zones.
 */
export function isSameLocationZone(locA = '', locB = '') {
  const a = parseLocationZone(locA);
  const b = parseLocationZone(locB);
  if (!a.zone || !b.zone) return false;
  if (hasHardZoneConflict(locA, locB)) return false;
  return a.zone === b.zone;
}

/**
 * Identify at most ONE co-located strong-link NPC pair for Phase 1 -> Phase 2 micro-relay (v4.1.0 O1).
 * Returns { initiatorId, receiverId, zone } or null.
 */
export function findCoLocatedRelayPair(entities = [], worldRef = null) {
  const list = Array.isArray(entities) ? entities.filter(e => e && e.id && e.status === 'active') : [];
  if (list.length < 2) return null;
  const chains = Array.isArray(worldRef?.relationChains) ? worldRef.relationChains : [];
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    const locA = parseLocationZone(a.state?.location || '');
    if (!locA.zone) continue;
    const aRefs = Array.isArray(a.masterGoal?.targetRefs) ? a.masterGoal.targetRefs : [];
    for (let j = 0; j < list.length; j++) {
      if (i === j) continue;
      const b = list[j];
      const locB = parseLocationZone(b.state?.location || '');
      if (!locB.zone || locA.zone !== locB.zone) continue;
      if (hasHardZoneConflict(locA.raw, locB.raw)) continue;
      const goalLinked = aRefs.some(r => r === b.id || r === b.name || (Array.isArray(b.aliases) && b.aliases.includes(r)));
      const matchedChain = chains.find(c => {
        if (!c || c.status === 'resolved') return false;
        const cFromId = c.initiatorId || c.fromId || '';
        const cFromName = c.initiatorName || c.fromName || '';
        const cToId = c.targetId || c.toId || '';
        const cToName = c.targetName || c.toName || '';
        return (
          ((cFromId === a.id || cFromName === a.name) && (cToId === b.id || cToName === b.name)) ||
          ((cFromId === b.id || cFromName === b.name) && (cToId === a.id || cToName === a.name))
        );
      });
      if (goalLinked || matchedChain) {
        // Respect actual relation chain initiator ordering when present
        const cFromId = matchedChain ? (matchedChain.initiatorId || matchedChain.fromId || '') : '';
        const cFromName = matchedChain ? (matchedChain.initiatorName || matchedChain.fromName || '') : '';
        const bIsInit = Boolean(matchedChain && (cFromId === b.id || cFromName === b.name) && !goalLinked);
        return {
          initiatorId: bIsInit ? b.id : a.id,
          receiverId: bIsInit ? a.id : b.id,
          zone: locA.zone,
        };
      }
    }
  }
  return null;
}

/**
 * Pure read-only active-initiative check shared across pendingExtras, batch/step selfPendingInits,
 * and UI preview (v4.2.0 B2).
 */
export function isInitiativeActiveAt(pi, clock = 0, defaultTtlTicks = 2) {
  if (!pi || (pi.status !== 'pending' && pi.status !== 'delivered_unresolved')) return false;
  const ttl = Math.max(1, Number(pi.ttlTicks) || defaultTtlTicks);
  const createdTick = Number(pi.createdTick ?? pi.tick ?? clock);
  return (Number(clock) - createdTick) < ttl;
}
