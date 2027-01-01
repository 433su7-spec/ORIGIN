import {
  getWorld,
  getSettings,
  saveWorld,
  bumpWorldRev,
  bumpSimRev,
  uid,
  now,
  audit,
  isCharacterEntity,
  isPlayerEntity,
  isOrgEntity,
  isLocationEntity,
  isResourceEntity,
  selectActiveTargetNpcs,
  isPendingBypassEnabled,
  fnv1a32,
  withWorldCommitLock,
  clone,
  getCtx,
  hasCommitKey,
  recordCommitKey,
  WORLD_BEHAVIOR_RULES,
  enforceWorldArrayCaps,
  parseFlexibleTimeMs,
  normalizeTimeLabelToAnchor,
  cloneWorldForDraft,
} from './store.js';

export const INITIATIVE_ACTIONS = Object.freeze(['contact', 'pursue', 'assist', 'seduce', 'negotiate', 'trade', 'deceive', 'warn', 'spy', 'collaborate', 'confront']);
import { chatMessages, scanCharacters, stripPromptNoise, compactJson, isLoreEntryEnabled, getCachedExternalWorldbookEntries } from './adapter.js';
import {
  normalizePacing,
  applyMomentumUpdate,
  buildEscalationHint,
  computeSpatialOpportunity,
  expireStaleInitiatives,
  buildCoLocatedActors,
  normalizeWorldPremise,
  getNextTheaterClock,
  getEffectivePacing,
  isSameLocationZone,
  findCoLocatedRelayPair,
  verifyCommitEvidence,
  isInitiativeActiveAt,
  GENRE_LABELS,
} from './npc-momentum.js';
import { ensureWorldPremise } from './world-premise.js';
import { callModel, createTaskId, beginTask, endTask, isTaskAborted, assertTaskNotAborted, estimateTokens, estimateBatchTokens } from './llm.js';
import { isFieldLocked } from './cleanup.js';
import { getBackendHintsForEntity, getBackendGlobalDirectives, resolveStageRouting, selectLocalAvoidanceAnchors } from './director.js';
import { recordEntityKnowledge, updateRelationshipStanding, syncPersonalArc, upsertRelationChain, projectRelationChainsForNpc, isSameActorIdentity, recallArchivedRelationChains } from './cognition.js';
import { isSameScopeLocation, resolveVisibility, canEntityKnow, canEntitySeeCommitment, canEntitySeePlan } from './knowledge-access.js';

const clean = (v, max = 600) => String(v ?? '').trim().slice(0, max);
const sameOrigin = (a, b) => { try { return Boolean(a && b) && new URL(a).origin === new URL(b).origin; } catch { return false; } };

export function countReadableChars(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

const TIME_TIERS = Object.freeze({
  unknown: {
    tier: 'unknown',
    label: '时间跨度未知',
    targetRange: '180~380 字',
    minChars: 120,
    maxTokensPerNpc: 1450,
    stageGuidance: '时间跨度未明确：按实际发生的事件自然叙事，聚焦核心行动、互动与结果，不强行扩写或编造时间线。',
  },
  hours: {
    tier: 'hours',
    label: '数小时',
    targetRange: '180~350 字',
    minChars: 150,
    maxTokensPerNpc: 1400,
    stageGuidance: '数小时窗口：聚焦 1 个核心行动或即时互动、具体选择与明确结果，不写无意义的洗漱/穿衣/发呆流水账。',
  },
  half_day: {
    tier: 'half_day',
    label: '半天至一日内',
    targetRange: '280~520 字',
    minChars: 230,
    maxTokensPerNpc: 1550,
    stageGuidance: '半天窗口：至少完成 1 个完整行动闭环（起因→行动→互动或阻碍→实际结果与后续安排）。',
  },
  one_day: {
    tier: 'one_day',
    label: '约一天',
    targetRange: '380~700 字',
    minChars: 320,
    maxTokensPerNpc: 1750,
    stageGuidance: '一天窗口：按时间推进写出个人剧情（至少 2 个有因果联系的节点），体现计划推进、人物互动与状态/关系变化。',
  },
  multi_day: {
    tier: 'multi_day',
    label: '1~3 天',
    targetRange: '550~950 字',
    minChars: 460,
    maxTokensPerNpc: 2100,
    stageGuidance: '1~3 天跨度：必须按时间分 2~3 个有因果联系的阶段推进（行动→遇阻/互动/转折→结果与新局面），严禁用一两句话概括整天或只写头尾。',
  },
  week: {
    tier: 'week',
    label: '3~7 天',
    targetRange: '750~1250 字',
    minChars: 620,
    maxTokensPerNpc: 2400,
    stageGuidance: '3~7 天跨度：按 3~4 个阶段写出计划推进、关系演化、资源得失与事件后果，汇总为连贯的第三人称独立剧情。',
  },
  long_term: {
    tier: 'long_term',
    label: '7 天以上',
    targetRange: '900~1600 字',
    minChars: 750,
    maxTokensPerNpc: 2600,
    stageGuidance: '7 天以上长跨度：给出阶段性推进、长期目标变化、重大结果与尚未解决的新隐患（若期间客观受限，说明原因与后续筹划，不编造虚假大事件）。',
  },
});

function parseExplicitDurationHours(text) {
  const raw = String(text || '');
  if (!raw) return null;
  // Strip calendar dates and ordinal day markers so "5月12日" or "第3天" is NEVER misparsed as duration
  const txt = raw
    .replace(/\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}/g, ' ')
    .replace(/\d{1,2}月\d{1,2}[日号]/g, ' ')
    .replace(/(?:第\s*\d+\s*[天日]|Day\s*\d+)/gi, ' ');
  let total = 0;
  let matched = false;
  const weekM = txt.match(/(\d+(?:\.\d+)?)\s*周/);
  if (weekM) { total += Number(weekM[1]) * 168; matched = true; }
  const dayM = txt.match(/(\d+(?:\.\d+)?)\s*[天日]/);
  if (dayM) { total += Number(dayM[1]) * 24; matched = true; }
  const hrM = txt.match(/(\d+(?:\.\d+)?)\s*(?:小时|时辰)/);
  if (hrM) { total += Number(hrM[1]) * (hrM[0].includes('时辰') ? 2 : 1); matched = true; }
  const minM = txt.match(/(\d+(?:\.\d+)?)\s*分钟/);
  if (minM) { total += Number(minM[1]) / 60; matched = true; }
  return matched && total > 0 ? total : null;
}

function formatDurationHours(hours) {
  if (!Number.isFinite(hours) || hours <= 0) return '';
  const totalMins = Math.round(hours * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (h >= 24 && m === 0) return `${h}小时`;
  if (h > 0 && m > 0) return `${h}小时${m}分钟`;
  if (h > 0) return `${h}小时`;
  return `${m}分钟`;
}

function resolveTrustedEndTimeLabel(windowStart = '', programEndLabel = '', modelEndLabel = '') {
  const sMs = parseFlexibleTimeMs(windowStart);
  const pMs = parseFlexibleTimeMs(programEndLabel, sMs);
  const mMs = parseFlexibleTimeMs(modelEndLabel, sMs, { rollover: 'overnight' });
  if (sMs != null && pMs != null && pMs > sMs) {
    return programEndLabel;
  }
  // Reject model endTimeLabel if it goes backwards relative to windowStart or programEndLabel
  if (pMs != null && mMs != null && mMs < pMs) {
    return programEndLabel;
  }
  if (sMs != null && mMs != null && mMs <= sMs) {
    return programEndLabel || '';
  }
  if (sMs != null && mMs != null && mMs > sMs) {
    return modelEndLabel;
  }
  return programEndLabel || modelEndLabel || '';
}

/**
 * Commit-time trusted window finalizer (shared by both step & batch commits).
 * Guarantees model output NEVER shortens/backdates verified anchors or pollutes w.meta.latestWorldTime.
 */
function finalizeTrustedWindow({ windowStart = '', programEndLabel = '', modelEndLabel = '', modelTimeSpan = '', fallbackRoundLabel = '' } = {}) {
  const rawModelEnd = clean(modelEndLabel || '', 80);
  const cleanModelEnd = (!rawModelEnd || /最新正文结束时间/.test(rawModelEnd)) ? '' : rawModelEnd;
  const cleanProgEnd = clean(programEndLabel || '', 80);
  const trustedEnd = resolveTrustedEndTimeLabel(windowStart, cleanProgEnd, cleanModelEnd)
    || cleanProgEnd
    || fallbackRoundLabel;

  const sMs = parseFlexibleTimeMs(windowStart);
  const eMs = parseFlexibleTimeMs(trustedEnd, sMs);
  // Normalize relative endTimeLabel (e.g. 次日清晨 / 第二天清晨 / 三天后) back to windowStart's absolute anchor family
  const normalizedEnd = (sMs != null && eMs != null && eMs > sMs)
    ? normalizeTimeLabelToAnchor(windowStart, trustedEnd, eMs)
    : trustedEnd;
  let timeSpan;
  if (sMs != null && eMs != null && eMs > sMs) {
    const dur = formatDurationHours((eMs - sMs) / (3600 * 1000));
    timeSpan = clean(`${windowStart} → ${normalizedEnd}${dur ? ` (${dur})` : ''}`, 120);
  } else {
    timeSpan = clean(modelTimeSpan || `${windowStart} → ${trustedEnd}`, 120);
    if (!timeSpan.includes('→') || (windowStart !== trustedEnd && timeSpan.startsWith(trustedEnd))) {
      timeSpan = `${windowStart} → ${trustedEnd}`;
    }
  }

  // Only allow advancing global latestWorldTime monotonically (never backdate or overwrite a valid anchor with an earlier/unparseable date)
  const progMs = parseFlexibleTimeMs(cleanProgEnd, sMs);
  const candMs = parseFlexibleTimeMs(trustedEnd, sMs);
  const canAdvanceGlobal = Boolean(
    trustedEnd &&
    trustedEnd !== fallbackRoundLabel &&
    (
      (!cleanProgEnd && candMs != null && (sMs == null || candMs > sMs)) ||
      (progMs != null && candMs != null && candMs > progMs)
    )
  );
  return { endTimeLabel: normalizedEnd, timeSpan, canAdvanceGlobal };
}

/**
 * Deterministic time-span classifier:
 * Priority 1 (authoritative): program-known windowStart & endTimeLabel timestamps.
 * Priority 2 (fallback): explicit span inside timeSpanText only when anchors cannot be parsed.
 * Priority 3 (safe default): explicit `unknown` tier — NEVER guesses time from chat floor count!
 */
export function classifyTimeSpan(windowStart = '', endTimeLabel = '', timeSpanText = '', _spanFloors = 1) {
  let hours = null;
  let source = 'unknown';

  const startMs = parseFlexibleTimeMs(windowStart);
  const endMs = parseFlexibleTimeMs(endTimeLabel, startMs);
  if (startMs != null && endMs != null && endMs > startMs) {
    hours = (endMs - startMs) / (3600 * 1000);
    source = 'anchors';
  }

  if (hours == null && timeSpanText) {
    if (timeSpanText.includes('→')) {
      const parts = timeSpanText.split('→');
      const sMs = parseFlexibleTimeMs(parts[0]);
      const eMs = parseFlexibleTimeMs(parts[1], sMs);
      if (sMs != null && eMs != null && eMs > sMs) {
        hours = (eMs - sMs) / (3600 * 1000);
        source = 'span_range';
      }
    }
    if (hours == null) {
      const explicit = parseExplicitDurationHours(timeSpanText);
      if (explicit != null) {
        hours = explicit;
        source = 'explicit_duration';
      }
    }
  }

  let tierObj;
  if (hours != null) {
    if (hours <= 6) tierObj = TIME_TIERS.hours;
    else if (hours <= 18) tierObj = TIME_TIERS.half_day;
    else if (hours <= 36) tierObj = TIME_TIERS.one_day;
    else if (hours <= 84) tierObj = TIME_TIERS.multi_day;
    else if (hours <= 180) tierObj = TIME_TIERS.week;
    else tierObj = TIME_TIERS.long_term;
  } else {
    tierObj = TIME_TIERS.unknown;
  }
  return {
    ...tierObj,
    estimatedHours: hours != null ? Math.round(hours * 10) / 10 : null,
    timeSource: source,
  };
}

function ngramOverlapRatio(textA, textB, n = 4) {
  const a = String(textA || '').replace(/[\s\p{P}]/gu, '');
  const b = String(textB || '').replace(/[\s\p{P}]/gu, '');
  if (a.length < n + 4 || b.length < n + 4) return 0;
  const setB = new Set();
  for (let i = 0; i <= b.length - n; i++) setB.add(b.slice(i, i + n));
  let hits = 0;
  const total = a.length - n + 1;
  for (let i = 0; i <= a.length - n; i++) {
    if (setB.has(a.slice(i, i + n))) hits += 1;
  }
  return total > 0 ? hits / total : 0;
}

function computeSelfRepeatRatio(text, n = 4) {
  const s = String(text || '').replace(/[\s\p{P}]/gu, '');
  if (s.length < 40) return 0;
  const seen = new Set();
  let dup = 0;
  const total = s.length - n + 1;
  for (let i = 0; i < total; i++) {
    const g = s.slice(i, i + n);
    if (seen.has(g)) dup += 1;
    else seen.add(g);
  }
  return total > 0 ? dup / total : 0;
}

const CLICHE_FLAG_END_RE = /(眼底[^。！？!?\n]{0,24}(?:锋芒|暗芒|杀意|冷光|野心)|绝不会[^。！？!?\n]{0,20}(?:落于人后|认输|连输|放过)|静待好戏开场|暗暗下定决心|必将[^。！？!?\n]{0,16}(?:夺回|胜出))[。！!…”"）)]*$/;
const ROUTINE_FLUFF_RE = /(洗漱|淋浴|洗澡|冲冷水澡|擦干身体|扣上纽扣|整理房间|叠好衣服|喝了一口(?:黑咖啡|咖啡|柠檬水|温水|热水|茶)|端着(?:一杯)?(?:黑咖啡|咖啡|柠檬水|温水)|躺在床上翻来覆去|闭目养神|望向?窗外|盯着窗外|对着镜子|换上睡衣|躺回床)/g;
const EMPTY_TALK_RE = /(天气真好|聊了一会儿|聊了会|闲聊|寒暄|笑了笑|点了点头|谁也没有|没再多说|继续坐着|互相看着|各自沉默|坐着聊天|只是谈论|迟早要|等着瞧|总有一天|绝不放过|嘴上说着)/g;
const CONCRETE_ACTION_RE = /(联系|约见|试探|交易|谈判|质问|潜入|调查|搜查|暗中|传递|发送|拦截|求助|合作|勾引|施压|拒绝|答应|反击|改道|筹备|部署|核对|套话|拆穿|拉拢|递出|拿走|藏起|约定|前往|推门|打断|直视|逼近|交换|安排|交代|叮嘱|发消息|打电话|写信|塞给|堵住|跟踪|偷听|换掉|调包|签下|撕毁|摊牌|质询|警告|挑衅|贴近|勾住|递给|交出|抢走|设局|联络|密谈|汇报|打听|查明|翻找|锁门|开门|起身离开|径直走向|回信|摊出|封存|差人|撬开|推倒|撤回|誊抄|摔碎|拦住|勾选|投票|选定|选中|报名|出战|接下|应战|迎战|赴约|登台|上台|入局|落子|出手|摸清|摸底|打探|刺探|查探|窥探|盯上|撤离|折返|溜进|潜回|闯入|反锁|扣住|攥紧|拽住|按住|送出|寄出|转交|换房|调换|改签|提交|录入|按下|敲门|叩门|叫住|追问|套出|诱导|表态|宣战|挑明|揭穿|曝光|举报|告发|指控|反驳|安抚|劝说|说服|笼络|收买|贿赂|威胁|挟持|制止|阻拦|截住|护住|挡在|解围|直撞|迎上|对视)/g;
const DECISION_SIGNAL_RE = /(决定|打算|盘算|权衡|选择|筹划|谋划|改变主意|调整策略|转向|放弃|趁机|借机|故意|刻意|索性|干脆|识破|察觉|意识到|判断|锁定|必须|不能再|打定主意|临时起意|毫不犹豫|没有半点犹豫|果断|当即|明白|清楚|看穿|洞悉|看清|摸透|笃定|决意|下定决心|打量|审视|评估|布局|定下)/g;
const CHANGE_OUTCOME_RE = /(达成|谈妥|受阻|失败|拒绝|答应|察觉|暴露|获得|拿到|失去|松动|破裂|升温|升级|转机|陷入|改变|迫使|确认|证实|落空|打乱|不得不|推迟|取消|僵持|失守|崩溃|瓦解|得手|敲定|改口|退让|妥协|翻脸|决裂|拉近|疏远|碰壁|吃闭门羹|被识破|被拦下|拿到手|扭转|松口|截获|取得|取出|找出|查出|查清|到手|转移|转折|揭晓|翻出|定格|落地|改写|重塑|重组|撕碎|打破|颠覆|动摇|倾斜|逆转|翻盘|占优|占上风|落入下风|爆发|沸腾|骤变|骤降|结盟|联手|反目|洞悉|看穿|得逞|奏效|生效|落定|入选|出局|淘汰|晋级|胜出|败北|中招|上钩|入套|屈服|沦陷|动心|心动)/g;
const CAUSAL_LINK_RE = /(因此|于是|结果|导致|却|然而|没想到|趁机|借着|既然|为了|随后|紧接着|不得不|正因如此|见状|闻言|反倒|反而|不仅|不但|竟然|居然|只好|只得|逼得|使得|换来|引发)/g;
const WAIT_SUBSTANCE_RE = /(受限|无法|不能|封锁|盯梢|监视|等待|静观|暂缓|按兵不动|时机未到|条件尚未|观察|留意|记下|权衡|准备|防备|戒备|打草惊蛇|没有机会|暂时按捺)/g;
const NO_ACTUAL_CHANGE_RE = /(什么也没改变|没有任何变化|没有改变任何|未改变任何|维持原样|一切照旧|毫无进展|不了了之|原地踏步|白忙一场|空手而归|没能改变|没有产生任何结果|依旧如故|毫无变化|没有实质变化)/;
const DIALOGUE_QUOTE_RE = /(?:「[^」]{2,}」|“[^”]{2,}”|"[^"]{4,}")/g;

/**
 * Zero-extra-API 5-dimension narrative quality evaluator (0-10 score).
 * Strictly separates dialogue from concrete action, separates action from outcome,
 * detects empty small-talk / plan-only talk / empty threats / routine fluff,
 * and protects legitimate waiting_with_reason arcs.
 */
export function evaluateNarrativeQuality(out = {}, ctx = {}) {
  const narrative = String(out?.narrative || '').trim();
  const charCount = countReadableChars(narrative);
  const trustedEnd = resolveTrustedEndTimeLabel(ctx.windowStart, ctx.endTimeLabel, out?.endTimeLabel);
  const tierInfo = ctx.timeTier || classifyTimeSpan(ctx.windowStart, trustedEnd, out?.timeSpan || '', ctx.spanFloors || 1);
  const outcome = String(out?.actionOutcome || 'routine');
  const waitReason = String(out?.waitReason || '').trim();
  const isJustifiedWait = outcome === 'waiting_with_reason' && waitReason.length >= 4;
  const effectiveMinChars = isJustifiedWait ? Math.max(100, Math.round(tierInfo.minChars * 0.65)) : tierInfo.minChars;

  // Skip Chinese keyword heuristic when prose is predominantly non-Chinese (<30% Han characters)
  const hanCount = (narrative.match(/[\u4e00-\u9fff]/g) || []).length;
  if (charCount > 0 && hanCount / charCount < 0.30) {
    return {
      score: null,
      grade: 'skipped',
      skipped: true,
      skipReason: 'non_zh',
      dimensions: null,
      consistency: null,
      issues: [],
      needsRewrite: false,
      isQuietRoutine: false,
      jsonNarrativeMismatch: false,
      charCount,
      minChars: effectiveMinChars,
      timeTier: tierInfo.tier,
      timeTierLabel: tierInfo.label,
      targetRange: tierInfo.targetRange,
      prevOverlap: 0,
    };
  }

  const su = out?.stateUpdate && typeof out.stateUpdate === 'object' ? out.stateUpdate : {};
  const arcUp = out?.personalArcUpdate && typeof out.personalArcUpdate === 'object' ? out.personalArcUpdate : {};
  const hasGoal = Boolean(String(out?.goal || su.publicGoal || arcUp.currentPursuit || arcUp.coreGoal || '').trim());
  const hasMotive = Boolean(String(out?.motive || out?.schemes || arcUp.dilemma || '').trim());
  const hasNextAction = Boolean(String(su.nextStep || arcUp.nextAction || '').trim());
  const hasInit = Array.isArray(out?.initiatedInteractions) && out.initiatedInteractions.some(ix => ix?.target && ix?.observableSignal);
  const hasInitResp = Array.isArray(out?.initiativeResponses) && out.initiativeResponses.some(ir => ir?.initiativeId && ir?.reaction);
  const hasChainUp = Array.isArray(out?.relationChainUpdates) && out.relationChainUpdates.length > 0;
  const hasPlanUp = Boolean(out?.planProgress && (out.planProgress.id || out.planProgress.title) && (Number(out.planProgress.delta) || out.planProgress.status));
  const hasRelSig = Array.isArray(out?.relationSignals) && out.relationSignals.some(r => r?.target && r?.signal);
  const hasKnowledge = Array.isArray(out?.knowledgeGained) && out.knowledgeGained.some(k => k?.fact);
  const hasLastChange = Boolean(String(arcUp.lastChange || '').trim());
  const doingChanged = Boolean(su.doing && su.doing !== (ctx.prevDoing || ''));
  const locChanged = Boolean(su.location && su.location !== (ctx.prevLocation || ''));

  // Prose-level evidence extraction (dialogue quotes ALONE never count as concrete action!)
  const fluffMatches = narrative.match(ROUTINE_FLUFF_RE) || [];
  const emptyTalkMatches = narrative.match(EMPTY_TALK_RE) || [];
  const actionMatches = narrative.match(CONCRETE_ACTION_RE) || [];
  const decisionMatches = narrative.match(DECISION_SIGNAL_RE) || [];
  const changeMatches = narrative.match(CHANGE_OUTCOME_RE) || [];
  const causalMatches = narrative.match(CAUSAL_LINK_RE) || [];
  const waitMatches = narrative.match(WAIT_SUBSTANCE_RE) || [];
  const dialogueMatches = narrative.match(DIALOGUE_QUOTE_RE) || [];
  const selfRepeatRatio = computeSelfRepeatRatio(narrative, 4);

  const hasConcreteActionInText = actionMatches.length >= 1;
  const hasDecisionInText = decisionMatches.length >= 1 || actionMatches.length >= 2;
  // Change requires genuine outcome words in prose (not mere dialogue + causal conjunction!)
  const hasChangeInText = changeMatches.length >= 1;
  const hasCausalInText = causalMatches.length >= 1 && (hasConcreteActionInText || hasChangeInText);
  const hasWaitSubstanceInText = waitMatches.length >= 1 || decisionMatches.length >= 1 || causalMatches.length >= 1;

  const isRoutineFluffDominant =
    (fluffMatches.length >= 2 && !hasConcreteActionInText) ||
    (fluffMatches.length >= 3 && fluffMatches.length > actionMatches.length * 2);

  const clicheEnding = CLICHE_FLAG_END_RE.test(narrative) && !hasNextAction && !hasInit;
  const prevOverlap = ctx.prevSelfNarrative ? ngramOverlapRatio(narrative, ctx.prevSelfNarrative, 4) : 0;
  const chatOverlap = (out?.perception === 'in_scene' && ctx.recentChatText) ? ngramOverlapRatio(narrative, ctx.recentChatText, 4) : 0;
  const claimsProgression = ['progressed', 'completed', 'shifted'].includes(outcome) || hasPlanUp || hasRelSig || hasInit;
  const proseAdmitsNoChange = NO_ACTUAL_CHANGE_RE.test(narrative);
  const isSelfRepeatPadding = selfRepeatRatio >= 0.42 && (!hasConcreteActionInText || !hasChangeInText || emptyTalkMatches.length >= 1 || dialogueMatches.length >= 2);
  const isShortWindow = tierInfo.tier === 'hours' || tierInfo.tier === 'unknown';
  // Relax intrigue-action requirement for genuine slow-burn/everyday routine scenes in short windows
  // (still rejects empty small-talk clichés, routine fluff padding, repetition, and false progression claims)
  const isQuietRoutine =
    outcome === 'routine' &&
    isShortWindow &&
    charCount >= 60 &&
    !claimsProgression &&
    !isRoutineFluffDominant &&
    !isSelfRepeatPadding &&
    emptyTalkMatches.length === 0 &&
    prevOverlap < 0.28 &&
    !clicheEnding &&
    !proseAdmitsNoChange;

  // Avoid false-zeroing rich literary narratives (>=220 chars, low repetition, decision/causal depth)
  // that merely contain <=1 incidental word (e.g. "寒暄") or <=1 single dialogue line without dialogue padding
  const isRichLiteraryProse =
    charCount >= 220 &&
    selfRepeatRatio < 0.25 &&
    emptyTalkMatches.length <= 1 &&
    dialogueMatches.length <= 1 &&
    (hasDecisionInText || causalMatches.length >= 2);
  const isEmptyTalkDominant =
    (!isQuietRoutine && !isRichLiteraryProse && !hasConcreteActionInText && !hasChangeInText && (dialogueMatches.length >= 1 || emptyTalkMatches.length >= 1)) ||
    (emptyTalkMatches.length >= 2 && (!hasConcreteActionInText || !hasChangeInText)) ||
    isSelfRepeatPadding;

  const isHollowProse = isRoutineFluffDominant || isEmptyTalkDominant;

  const issues = [];
  const jsonNarrativeMismatch = (isHollowProse || proseAdmitsNoChange) && claimsProgression;
  if (isSelfRepeatPadding && hasConcreteActionInText) {
    issues.push('正文存在明显句段重复凑字数，请用新的推进事件与结果替代重复内容');
  } else if (isEmptyTalkDominant) {
    issues.push('正文停留在空洞寒暄、嘴炮放狠话或空谈计划，缺少具体行动与实际后果');
  } else if (jsonNarrativeMismatch) {
    issues.push('结构化字段声称存在推进，但正文仍停留在日常流水账，缺少实质行动与结果依据');
  } else if (isRoutineFluffDominant) {
    issues.push('正文过度展开洗漱/穿衣/饮食/望窗外等日常流水账，缺少实质行动');
  }

  const validJustifiedWait = isJustifiedWait && hasWaitSubstanceInText && !isHollowProse && prevOverlap < 0.28;

  // 1. Agency (0-2)
  let agency = 0;
  if (validJustifiedWait) {
    agency = (hasGoal || hasDecisionInText || hasNextAction) ? 2 : 1;
  } else if (!isHollowProse) {
    if ((hasGoal && (hasDecisionInText || hasConcreteActionInText)) || (hasDecisionInText && hasConcreteActionInText)) agency += 1;
    if ((hasMotive || hasNextAction || hasInit || hasInitResp) && (hasDecisionInText || hasConcreteActionInText)) agency += 1;
    if (isQuietRoutine && agency === 0) agency = (hasGoal || hasMotive || hasDecisionInText || hasNextAction) ? 2 : 1;
  } else if (hasGoal && hasDecisionInText && !isEmptyTalkDominant) {
    agency = 1;
  }
  if (clicheEnding) {
    agency = Math.max(0, agency - 1);
    issues.push('结尾停留在空洞心理表态/立Flag，缺少具体后续动作');
  }
  if (agency === 0) issues.push('正文缺少明确的主体决策与主动意图');

  // 2. Action (0-2): strictly requires concrete action verbs in prose (dialogue quotes alone do NOT qualify, except quiet routine short scenes)
  let action = 0;
  if (validJustifiedWait || isQuietRoutine) {
    action = (hasConcreteActionInText && (hasChangeInText || hasInit || hasInitResp || hasPlanUp || hasChainUp)) ? 2 : 1;
  } else if (!isHollowProse && hasConcreteActionInText) {
    action += 1;
    if (
      hasChangeInText ||
      hasInit || hasInitResp || hasPlanUp || hasChainUp ||
      (actionMatches.length >= 2 && (['progressed', 'completed', 'shifted', 'blocked'].includes(outcome) || doingChanged || locChanged))
    ) {
      action += 1;
    }
  }
  if (action === 0) issues.push('正文未体现具体实质行动（仅日常空转、空洞对话或停留在口头计划）');

  // 3. Change (0-2): strictly requires prose-grounded outcome/change evidence + no-change contradiction guard
  const noChangeContradiction = proseAdmitsNoChange && outcome !== 'blocked' && !validJustifiedWait;
  let change = 0;
  if (validJustifiedWait || isQuietRoutine) {
    change = (hasChangeInText && !noChangeContradiction) ? 2 : 1;
  } else if (!isHollowProse && hasConcreteActionInText && !noChangeContradiction) {
    const structChange = doingChanged || locChanged || hasPlanUp || hasRelSig || hasKnowledge || hasLastChange || hasInit || hasChainUp || outcome === 'blocked' || outcome === 'completed' || outcome === 'shifted';
    if (hasChangeInText) change += 1;
    if (hasChangeInText && (structChange || changeMatches.length >= 2)) {
      change += 1;
    }
  }
  if (noChangeContradiction) {
    issues.push('正文表明行动未带来任何实际变化或结果落空，不可判定为有效推进');
  } else if (change === 0) {
    issues.push('目标、处境、计划或人物关系在正文中未产生实际结果变化');
  }

  // 4. Causality & Freshness (0-2)
  let causality = 0;
  if (validJustifiedWait || isQuietRoutine) {
    causality = (prevOverlap < 0.28 && !(chatOverlap >= 0.38 && !hasInit && !hasPlanUp && !hasLastChange)) ? 2 : 1;
  } else if (!isHollowProse) {
    if (hasCausalInText) causality += 1;
    if (charCount >= 60 && prevOverlap < 0.28 && !(chatOverlap >= 0.38 && !hasInit && !hasPlanUp && !hasLastChange)) {
      if (hasConcreteActionInText && hasChangeInText) causality += 1;
      else if (hasConcreteActionInText && (hasInit || hasPlanUp || hasLastChange)) causality += 1;
    }
  }
  if (prevOverlap >= 0.28) {
    causality = Math.max(0, causality - 1);
    issues.push('与上一篇幕后存在明显重复，请只写新时间窗口内的增量进展');
  }
  if (chatOverlap >= 0.38 && !hasInit && !hasPlanUp && !hasLastChange) {
    issues.push('过度复述正文已演场景，请聚焦正文镜头外的私下行动与后续');
  }

  // 5. Continuity & Time-Span Proportionality (0-2)
  let continuity = 0;
  if (validJustifiedWait || isQuietRoutine || (!isHollowProse && (hasNextAction || hasInit || hasChainUp || hasPlanUp || (['progressed', 'completed', 'shifted'].includes(outcome) && doingChanged)))) {
    continuity += 1;
  }
  if (charCount >= effectiveMinChars && !isHollowProse) {
    continuity += 1;
  } else if ((tierInfo.tier === 'hours' || tierInfo.tier === 'unknown') && charCount >= 60 && (validJustifiedWait || isQuietRoutine || (!isHollowProse && outcome !== 'routine' && hasConcreteActionInText))) {
    continuity += 1;
  } else if (charCount < effectiveMinChars) {
    issues.push(`当前时间跨度（${tierInfo.label}）建议 ${tierInfo.targetRange}，实写 ${charCount} 字偏短`);
  }

  const nextStepText = String(su.nextStep || arcUp.nextAction || '').trim();
  const prevDoingText = String(ctx.prevDoing || '').trim();
  const nextRepeatsPrev = Boolean(nextStepText && prevDoingText && nextStepText === prevDoingText && !validJustifiedWait);
  if (nextRepeatsPrev && continuity > 1) {
    continuity = 1;
    issues.push('下一步行动与上一轮状态完全重复，缺少承接本次结果的新推进');
  }
  const score = agency + action + change + causality + continuity;
  const consistency = {
    actionGrounded: (validJustifiedWait || isQuietRoutine) ? true : (hasConcreteActionInText && !isHollowProse),
    outcomeGrounded: (validJustifiedWait || isQuietRoutine) ? true : (hasChangeInText && !noChangeContradiction),
    stateAligned: (validJustifiedWait || isQuietRoutine) ? true : Boolean(doingChanged || locChanged || hasPlanUp || hasRelSig || hasLastChange || hasInit || hasChainUp || outcome === 'blocked'),
    continuityAligned: hasNextAction && !nextRepeatsPrev,
    causalityAligned: (validJustifiedWait || isQuietRoutine) ? prevOverlap < 0.28 : (hasCausalInText && !noChangeContradiction && prevOverlap < 0.28),
  };
  const severeMultiDayShort = ['multi_day', 'week', 'long_term'].includes(tierInfo.tier) && charCount < Math.round(effectiveMinChars * 0.65);
  const grade = score >= 8 ? 'high' : (score >= 6 ? 'normal' : (score >= 4 ? 'needs_polish' : 'low'));
  const needsRewrite = charCount < 60 || score <= 5 || severeMultiDayShort || isHollowProse || noChangeContradiction || jsonNarrativeMismatch;

  return {
    score,
    grade,
    dimensions: { agency, action, change, causality, continuity },
    consistency,
    issues,
    skipped: false,
    isQuietRoutine,
    needsRewrite,
    jsonNarrativeMismatch,
    charCount,
    minChars: effectiveMinChars,
    timeTier: tierInfo.tier,
    timeTierLabel: tierInfo.label,
    targetRange: tierInfo.targetRange,
    prevOverlap: Math.round(prevOverlap * 100),
  };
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
  const targetLoc = target?.state?.location || '';
  const allActive = (w.entities || []).filter(e => {
    if (!isCharacterEntity(e) || e.status !== 'active') return false;
    if (e.id === target.id || isPlayerEntity(e, w)) return true;
    const eVis = resolveVisibility(e.visibility || e.worldVisibility || 'public', 'public');
    if (eVis === 'private' || eVis === 'owner' || e.unseen === true) return false;
    return true;
  });
  return allActive.map(e => {
    const isSelfOrPlayer = e.id === target.id || isPlayerEntity(e, w);
    const eVis = resolveVisibility(e.visibility || e.worldVisibility || 'public', 'public');
    const canSeeDetail = isSelfOrPlayer || eVis === 'public' || (eVis === 'local' && isSameScopeLocation(targetLoc, e.state?.location || ''));
    return {
      name: e.name,
      isPlayer: isPlayerEntity(e, w),
      isTarget: e.id === target.id,
      role: e.identity?.storyRole || '',
      location: canSeeDetail ? (e.state?.location || '未知') : '',
      doing: canSeeDetail ? (e.state?.doing || '') : '',
      mood: canSeeDetail ? (e.state?.mood || '平静') : '',
      attire: canSeeDetail ? (e.state?.attire || '') : '',
      publicGoal: canSeeDetail ? (e.state?.publicGoal || e.state?.goal || '') : '',
      relationshipWithTarget: (target.relationships || []).find(r => isSameActorIdentity(r.targetId, r.target, e.id, e.name))?.standing || '',
    };
  });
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
    const w = getWorld();
    const wp = w?.meta?.worldPremise;
    if (wp && typeof wp === 'object' && (wp.primaryGenre || wp.coreConflictOrTheme || (wp.genreTone?.length) || (wp.worldRules?.length))) {
      const n = normalizeWorldPremise(wp);
      const parts = [];
      if (n.primaryGenre) {
        const sub = n.subGenres.map(g => GENRE_LABELS[g] || g).join(' / ');
        parts.push(`【主题材】${GENRE_LABELS[n.primaryGenre] || n.primaryGenre}${sub ? `（副：${sub}）` : ''}`);
      }
      if (n.excludedGenres.length) parts.push(`【明确排除】${n.excludedGenres.map(g => GENRE_LABELS[g] || g).join('、')}`);
      if (n.genreTone.length) parts.push(`【题材基调】${n.genreTone.join(' / ')}`);
      if (n.coreConflictOrTheme) parts.push(`【世界主轴】${n.coreConflictOrTheme}`);
      if (n.protagonistDynamic) parts.push(`【主角定位】${n.protagonistDynamic}`);
      if (n.worldRules.length) parts.push(`【核心规则】${n.worldRules.join('；')}`);
      if (n.factionsOrPowerMap.length) parts.push(`【格局阵营】${n.factionsOrPowerMap.join('；')}`);
      return parts.join('\n').slice(0, 900);
    }
    const scope = scanCharacters();
    const first = scope?.cards?.[0];
    if (!first) return '';
    const parts = [
      first.fields?.description || first.description,
      first.fields?.scenario || first.scenario,
      first.fields?.systemPrompt || first.systemPrompt || '',
    ].filter(Boolean);
    const wbEntries = getCachedExternalWorldbookEntries(first);
    if (Array.isArray(wbEntries) && wbEntries.length) {
      const pinned = wbEntries
        .filter(e => isLoreEntryEnabled(e) && (e.constant || e.content))
        .sort((a, b) => (b.constant ? 1 : 0) - (a.constant ? 1 : 0))
        .slice(0, 4)
        .map(e => String(e.content || '').trim().slice(0, 180))
        .filter(Boolean);
      if (pinned.length) parts.push('【世界书要点】' + pinned.join(' | '));
    }
    return parts.join('\n').slice(0, 1100);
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
    const aToB = pi.fromId === a.id && isSameActorIdentity(pi.targetId, pi.targetName, b.id, b.name);
    const bToA = pi.fromId === b.id && isSameActorIdentity(pi.targetId, pi.targetName, a.id, a.name);
    if (aToB || bToA) { score += 10; break; }
  }
  // 2. Same known location (+5)
  const locA = String(a.state?.location || '').trim();
  const locB = String(b.state?.location || '').trim();
  if (locA && locB && locA !== '未知' && locA === locB) score += 5;
  // 3. Direct relationship (+4)
  const relAB = (a.relationships || []).some(r => isSameActorIdentity(r.targetId, r.target, b.id, b.name))
    || (b.relationships || []).some(r => isSameActorIdentity(r.targetId, r.target, a.id, a.name));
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
  let bypassedIdSet = new Set();
  // B3 + B4: monotonic theater clock independent of w.tick so NPC-only runs still expire initiatives and lift bypass cooldowns
  w.meta ||= {};
  const theaterClock = getNextTheaterClock(w);
  w.pendingInitiatives = Array.isArray(w.pendingInitiatives) ? w.pendingInitiatives : [];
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
    const enablePendingBypass = isPendingBypassEnabled(ts);
    const picked = selectActiveTargetNpcs(w, {
      coreOnly: coreOnlyNpc,
      scopeMode: npcScopeMode,
      strictCore: npcScopeMode === 'core',
      fallbackRecentText: recentChatText,
      recentMessages: allVisible.slice(-6),
      maxFallback: ts.maxAutoFallbackChars || 4,
    });
    const pickedIds = new Set(picked.list.map(x => x.id));
    const pendingExtras = (npcScopeMode === 'core' && enablePendingBypass)
      ? (w.entities || [])
          .filter(ent => isCharacterEntity(ent) && ent.status === 'active' && !isPlayerEntity(ent, w) && !pickedIds.has(ent.id))
          .map(ent => {
            if ((Number(ent.bypassCooldownUntilTick) || 0) > theaterClock) return null;
            const waiting = (w.pendingInitiatives || []).filter(pi =>
              isInitiativeActiveAt(pi, theaterClock, 2) &&
              (Number(pi.cascadeDepth) || 0) < 1 &&
              pi.fromId !== ent.id &&
              isSameActorIdentity(pi.targetId, pi.targetName, ent.id, ent.name)
            );
            if (!waiting.length) return null;
            const oldestAt = Math.min(...waiting.map(pi => Date.parse(pi.at || '') || Number(pi.at || 0) || 0));
            return { ent, oldestAt };
          })
          .filter(Boolean)
          .sort((a, b) => a.oldestAt - b.oldestAt)
          .slice(0, 2)
          .map(x => x.ent)
      : [];
    bypassedIdSet = new Set(pendingExtras.map(x => x.id));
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
  const wfTaskId = taskId || createTaskId('npc-theater');
  if (!w.meta?.worldPremise?.primaryGenre && !w.meta?.worldPremise?.userLocked) {
    try {
      const draftWorld = { meta: { ...(w.meta || {}), worldPremise: normalizeWorldPremise(w.meta?.worldPremise || {}) } };
      const wpRes = await ensureWorldPremise(draftWorld, {
        chatKey: w.meta?.chatId || 'default',
        mode: 'scan-fast',
        taskId: wfTaskId,
        priority,
      });
      // O2: persist newly computed heuristic premise cleanly inside lock
      if (wpRes?.action === 'heuristic_short_circuit' && wpRes.premise) {
        await withWorldCommitLock(async () => {
          const liveW = getWorld();
          if (liveW && !liveW.meta?.worldPremise?.primaryGenre && !liveW.meta?.worldPremise?.userLocked) {
            liveW.meta ||= {};
            liveW.meta.worldPremise = clone(wpRes.premise);
            liveW.meta.worldPremiseStale = false;
            await saveWorld();
          }
        });
      }
    } catch { /* non-blocking heuristic fallback */ }
  }
  const worldview = extractWorldviewSummary();
  const assets = buildWorldAssetsContext(w);
  const globalDirectives = getBackendGlobalDirectives(w);
  const directorRouting = resolveStageRouting(w, '');
  const localAvoidanceAnchors = selectLocalAvoidanceAnchors(w, Math.max(0, (chatMessages()?.length || 1) - 1));
  const { apiOverride, isDedicated, model } = getEffectiveNpcApi();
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
    const rank = (x) => (x.status === 'pending' ? 3 : x.status === 'delivered_unresolved' ? 2 : (x.status === 'expired_ignored' && !x.initiatorNotified) ? 1.5 : x.status === 'delivered' ? 1 : 0);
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
  // Shared v4.0.1 momentum & direction context builder for BOTH batch and step paths (B1 + lazy legacy backfill)
  const buildMomentumPromptContext = (ent, worldRef) => {
    const curPacing = getEffectivePacing(worldRef, getSettings());
    const opp = computeSpatialOpportunity(ent, worldRef.entities || []);
    const esc = buildEscalationHint(ent, curPacing, opp);
    const legacyGoal = String(ent.masterGoal?.summary || ent.personalArc?.coreGoal || ent.state?.publicGoal || ent.state?.goal || '').trim();
    const mgOut = ent.masterGoal?.summary
      ? ent.masterGoal
      : (legacyGoal ? { ...(ent.masterGoal || {}), summary: legacyGoal.slice(0, 200), status: ent.masterGoal?.status || 'active', progress: Number(ent.masterGoal?.progress) || 0, _inferredFromLegacy: true } : null);
    return {
      stagnantTicks: Number(ent.stagnantTicks) || 0,
      prepStreak: Number(ent.prepStreak) || 0,
      consecutiveWaitTicks: Number(ent.consecutiveWaitTicks) || 0,
      waitingTicks: Number(ent.waitingTicks) || 0,
      ...(mgOut ? { masterGoal: mgOut } : {}),
      opportunity: opp,
      coLocatedActors: buildCoLocatedActors(ent, worldRef.entities || []),
      ...(esc ? { escalationAlert: esc } : {}),
    };
  };
  // O1 (Phase 2): Single-NPC escalationRetry (decoupled from quality.polish, max 1 retry per NPC, routed through callModel)
  const maybeRunEscalationRetry = async (ent, rawOut, { pacing, opportunity, hasStructuralChange = false } = {}) => {
    const esc = buildEscalationHint(ent, pacing, opportunity);
    if (!esc) return rawOut;
    const verdict = verifyCommitEvidence(rawOut, { hasStructuralChange, actionOutcome: rawOut?.actionOutcome || 'routine' });
    if (verdict.effectiveStepKind !== 'prep' && rawOut?.actionOutcome !== 'waiting_with_reason') return rawOut;
    try {
      assertTaskNotAborted(wfTaskId);
      const retrySys = `你是 ORIGIN 幕后节奏升级补救器。该角色已触发硬指令：${esc}。请仅在保留角色人设与时间锚点前提下，将以下草稿改写为可落地的实质一步（approach 或 commit，必须输出真实动作/互动/状态变化，禁纯心理计划）；严禁修改原草稿的 perception、awareActors 与 endTimeLabel。输出与原草稿相同结构的单个合法 JSON 对象。`;
      const retryOut = await callModel('npc-escalation-retry', [
        { role: 'system', content: retrySys },
        { role: 'user', content: JSON.stringify({ name: ent.name, draft: rawOut }) },
      ], {
        apiOverride,
        circuitScope: scope,
        maxTokens: Math.min(2800, Math.max(800, Number(getSettings().npcApi?.maxTokens || getSettings().api?.maxTokens || 2400))),
        temperature: 0.75,
        target: `${ent.name}#esc-retry`,
        taskId: wfTaskId,
        priority,
        telemetry,
      });
      if (retryOut && typeof retryOut === 'object' && retryOut.narrative) {
        return {
          ...rawOut,
          ...retryOut,
          perception: rawOut.perception || retryOut.perception,
          awareActors: (() => {
            const merged = [...new Set([
              ...(Array.isArray(rawOut.awareActors) ? rawOut.awareActors : []),
              ...(Array.isArray(retryOut.awareActors) ? retryOut.awareActors : []),
            ].map(x => String(x || '').trim()).filter(Boolean))];
            if (rawOut.perception === 'unseen') {
              const playerNames = new Set((w.entities || []).filter(x => isPlayerEntity(x, w)).flatMap(x => [x.name, ...(Array.isArray(x.aliases) ? x.aliases : [])]).filter(Boolean));
              playerNames.add('玩家');
              playerNames.add('主角');
              return merged.filter(n => !playerNames.has(n));
            }
            return merged;
          })(),
          endTimeLabel: rawOut.endTimeLabel || retryOut.endTimeLabel,
          _escalationRetried: true,
        };
      }
    } catch (retryErr) {
      if (retryErr?.code === 'ABORTED' || isTaskAborted(wfTaskId)) throw retryErr;
    }
    return rawOut;
  };
    // B6: Surface unnotified expired_ignored initiatives back to their initiator
  const buildUnansweredInitiatives = (worldRef, ent) => {
    return (worldRef.pendingInitiatives || [])
      .filter(pi => {
        if (!pi || pi.initiatorNotified || !isSameActorIdentity(ent.id, ent.name, pi.fromId, pi.fromName)) return false;
        if (pi.status === 'expired_ignored') return true;
        return (pi.status === 'pending' || pi.status === 'delivered_unresolved') && !isInitiativeActiveAt(pi, theaterClock, 2);
      })
      .slice(-3)
      .map(pi => ({
        id: pi.sourceLogId || pi.id,
        initiativeId: pi.id,
        entityId: pi.targetId || '',
        entityName: pi.targetName || '对方',
        timeSpan: pi.timeSpan || '',
        relation: 'unanswered_initiative',
        directedToYou: true,
        action: pi.action || 'contact',
        summary: `你此前向「${pi.targetName || '对方'}」发起的互动（${clean(pi.observableSignal || pi.action || '', 80)}）已过期未获回应。`,
      }));
  };
  // Safe unique entity resolver: exact ID match when id is provided; otherwise require a UNIQUE name/alias match (never misbind duplicate names!)
  const findUniqueEntityByRef = (entities, ref, { id = '', filter = null } = {}) => {
    const list = Array.isArray(entities) ? entities : [];
    const filtered = filter ? list.filter(filter) : list;
    const cid = String(id || '').trim();
    if (cid) return filtered.find(x => x?.id === cid) || null;
    const r = String(ref || '').trim();
    if (!r) return null;
    const exactId = filtered.find(x => x?.id === r);
    if (exactId) return exactId;
    const matches = filtered.filter(x => matchEntityRef(x, r));
    return matches.length === 1 ? matches[0] : null;
  };
  const findNpcByRef = (ref) => findUniqueEntityByRef(w.entities, ref, { filter: x => isCharacterEntity(x) });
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
  // O1 (Phase 2): Identify at most 1 co-located strong pair for Phase 1 -> Phase 2 ordering (zero hiddenMotive leak)
  const relayPair = useSmartBatch ? findCoLocatedRelayPair(orderedTargets, w) : null;
  if (relayPair && orderedTargets.length >= 2) {
    const initIdx = orderedTargets.findIndex(x => x.id === relayPair.initiatorId);
    const recvIdx = orderedTargets.findIndex(x => x.id === relayPair.receiverId);
    if (initIdx > recvIdx && recvIdx >= 0) {
      const [initEnt] = orderedTargets.splice(initIdx, 1);
      orderedTargets.splice(recvIdx, 0, initEnt);
    }
  }
  const sameBatchEvents = [];

  // Shared v3.8.2 targeted single-NPC quality polish (at most 1 retry per NPC; never re-runs whole batch)
  const polishNpcNarrativeOnce = async ({ entityName, out, evalCtx, initialQuality, prevSelfSummary = '' }) => {
    let bestOut = out;
    let bestQuality = initialQuality;
    let expandedRetry = false;
    if (!getSettings()?.quality?.polish || initialQuality?.skipped || !initialQuality?.needsRewrite) return { out: bestOut, quality: bestQuality, expandedRetry };
    try {
      assertTaskNotAborted(wfTaskId);
      const tier = evalCtx.timeTier;
      const expOut = await callModel('npc-theater-expand', [
        {
          role: 'system',
          content: `你是 ORIGIN 的「NPC 幕后定向扩写与剧情质检修正器」。当前草稿未达标，请在不违背既定时间窗口、结尾锚点与信息隔离的前提下，针对问题进行**实质剧情扩写**（严禁靠洗漱穿衣吃饭、环境景物堆砌、重复上篇或复述正文凑字数，严禁以“眼底掠过锋芒/绝不认输”式空洞立Flag收尾）。
要求：
1. 按时间跨度分段展开：${tier.stageGuidance}（参考篇幅 ${tier.targetRange}，以实际剧情复杂度为准）。
2. 补齐行动闭环：明确目标/困境 → 具体行动或人物交锋 → 实际结果（成功/受阻/转折/合理等待原因） → 留给下一轮的具体后续。
3. 只输出单个合法 JSON 对象：{"narrative":"修正后的完整第三人称幕后正文","actionOutcome":"progressed|blocked|shifted|completed|waiting_with_reason|routine","waitReason":"","stateUpdate":{"doing":"","mood":"","location":"","nextStep":""},"personalArcUpdate":{"coreGoal":"","currentPursuit":"","dilemma":"","privateDesire":"","lastChange":"","lastOutcome":"","nextAction":"","clearFields":[]}}`,
        },
        {
          role: 'user',
          content: compactJson({
            npc: entityName,
            timeSpan: out.timeSpan || `${evalCtx.windowStart} → ${evalCtx.endTimeLabel || ''}`,
            timeTier: { label: tier.label, targetRange: tier.targetRange, stageGuidance: tier.stageGuidance },
            qualityIssues: initialQuality.issues,
            prevSelfSummaryNoRepeat: prevSelfSummary || undefined,
            perception: out.perception || 'unseen',
            goal: out.goal || '',
            motive: out.motive || '',
            schemes: out.schemes || '',
            draft: clean(out.narrative || '', 3000),
          }),
        },
      ], {
        apiOverride,
        circuitScope: scope,
        temperature: 0.78,
        maxTokens: Math.min(Math.max(256, Number(apiOverride?.maxTokens) || 5000), Math.max(2200, tier.maxTokensPerNpc || 2200)),
        target: `${entityName}-polish`,
        taskId: wfTaskId,
        priority,
        truncationRetry: false,
        telemetry,
      });
      const expNarrative = clean(expOut?.narrative || '', 4800);
      if (expNarrative) {
        const candidate = {
          ...out,
          narrative: expNarrative,
          actionOutcome: ['progressed', 'blocked', 'shifted', 'completed', 'waiting_with_reason', 'routine'].includes(expOut?.actionOutcome)
            ? expOut.actionOutcome
            : out.actionOutcome,
          waitReason: clean(expOut?.waitReason || out.waitReason || '', 160),
          stateUpdate: (() => {
            const merged = { ...(out.stateUpdate || {}) };
            if (expOut?.stateUpdate && typeof expOut.stateUpdate === 'object') {
              for (const [k, v] of Object.entries(expOut.stateUpdate)) {
                if (v !== '' && v !== null && v !== undefined) merged[k] = v;
              }
            }
            return merged;
          })(),
          personalArcUpdate: (() => {
            const merged = { ...(out.personalArcUpdate || {}) };
            if (expOut?.personalArcUpdate && typeof expOut.personalArcUpdate === 'object') {
              for (const [k, v] of Object.entries(expOut.personalArcUpdate)) {
                if (v !== '' && v !== null && v !== undefined) merged[k] = v;
              }
            }
            return merged;
          })(),
        };
        const candQuality = evaluateNarrativeQuality(candidate, evalCtx);
        if (candQuality.score > bestQuality.score || (candQuality.score === bestQuality.score && candQuality.charCount > bestQuality.charCount)) {
          bestOut = candidate;
          bestQuality = candQuality;
          expandedRetry = true;
        }
      }
    } catch (expErr) {
      if (expErr?.code === 'ABORTED' || isTaskAborted(wfTaskId)) throw expErr;
      /* keep original result & mark quality flag without infinite retries */
    }
    return { out: bestOut, quality: bestQuality, expandedRetry };
  };

  // Shared v3.8.2 personalArc + relationChains + major backstage event commit helper
  const syncPersonalAndChainState = (targetW, ent, out, logEntry, { tickVal, floorVal, selfInits = [], respMap = null }) => {
    const arcPatch = out?.personalArcUpdate && typeof out.personalArcUpdate === 'object' ? { ...out.personalArcUpdate } : {};
    if (!arcPatch.currentPursuit && (logEntry.goal || ent.state?.publicGoal)) {
      arcPatch.currentPursuit = logEntry.goal || ent.state?.publicGoal;
    }
    if (!arcPatch.nextAction && ent.state?.nextStep) {
      arcPatch.nextAction = ent.state.nextStep;
    }
    if (!arcPatch.lastChange && logEntry.actionOutcome !== 'routine') {
      arcPatch.lastChange = clean(out?.planProgress?.reason || logEntry.stateSnapshot || '', 200);
    }
    if (!arcPatch.lastOutcome) {
      arcPatch.lastOutcome = logEntry.actionOutcome === 'waiting_with_reason' && logEntry.waitReason
        ? `暂缓等待：${logEntry.waitReason}`
        : clean(`${logEntry.actionOutcome}：${logEntry.stateSnapshot || logEntry.goal || ''}`, 180);
    }
    syncPersonalArc(ent, arcPatch, { tick: tickVal, fallbackOutcome: logEntry.actionOutcome, actionOutcome: logEntry.actionOutcome });

    // Record newly initiated interactions into continuous relationChains (initiatorGoal kept private to initiator!)
    for (const ix of logEntry.initiatedInteractions || []) {
      const tgtEnt = findUniqueEntityByRef(targetW.entities, ix.target, { id: ix.targetId, filter: x => x.status !== 'dead' });
      upsertRelationChain(targetW, {
        actorId: ent.id,
        actorName: ent.name,
        initiatorId: ent.id,
        initiatorName: ent.name,
        targetId: tgtEnt?.id || '',
        targetName: tgtEnt?.name || ix.target,
        action: ix.action,
        cause: ix.observableSignal,
        initiatorGoal: ix.intent || logEntry.goal || '',
        observableSignal: ix.observableSignal,
        actorRole: 'initiator',
        targetReaction: 'pending',
        initiatorFollowUp: clean(ent.state?.nextStep || arcPatch.nextAction || '', 160),
        visibility: ['private', 'participants', 'local', 'public'].includes(ix.visibility) ? ix.visibility : 'participants',
        scopeLocation: clean(ent.state?.location || '', 60),
        status: 'active',
        floor: floorVal,
        tick: tickVal,
      });
    }

    // Update existing relationChains when this NPC responds to incoming initiatives
    if (respMap && respMap.size) {
      for (const pi of selfInits) {
        const ir = respMap.get(pi.id);
        if (!ir || !ir.reaction) continue;
        upsertRelationChain(targetW, {
          actorId: ent.id,
          actorName: ent.name,
          initiatorId: pi.fromId || '',
          initiatorName: pi.fromName || '',
          targetId: ent.id,
          targetName: ent.name,
          action: pi.action || 'contact',
          observableSignal: pi.observableSignal || '',
          actorRole: 'target',
          targetReaction: ir.reaction,
          actualOutcome: clean(ir.note || logEntry.stateSnapshot || '', 200),
          relationImpact: clean(ir.relationImpact || '', 140),
          targetFollowUp: clean(ir.followUp || ent.state?.nextStep || '', 160),
          sharedFollowUp: clean(ir.sharedFollowUp || '', 160),
          status: ir.reaction === 'ignore' ? 'resolved' : (ir.reaction === 'reject' ? 'shifted' : 'active'),
          floor: floorVal,
          tick: tickVal,
        });
      }
    }

    // Explicit model-reported relationChainUpdates
    for (const rcu of Array.isArray(out?.relationChainUpdates) ? out.relationChainUpdates.slice(0, 3) : []) {
      if (!rcu || (!rcu.chainId && !rcu.counterpart)) continue;
      const other = (rcu.counterpart || rcu.counterpartId)
        ? findUniqueEntityByRef(targetW.entities, rcu.counterpart, { id: rcu.counterpartId, filter: x => x.status !== 'dead' })
        : null;
      const existingChain = (targetW.relationChains || []).find(c =>
        (rcu.chainId && c.id === rcu.chainId) ||
        (other && ((isSameActorIdentity(c.initiatorId, c.initiatorName, ent.id, ent.name) && isSameActorIdentity(c.targetId, c.targetName, other.id, other.name)) ||
                   (isSameActorIdentity(c.targetId, c.targetName, ent.id, ent.name) && isSameActorIdentity(c.initiatorId, c.initiatorName, other.id, other.name))))
      );
      const isTargetRole = Boolean(
        existingChain &&
        isSameActorIdentity(existingChain.targetId, existingChain.targetName, ent.id, ent.name) &&
        !isSameActorIdentity(existingChain.initiatorId, existingChain.initiatorName, ent.id, ent.name)
      );
      upsertRelationChain(targetW, {
        actorId: ent.id,
        actorName: ent.name,
        chainId: rcu.chainId || existingChain?.id || '',
        initiatorId: isTargetRole ? existingChain.initiatorId : ent.id,
        initiatorName: isTargetRole ? existingChain.initiatorName : ent.name,
        targetId: isTargetRole ? ent.id : (other?.id || ''),
        targetName: isTargetRole ? ent.name : (other?.name || rcu.counterpart || ''),
        cause: rcu.cause || '',
        initiatorGoal: isTargetRole ? '' : (rcu.initiatorGoal || ''),
        actorRole: isTargetRole ? 'target' : 'initiator',
        action: rcu.action || existingChain?.action || '',
        targetReaction: rcu.targetReaction || '',
        actualOutcome: rcu.actualOutcome || '',
        relationImpact: rcu.relationImpact || '',
        initiatorFollowUp: isTargetRole ? '' : (rcu.initiatorFollowUp || rcu.followUp || ''),
        targetFollowUp: isTargetRole ? (rcu.targetFollowUp || rcu.followUp || '') : '',
        sharedFollowUp: rcu.sharedFollowUp || '',
        visibility: rcu.visibility,
        status: rcu.status || 'active',
        floor: floorVal,
        tick: tickVal,
      });
    }

    // Record concrete backstage milestones or clear state/interaction outcomes into w.events (respecting strict privacy!)
    let majorTitle = clean(out?.worldEvent?.title || (out?.planProgress?.status === 'completed' ? `${ent.name}完成计划：${out.planProgress.title || ''}` : ''), 100);
    let majorDetail = clean(out?.worldEvent?.detail || (out?.planProgress?.status === 'completed' ? (out.planProgress.reason || logEntry.stateSnapshot || '') : ''), 260);
    const isExplicitWorldEvent = Boolean(out?.worldEvent?.title && out?.worldEvent?.detail);
    if (!majorTitle || !majorDetail) {
      const firstIx = Array.isArray(logEntry.initiatedInteractions) && logEntry.initiatedInteractions.length ? logEntry.initiatedInteractions[0] : null;
      if (firstIx && (firstIx.target || firstIx.summary || firstIx.content)) {
        majorTitle = clean(`${ent.name}向${firstIx.target || '他人'}发起${firstIx.kind || '幕后互动'}`, 100);
        majorDetail = clean(firstIx.summary || firstIx.content || logEntry.stateSnapshot || logEntry.goal || '', 260);
      } else if (['progressed', 'completed', 'shifted'].includes(logEntry.actionOutcome) && (logEntry.stateSnapshot || logEntry.goal) && (ent.state?.doing || ent.state?.location)) {
        const shortAction = clean(logEntry.goal || ent.state?.doing || '', 42);
        majorTitle = clean(`${ent.name}幕后进展：${shortAction}`, 100);
        majorDetail = clean(logEntry.stateSnapshot || ent.state?.doing || logEntry.goal || '', 260);
      }
    }
    if (majorTitle && majorDetail) {
      targetW.events ||= [];
      const dupEv = targetW.events.some(ev => ev && (ev.title === majorTitle || (ev.sourceLogId && ev.sourceLogId === logEntry.id)) && Number(ev.floor) === floorVal);
      if (!dupEv) {
        targetW.seq ||= { commitment: 0, event: 0, entity: 0 };
        targetW.seq.event = (Number(targetW.seq.event) || 0) + 1;
        const evVis = ['public', 'local', 'private'].includes(logEntry.worldVisibility) ? logEntry.worldVisibility : 'private';
        const evNarrLevel = evVis === 'private' ? 'db_only' : (isExplicitWorldEvent ? 'delay' : 'db_only');
        targetW.events.push({
          id: `E${targetW.seq.event}`,
          title: majorTitle,
          description: majorDetail,
          detail: majorDetail,
          participants: Array.from(new Set([ent.name, ...(logEntry.affectedActors || [])])).slice(0, 6),
          visibility: evVis,
          narrativeLevel: evNarrLevel,
          ...(evVis === 'local' && ent.state?.location ? { scopeLocation: clean(ent.state.location, 60) } : {}),
          cause: clean(out?.worldEvent?.cause || logEntry.goal || '幕后自主行动', 140),
          source: 'npc-theater',
          sourceLogId: logEntry.id,
          floor: floorVal,
          tick: tickVal,
          at: now(),
        });
      }
    }
  };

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
        isInitiativeActiveAt(pi, theaterClock, 2) &&
        isSameActorIdentity(e.id, e.name, pi.targetId, pi.targetName) &&
        pi.fromId !== e.id
      );

      const recentOtherBackstage = [];
      const incomingLogIds = new Set();
      const batchExpiredCards = buildUnansweredInitiatives(w, e);
      for (const ui of batchExpiredCards) recentOtherBackstage.push(ui);
      for (const pi of selfPendingInits.slice(0, 6)) {
        if (pi.sourceLogId) incomingLogIds.add(pi.sourceLogId);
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
        // CRITICAL: Never leak deceptive initiator's private l.narrative when already delivered via incoming_initiative!
        if (incomingLogIds.has(l.id)) continue;
        const initHit = Array.isArray(l.initiatedInteractions)
          ? l.initiatedInteractions.find(ix => ix?.target && ix?.observableSignal && isSameActorIdentity(e.id, e.name, ix.targetId || '', ix.target))
          : null;
        if (initHit) {
          recentOtherBackstage.push({
            id: l.id,
            entityId: l.entityId,
            entityName: l.entityName,
            timeSpan: l.timeSpan,
            relation: 'incoming_initiative',
            directedToYou: true,
            action: initHit.action || 'contact',
            summary: clean(initHit.observableSignal, 180),
          });
          continue;
        }
        const aware = (l.awareActors || []).some(r => matchEntityRef(e, r));
        const isPub = l.worldVisibility === 'public';
        const isExactLocal = l.worldVisibility === 'local' && isSameScopeLocation(e.state?.location, l.stateUpdate?.location || l.scopeLocation || '');
        const isZoneLocal = !isExactLocal && l.worldVisibility === 'local' && isSameLocationZone(e.state?.location, l.stateUpdate?.location || l.scopeLocation || '');
        const isLocalVisible = isExactLocal || isZoneLocal;
        if (!aware && !isPub && !isLocalVisible) continue;
        recentOtherBackstage.push({
          id: l.id,
          entityId: l.entityId,
          entityName: l.entityName,
          timeSpan: l.timeSpan,
          relation: aware ? 'aware' : (isLocalVisible ? 'local' : 'public'),
          directedToYou: aware,
          summary: clean(aware ? l.narrative : (isZoneLocal ? `[同区传闻] ${l.stateSnapshot || ''}` : (l.stateSnapshot || l.narrative)), aware ? 240 : (isZoneLocal ? 100 : 140)),
        });
      }

      const activePlans = (Array.isArray(w.plans) ? w.plans : [])
        .filter(p => (p.status === 'active' || p.status === 'blocked') && canEntitySeePlan(e, p, { world: w, allowPrivate: true }))
        .slice(0, 6)
        .map(p => ({ id: p.id, title: p.title, status: p.status, progress: Math.round(Number(p.progress) || 0), nextStep: p.nextStep || '' }));
      const openCommitments = (Array.isArray(w.commitments) ? w.commitments : [])
        .filter(c => (c.status === 'active' || c.status === 'delayed') && canEntitySeeCommitment(e, c, { world: w, allowPrivate: true }))
        .slice(0, 6)
        .map(c => ({ id: c.id, owner: c.ownerName, partner: c.partnerName, content: c.content }));

      const fingerprint = fnv1a32(JSON.stringify({
        e: e.id, floor, swipe: anchorSwipe,
        msg: latestEndingAnchor.slice(-180),
        guide: backstageGuide, npcGuide,
        pacing: getEffectivePacing(w, getSettings()),
        masterGoalSummary: e.masterGoal?.summary || '',
        masterGoalProgress: Number(e.masterGoal?.progress) || 0,
        prepStreak: Number(e.prepStreak) || 0,
        consecutiveWaitTicks: Number(e.consecutiveWaitTicks) || 0,
        hints: hints.map(h => `${h.id}:${h.intensity}:${h.stage}`).join(','),
        inits: selfPendingInits.map(pi => `${pi.id}:${pi.status}`).join(','),
        expiredInits: batchExpiredCards.map(x => x.initiativeId).join(','),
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

      const estEndLabel = clean(w.meta?.latestWorldTime || '', 80);
      const timeTier = classifyTimeSpan(windowStart, estEndLabel, '', spanMsgs.length);
      const prevSelfNarrative = prevSelfLog?.narrative ? clean(prevSelfLog.narrative, 400) : '';
      const prevSelfSummary = prevSelfLog
        ? clean(`上篇(${prevSelfLog.timeSpan || ''})已写：${prevSelfLog.stateSnapshot || ''}｜${String(prevSelfLog.narrative || '').slice(0, 140)}`, 220)
        : '';
      const selfRelationChains = projectRelationChainsForNpc(w, e, 5);
      uncachedSnaps.push({
        entityId: e.id,
        entityName: e.name,
        entity: e,
        fingerprint,
        windowStart,
        prevFloor,
        estEndLabel,
        timeTier,
        prevSelfNarrative,
        prevSelfSummary,
        prevDoing: e.state?.doing || '',
        prevLocation: e.state?.location || '',
        npcGuide,
        hints: clone(hints),
        inSceneHint,
        roster: clone(roster),
        selfPendingInitIds: selfPendingInits.map(pi => pi.id),
        selfPendingInitsSnapshot: clone(selfPendingInits),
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
          ...(Object.values(e.personalArc || {}).some(v => typeof v === 'string' && v.trim()) ? { personalArc: Object.fromEntries(Object.entries(e.personalArc || {}).filter(([, v]) => typeof v === 'string' && v.trim())) } : {}),
          lastState: e.lastState || null,
          knownFacts: (e.knowledge || []).filter(k => canEntityKnow(e, k, { holderId: e.id, holderName: e.name })).slice(-10).map(k => ({ fact: k.fact, certainty: k.certainty })),
          relationships: (e.relationships || []).slice(-8),
          ...(selfRelationChains.length ? { relationChains: selfRelationChains } : {}),
          ...((() => { const ah = recallArchivedRelationChains(w, e, { maxItems: 3 }); return ah.length ? { archivedRelationHistory: ah } : {}; })()),
          activePlans,
          openCommitments,
          ...buildMomentumPromptContext(e, w),
        }),
      });
    }

    // Atomic single-NPC commit via deep-cloned draft (NEVER mutates live world on validation error!)
    const commitSingleNpcAtomically = async (snap, out, { quality = null, expandedRetry = false } = {}) => {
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
              visibility: ['private', 'participants', 'local', 'public'].includes(ix.visibility) ? ix.visibility : 'participants',
            }))
            .slice(0, 3)
        : [];
      const governingRule = (perception === 'in_scene') ? 'main_controls_npc' : 'npc_controls_main';
      const finalizedWin = finalizeTrustedWindow({
        windowStart: snap.windowStart,
        programEndLabel: snap.estEndLabel || w.meta?.latestWorldTime || '',
        modelEndLabel: out.endTimeLabel,
        modelTimeSpan: out.timeSpan,
        fallbackRoundLabel: `第 ${snap.chatRoundAnchor} 轮结束`,
      });
      const endTimeLabel = finalizedWin.endTimeLabel;
      const timeSpan = finalizedWin.timeSpan;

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
          profileMirror: liveW.meta?._profileMirror || null,
          worldPremise: liveW.meta?.worldPremise || null,
        };
        const draftW = cloneWorldForDraft(liveW);
        draftW.audit = Array.isArray(liveW.audit) ? clone(liveW.audit) : [];
        const de = (draftW.entities || []).find(x => x.id === snap.entityId);
        if (!de || de.status !== 'active') return;

        if (finalizedWin.canAdvanceGlobal) {
          draftW.meta ||= {};
          draftW.meta.latestWorldTime = endTimeLabel;
          draftW.meta.latestWorldTimeUpdatedAt = now();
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
          scopeLocation: clean(out.stateUpdate?.location || de.state?.location || '', 60),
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
          expandedRetry: Boolean(expandedRetry),
          quality: quality ? {
            score: quality.score,
            grade: quality.grade,
            skipped: Boolean(quality.skipped),
            skipReason: quality.skipReason || '',
            dimensions: quality.dimensions,
            issues: quality.issues.slice(0, 4),
            timeTier: quality.timeTier,
            timeTierLabel: quality.timeTierLabel,
            targetRange: quality.targetRange,
            rewritten: Boolean(expandedRetry),
          } : null,
          qualityFlag: quality && !quality.skipped && quality.score != null && quality.score <= 5 ? (quality.score <= 3 ? 'low_quality' : 'needs_polish') : '',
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
          const tgtEnt = findUniqueEntityByRef(draftW.entities, ix.target, { id: ix.targetId, filter: x => x.status !== 'dead' });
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
            visibility: ix.visibility || 'participants',
            sourceLogId: logEntry.id,
            timeSpan: logEntry.timeSpan,
            endTimeLabel: logEntry.endTimeLabel,
            createdFloor: floor,
            createdTick: theaterClock,
            cascadeDepth: bypassedIdSet.has(de.id) ? 1 : 0,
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
            isSameActorIdentity(de.id, de.name, p.ownerId, p.owner)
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
          } else if (ppTitle && !ownOpenPlans.some(p => String(p.title || '').trim() === ppTitle)) {
            const pVis = logEntry.worldVisibility === 'public' ? 'public' : 'private';
            const initStatus = ['active', 'blocked', 'completed'].includes(pp.status) ? pp.status : 'active';
            const rawDelta = Number(pp.delta);
            const initProg = initStatus === 'completed' ? 100 : (initStatus === 'blocked' ? 0 : (Number.isFinite(rawDelta) && rawDelta > 0 ? Math.max(5, Math.min(40, Math.round(rawDelta))) : 15));
            draftW.plans ||= [];
            draftW.plans.push({
              id: uid('plan'),
              ownerId: de.id,
              owner: de.name,
              title: clean(ppTitle, 120),
              nextStep: clean(de.state?.nextStep || out.personalArcUpdate?.nextAction || logEntry.stateSnapshot || '', 260),
              status: initStatus,
              progress: initProg,
              visibility: pVis,
              source: 'npc-theater',
              sourceLogId: logEntry.id,
              createdAt: now(),
              updatedAt: now(),
              history: [{ at: now(), tick: snap.worldTickAnchor, fromProgress: 0, toProgress: initProg, status: initStatus, reason: clean(pp.reason || logEntry.stateSnapshot || logEntry.goal || '幕后行动立项', 120), sourceLogId: logEntry.id }],
            });
            if (initStatus !== 'blocked') planMoved = true;
          }
        } else if (['progressed', 'shifted', 'blocked'].includes(logEntry.actionOutcome) && (logEntry.goal || de.state?.publicGoal) && (de.state?.nextStep || logEntry.stateSnapshot)) {
          const ownOpenPlans = (Array.isArray(draftW.plans) ? draftW.plans : []).filter(p =>
            (p.status === 'active' || p.status === 'blocked') &&
            isSameActorIdentity(de.id, de.name, p.ownerId, p.owner)
          );
          const autoTitle = clean(logEntry.goal || de.state?.publicGoal || '', 100);
          if (!ownOpenPlans.length && autoTitle) {
            const pVis = logEntry.worldVisibility === 'public' ? 'public' : 'private';
            const autoStatus = logEntry.actionOutcome === 'blocked' ? 'blocked' : 'active';
            const autoProg = autoStatus === 'blocked' ? 0 : 15;
            draftW.plans ||= [];
            draftW.plans.push({
              id: uid('plan'),
              ownerId: de.id,
              owner: de.name,
              title: autoTitle,
              nextStep: clean(de.state?.nextStep || out.personalArcUpdate?.nextAction || logEntry.stateSnapshot || '', 260),
              status: autoStatus,
              progress: autoProg,
              visibility: pVis,
              source: 'npc-theater',
              sourceLogId: logEntry.id,
              createdAt: now(),
              updatedAt: now(),
              history: [{ at: now(), tick: snap.worldTickAnchor, fromProgress: 0, toProgress: autoProg, status: autoStatus, reason: clean(logEntry.stateSnapshot || '幕后自主立项', 120), sourceLogId: logEntry.id }],
            });
            if (autoStatus !== 'blocked') planMoved = true;
          }
        }

        const stateMoved = ((de.state?.doing || '') !== prevDoing) || ((de.state?.location || '') !== prevLoc);
        const outcome = logEntry.actionOutcome;
        if (bypassedIdSet.has(de.id)) {
          de.bypassCooldownUntilTick = theaterClock + 2;
        }
        de.momentumUpdatedAt = Date.now();
        // B5: mark ONLY expired initiatives actually delivered into this actor's prompt
        const _deliveredExpIds = snap.actuallyDeliveredExpiredIds instanceof Set ? snap.actuallyDeliveredExpiredIds : new Set((snap.recentOtherBackstage || []).filter(x => x && x.relation === 'unanswered_initiative' && x.initiativeId).map(x => x.initiativeId));
        for (const pi of draftW.pendingInitiatives || []) {
          if (pi && !pi.initiatorNotified && _deliveredExpIds.has(pi.id)) { pi.status = 'expired_ignored';
            pi.initiatorNotified = true;
          }
        }
        const _curPacing = getEffectivePacing(draftW, getSettings());
        const _momRes = applyMomentumUpdate(de, out, {
          actionOutcome: outcome,
          waitReason: logEntry.waitReason,
          hasStructuralChange: stateMoved || planMoved || (Array.isArray(logEntry.initiatedInteractions) && logEntry.initiatedInteractions.length > 0),
          pacing: _curPacing,
          tick: snap.worldTickAnchor,
        });
        logEntry.stepKind = _momRes.effectiveStepKind;
        logEntry.stepDowngraded = Boolean(_momRes.downgraded);
        if (outcome === 'waiting_with_reason' && logEntry.waitReason) {
          de.state ||= {};
          de.state.waitReason = logEntry.waitReason;
        } else if (stateMoved || outcome === 'progressed' || outcome === 'completed' || planMoved) {
          de.lastState = { location: prevLoc, doing: prevDoing, tick: snap.worldTickAnchor };
          if (de.state?.waitReason) delete de.state.waitReason;
        } else {
          if (de.state?.waitReason) delete de.state.waitReason;
        }

        // Cross-NPC awareness propagation (strictly gated by explicit awarenessEvidence)
        const evList = Array.isArray(out.awarenessEvidence) ? out.awarenessEvidence : [];
        const evByActor = new Map();
        for (const ev of evList) if (ev?.actor && ev?.fact) evByActor.set(String(ev.actor).trim(), ev);
        for (const actorRef of logEntry.awareActors) {
          const otherNpc = findUniqueEntityByRef(draftW.entities, actorRef, { filter: x => isCharacterEntity(x) });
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
            const tgt = rs.targetId ? (draftW.entities || []).find(x => x.id === rs.targetId) : ((draftW.entities || []).filter(x => x.name === rs.target).length === 1 ? (draftW.entities || []).find(x => x.name === rs.target) : null);
            updateRelationshipStanding(de, tgt?.id || null, rs.target, rs.signal, rs.evidence || '', { covert: Boolean(rs?.covert), knownByEntity: rs?.knownByEntity !== false });
          }
        }

        syncPersonalAndChainState(draftW, de, out, logEntry, {
          tickVal: snap.worldTickAnchor,
          floorVal: floor,
          selfInits: snap.selfPendingInitsSnapshot || [],
          respMap,
        });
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
        if (preservedHeavy.profileMirror && typeof preservedHeavy.profileMirror === 'object') {
          draftW.meta ||= {};
          draftW.meta._profileMirror = preservedHeavy.profileMirror;
        }
        if (preservedHeavy.worldPremise && typeof preservedHeavy.worldPremise === 'object') {
          draftW.meta ||= {};
          if (preservedHeavy.worldPremise.userLocked || !draftW.meta.worldPremise) {
            draftW.meta.worldPremise = preservedHeavy.worldPremise;
          }
        }
        // Atomic swap into liveW + persist
        Object.assign(liveW, draftW);
        bumpSimRev(liveW);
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
    const buildBatchPromptMessages = (batchSnaps, compressSecondary = false, ultraCompact = false) => {
      const sys = compressSecondary
        ? `你是ORIGIN「NPC幕后合批引擎」，独立推演${batchSnaps.length}位NPC截止至最新正文结束的个人剧情。铁律：1.严格信息隔离与防剧透(unseen禁上帝视角，同批互不知晓未送达行动)；2.${WORLD_BEHAVIOR_RULES.autonomy}${WORLD_BEHAVIOR_RULES.offscreenTransit}${WORLD_BEHAVIOR_RULES.conflictAdjudication}优先实质推进与initiatedInteractions(含pursue|assist|seduce)；3.按timeSpanPlan分段推进，禁流水账/复述上篇/复读正文/立Flag结尾；4.只输出JSON：{"results":[{"entityId":"","name":"","timeSpan":"","endTimeLabel":"","perception":"in_scene|witnessed|predicted_or_sensed|informed|unseen","perceptionReason":"","goal":"","motive":"","schemes":"","affectedActors":[],"awareActors":[],"narrative":"","mainChatBridge":"","stateUpdate":{"doing":"","mood":"","location":"","attire":"","publicGoal":"","nextStep":""},"personalArcUpdate":{},"knowledgeGained":[],"stepKind":"prep|approach|commit|resolve","masterGoalProgressDelta":0,"masterGoalStage":"","actionOutcome":"progressed|blocked|shifted|completed|waiting_with_reason|routine","waitReason":"","worldVisibility":"private|local|public","observableEffects":[],"initiatedInteractions":[],"awarenessEvidence":[],"planProgress":null,"initiativeResponses":[],"relationSignals":[],"relationChainUpdates":[],"worldEvent":null}]}`
        : `你是 ORIGIN 的「NPC 幕后合批推演引擎」。一次请求为 ${batchSnaps.length} 位 NPC **分别独立**推演当前时间窗口内的个人剧情与幕后行动（截止至最新正文结束时间，不预测未来）。
铁律：
1. **隔离与防剧透**：每人只依自身知情公开信息、knownFacts/relationChains/recentOtherBackstage/hints 决策；严禁泄露同批他人私密，unseen 角色禁上帝视角知晓正文私密细节；同批互不知晓本轮未送达行动。
2. **行动闭环**：${WORLD_BEHAVIOR_RULES.autonomy} ${WORLD_BEHAVIOR_RULES.personalArcLoop} ${WORLD_BEHAVIOR_RULES.offscreenTransit} ${WORLD_BEHAVIOR_RULES.conflictAdjudication} 优先用 initiatedInteractions（含 pursue|assist|seduce）推进连续关系，少用 routine。
3. **统一分段篇幅与反注水**：按各自 timeSpanPlan 推进（数小时180~350/半天280~520/一日380~700/1~3天550~950多阶段/3~7天750~1250/7天+900~1600，按实际复杂度定长，合理等待填 waitReason）。${WORLD_BEHAVIOR_RULES.antiFluff} 禁复述 prevSelfSummaryNoRepeat，in_scene 禁复读正文，结尾落于具体行动或隐患。逐人独立输出。
4. **严格 JSON**：{"results":[{"entityId":"原样填回","name":"","timeSpan":"开始→结束","endTimeLabel":"","perception":"in_scene|witnessed|predicted_or_sensed|informed|unseen","perceptionReason":"","goal":"","motive":"","schemes":"","affectedActors":[],"awareActors":[],"narrative":"独立第三人称正文","mainChatBridge":"","stateUpdate":{"doing":"","mood":"","location":"","attire":"","publicGoal":"","nextStep":""},"personalArcUpdate":{"coreGoal":"","currentPursuit":"","dilemma":"","privateDesire":"","lastChange":"","lastOutcome":"","nextAction":"","clearFields":[]},"knowledgeGained":[],"stepKind":"prep|approach|commit|resolve","masterGoalProgressDelta":0,"masterGoalStage":"","actionOutcome":"progressed|blocked|shifted|completed|waiting_with_reason|routine","waitReason":"","worldVisibility":"private|local|public","observableEffects":[],"initiatedInteractions":[],"awarenessEvidence":[],"planProgress":null,"initiativeResponses":[],"relationSignals":[],"relationChainUpdates":[],"worldEvent":null}]}`;

      const sharedPublicContext = {
        worldview: ultraCompact ? worldview.slice(0, 100) : (compressSecondary ? worldview.slice(0, 260) : worldview.slice(0, 600)),
        worldAssets: ultraCompact
          ? undefined
          : (compressSecondary ? { orgs: assets.orgs.slice(0, 4), locs: assets.locs.slice(0, 5), items: assets.items.slice(0, 4) } : assets),
        globalDirectives: ultraCompact ? globalDirectives.slice(0, 2) : globalDirectives,
      ...(directorRouting.backendGuardNote || directorRouting.state.beatNote || directorRouting.effectiveMode !== 'normal' ? { causalDirector: { tension: directorRouting.state.tension, mood: directorRouting.state.tensionMood, stageMode: directorRouting.effectiveMode, beatNote: directorRouting.state.beatNote, guardNote: directorRouting.backendGuardNote } } : {}),
      ...(localAvoidanceAnchors.length ? { avoidanceAnchors: localAvoidanceAnchors.map(a => a.reason) } : {}),
        backstageGuide: ultraCompact ? backstageGuide.slice(0, 160) : backstageGuide,
        latestMainChatEndingAnchor: ultraCompact ? latestEndingAnchor.slice(-120) : (compressSecondary ? latestEndingAnchor.slice(-220) : latestEndingAnchor),
        recentChat: (ultraCompact ? msgs.slice(-1) : (compressSecondary ? msgs.slice(-2) : msgs)).map(m => ({
          role: m.role,
          name: m.name,
          text: ultraCompact ? String(m.cleanText || '').slice(-120) : (compressSecondary ? String(m.cleanText || '').slice(-300) : String(m.cleanText || '').slice(-600)),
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
        timeSpanPlan: compressSecondary
          ? { tier: sp.timeTier.tier, targetRange: sp.timeTier.targetRange }
          : { tier: sp.timeTier.tier, label: sp.timeTier.label, estimatedHours: sp.timeTier.estimatedHours, targetRange: sp.timeTier.targetRange, stageGuidance: sp.timeTier.stageGuidance },
        ...(sp.prevSelfSummary && !compressSecondary ? { prevSelfSummaryNoRepeat: sp.prevSelfSummary } : {}),
        recentOtherBackstage: (() => {
          const finalRob = ultraCompact
            ? sp.recentOtherBackstage.filter(x => x.relation === 'incoming_initiative' || x.relation === 'unanswered_initiative').slice(0, 2)
            : (compressSecondary
              ? sp.recentOtherBackstage.filter(x => x.relation === 'incoming_initiative' || x.relation === 'unanswered_initiative').concat(sp.recentOtherBackstage.filter(x => x.relation !== 'incoming_initiative' && x.relation !== 'unanswered_initiative').slice(0, 2))
              : sp.recentOtherBackstage);
          sp.actuallyDeliveredExpiredIds = new Set(finalRob.filter(x => x && x.relation === 'unanswered_initiative' && x.initiativeId).map(x => x.initiativeId));
          return finalRob;
        })(),
        spanChatSinceLastBackstage: ultraCompact ? sp.spanChat.slice(-1) : (compressSecondary ? sp.spanChat.slice(-2) : sp.spanChat.slice(-5)),
        roster: ultraCompact ? sp.roster.filter(r => r.isTarget || r.isPlayer).slice(0, 3) : (compressSecondary ? sp.roster.filter(r => r.isTarget || r.isPlayer || r.location === sp.targetNpc.currentState?.location).slice(0, 6) : sp.roster.slice(0, 10)),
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
        built = buildBatchPromptMessages([snap], true, true);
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

  // v4.2.1 B2: Unified batch finalize pipeline — ALWAYS runs escalationRetry -> evaluateNarrativeQuality -> polish -> commit
  const finalizeBatchNpcOutput = async (sp, rawOut, evalCtx) => {
    const bEnt = (w.entities || []).find(x => x.id === sp.entityId);
    const hasStruct = (cand) => Boolean(
      (Array.isArray(cand?.initiatedInteractions) && cand.initiatedInteractions.length > 0)
      || (cand?.stateUpdate?.location && cand.stateUpdate.location !== bEnt?.state?.location)
      || (cand?.stateUpdate?.doing && cand.stateUpdate.doing !== bEnt?.state?.doing)
    );
    const escalatedOut = bEnt ? await maybeRunEscalationRetry(bEnt, rawOut, {
      pacing: getEffectivePacing(w, getSettings()),
      opportunity: computeSpatialOpportunity(bEnt, w.entities || []),
      hasStructuralChange: hasStruct(rawOut),
    }) : rawOut;
    const initQ = evaluateNarrativeQuality(escalatedOut, evalCtx);
    const polished = await polishNpcNarrativeOnce({
      entityName: sp.entityName,
      out: escalatedOut,
      evalCtx,
      initialQuality: initQ,
      prevSelfSummary: sp.prevSelfSummary,
    });
    await commitSingleNpcAtomically(sp, polished.out, { quality: polished.quality, expandedRetry: polished.expandedRetry });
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
          const singleTrustedEnd = resolveTrustedEndTimeLabel(sp.windowStart, sp.estEndLabel, singleOut.endTimeLabel);
          const evalCtx = {
            timeTier: classifyTimeSpan(sp.windowStart, singleTrustedEnd, singleOut.timeSpan || '', sp.spanChat.length),
            windowStart: sp.windowStart,
            endTimeLabel: singleTrustedEnd,
            spanFloors: sp.spanChat.length,
            prevDoing: sp.prevDoing,
            prevLocation: sp.prevLocation,
            prevSelfNarrative: sp.prevSelfNarrative,
            recentChatText,
          };
          await finalizeBatchNpcOutput(sp, singleOut, evalCtx);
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
      if (built.estInputTokens > batchCfg.inputTokenBudget && pending.length === 1) {
        built = buildBatchPromptMessages(pending, true, true);
        if (built.estInputTokens > batchCfg.inputTokenBudget) {
          const sp = pending[0];
          failures.push({
            entityId: sp.entityId,
            entityName: sp.entityName,
            code: 'BUDGET_EXCEEDED',
            error: `「${sp.entityName}」安全压缩后仍超过输入 Token 预算（估算 ${built.estInputTokens} > 上限 ${batchCfg.inputTokenBudget}），已安全终止避免超限`,
          });
          return;
        }
      }

      // Complexity-weighted output token budgeting, strictly bounded by user-configured maxTokens (hard ceiling!)
      const userHardMax = Math.max(256, Number(apiOverride?.maxTokens) || 5000);
      const complexityOfSnap = (sp) => {
        let wMul = 1.0;
        if (Array.isArray(sp.activePlans) && sp.activePlans.length > 0) wMul += 0.2;
        const _spInits = sp.selfPendingInitsSnapshot || sp.selfPendingInitIds || [];
        const _spChains = sp.targetNpc?.relationChains || [];
        if ((Array.isArray(_spInits) && _spInits.length > 0) || (Array.isArray(_spChains) && _spChains.length > 0)) wMul += 0.2;
        if ((Number(sp.entity?.stagnantTicks) || 0) >= 2 && sp.entity?.personalArc?.dilemma) wMul += 0.15;
        if (sp.entity?.state?.waitReason && !(_spInits.length)) wMul -= 0.25;
        return Math.round((sp.timeTier?.maxTokensPerNpc || 1400) * Math.max(0.75, Math.min(1.4, wMul)));
      };
      const neededTokens = pending.reduce((sum, sp) => sum + complexityOfSnap(sp), 0);
      const hasLongSpanInBatch = pending.some(sp => ['multi_day', 'week', 'long_term'].includes(sp.timeTier?.tier));
      if (pending.length > 1 && hasLongSpanInBatch && neededTokens > Math.round(userHardMax * 1.45) && depth < effectiveMaxDepth) {
        batchSplits += 1;
        const mid = Math.ceil(pending.length / 2);
        await runBatchWithDegradation(pending.slice(0, mid), depth + 1, effectiveMaxDepth);
        await runBatchWithDegradation(pending.slice(mid), depth + 1, effectiveMaxDepth);
        return;
      }
      const batchMaxTokens = Math.min(userHardMax, Math.max(Math.min(userHardMax, 2400), neededTokens));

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
              const matchedTrustedEnd = resolveTrustedEndTimeLabel(sp.windowStart, sp.estEndLabel, matched.endTimeLabel);
              const evalCtx = {
                timeTier: classifyTimeSpan(sp.windowStart, matchedTrustedEnd, matched.timeSpan || '', sp.spanChat.length),
                windowStart: sp.windowStart,
                endTimeLabel: matchedTrustedEnd,
                spanFloors: sp.spanChat.length,
                prevDoing: sp.prevDoing,
                prevLocation: sp.prevLocation,
                prevSelfNarrative: sp.prevSelfNarrative,
                recentChatText,
              };
              await finalizeBatchNpcOutput(sp, matched, evalCtx);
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
        const compTrustedEnd = resolveTrustedEndTimeLabel(sp.windowStart, sp.estEndLabel, compOut.endTimeLabel);
        const evalCtx = {
          timeTier: classifyTimeSpan(sp.windowStart, compTrustedEnd, compOut.timeSpan || '', sp.spanChat.length),
          windowStart: sp.windowStart,
          endTimeLabel: compTrustedEnd,
          spanFloors: sp.spanChat.length,
          prevDoing: sp.prevDoing,
          prevLocation: sp.prevLocation,
          prevSelfNarrative: sp.prevSelfNarrative,
          recentChatText,
        };
        await finalizeBatchNpcOutput(sp, compOut, evalCtx);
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
      if (item?.worldVisibility === 'local') {
        const otherLoc = item?.stateUpdate?.location || item?.scopeLocation || '';
        if (isSameScopeLocation(e.state?.location, otherLoc)) return 'local';
        if (isSameLocationZone(e.state?.location, otherLoc)) return 'local_zone';
      }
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
          scopeLocation: l.scopeLocation || '',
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
      isInitiativeActiveAt(pi, theaterClock, 2) &&
      isSameActorIdentity(e.id, e.name, pi.targetId, pi.targetName) &&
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
      if (item._rel === 'local') {
        return {
          id: item.id || '',
          entityId: item.entityId || '',
          entityName: item.entityName,
          timeSpan: item.timeSpan,
          endTimeLabel: item.endTimeLabel,
          relation: 'local',
          scopeLocation: item.scopeLocation || '',
          directedToYou: false,
          summary: clean(item.summary || item.stateSnapshot, 180),
          perception: item.perception,
        };
      }
      if (item._rel === 'local_zone') {
        return {
          id: item.id || '',
          entityId: item.entityId || '',
          entityName: item.entityName,
          timeSpan: item.timeSpan,
          endTimeLabel: item.endTimeLabel,
          relation: 'local_zone',
          scopeLocation: item.scopeLocation || '',
          directedToYou: false,
          summary: `[同区传闻] ${clean(item.stateSnapshot || '', 100)}`,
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
    const stepExpiredCards = buildUnansweredInitiatives(w, e);
    const recentOtherBackstage = [...stepExpiredCards, ...queuedInitCards, ...mappedProjected].slice(0, 10);
    const stepShownExpiredIds = new Set(recentOtherBackstage.filter(x => x && x.relation === 'unanswered_initiative' && x.initiativeId).map(x => x.initiativeId));
    const activePlans = (Array.isArray(w.plans) ? w.plans : [])
      .filter(p => (p.status === 'active' || p.status === 'blocked') && canEntitySeePlan(e, p, { world: w, allowPrivate: true }))
      .slice(0, 5)
      .map(p => ({ id: p.id || '', title: p.title, status: p.status, progress: Math.round(Number(p.progress) || 0), nextStep: p.nextStep || '', blocker: p.blocker || '' }));
    const openCommitments = (Array.isArray(w.commitments) ? w.commitments : [])
      .filter(c => ['open', 'active', 'delayed', 'pending'].includes(c.status) && canEntitySeeCommitment(e, c, { world: w, allowPrivate: true }))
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
      pacing: getEffectivePacing(w, getSettings()),
      masterGoalSummary: e.masterGoal?.summary || '',
      masterGoalProgress: Number(e.masterGoal?.progress) || 0,
      prepStreak: Number(e.prepStreak) || 0,
      consecutiveWaitTicks: Number(e.consecutiveWaitTicks) || 0,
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
2. 【时间跨度分段 + 复杂度篇幅 + 反注水（分步/合批统一标准）】
   - 严格参考 \`user.timeSpanPlan\` 组织结构与篇幅：数小时 **180~350 字**；半天 **280~520 字**；约一天 **380~700 字**；1~3 天 **550~950 字**（必须按时间分 2~3 个有因果联系的阶段推进）；3~7 天 **750~1250 字**；7 天以上 **900~1600 字**。
   - **篇幅由实际发生的剧情复杂度决定**：若该角色确实因伤病/受限/蛰伏无法行动，如实说明 \`waitReason\` 与后续筹划，绝不为了凑字数编造虚假大事件。
   - **反注水、反复述与反立Flag**：${WORLD_BEHAVIOR_RULES.antiFluff} 严禁复述 \`user.prevSelfSummaryNoRepeat\`；若 \`perception="in_scene"\`，严禁复读正文已演场景，只补镜头外的私下行动与隐秘盘算；若 \`perception="unseen"\`，严禁上帝视角引用正文密室/私聊中的未公开细节。
3. 【导向层级与多维驱动（严格优先级：总体导向 > 单独导向）】
   - **① 总体导向（最高优先级，全局约束）**：见 user.backstageGuide；
   - **② 该角色单独幕后导向（次级优先级，服从总体导向）**：见 user.npcGuide；
   - 若②与①有任何冲突，**必须无条件以①总体导向为准**，在不违背总体导向的前提下执行②单独导向！
   - **③ 因果导演节拍与局部避雷（与总体幕后导向、潜意识暗示同级约束）**：若输入提供 \`causalDirector\`（张力/情绪/让戏护栏）或 \`avoidanceAnchors\`（玩家连刷/删楼否决过的雷区），必须严格遵守——处于亲密温存/高潮留白期禁无故硬插突发危机，且严禁把避雷锚点里被否决的桥段再塞回幕后；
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
   - **全题材中立的自主行动（第一原则）**：${WORLD_BEHAVIOR_RULES.autonomy} 角色不是原地等玩家的背景板。无论是纯爱告白、搞笑整蛊、修仙夺宝、帮扶解围、交易结盟、竞争复仇还是情感越界/NTR，引擎不做善恶预设，均顺应世界主轴（worldPremise）、角色总目标（masterGoal）与本心自然推进。
   - **拒绝敷衍原地踏步**：优先结合 targetNpc.activePlans、openCommitments 与自身私愿推进具体步骤，并积极通过 initiatedInteractions 主动联系/追求/帮扶/暧昧试探/拉拢/对抗其他 NPC，少用无实质进展的 routine。若已停滞（stagnantTicks >= 1），禁止只写“仍在考虑/观望”，必须采取实际行动、遇到真实阻碍或给出明确 waitReason。
   - **反编剧视角与个人线独立（含行动闭环）**：${WORLD_BEHAVIOR_RULES.autonomy} ${WORLD_BEHAVIOR_RULES.personalArcLoop} 必须承接 \`targetNpc.personalArc\`（核心目标、当前追求、个人困境、上轮结果）与 \`targetNpc.relationChains\`（连续人物关系事件链），推动真实后果并留下具体下一步。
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
  "stepKind": "prep|approach|commit|resolve",
  "masterGoalProgressDelta": 0,
  "masterGoalStage": "",
  "actionOutcome": "progressed|blocked|shifted|completed|waiting_with_reason|routine",
  "waitReason": "仅当 waiting_with_reason 时填写具体等待原因，否则留空",
  "worldVisibility": "private|local|public（严格区分：仅世界范围人人皆知时才填 public，玩家目击或私下得知均不得填 public）",
  "observableEffects": [{"actor":"受影响但不知情的角色名","effect":"仅写对方实际感受到的客观异常/变化，禁含你的身份与真实动机"}],
  "initiatedInteractions": [{"target":"主动接触/针对的NPC名","action":"contact|pursue|assist|seduce|negotiate|trade|deceive|warn|spy|collaborate|confront","intent":"你的真实意图（不会直接泄露给对方）","observableSignal":"对方能实际察觉的动作/口信/异动"}],
  "awarenessEvidence": [{"actor":"其他知情角色名","method":"observed|told|inferred|rumor","fact":"对方实际得知的客观事实（禁含你的私人算计）","source":"信息来源"}],
  "planProgress": {"id":"优先填 activePlans 中的 id，没有再填 title","title":"计划标题","delta":10,"status":"active|blocked|completed","reason":"进度变化或受阻原因"},
  "initiativeResponses": [{"initiativeId":"对应 incoming_initiative 的 initiativeId","reaction":"accept|reject|misunderstand|counter|exploit|ignore","note":"应对方式简述"}],
  "personalArcUpdate": {"coreGoal":"长期核心目标(无变化可留空)","currentPursuit":"近期争取事项","dilemma":"当前阻碍/困境","privateDesire":"私人愿望","lastChange":"本轮真正发生的实质变化","lastOutcome":"本轮结果简述","nextAction":"下轮最可能采取的具体行动","clearFields":["若目标已完成或失效，填需清空的字段名如 currentPursuit/nextAction/dilemma"]},
  "relationSignals": [{"target":"","signal":"hostile|betray|distrust|conflict|warm|trust|cooperate","evidence":""}],
  "relationChainUpdates": [{"chainId":"已有链ID或留空新建","counterpart":"对方NPC名","cause":"互动起因","initiatorGoal":"仅己方发起时填真实目的","targetReaction":"accept|reject|misunderstand|counter|exploit|ignore|pending","actualOutcome":"实际结果","relationImpact":"关系影响","followUp":"后续事项","status":"active|waiting|shifted|resolved"}],
  "worldEvent": {"title":"仅当本轮产生重大客观事件或里程碑时填写，否则填null","detail":"","cause":""}
}`;

    const stepEstEndLabel = clean(w.meta?.latestWorldTime || '', 80);
    const stepTimeTier = classifyTimeSpan(windowStart, stepEstEndLabel, '', spanMsgs.length);
    const stepPrevSelfNarrative = prevSelfLog?.narrative ? clean(prevSelfLog.narrative, 400) : '';
    const stepPrevSelfSummary = prevSelfLog
      ? clean(`上篇(${prevSelfLog.timeSpan || ''})已写：${prevSelfLog.stateSnapshot || ''}｜${String(prevSelfLog.narrative || '').slice(0, 140)}`, 220)
      : '';
    const stepRelationChains = projectRelationChainsForNpc(w, e, 6);
    const userPayload = {
      worldview,
      worldAssets: assets,
      globalDirectives,
      ...(directorRouting.backendGuardNote || directorRouting.state.beatNote || directorRouting.effectiveMode !== 'normal' ? { causalDirector: { tension: directorRouting.state.tension, mood: directorRouting.state.tensionMood, stageMode: directorRouting.effectiveMode, beatNote: directorRouting.state.beatNote, guardNote: directorRouting.backendGuardNote } } : {}),
      ...(localAvoidanceAnchors.length ? { avoidanceAnchors: localAvoidanceAnchors.map(a => a.reason) } : {}),
      backstageGuide,
      recentChat: msgs,
      worldTime: {
        worldTick: Number(w.tick) || 0,
        chatRound: Number(w.chatRound) || 0,
        previousLatestTime: w.meta?.latestWorldTime || '尚未标注',
        stagnantTicks: Number(e.stagnantTicks) || 0,
        consecutiveWaitTicks: Number(e.consecutiveWaitTicks) || 0,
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
        personalArc: e.personalArc || {},
        lastState: e.lastState || null,
        knownFacts: (e.knowledge || []).filter(k => canEntityKnow(e, k, { holderId: e.id, holderName: e.name })).slice(-10).map(k => ({ fact: k.fact, certainty: k.certainty })),
        relationships: (e.relationships || []).slice(-8),
        relationChains: stepRelationChains,
        ...((() => { const ah = recallArchivedRelationChains(w, e, { maxItems: 3 }); return ah.length ? { archivedRelationHistory: ah } : {}; })()),
        activePlans,
        openCommitments,
        ...buildMomentumPromptContext(e, w),
      },
      timeSpanPlan: { tier: stepTimeTier.tier, label: stepTimeTier.label, estimatedHours: stepTimeTier.estimatedHours, targetRange: stepTimeTier.targetRange, stageGuidance: stepTimeTier.stageGuidance },
      ...(stepPrevSelfSummary ? { prevSelfSummaryNoRepeat: stepPrevSelfSummary } : {}),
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
    let out = await callModel('npc-theater', [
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
    out = await maybeRunEscalationRetry(e, out, {
      pacing: getEffectivePacing(w, getSettings()),
      opportunity: computeSpatialOpportunity(e, w.entities || []),
      hasStructuralChange: Boolean((Array.isArray(out?.initiatedInteractions) && out.initiatedInteractions.length > 0) || (out?.stateUpdate?.location && out.stateUpdate.location !== e.state?.location) || (out?.stateUpdate?.doing && out.stateUpdate.doing !== e.state?.doing)),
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
            visibility: ['private', 'participants', 'local', 'public'].includes(ix.visibility) ? ix.visibility : 'participants',
          }))
          .slice(0, 3)
      : [];
    const governingRule = (perception === 'in_scene') ? 'main_controls_npc' : 'npc_controls_main';
    const stepTrustedEnd = resolveTrustedEndTimeLabel(windowStart, stepEstEndLabel, out.endTimeLabel);
    const stepEvalCtx = {
      timeTier: classifyTimeSpan(windowStart, stepTrustedEnd, out.timeSpan || '', spanMsgs.length),
      windowStart,
      endTimeLabel: stepTrustedEnd,
      spanFloors: spanMsgs.length,
      prevDoing: e.state?.doing || '',
      prevLocation: e.state?.location || '',
      prevSelfNarrative: stepPrevSelfNarrative,
      recentChatText,
    };
    const stepInitQ = evaluateNarrativeQuality(out, stepEvalCtx);
    const stepPolished = await polishNpcNarrativeOnce({
      entityName: e.name,
      out,
      evalCtx: stepEvalCtx,
      initialQuality: stepInitQ,
      prevSelfSummary: stepPrevSelfSummary,
    });
    const finalStepOut = stepPolished.out;
    const finalStepQuality = stepPolished.quality;
    let narrative = clean(finalStepOut.narrative, 4800);
    let charCount = countReadableChars(narrative);
    let expandedRetry = Boolean(stepPolished.expandedRetry);
    const stepFinalWin = finalizeTrustedWindow({
      windowStart,
      programEndLabel: stepEstEndLabel || w.meta?.latestWorldTime || '',
      modelEndLabel: out.endTimeLabel,
      modelTimeSpan: out.timeSpan,
      fallbackRoundLabel: `第 ${Number(w.chatRound) || 0} 轮结束`,
    });
    const endTimeLabel = stepFinalWin.endTimeLabel;
    const timeSpan = stepFinalWin.timeSpan;



    const su = finalStepOut.stateUpdate || {};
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
      scopeLocation: clean(su.location || e.state?.location || '', 60),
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
      quality: finalStepQuality ? {
        score: finalStepQuality.score,
        grade: finalStepQuality.grade,
        skipped: Boolean(finalStepQuality.skipped),
        skipReason: finalStepQuality.skipReason || '',
        dimensions: finalStepQuality.dimensions,
        issues: finalStepQuality.issues.slice(0, 4),
        timeTier: finalStepQuality.timeTier,
        timeTierLabel: finalStepQuality.timeTierLabel,
        targetRange: finalStepQuality.targetRange,
        rewritten: expandedRetry,
      } : null,
      qualityFlag: finalStepQuality && !finalStepQuality.skipped && finalStepQuality.score != null && finalStepQuality.score <= 5 ? (finalStepQuality.score <= 3 ? 'low_quality' : 'needs_polish') : '',
      actionOutcome: ['progressed', 'blocked', 'shifted', 'completed', 'waiting_with_reason', 'routine'].includes(finalStepOut.actionOutcome) ? finalStepOut.actionOutcome : 'routine',
      waitReason: clean(finalStepOut.waitReason || '', 160),
      mainChatBridge: perception === 'unseen' ? '' : clean(out.mainChatBridge || '', 320),
    };

    await withWorldCommitLock(async () => {
    assertTaskNotAborted(wfTaskId);
    if (isChatChanged()) throw Error('聊天已切换，已阻止旧任务写入');
    if (stepFinalWin.canAdvanceGlobal) {
      w.meta ||= {};
      w.meta.latestWorldTime = endTimeLabel;
      w.meta.latestWorldTimeUpdatedAt = now();
    }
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
      scopeLocation: logEntry.scopeLocation || '',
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
      const tgtEnt = findUniqueEntityByRef(w.entities, ix.target, { id: ix.targetId, filter: x => x.status !== 'dead' });
      w.pendingInitiatives.push({
        id: uid('ini'),
        fromId: e.id,
        fromName: e.name,
        targetId: tgtEnt?.id || '',
        targetName: tgtEnt?.name || ix.target,
        action: ix.action,
        observableSignal: ix.observableSignal,
        visibility: ix.visibility || 'participants',
        sourceLogId: logEntry.id,
        timeSpan: logEntry.timeSpan,
        endTimeLabel: logEntry.endTimeLabel,
        createdFloor: floor,
        createdTick: theaterClock,
        cascadeDepth: bypassedIdSet.has(e.id) ? 1 : 0,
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
        isSameActorIdentity(e.id, e.name, p.ownerId, p.owner)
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
      } else if (ppTitle && !ownOpenPlans.some(p => String(p.title || '').trim() === ppTitle)) {
        const pVis = logEntry.worldVisibility === 'public' ? 'public' : 'private';
        const initStatus = ['active', 'blocked', 'completed'].includes(pp.status) ? pp.status : 'active';
        const rawDelta = Number(pp.delta);
        const initProg = initStatus === 'completed' ? 100 : (initStatus === 'blocked' ? 0 : (Number.isFinite(rawDelta) && rawDelta > 0 ? Math.max(5, Math.min(40, Math.round(rawDelta))) : 15));
        w.plans ||= [];
        w.plans.push({
          id: uid('plan'),
          ownerId: e.id,
          owner: e.name,
          title: clean(ppTitle, 120),
          nextStep: clean(e.state?.nextStep || out.personalArcUpdate?.nextAction || logEntry.stateSnapshot || '', 260),
          status: initStatus,
          progress: initProg,
          visibility: pVis,
          source: 'npc-theater',
          sourceLogId: logEntry.id,
          createdAt: now(),
          updatedAt: now(),
          history: [{ at: now(), tick: Number(w.tick) || 0, fromProgress: 0, toProgress: initProg, status: initStatus, reason: clean(pp.reason || logEntry.stateSnapshot || logEntry.goal || '幕后行动立项', 120), sourceLogId: logEntry.id }],
        });
        if (initStatus !== 'blocked') planMoved = true;
      }
    } else if (['progressed', 'shifted', 'blocked'].includes(logEntry.actionOutcome) && (logEntry.goal || e.state?.publicGoal) && (e.state?.nextStep || logEntry.stateSnapshot)) {
      const ownOpenPlans = (Array.isArray(w.plans) ? w.plans : []).filter(p =>
        (p.status === 'active' || p.status === 'blocked') &&
        isSameActorIdentity(e.id, e.name, p.ownerId, p.owner)
      );
      const autoTitle = clean(logEntry.goal || e.state?.publicGoal || '', 100);
      if (!ownOpenPlans.length && autoTitle) {
        const pVis = logEntry.worldVisibility === 'public' ? 'public' : 'private';
        const autoStatus = logEntry.actionOutcome === 'blocked' ? 'blocked' : 'active';
        const autoProg = autoStatus === 'blocked' ? 0 : 15;
        w.plans ||= [];
        w.plans.push({
          id: uid('plan'),
          ownerId: e.id,
          owner: e.name,
          title: autoTitle,
          nextStep: clean(e.state?.nextStep || out.personalArcUpdate?.nextAction || logEntry.stateSnapshot || '', 260),
          status: autoStatus,
          progress: autoProg,
          visibility: pVis,
          source: 'npc-theater',
          sourceLogId: logEntry.id,
          createdAt: now(),
          updatedAt: now(),
          history: [{ at: now(), tick: Number(w.tick) || 0, fromProgress: 0, toProgress: autoProg, status: autoStatus, reason: clean(logEntry.stateSnapshot || '幕后自主立项', 120), sourceLogId: logEntry.id }],
        });
        if (autoStatus !== 'blocked') planMoved = true;
      }
    }
    const stateMoved = ((e.state?.doing || '') !== prevDoing) || ((e.state?.location || '') !== prevLoc);
    const outcome = logEntry.actionOutcome;
    if (bypassedIdSet.has(e.id)) {
      e.bypassCooldownUntilTick = theaterClock + 2;
    }
    e.momentumUpdatedAt = Date.now();
    // B5: mark ONLY expired initiatives actually delivered into this actor's prompt
    for (const pi of w.pendingInitiatives || []) {
      if (pi && !pi.initiatorNotified && stepShownExpiredIds.has(pi.id)) { pi.status = 'expired_ignored';
        pi.initiatorNotified = true;
      }
    }
    const _stepPacing = getEffectivePacing(w, getSettings());
    const _stepMom = applyMomentumUpdate(e, out, {
      actionOutcome: outcome,
      waitReason: logEntry.waitReason,
      hasStructuralChange: stateMoved || planMoved || (Array.isArray(logEntry.initiatedInteractions) && logEntry.initiatedInteractions.length > 0),
      pacing: _stepPacing,
      tick: Number(w.tick) || 0,
    });
    logEntry.stepKind = _stepMom.effectiveStepKind;
    logEntry.stepDowngraded = Boolean(_stepMom.downgraded);
    if (outcome === 'waiting_with_reason' && logEntry.waitReason) {
      e.state ||= {};
      e.state.waitReason = logEntry.waitReason;
    } else if (stateMoved || outcome === 'progressed' || outcome === 'completed' || planMoved) {
      e.lastState = { location: prevLoc, doing: prevDoing, tick: Number(w.tick) || 0 };
      if (e.state?.waitReason) delete e.state.waitReason;
    } else {
      if (e.state?.waitReason) delete e.state.waitReason;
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
        const tgt = rs.targetId ? w.entities.find(x => x.id === rs.targetId) : (w.entities.filter(x => x.name === rs.target).length === 1 ? w.entities.find(x => x.name === rs.target) : null);
        updateRelationshipStanding(e, tgt?.id || null, rs.target, rs.signal, rs.evidence || '', { covert: Boolean(rs?.covert), knownByEntity: rs?.knownByEntity !== false });
      }
    }
    syncPersonalAndChainState(w, e, finalStepOut, logEntry, {
      tickVal: Number(w.tick) || 0,
      floorVal: floor,
      selfInits: selfPendingInits,
      respMap,
    });
    recordCommitKey(w, commitKey);
    bumpSimRev(w);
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
    if (liveW?.meta) {
      liveW.meta.lastBatchLedger = { at: now(), ...ledger };
      if ((generated.length - skippedCached) > 0) {
        liveW.meta.theaterRunSeq = Math.max(Number(liveW.meta.theaterRunSeq) || 0, theaterClock);
        if (Array.isArray(liveW.pendingInitiatives)) {
          expireStaleInitiatives(liveW.pendingInitiatives, theaterClock, 2);
        }
      }
    }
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
  bumpWorldRev(w);
  return true;
}
