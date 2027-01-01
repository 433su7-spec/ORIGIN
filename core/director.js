import { resolveVisibility } from './knowledge-access.js';
import { uid, now, isOrgEntity, isLocationEntity, matchEntityInText, WORLD_BEHAVIOR_RULES, getCtx, normalizeDirectorState, inferClockKind, bumpWorldRev } from './store.js';
export { inferClockKind };
import { countAssistantMessages } from './adapter.js';

const clean = (v, max = 360) => String(v ?? '').trim().slice(0, max);
const escCell = (v, max = 120) => clean(String(v ?? '').replace(/[\r\n]+/g, ' ').replace(/[｜|]/g, '/'), max);

function isHiddenAssistantMessage(m) {
  if (!m || m.is_user || !m.is_system) return false;
  const extra = m.extra && typeof m.extra === 'object' ? m.extra : null;
  if (extra?.isSmallSys || extra?.is_system_note) return false;
  const type = String(extra?.type || '').trim().toLowerCase();
  if (type && type !== 'character' && type !== 'assistant') return false;
  const name = String(m.name || '').trim().toLowerCase();
  if (!name || name === 'system' || name === 'sillytavern system') return false;
  return true;
}

/**
 * Stateless assistant message counter that includes `/hide`-hidden assistant floors
 * while excluding real system/narrator notes. Immune to `/hide` + `/del` combinations
 * because each floor is classified directly from `chat[]` without stateful offset drift.
 */
export function getEffectiveAssistantCount() {
  const c = getCtx();
  if (!Array.isArray(c?.chat)) return countAssistantMessages();
  let n = 0;
  for (let i = 0; i < c.chat.length; i++) {
    const m = c.chat[i];
    if (m && !m.is_user && (!m.is_system || isHiddenAssistantMessage(m))) n++;
  }
  return n;
}

export const FADE_OUT_ROUNDS = 2;

export const FADE_OUT_RULES = {
  hint: '当前已进入最后平滑淡出阶段：此前那点潜意识倾向正在自然消退，只可能残留极其轻微的余韵；角色注意力正平缓回归日常与原本性格，严禁突兀反转或突然自我解释刚才为什么反常。',
  direction: '当前已进入最后平滑淡出阶段：该伏笔引导即将自然收束退场，仅保留轻微的余波或环境衔接，不要强行再展开或急转弯。',
  atmosphere: '当前已进入最后平滑淡出阶段：该氛围基调正在缓缓散去，语气与节奏自然平缓地回到日常状态，避免骤然冷场或风格跳变。',
};

export const DIRECTIVE_TYPES = [
  { key: 'hint', label: '潜意识暗示', defaultScope: 'in_scene_only' },
  { key: 'direction', label: '剧情伏笔引导', defaultScope: 'always_public' },
  { key: 'atmosphere', label: '氛围与节奏', defaultScope: 'always_public' },
];

/** Dedicated intensity templates per directive type (instead of reusing one template for all three). */
export const INTENSITY_TEMPLATES = {
  hint: {
    subtle: { label: '轻度直觉', desc: '仅偶有闪念、多留意一眼，不改变原定计划', rule: '【弱影响】仅作为极轻的潜意识闪念或细微停顿，角色大概率维持原计划，可轻松忽略。' },
    moderate: { label: '持续在意', desc: '会反复想起、产生明显犹豫或试探，行为微微偏向', rule: '【中影响】该念头持续占据心神，明显改变其关注点、试探频率与情绪波动，但仍会理性权衡。' },
    strong: { label: '强烈倾向', desc: '强烈主导当下决策与情绪反应，会为此调整行动（仍不违背核心底线）', rule: '【强影响】该倾向强烈驱动其立刻做出具体准备或改变下一步行动，态度与选择必须出现清晰转变（严禁降智或崩核心底线）。' },
  },
  direction: {
    subtle: { label: '远景铺垫', desc: '只在背景细节里埋下不起眼线索，不催促触发', rule: '【弱铺垫】仅在环境或次要细节中埋一笔暗线，不得立刻引爆。' },
    moderate: { label: '渐近收束', desc: '让相关人物/事件线索明显靠拢，创造接触契机', rule: '【中收束】主动让相关线索与人物动线逐步交汇，提高接下来几轮的触发概率（允许玩家拒绝、绕过或另辟蹊径，绝不替玩家做决定）。' },
    strong: { label: '明确推进', desc: '积极寻找合理契机直接推动伏笔落地发生', rule: '【强推进】必须优先制造合理契机推进此伏笔浮出水面并产生实质进展（不跳过因果、允许玩家拒绝或绕过，绝不替玩家做决定）。' },
  },
  atmosphere: {
    subtle: { label: '微调基调', desc: '轻微调整用词温度与环境细节，不打断原节奏', rule: '【弱氛围】轻微点缀环境与措辞温度即可，避免喧宾夺主。' },
    moderate: { label: '显著渲染', desc: '持续强化情绪张力、感官描写与叙事节奏', rule: '【中氛围】在环境、动作停顿与对话节奏中持续显著渲染此氛围。' },
    strong: { label: '全程主导', desc: '强势定调当前整段场景的基调与节奏', rule: '【强氛围】以此氛围与节奏全面主导整段叙事、景物与人物互动张力。' },
  },
};

export const DIRECTIVE_PLACEHOLDERS = {
  hint: {
    title: '例如：对旧玉佩莫名在意',
    contentLabel: '暗示内容（角色不会自知被暗示，只自然流露）',
    content: '例如：听到有人提起城北废弃药庐时，心中无端升起一丝不安，会下意识岔开话题或留意对方神色。',
  },
  direction: {
    title: '例如：雨夜集市暗流伏笔',
    contentLabel: '剧情伏笔方向（自然融入，不强迫推进）',
    content: '例如：接下来的对话中可以隐约带出坊市灵符价格异常上涨的细节，为后续调查留线头。',
  },
  atmosphere: {
    title: '例如：压抑克制的悬疑氛围',
    contentLabel: '氛围与叙事节奏要求',
    content: '例如：对话留白多一点，节奏放慢，多写人物细微停顿与眼神变化，保持若即若离的试探感。',
  },
};

export const INTENSITY_LABELS = {
  subtle: '轻度直觉',
  moderate: '持续在意',
  strong: '强烈倾向',
};

// ==================== v4.4.0 ORIGIN 原生因果导演引擎 ====================

export const TIME_SCALES = [
  { key: 'moment', label: '片刻（对话内）', desc: '原地交谈或极短瞬间，冻结客观日期/时辰倒计时，仅推进事件压力' },
  { key: 'scene', label: '场景（半小时~数小时）', desc: '单场行动或转场，正常推进客观期限与事件压力' },
  { key: 'day', label: '一天（跨日）', desc: '跨越整日，推进日常期限、行程与势力运转' },
  { key: 'days', label: '多日（数日跨度）', desc: '跨越多日，显著推进长期计划、期限与世界局势' },
];

export const CLOCK_KINDS = {
  objective_deadline: { key: 'objective_deadline', label: '客观期限', desc: '依赖真实世界时间流逝（片刻对话内冻结不扣减）' },
  event_pressure: { key: 'event_pressure', label: '事件压力', desc: '随调查、传闻、互动与世界推演自然推进' },
};

export const TENSION_LEVELS = [
  { key: 'calm', label: '日常铺垫' },
  { key: 'rising', label: '暗流升温' },
  { key: 'climax', label: '冲突高潮' },
  { key: 'aftermath', label: '余波收束' },
];

export const TENSION_MOODS = [
  { key: 'neutral', label: '中性常态' },
  { key: 'conflict', label: '对抗冲突' },
  { key: 'intimate', label: '亲密温存' },
  { key: 'aftermath', label: '情绪余波' },
];

export const STAGE_MODES = [
  { key: 'normal', label: '正常引导', desc: '按三层预算正常注入背景、场景与导演节拍' },
  { key: 'live_scene', label: '现场续写', desc: '紧贴当前对话与玩家节奏，自动降低外部干扰' },
  { key: 'decelerate', label: '减速收束', desc: '切入余韵/留白镜头，消化情绪或线索而不叠加新危机' },
  { key: 'climax_blank', label: '高潮留白', desc: '把舞台完全交给当前高潮/亲密戏，暂停新事件与非必要引导' },
];

export const DECELERATE_LENSES = {
  air_aftermath: '镜头放慢，留出呼吸与余韵空间，让角色消化刚才发生的事，不急于抛入新冲突。',
  inward_trace: '收束外部动静，把焦点留在细微神态、停顿与内心暗流上，保持克制与真实感。',
  tabletop_profile: '以平静侧写呈现人物当前姿态与环境细节，让日常自然流动，等待玩家决定下一步。',
};

const WHITE_BEAR_SPOILER_RE = /(?:严禁|不可|不要|切忌|切勿|禁止|绝不|不得|不能|尚未到|勿在台前)[^。；;！!\n（）()]{0,16}(?:点破|剧透|揭穿|揭露|透露|泄露|泄密|走漏|说出|暴露|挑明|拆穿)[^。；;！!\n）)]*[。；;！!，,]?/g;
const BACKSTAGE_TAG_LEAK_RE = /(?:\[?\s*(?:幕后真相|后台底牌|后台数值|secret_truth|unseen私密|unseen\s*秘密|隐藏设定)\s*[:：]?\]?)/gi;

/**
 * Anti-White-Bear public injection firewall:
 * Strips negative spoiler bans ("严禁泄露XX秘密") and backstage terminology leaks
 * so the prose model only receives positive, camera-visible cues.
 */
export function sanitizePublicInjection(raw) {
  const input = String(raw ?? '');
  if (!input) return { text: '', strippedCount: 0 };
  let strippedCount = 0;
  let out = input.replace(WHITE_BEAR_SPOILER_RE, () => {
    strippedCount += 1;
    return '';
  });
  out = out.replace(BACKSTAGE_TAG_LEAK_RE, () => {
    strippedCount += 1;
    return '';
  });
  if (strippedCount > 0) {
    out = out
      .replace(/[（(]\s*[，,；;、。]*\s*[）)]/g, '')
      .replace(/\]\s*[。；;，,]+/g, '] ')
      .replace(/[；;]{2,}/g, '；')
      .replace(/^[；;，,\s]+/gm, (m) => (m.includes('\n') ? '\n' : ''))
      .replace(/[ 	]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return { text: out, strippedCount };
}

export function sanitizePublicText(raw) {
  return sanitizePublicInjection(raw).text;
}

/**
 * Detect explicit player director notes / OOC commands in recent chat text.
 * When detected, automatic director pressure yields immediately to the player.
 */
export function detectExplicitPlayerDirectorNote(userText = '') {
  const text = String(userText || '');
  if (!text) return { detected: false, hasPacingOverride: false, matchedSnippet: '' };
  const angleMatch = text.match(/<<<([\s\S]{1,120}?)>>>/);
  const wrappedMatch = text.match(/[\(（【\[]\s*(?:OOC|ooc|导演|小纸条|系统指示|幕后)\s*[:：]\s*([^\n\)）】\]]{1,100})[\)）】\]]?/);
  const lineStartOocMatch = text.match(/(?:^|\n)\s*(?:OOC|ooc)\s*[:：]\s*([^\n]{1,100})/);
  const hitText = angleMatch?.[1] || wrappedMatch?.[1] || lineStartOocMatch?.[1] || '';
  const pacingRe = /(?:直接跳过|快进到|立刻推进|直接进入下一段|跳过这段|加快节奏|直接切到|快进)/;
  const detected = Boolean(hitText);
  const hasPacingOverride = Boolean(detected && pacingRe.test(hitText));
  const matchedSnippet = clean(hitText, 60);
  return { detected, hasPacingOverride, matchedSnippet };
}

export function getDirectorState(w) {
  if (!w) return normalizeDirectorState(null);
  w.meta ||= {};
  w.meta.directorState = normalizeDirectorState(w.meta.directorState);
  return w.meta.directorState;
}

export function updateDirectorState(w, patch = {}, { respectLock = false } = {}) {
  if (!w) return normalizeDirectorState(null);
  const cur = getDirectorState(w);
  const next = { ...cur, recentLevels: [...(cur.recentLevels || [])] };
  const locked = Boolean(respectLock && cur.userLocked);

  if (typeof patch.userLocked === 'boolean') next.userLocked = patch.userLocked;
  if (!locked) {
    if (['calm', 'rising', 'climax', 'aftermath'].includes(patch.tension)) {
      if (patch.tension === cur.tension) next.consecutiveSame = Math.min(99, (cur.consecutiveSame || 0) + 1);
      else next.consecutiveSame = 1;
      next.tension = patch.tension;
    }
    if (['neutral', 'conflict', 'intimate', 'aftermath'].includes(patch.tensionMood)) {
      next.tensionMood = patch.tensionMood;
    }
    if (['normal', 'live_scene', 'decelerate', 'climax_blank'].includes(patch.stageMode)) {
      next.stageMode = patch.stageMode;
    }
    if (['air_aftermath', 'inward_trace', 'tabletop_profile'].includes(patch.decelerateLens)) {
      next.decelerateLens = patch.decelerateLens;
    }
  }
  if (typeof patch.beatNote === 'string') {
    next.beatNote = clean(patch.beatNote, 60);
  }
  if (Number.isFinite(Number(patch.updatedTick))) {
    next.updatedTick = Math.max(0, Number(patch.updatedTick));
  } else {
    next.updatedTick = Math.max(0, Number(w.tick) || 0);
  }
  next.updatedAt = now();

  if (patch.recordSample) {
    next.recentLevels.push({ tick: next.updatedTick, tension: next.tension, mood: next.tensionMood });
    if (next.recentLevels.length > 8) next.recentLevels = next.recentLevels.slice(-8);
  }
  w.meta ||= {};
  w.meta.directorState = normalizeDirectorState(next);
  bumpWorldRev(w);
  return w.meta.directorState;
}

/**
 * Resolve 4-state stage routing + mood-aware anti-fatigue + OOC preemption.
 */
export function resolveStageRouting(w, recentText = '') {
  const ds = getDirectorState(w);
  const ooc = detectExplicitPlayerDirectorNote(recentText);
  const recent = ds.recentLevels || [];
  const lastThree = recent.slice(-3);
  const highConflictStreak = lastThree.length >= 3
    && lastThree.every(x => (x.tension === 'climax' || x.tension === 'rising') && x.mood === 'conflict');
  const needsConflictBreathingDip = Boolean(
    (ds.tension === 'climax' && ds.tensionMood === 'conflict' && ds.consecutiveSame >= 2)
    || highConflictStreak
  );
  const needsEmotionalImmersionDip = Boolean(
    ds.tensionMood === 'intimate' || ds.tensionMood === 'aftermath'
  );

  let effectiveMode = ds.stageMode || 'normal';
  let yieldReason = '';

  if (ooc.detected) {
    if (effectiveMode === 'decelerate' || effectiveMode === 'climax_blank' || ooc.hasPacingOverride) {
      effectiveMode = 'live_scene';
    }
    yieldReason = ooc.hasPacingOverride
      ? '检测到玩家显式节奏指令，自动导演立即退让并顺从玩家推进'
      : '检测到玩家显式导演/OOC 备注，自动导演退让并降压';
  } else if (!ds.userLocked) {
    if (ds.tensionMood === 'intimate' && ds.tension === 'climax') {
      effectiveMode = 'climax_blank';
      yieldReason = '亲密高潮沉浸期，自动进入高潮留白让戏';
    } else if (needsEmotionalImmersionDip && effectiveMode === 'normal' && ds.tension === 'aftermath') {
      effectiveMode = 'decelerate';
      yieldReason = '情绪余波期，自动切换减速收束镜头';
    } else if (needsConflictBreathingDip && effectiveMode === 'normal') {
      effectiveMode = 'decelerate';
      yieldReason = '连续高冲突防疲劳触发，自动进入呼吸降压镜头';
    }
  }

  const tensionLabel = TENSION_LEVELS.find(x => x.key === ds.tension)?.label || ds.tension;
  const moodLabel = TENSION_MOODS.find(x => x.key === ds.tensionMood)?.label || ds.tensionMood;
  const modeLabel = STAGE_MODES.find(x => x.key === effectiveMode)?.label || effectiveMode;

  let directorBeatLine = '';
  if (effectiveMode === 'climax_blank') {
    directorBeatLine = `- [因果导演·高潮留白让戏] 当前处于「${tensionLabel}/${moodLabel}」关键沉浸时刻，舞台完全交给眼前的互动与情绪流动，不插入无关突发事件。`;
  } else if (effectiveMode === 'decelerate') {
    const lensText = DECELERATE_LENSES[ds.decelerateLens] || DECELERATE_LENSES.air_aftermath;
    const extraNote = ds.beatNote ? `｜节拍提示：${escCell(ds.beatNote, 56)}` : '';
    directorBeatLine = `- [因果导演·减速收束｜${tensionLabel}] ${lensText}${extraNote}`;
  } else if (ooc.detected) {
    directorBeatLine = `- [因果导演·玩家优先退让] 以玩家当前显式指令为最高优先，自动引导仅作温和背景承接。`;
  } else if (ds.beatNote || ds.tension !== 'calm' || effectiveMode === 'live_scene') {
    const notePart = ds.beatNote ? escCell(ds.beatNote, 60) : (
      ds.tension === 'rising' ? '线索与暗流自然靠拢，保持张力递进而不急于引爆。'
        : ds.tension === 'climax' ? '聚焦当前核心冲突与角色真实抉择，绝不替玩家做决定。'
          : ds.tension === 'aftermath' ? '自然承接余波与关系变化，给角色消化与喘息空间。'
            : '顺应当前现场互动节奏自然推进。'
    );
    directorBeatLine = `- [因果导演·${modeLabel}｜${tensionLabel}/${moodLabel}] ${notePart}`;
  }

  const backendGuardNotes = [];
  if (needsConflictBreathingDip) {
    backendGuardNotes.push('已连续处于高冲突状态：本轮优先转入 aftermath 余波消化或转换切入视角，勿再叠加同类新危机。');
  }
  if (needsEmotionalImmersionDip || effectiveMode === 'climax_blank') {
    backendGuardNotes.push('当前处于亲密温存/余波/高潮留白期：严禁无故硬插突发危机或外部打断，保持舞台留白。');
  }
  if (ds.tension === 'calm' && ds.consecutiveSame >= 3 && (w?.directives || []).some(d => d.status === 'active' || d.status === 'scheduled')) {
    backendGuardNotes.push('已连续多轮日常铺垫且存在待推进伏笔：可在符合因果前提下温和提高线索交汇密度。');
  }

  return {
    state: ds,
    effectiveMode,
    modeLabel,
    tensionLabel,
    moodLabel,
    oocPreempted: ooc.detected,
    oocSnippet: ooc.matchedSnippet,
    needsConflictBreathingDip,
    needsEmotionalImmersionDip,
    yieldReason,
    directorBeatLine,
    backendGuardNote: backendGuardNotes.join(' '),
  };
}

/**
 * Zero-cost local avoidance anchors hooked directly into handleBranchChange().
 * Captures repeated swipes (>=3 on same floor within 10min) or delete/edit rewrites.
 */
export function recordAvoidanceSignal(w, kind, { floor = 0, text = '', nowMs = Date.now() } = {}) {
  if (!w) return { triggered: false, anchor: null };
  w.meta ||= {};
  w.meta.avoidanceAnchors = Array.isArray(w.meta.avoidanceAnchors) ? w.meta.avoidanceAnchors : [];
  w.meta.avoidanceTracker = (w.meta.avoidanceTracker && typeof w.meta.avoidanceTracker === 'object')
    ? w.meta.avoidanceTracker
    : { swipes: {}, lastDelete: null };
  const tracker = w.meta.avoidanceTracker;
  tracker.swipes ||= {};
  const fl = Number.isFinite(Number(floor)) ? Number(floor) : 0;
  const WINDOW_MS = 10 * 60 * 1000;
  const snippet = clean(String(text || '').replace(/\s+/g, ' '), 72);

  const upsertAnchor = (reason, strength = 'medium', ttl = 6) => {
    const existing = w.meta.avoidanceAnchors.find(a => a.floor === fl && a.source === kind);
    if (existing) {
      existing.ttl = Math.max(existing.ttl, ttl);
      existing.reason = reason;
      if (snippet) existing.snippet = snippet;
      existing.updatedAt = now();
      return existing;
    }
    const anchor = {
      id: uid('avd'),
      floor: fl,
      source: kind,
      strength,
      ttl,
      reason,
      snippet,
      at: now(),
      updatedAt: now(),
    };
    w.meta.avoidanceAnchors.push(anchor);
    if (w.meta.avoidanceAnchors.length > 8) {
      w.meta.avoidanceAnchors = w.meta.avoidanceAnchors.slice(-8);
    }
    return anchor;
  };

  if (kind === 'swipe') {
    const key = String(fl);
    const prev = tracker.swipes[key];
    const within = prev && (nowMs - Number(prev.firstAt || 0)) <= WINDOW_MS;
    const count = within ? (Number(prev.count || 0) + 1) : 1;
    tracker.swipes[key] = { count, firstAt: within ? prev.firstAt : nowMs, lastAt: nowMs };
    // Prune stale swipe keys
    for (const k of Object.keys(tracker.swipes)) {
      if (nowMs - Number(tracker.swipes[k]?.lastAt || 0) > WINDOW_MS) delete tracker.swipes[k];
    }
    if (count >= 3) {
      const reason = `第 ${fl} 楼连续重刷 ${count} 次：玩家不满意当前走向或桥段，请避开刚被刷掉的同类推进方式${snippet ? `（参考片段：${snippet}）` : ''}`;
      return { triggered: true, anchor: upsertAnchor(reason, 'medium', 6) };
    }
    return { triggered: false, anchor: null };
  }

  if (kind === 'delete' || kind === 'edit') {
    tracker.lastDelete = { floor: fl, at: nowMs, kind };
    const reason = kind === 'delete'
      ? `第 ${fl} 楼被删除重来：玩家主动否决了该分支走向，勿重复强推刚被删掉的桥段${snippet ? `（参考片段：${snippet}）` : ''}`
      : `第 ${fl} 楼被手动修改：以玩家修改后的走向为准，避免把被改掉的旧桥段再塞回来`;
    return { triggered: true, anchor: upsertAnchor(reason, 'medium', 6) };
  }

  return { triggered: false, anchor: null };
}

export function addManualAvoidanceAnchor(w, text, floor = 0) {
  if (!w) throw Error('世界状态未就绪');
  const reason = clean(text, 120);
  if (!reason) throw Error('避雷内容不能为空');
  w.meta ||= {};
  w.meta.avoidanceAnchors = Array.isArray(w.meta.avoidanceAnchors) ? w.meta.avoidanceAnchors : [];
  const anchor = {
    id: uid('avd'),
    floor: Number.isFinite(Number(floor)) ? Number(floor) : 0,
    source: 'manual',
    strength: 'strong',
    ttl: 10,
    reason,
    snippet: '',
    at: now(),
    updatedAt: now(),
  };
  w.meta.avoidanceAnchors.push(anchor);
  if (w.meta.avoidanceAnchors.length > 8) {
    w.meta.avoidanceAnchors = w.meta.avoidanceAnchors.slice(-8);
  }
  bumpWorldRev(w);
  return anchor;
}

export function removeAvoidanceAnchor(w, id) {
  if (!w?.meta || !Array.isArray(w.meta.avoidanceAnchors)) return false;
  const before = w.meta.avoidanceAnchors.length;
  w.meta.avoidanceAnchors = w.meta.avoidanceAnchors.filter(a => a.id !== id);
  const removed = w.meta.avoidanceAnchors.length < before;
  if (removed) bumpWorldRev(w);
  return removed;
}

export function decayAvoidanceAnchors(w, steps = 1) {
  if (!w?.meta || !Array.isArray(w.meta.avoidanceAnchors)) return 0;
  const dec = Math.max(1, Number(steps) || 1);
  const before = w.meta.avoidanceAnchors.length;
  w.meta.avoidanceAnchors = w.meta.avoidanceAnchors
    .map(a => ({ ...a, ttl: Number(a.ttl || 0) - dec }))
    .filter(a => a.ttl > 0)
    .slice(-8);
  return Math.max(0, before - w.meta.avoidanceAnchors.length);
}

export function selectLocalAvoidanceAnchors(w, currentFloor = null) {
  const list = Array.isArray(w?.meta?.avoidanceAnchors) ? w.meta.avoidanceAnchors : [];
  const fl = currentFloor != null && Number.isFinite(Number(currentFloor)) ? Number(currentFloor) : null;
  return list
    .filter(a => a && Number(a.ttl || 0) > 0 && (fl == null || a.source === 'manual' || Math.abs((Number(a.floor) || 0) - fl) <= 10))
    .slice(-8);
}

/**
 * Dual-kind clock helpers:
 * objective_deadline requires real world time elapsed (frozen on timeScale === 'moment');
 * event_pressure advances naturally with investigation, rumors, and interaction.
 */
export function getDirectiveBeatSummary(d) {
  if (!d || !Array.isArray(d.beats) || !d.beats.length) return null;
  const total = d.beats.length;
  const done = d.beats.filter(b => b.status === 'completed' || b.status === 'skipped_satisfied').length;
  const activeIndex = d.beats.findIndex(b => b.status === 'active');
  return {
    total,
    done,
    activeIndex,
    activeText: activeIndex >= 0 ? d.beats[activeIndex].text : '',
    paused: Boolean(d.pausedByDetour),
    label: d.pausedByDetour ? `已暂停 (${done}/${total})` : (activeIndex >= 0 ? `第 ${activeIndex + 1}/${total} 拍` : `已收束 (${done}/${total})`),
  };
}

export const TIME_SCALE_STEPS = Object.freeze({
  moment: 0,
  scene: 1,
  day: 2,
  days: 4,
});


const FUTURE_INTENT_VERB_RE = /(?:打算|准备|计划|决定|约定|约好|说好|承诺|答应|希望|想要|预计|定在|改在|留到|推迟到|拖到|我想|我要|我会|咱们|我们.*(?:再见|见面|联系|出发|离开))/;
// Action already completed followed by real elapsed time (e.g. "她答应后过了三天", "约定之后又熬过三天")
const COMPLETED_ACTION_THEN_ELAPSED_RE = /(?:打算|准备|计划|决定|约定|约好|说好|承诺|答应|希望|想要)(?:了|完|下来)?(?:之)?后(?:不久|又|便|就|已(?:经)?)?(?:过(?:去(?:了)?|了)|转眼|一晃|不知不觉|就这样|等(?:待)?了|熬过|撑过|连续|一连)/;
const STRICT_NON_ELAPSED_RE = /(?:等到|等到了|等明天|等次日|等几天后|等过几天|等(?:十[几多余]?|两三|三五|[一两二三四五六七八九十几数\d]+)(?:个)?[天日周月年](?:之)?后|如果|要是|万一|假若|曾经|以前|当年|几天前|数日前|昨天|昨晚|上周|上个月)/;
const WEAK_MEMORY_RE = /(?:想起|回忆|记得).*(?:前|当年|曾经|昨天|昨晚|那年|从前|以前)/;
// Strict time-unit classification (v4.5.11): covers elapsed verbs, sustained verbs ("等了/等待了/熬过/撑过/连续/一连"),
// preposed multi-day/week/month spans, long spans ("半年/大半年/一年/两年"), and narrative-jump "X天后"
// while explicitly rejecting future references ("我们三天后再见 / 三天后再联系 / 三天后就是她的生日 / 我想三天后离开 / 三天后见面吧").
const _MULTI_DAY_SPAN = '(?:十[几多余]?|二?十[一二三四五六七八九几多余]?|两三|三五|数[十百]?|[几数两三四五六七八九十]|[2-9]|\\d{2,})[天日]';
const _WEEK_MONTH_SPAN = '(?:十[几多余]?|两三|三五|[一两二三四五六七八九十几数\\d]+)(?:个)?[周月]|大半个月|半个月|半月';
const _LONG_YEAR_SPAN = '大半年|半年|(?:十[几多余]?|两三|三五|[一两二三四五六七八九十几数\\d]+)年';
const _ALL_MULTI_SPAN = `(?:${_MULTI_DAY_SPAN}|${_WEEK_MONTH_SPAN}|${_LONG_YEAR_SPAN})`;
// 3-tier Chinese time-state disambiguation (v4.5.12 P2-2):
// - Blocks direct future actions ("三天后再见 / 三天后就是她的生日 / 三天后才会开始")
// - Blocks subject-inserted future plans ("三天后他会离开 / 三天后他们将结婚 / 两周后她要回来")
// - Preserves realized narrative jumps ("三天后才发现真相 / 三天后才收到消息 / 三天后才知道他离开了 / 三天后，林夕终于回来了")
const FUTURE_AFTER_DIRECT_RE = new RegExp(
  `${_ALL_MULTI_SPAN}(?:之)?后(?:再见|再聊|再说|再谈|再联系|再碰面|再聚|再议|再定|再决定|再|见面|见(?:吧|啊|呀)|联系|出发|动身|离开|开战|交货|举行|召开|截止|到期|就是|便是|才是|才(?:会|能|要|开始|出发|回来|见面|举行|开战|生效|到期)|将会|将在|会|将|要|吧|呢)`
);
const FUTURE_AFTER_SUBJECT_RE = new RegExp(
  `${_ALL_MULTI_SPAN}(?:之)?后[他她它我你咱这那]?[们俩人位]?(?:[\u4e00-\u9fff]{0,4})?(?:将会|将在|就会|就要|也会|也要|还会|还要|才(?:会|能|要)|会|将|要|打算|准备|计划|决定)(?![了过])`
);
function isNonElapsedClause(clause) {
  if (STRICT_NON_ELAPSED_RE.test(clause) || WEAK_MEMORY_RE.test(clause)) return true;
  if ((FUTURE_AFTER_DIRECT_RE.test(clause) || FUTURE_AFTER_SUBJECT_RE.test(clause)) && !COMPLETED_ACTION_THEN_ELAPSED_RE.test(clause)) return true;
  if (FUTURE_INTENT_VERB_RE.test(clause)) {
    return !COMPLETED_ACTION_THEN_ELAPSED_RE.test(clause);
  }
  return false;
}
const DAYS_JUMP_RE = new RegExp(
  `(?:` +
  `(?:转眼(?:间)?|一晃(?:眼)?|不知不觉|就这样)(?:已(?:经)?|就)?(?:过(?:去(?:了)?|了)?|已是|便是)?(?:整整)?(?:${_ALL_MULTI_SPAN}|数[天日周月年])|` +
  `过(?:去(?:了)?|了)(?:整整)?${_ALL_MULTI_SPAN}|` +
  `${_ALL_MULTI_SPAN}(?:转眼(?:间)?|一晃(?:眼)?)?(?:已(?:经)?|就)?过(?:去(?:了)?|了)|` +
  `(?:等(?:待)?了|熬过(?:了)?|撑过(?:了)?|连续|一连)(?:整整)?${_ALL_MULTI_SPAN}|` +
  `^(?:就在|直到|又过了?)?${_ALL_MULTI_SPAN}(?:之)?后(?:$|的(?:清晨|一早|上午|午后|傍晚|夜晚|深夜|某个|一天)|[，,、：\s]|他|她|它|他们|她们|众人|城|人|消息|信|援军|终于|才|便|就|已)` +
  `)`
);
const DAY_JUMP_RE = /(?:次日(?:清晨|一早|上午|午后|黄昏)?|第二天(?:清晨|一早|上午|午后)?|翌日|隔天|一夜过去|一夜无话|一觉醒来|天亮之后|天明时分|(?:(?:转眼(?:间)?|一晃(?:眼)?|不知不觉|就这样)(?:已(?:经)?|就)?(?:过(?:去(?:了)?|了)?|已是|便是)?|过(?:去(?:了)?|了))(?:一整天|一天|一日|1[天日])|(?:一天|一日|1[天日])(?:之)?后)/;
const SCENE_ELAPSED_RE = /(?:(?:(?:不知不觉|就这样|转眼(?:间)?|一晃(?:眼)?)(?:已(?:经)?|就)?过(?:去(?:了)?|了)?|过(?:去(?:了)?|了))(?:一刻钟|半个?小时|半个时辰|[一两二三四五六七八九十几数\d]+个?小时|半天|半日|大半天))/;
const MOMENT_ELAPSED_RE = /(?:(?:(?:不知不觉|就这样|转眼(?:间)?|一晃(?:眼)?)(?:已(?:经)?|就)?过(?:去(?:了)?|了)?|过(?:去(?:了)?|了))(?:片刻|须臾|几秒|十几秒|[一两二三四五六七八九十几数\d]+分钟|一会儿|一小会儿))/;
const SCENE_MOVE_RE = /(?:来到|走出|回到|抵达|赶往|转场|换到|离开)/;

export const TIME_SCALE_REASON_LABELS = Object.freeze({
  ooc_explicit: '显式指令',
  narrative_jump: '叙事跳时',
  short_dialogue: '原地短聊',
  default_scene: '默认场景',
  idempotent_downgrade: '同楼防重降级',
  explicit_arg: '指定尺度',
});

/**
 * Zero-token automatic time-scale inference from visible chat history.
 * Strict 4-tier priority:
 *   1. Explicit player OOC time-skip note in latest user msg (last 2 visible msgs)
 *   2. Non-elapsed context filter (excludes plans, promises, hypotheticals, memories)
 *   3. High-confidence narrative jump (days / day) with idempotent floor+sig downgrade
 *   4. In-place short dialogue -> 'moment'; ambiguous fallback -> 'scene'
 */
export function inferTimeScaleFromChat(visibleMsgs = [], prevTimeMeta = null) {
  const msgs = Array.isArray(visibleMsgs) ? visibleMsgs.filter(m => m && !m.hidden) : [];
  if (!msgs.length) {
    return { timeScale: 'scene', reason: 'default_scene', jumpFloor: -1, jumpSig: '' };
  }
  const jumpFloor = msgs.length - 1;
  const lastTwo = msgs.slice(-2);
  const lastUserMsg = [...lastTwo].reverse().find(m => m.role === 'user');
  const lastUserText = String(lastUserMsg?.text || '');

  // Priority 1: Explicit player OOC jump command
  if (lastUserText) {
    const ooc = detectExplicitPlayerDirectorNote(lastUserText);
    if (ooc.detected) {
      const snip = `${ooc.matchedSnippet || ''} ${lastUserText}`;
      if (/(?:几天后|数日后|一周后|半个月后|多日|跳过几天)/.test(snip)) {
        const sig = `ooc:days:${jumpFloor}`;
        if (prevTimeMeta && Number(prevTimeMeta.lastJumpFloor) === jumpFloor && String(prevTimeMeta.lastJumpSig || '') === sig) {
          return { timeScale: 'scene', reason: 'idempotent_downgrade', jumpFloor: -1, jumpSig: '' };
        }
        return { timeScale: 'days', reason: 'ooc_explicit', jumpFloor, jumpSig: sig };
      }
      if (/(?:次日|第二天|明天一早|明早|隔天|跳过今晚|直接到明天)/.test(snip)) {
        const sig = `ooc:day:${jumpFloor}`;
        if (prevTimeMeta && Number(prevTimeMeta.lastJumpFloor) === jumpFloor && String(prevTimeMeta.lastJumpSig || '') === sig) {
          return { timeScale: 'scene', reason: 'idempotent_downgrade', jumpFloor: -1, jumpSig: '' };
        }
        return { timeScale: 'day', reason: 'ooc_explicit', jumpFloor, jumpSig: sig };
      }
      if (/(?:片刻|原地|暂停时间|不跳时间)/.test(snip)) {
        return { timeScale: 'moment', reason: 'ooc_explicit', jumpFloor: -1, jumpSig: '' };
      }
    }
  }

  // Priority 2 & 3: Non-elapsed context exclusion + high-confidence narrative jump
  const scanMsgs = [...lastTwo].reverse(); // prefer latest AI reply, then latest user message
  let detectedScale = '';
  let matchedPhrase = '';
  let explicitSubDay = '';
  for (const m of scanMsgs) {
    // Clause-level scan: split on both sentence and comma boundaries so a plan/memory in a preceding clause
    // (e.g. "她准备离开，不知不觉过了三天") never suppresses a genuine elapsed jump in the following clause.
    const clauses = String(m.text || '').split(/[，,。！？!?\n；;]+/).map(c => c.trim()).filter(Boolean);
    for (const c of clauses) {
      if (isNonElapsedClause(c)) continue;
      const daysMatch = c.match(DAYS_JUMP_RE);
      if (daysMatch) {
        detectedScale = 'days';
        matchedPhrase = daysMatch[0];
        break;
      }
      if (!detectedScale) {
        const dayMatch = c.match(DAY_JUMP_RE);
        if (dayMatch) {
          detectedScale = 'day';
          matchedPhrase = dayMatch[0];
        } else if (SCENE_ELAPSED_RE.test(c)) {
          explicitSubDay = 'scene';
        } else if (!explicitSubDay && MOMENT_ELAPSED_RE.test(c)) {
          explicitSubDay = 'moment';
        }
      }
    }
    if (detectedScale === 'days') break;
  }

  if (detectedScale) {
    const jumpSig = `${detectedScale}:${matchedPhrase.slice(0, 12)}`;
    if (
      prevTimeMeta &&
      Number(prevTimeMeta.lastJumpFloor) === jumpFloor &&
      String(prevTimeMeta.lastJumpSig || '') === jumpSig
    ) {
      return { timeScale: 'scene', reason: 'idempotent_downgrade', jumpFloor: -1, jumpSig: '' };
    }
    return { timeScale: detectedScale, reason: 'narrative_jump', jumpFloor, jumpSig };
  }

  // Priority 3.5: Explicit sub-day elapsed units (minutes/moments -> moment; hours/quarter-hour/half-day -> scene)
  if (explicitSubDay === 'scene') {
    return { timeScale: 'scene', reason: 'default_scene', jumpFloor: -1, jumpSig: '' };
  }
  if (explicitSubDay === 'moment') {
    return { timeScale: 'moment', reason: 'short_dialogue', jumpFloor: -1, jumpSig: '' };
  }

  // Priority 4: Short in-place dialogue -> moment, otherwise conservative scene
  const combined = lastTwo.map(m => String(m.text || '')).join('');
  const totalChars = combined.replace(/\s+/g, '').length;
  const hasMove = SCENE_MOVE_RE.test(combined);
  if (!hasMove && totalChars > 0) {
    let quoteChars = 0;
    const qMatches = combined.match(/[“「『"][^”」』"]*[”」』"]/g) || [];
    for (const q of qMatches) quoteChars += q.length;
    const quoteRatio = quoteChars / Math.max(1, combined.length);
    if (totalChars <= 280 || quoteRatio >= 0.55) {
      return { timeScale: 'moment', reason: 'short_dialogue', jumpFloor: -1, jumpSig: '' };
    }
  }

  return { timeScale: 'scene', reason: 'default_scene', jumpFloor: -1, jumpSig: '' };
}

export function getClockStep(clockKind = 'event_pressure', timeScale = 'scene') {
  const kind = clockKind === 'objective_deadline' ? 'objective_deadline' : 'event_pressure';
  const scale = ['moment', 'scene', 'day', 'days'].includes(timeScale) ? timeScale : 'scene';
  if (kind === 'objective_deadline') {
    return TIME_SCALE_STEPS[scale] ?? 1;
  }
  if (scale === 'days') return 3;
  if (scale === 'day') return 2;
  return 1;
}

export function shouldTickClock(clockKind = 'event_pressure', timeScale = 'scene') {
  return getClockStep(clockKind, timeScale) > 0;
}

export function isTriggerConditionMatched(triggerCondition = '', recentText = '') {
  const cond = clean(triggerCondition, 60);
  if (!cond) return true;
  const hay = String(recentText || '');
  if (!hay) return false;
  const stripped = cond.replace(/^(?:地点|人物|场景|关键词)\s*[:：]\s*/, '').trim();
  if (!stripped) return true;
  const tokens = stripped.split(/[、,，/|\s]+/).map(s => s.trim()).filter(Boolean);
  if (!tokens.length) return true;
  return tokens.some(tok => hay.includes(tok));
}

/**
 * Advance a light 2-4 beat sequence attached to a direction directive.
 * Forward-only (supports jump), auto-pauses after 2 defers, auto-fades on completion.
 */
export function advanceDirectiveBeat(w, id, { action = 'complete', targetIndex = null } = {}) {
  const item = (w?.directives || []).find(x => x.id === id);
  if (!item) throw Error('找不到该引导/暗示条目');
  if (!Array.isArray(item.beats) || !item.beats.length) {
    return { updated: false, completed: false, paused: false, item };
  }
  const activeIdx = item.beats.findIndex(b => b.status === 'active');
  const curIdx = activeIdx >= 0 ? activeIdx : item.beats.findIndex(b => b.status === 'pending');
  // Finished guard: once all beats are completed/skipped, never mutate deferCount, pause, or re-activate
  if (curIdx < 0) {
    return { updated: false, completed: true, paused: false, item };
  }

  bumpWorldRev(w);
  if (action === 'defer') {
    item.deferCount = (Number(item.deferCount) || 0) + 1;
    if (item.deferCount >= 2) {
      item.pausedByDetour = true;
      item.updatedAt = now();
      return { updated: true, completed: false, paused: true, item };
    }
    item.updatedAt = now();
    return { updated: true, completed: false, paused: false, item };
  }

  if (action === 'resume') {
    item.pausedByDetour = false;
    item.deferCount = 0;
    item.updatedAt = now();
    return { updated: true, completed: false, paused: false, item };
  }

  if (action === 'jump') {
    const tIdx = Number(targetIndex);
    if (!Number.isInteger(tIdx) || tIdx < 0 || tIdx >= item.beats.length) {
      throw Error('目标节拍索引越界');
    }
    // Forward-only: never rewind past an already-active or completed beat
    if (curIdx >= 0 && tIdx <= curIdx) {
      return { updated: false, completed: false, paused: false, item };
    }
    for (let i = 0; i < tIdx; i++) {
      if (item.beats[i].status === 'pending' || item.beats[i].status === 'active') {
        item.beats[i].status = 'skipped_satisfied';
      }
    }
    item.beats[tIdx].status = 'active';
    item.deferCount = 0;
    item.pausedByDetour = false;
    item.updatedAt = now();
    return { updated: true, completed: false, paused: false, item };
  }

  // Default: 'complete'
  if (curIdx >= 0) {
    item.beats[curIdx].status = 'completed';
    const nextIdx = item.beats.findIndex((b, idx) => idx > curIdx && b.status === 'pending');
    if (nextIdx >= 0) {
      item.beats[nextIdx].status = 'active';
      item.deferCount = 0;
      item.pausedByDetour = false;
      item.updatedAt = now();
      return { updated: true, completed: false, paused: false, item };
    }
  }
  item.resolvedAtTick = Number(w?.tick) || 0;
  item.updatedAt = now();
  if (item.autoResolve !== false && item.status === 'active') {
    fadeOutDirective(w, item.id, FADE_OUT_ROUNDS);
  }
  return { updated: true, completed: true, paused: false, item };
}


export function getIntensityOptions(type = 'hint') {
  const tpl = INTENSITY_TEMPLATES[type] || INTENSITY_TEMPLATES.hint;
  return Object.entries(tpl).map(([key, meta]) => ({ key, ...meta }));
}

export function getIntensityLabel(type = 'hint', intensity = 'subtle') {
  const tpl = INTENSITY_TEMPLATES[type] || INTENSITY_TEMPLATES.hint;
  return tpl[intensity]?.label || INTENSITY_LABELS[intensity] || intensity;
}

export function getIntensityRule(type = 'hint', intensity = 'subtle') {
  const tpl = INTENSITY_TEMPLATES[type] || INTENSITY_TEMPLATES.hint;
  return tpl[intensity]?.rule || '';
}

/**
 * Add a strictly validated narrative directive / psychological hint.
 * Keeps target binding explicit by entity ID so hints never bleed onto the wrong NPC.
 */
export function addDirective(w, {
  type = 'hint',
  title = '',
  content = '',
  targetIds = [],
  intensity = 'subtle',
  scope = '',
  delayTicks = 0,
  ttlTicks = 6,
  permanent = undefined,
  source = 'manual',
  triggerCondition = '',
  beats = null,
  autoResolve = true,
}) {
  if (!w) throw Error('世界状态未就绪');
  const body = clean(content, 360);
  if (!body) throw Error('暗示或引导内容不能为空');
  const safeType = ['hint', 'direction', 'atmosphere'].includes(type) ? type : 'hint';
  const safeIntensity = ['subtle', 'moderate', 'strong'].includes(intensity) ? intensity : 'subtle';
  const defaultScope = DIRECTIVE_TYPES.find(x => x.key === safeType)?.defaultScope || 'in_scene_only';
  const safeScope = ['in_scene_only', 'backend_only', 'always_public'].includes(scope) ? scope : defaultScope;

  const validTargets = [];
  const targetNames = [];
  for (const id of Array.isArray(targetIds) ? targetIds : []) {
    const e = (w.entities || []).find(x => x.id === id);
    if (e && e.status !== 'dead') {
      validTargets.push(e.id);
      targetNames.push(e.name);
    }
  }
  if (safeType === 'hint' && !validTargets.length) {
    throw Error('潜意识暗示必须绑定至少一位存活的目标人物，以免错灌给无关角色');
  }

  w.directives ||= [];
  const curTick = Number(w.tick) || 0;
  const curRound = Number(w.chatRound) || 0;
  const curMsgCount = getEffectiveAssistantCount(w);
  const delay = Math.max(0, Math.min(20, Number(delayTicks) || 0));
  const isPerm = typeof permanent === 'boolean' ? permanent : (safeScope === 'always_public');
  const ttl = isPerm ? 0 : Math.max(1, Math.min(60, Number(ttlTicks) || 6));
  const item = {
    id: uid('dir'),
    type: safeType,
    title: clean(title || (safeType === 'hint' ? `暗示：${targetNames.join('、')}` : safeType === 'direction' ? '伏笔引导' : '场景氛围'), 80),
    content: body,
    targetIds: validTargets,
    targetNames,
    intensity: safeIntensity,
    scope: safeScope,
    permanent: isPerm,
    status: delay > 0 ? 'scheduled' : 'active', // scheduled | active | expired | cancelled
    activateTick: curTick + delay,
    expireTick: isPerm ? null : curTick + delay + ttl,
    activateRound: curRound + delay,
    expireRound: isPerm ? null : curRound + delay + ttl,
    startMsgCount: curMsgCount + delay,
    endMsgCount: isPerm ? null : curMsgCount + delay + ttl,
    ttlRounds: ttl,
    createdTick: curTick,
    createdRound: curRound,
    source,
    triggerCondition: clean(triggerCondition, 60),
    beats: (() => {
      if (!Array.isArray(beats) || !beats.length) return [];
      const cleaned = beats
        .map(b => (typeof b === 'string' ? clean(b, 80) : clean(b?.text, 80)))
        .filter(Boolean)
        .slice(0, 4);
      if (cleaned.length < 2) return [];
      return cleaned.map((t, idx) => ({ text: t, status: idx === 0 ? 'active' : 'pending' }));
    })(),
    autoResolve: autoResolve !== false,
    deferCount: 0,
    pausedByDetour: false,
    at: now(),
  };
  w.directives.unshift(item);
  if (w.directives.length > 60) w.directives.length = 60;
  if (item.source !== 'auto_director') bumpWorldRev(w);
  return item;
}

export function setDirectiveStatus(w, id, status) {
  const allowed = ['scheduled', 'active', 'fulfilled', 'expired', 'cancelled'];
  if (!allowed.includes(status)) throw Error('无效的引导状态');
  const item = (w?.directives || []).find(x => x.id === id);
  if (!item) throw Error('找不到该引导/暗示条目');
  item.status = status;
  if (status === 'active') {
    const curTick = Number(w?.tick) || 0;
    const curRound = Number(w?.chatRound) || 0;
    const curMsg = getEffectiveAssistantCount(w);
    if (item.startMsgCount != null && curMsg < Number(item.startMsgCount)) item.startMsgCount = curMsg;
    if (item.activateRound != null && curRound < Number(item.activateRound)) item.activateRound = curRound;
    if (item.activateTick != null && curTick < Number(item.activateTick)) item.activateTick = curTick;
    if (!item.permanent) {
      const ttl = Math.max(1, Number(item.ttlRounds) || 6);
      if (item.endMsgCount == null || curMsg >= Number(item.endMsgCount)) {
        item.startMsgCount = curMsg;
        item.endMsgCount = curMsg + ttl;
      }
      if (item.expireRound != null && curRound >= Number(item.expireRound)) {
        item.activateRound = curRound;
        item.expireRound = curRound + ttl;
      }
      if (item.expireTick != null && curTick >= Number(item.expireTick)) {
        item.activateTick = curTick;
        item.expireTick = curTick + ttl;
      }
    }
  }
  item.updatedAt = now();
  bumpWorldRev(w);
  return item;
}

export function setDirectivePermanent(w, id, isPermanent, ttlRounds = 6) {
  const item = (w?.directives || []).find(x => x.id === id);
  if (!item) throw Error('找不到该引导/暗示条目');
  item.permanent = Boolean(isPermanent);
  if (item.permanent) {
    item.expireTick = null;
    item.expireRound = null;
    item.endMsgCount = null;
    item.ttlRounds = 0;
    if (item.status === 'expired') item.status = 'active';
  } else {
    const curTick = Number(w?.tick) || 0;
    const curRound = Number(w?.chatRound) || 0;
    const curMsg = getEffectiveAssistantCount(w);
    const ttl = Math.max(1, Math.min(60, Number(ttlRounds) || 6));
    item.ttlRounds = ttl;
    item.activateRound = curRound;
    item.expireRound = curRound + ttl;
    item.startMsgCount = curMsg;
    item.endMsgCount = curMsg + ttl;
    item.activateTick = curTick;
    item.expireTick = curTick + ttl;
    if (item.status === 'expired') item.status = 'active';
  }
  item.updatedAt = now();
  bumpWorldRev(w);
  return item;
}

export function isDirectiveExpired(d, w) {
  if (!d || d.permanent === true) return false;
  const curMsg = getEffectiveAssistantCount(w);
  if (d.endMsgCount != null && curMsg >= 0) return curMsg >= Number(d.endMsgCount);
  const curTick = Number(w?.tick) || 0;
  const curRound = Number(w?.chatRound) || 0;
  if (d.expireRound != null) return curRound >= Number(d.expireRound);
  if (d.expireTick != null) return curTick > Number(d.expireTick);
  return false;
}

export function syncRoundFromChat(w, assistantCount) {
  if (!w || !Number.isFinite(assistantCount) || assistantCount < 0) {
    return { advanced: 0, activated: 0, expired: 0, chatRound: Number(w?.chatRound) || 0 };
  }
  w.meta ||= {};
  const curRound = Number(w.chatRound) || 0;
  if (w.meta.roundBaseMsgCount == null || !Number.isFinite(Number(w.meta.roundBaseMsgCount))) {
    w.meta.roundBaseMsgCount = Math.max(0, assistantCount - curRound);
    const syncRes = syncDirectivesForRound(w, curRound);
    return { advanced: 0, ...syncRes, chatRound: curRound };
  }
  const base = Number(w.meta.roundBaseMsgCount);
  const expected = assistantCount - base;
  if (expected > curRound) {
    w.chatRound = expected;
    const syncRes = syncDirectivesForRound(w, w.chatRound);
    return { advanced: expected - curRound, ...syncRes, chatRound: w.chatRound };
  }
  if (expected < 0) {
    w.meta.roundBaseMsgCount = Math.max(0, assistantCount - curRound);
  }
  const syncRes = syncDirectivesForRound(w, curRound);
  return { advanced: 0, ...syncRes, chatRound: curRound };
}

export function fadeOutDirective(w, id, rounds = FADE_OUT_ROUNDS) {
  const item = (w?.directives || []).find(x => x.id === id);
  if (!item) throw Error('找不到该引导/暗示条目');
  bumpWorldRev(w);
  const fadeLen = Math.max(1, Math.min(4, Number(rounds) || FADE_OUT_ROUNDS));
  const curTick = Number(w?.tick) || 0;
  const curRound = Number(w?.chatRound) || 0;
  const curMsg = getEffectiveAssistantCount(w);
  item.permanent = false;
  item.fadingForced = true;
  item.status = 'active';
  item.ttlRounds = fadeLen;
  item.activateRound = curRound;
  item.expireRound = curRound + fadeLen;
  item.startMsgCount = curMsg;
  item.endMsgCount = curMsg + fadeLen;
  item.activateTick = curTick;
  item.expireTick = curTick + fadeLen;
  item.updatedAt = now();
  return item;
}

export function isDirectiveFading(d, w) {
  if (!d || d.status !== 'active' || d.permanent === true) return false;
  if (isDirectiveWaiting(d, w) || isDirectiveExpired(d, w)) return false;
  const curMsg = getEffectiveAssistantCount(w);
  if (d.endMsgCount != null && curMsg >= 0) {
    const rem = Number(d.endMsgCount) - curMsg;
    return rem > 0 && rem <= FADE_OUT_ROUNDS;
  }
  const curRound = Number(w?.chatRound) || 0;
  const curTick = Number(w?.tick) || 0;
  if (d.expireRound != null) {
    const rem = Number(d.expireRound) - curRound;
    return rem > 0 && rem <= FADE_OUT_ROUNDS;
  }
  if (d.expireTick != null) {
    const rem = Number(d.expireTick) - curTick;
    return rem > 0 && rem <= FADE_OUT_ROUNDS;
  }
  return Boolean(d.fadingForced);
}

export function isDirectiveWaiting(d, w) {
  if (!d) return false;
  const curMsg = getEffectiveAssistantCount(w);
  if (d.startMsgCount != null && curMsg >= 0) return curMsg < Number(d.startMsgCount);
  const curTick = Number(w?.tick) || 0;
  const curRound = Number(w?.chatRound) || 0;
  if (d.activateRound != null) return curRound < Number(d.activateRound);
  return curTick < Number(d.activateTick || 0);
}

export function getDirectiveRemaining(d, w) {
  if (!d) return { mode: 'done', label: '已结束', remaining: null };
  if (d.status === 'fulfilled') return { mode: 'done', label: '已兑现', remaining: null };
  if (d.status === 'cancelled') return { mode: 'done', label: '已取消', remaining: null };
  if (d.status === 'expired') return { mode: 'expired', label: '已过期', remaining: 0 };
  if (d.permanent === true) return { mode: 'permanent', label: '永久常驻', remaining: null };
  const curRound = Number(w?.chatRound) || 0;
  const curTick = Number(w?.tick) || 0;
  const curMsg = getEffectiveAssistantCount(w);
  if (d.status === 'scheduled' || isDirectiveWaiting(d, w)) {
    if (d.startMsgCount != null && curMsg >= 0) {
      const wait = Math.max(1, Number(d.startMsgCount) - curMsg);
      return { mode: 'scheduled', label: `${wait} 轮后激活`, remaining: wait };
    }
    if (d.activateRound != null) {
      const wait = Math.max(1, Number(d.activateRound) - curRound);
      return { mode: 'scheduled', label: `${wait} 轮后激活`, remaining: wait };
    }
    return { mode: 'scheduled', label: `tick ${d.activateTick} 激活`, remaining: Math.max(1, Number(d.activateTick || 0) - curTick) };
  }
  if (d.endMsgCount != null && curMsg >= 0) {
    const rem = Math.max(0, Number(d.endMsgCount) - curMsg);
    if (rem === 0) return { mode: 'expired', label: '已过期', remaining: 0 };
    if (rem <= FADE_OUT_ROUNDS) return { mode: 'fading', label: `淡出中 · 余 ${rem} 轮`, remaining: rem };
    return { mode: 'active', label: `余 ${rem} 轮`, remaining: rem };
  }
  if (d.expireRound != null) {
    const rem = Math.max(0, Number(d.expireRound) - curRound);
    if (rem === 0) return { mode: 'expired', label: '已过期', remaining: 0 };
    if (rem <= FADE_OUT_ROUNDS) return { mode: 'fading', label: `淡出中 · 余 ${rem} 轮`, remaining: rem };
    return { mode: 'active', label: `余 ${rem} 轮`, remaining: rem };
  }
  if (d.expireTick != null) {
    const rem = Math.max(0, Number(d.expireTick) - curTick);
    if (rem === 0) return { mode: 'expired', label: '已过期', remaining: 0 };
    if (rem <= FADE_OUT_ROUNDS) return { mode: 'fading', label: `淡出中 · 余 ${rem} tick`, remaining: rem };
    return { mode: 'active', label: `余 ${rem} tick`, remaining: rem };
  }
  return { mode: 'permanent', label: '永久常驻', remaining: null };
}

export function syncDirectivesForTick(w, currentTick = w?.tick || 0) {
  let activated = 0;
  let expired = 0;
  for (const d of w?.directives || []) {
    if (d.status === 'scheduled' && d.activateRound == null && currentTick >= Number(d.activateTick || 0)) {
      d.status = 'active';
      activated += 1;
    }
    if (d.status === 'active' && d.permanent !== true && d.expireRound == null && d.expireTick != null && currentTick > Number(d.expireTick)) {
      d.status = 'expired';
      expired += 1;
    }
  }
  return { activated, expired };
}

export function syncDirectivesForRound(w, currentRound = w?.chatRound || 0) {
  let activated = 0;
  let expired = 0;
  const curMsg = getEffectiveAssistantCount(w);
  for (const d of w?.directives || []) {
    if (d.status === 'scheduled') {
      if (d.startMsgCount != null && curMsg >= Number(d.startMsgCount)) {
        d.status = 'active';
        activated += 1;
      } else if (d.startMsgCount == null && d.activateRound != null && currentRound >= Number(d.activateRound)) {
        d.status = 'active';
        activated += 1;
      }
    }
    if (d.status === 'active' && d.permanent !== true) {
      // Backfill direct msg-count anchor on any legacy directive so countdown ALWAYS works!
      if (d.endMsgCount == null) {
        const remGuess = d.expireRound != null
          ? Math.max(1, Number(d.expireRound) - currentRound)
          : Math.max(1, Number(d.ttlRounds) || Math.max(1, (Number(d.expireTick) || 6) - (Number(w?.tick) || 0)) || 6);
        d.ttlRounds = Math.min(60, remGuess);
        d.startMsgCount = curMsg;
        d.endMsgCount = curMsg + d.ttlRounds;
      }
      // Branch rollback / deleted-message guard: clamp bloated endMsgCount so deleted floors never freeze countdown
      const ttlMax = Math.max(1, Number(d.ttlRounds) || 6);
      if (d.endMsgCount != null && Number(d.endMsgCount) - curMsg > ttlMax) {
        d.endMsgCount = curMsg + ttlMax;
        d.startMsgCount = Math.min(Number(d.startMsgCount ?? curMsg), curMsg);
      }
      if (curMsg >= Number(d.endMsgCount)) {
        d.status = 'expired';
        expired += 1;
      }
    }
  }
  return { activated, expired };
}

/**
 * Deterministic conflict detector for active/scheduled hints bound to the same entity.
 */
export function detectDirectiveConflicts(w) {
  const activeHints = (w?.directives || []).filter(d => d.type === 'hint' && (d.status === 'active' || d.status === 'scheduled'));
  const byTarget = new Map();
  for (const d of activeHints) {
    for (const tid of d.targetIds || []) {
      const list = byTarget.get(tid) || [];
      list.push(d);
      byTarget.set(tid, list);
    }
  }
  const positiveRe = /(信任|相信|亲近|喜欢|依赖|放松|接纳|合作|安心)/;
  const negativeRe = /(怀疑|警惕|提防|厌恶|疏远|抗拒|背叛|不安|敌意)/;
  const conflicts = [];
  for (const [targetId, list] of byTarget.entries()) {
    if (list.length < 2) continue;
    const entity = (w?.entities || []).find(e => e.id === targetId);
    const hasPos = list.some(d => positiveRe.test(d.content));
    const hasNeg = list.some(d => negativeRe.test(d.content));
    const conflictType = hasPos && hasNeg ? 'semantic_opposition' : 'multiple_active_hints';
    conflicts.push({
      targetId,
      targetName: entity?.name || list[0].targetNames?.[0] || targetId,
      conflictType,
      directiveIds: list.map(d => d.id),
      titles: list.map(d => d.title),
      note: conflictType === 'semantic_opposition'
        ? '同一角色同时存在正向信任与负向怀疑类暗示，模型可能出现态度摇摆。'
        : `同一角色同时叠加了 ${list.length} 条生效/待激活暗示，建议精简以保持人设稳定。`,
    });
  }
  return conflicts;
}

/** Retrieve active global plot directions & atmosphere directives (used in backend reasoning). */
export function getBackendGlobalDirectives(w) {
  if (!w) return [];
  return (w.directives || [])
    .filter(d => d.status === 'active'
      && !isDirectiveWaiting(d, w)
      && !isDirectiveExpired(d, w)
      && (d.type === 'direction' || d.type === 'atmosphere'))
    .map(d => {
      const fading = isDirectiveFading(d, w);
      const activeBeat = Array.isArray(d.beats) && !d.pausedByDetour
        ? d.beats.find(b => b.status === 'active') || null
        : null;
      return {
        id: d.id,
        type: d.type,
        fading,
        intensity: fading ? `${getIntensityLabel(d.type, d.intensity)}·平滑淡出` : getIntensityLabel(d.type, d.intensity),
        content: d.content,
        ...(d.triggerCondition ? { triggerCondition: d.triggerCondition } : {}),
        ...(activeBeat ? { activeBeat: activeBeat.text } : {}),
        ...(d.pausedByDetour ? { pausedByDetour: true } : {}),
        rule: fading ? (FADE_OUT_RULES[d.type] || FADE_OUT_RULES.direction) : getIntensityRule(d.type, d.intensity),
      };
    });
}

/** Retrieve ONLY active hints bound strictly to a specific entity (used in backend reasoning). */
export function getBackendHintsForEntity(w, entityId) {
  if (!w || !entityId) return [];
  const curTick = Number(w.tick) || 0;
  return (w.directives || [])
    .filter(d => d.status === 'active'
      && !isDirectiveWaiting(d, w)
      && !isDirectiveExpired(d, w)
      && d.type === 'hint'
      && Array.isArray(d.targetIds)
      && d.targetIds.includes(entityId))
    .map(d => {
      const fading = isDirectiveFading(d, w);
      return {
        id: d.id,
        fading,
        intensity: fading ? `${getIntensityLabel('hint', d.intensity)}·平滑淡出` : getIntensityLabel('hint', d.intensity),
        hint: d.content,
        autonomyNote: fading ? FADE_OUT_RULES.hint : getIntensityRule('hint', d.intensity),
        personalityFilter: '须经由角色性格、当前困境与资源过滤后影响其个人线决策，绝不直接覆盖其自主意志或强迫机械服从。',
      };
    });
}

/**
 * Build exact, dynamically budgeted, THREE-LAYER prompt preview for SillyTavern injection:
 *   - Layer 1 (Background / Depth 3): off-screen NPC overview, active orgs, public/rumor events, dormant/deceased index
 *   - Layer 2 (Immediate Scene / Depth 1): active in-scene entities' current state, mood, location & movedFrom clue
 *   - Layer 3 (Continuity / Depth 0): active public commitments + strictly scoped director hints (per-type template + autonomy guardrail)
 */
export function buildInjectedPromptPreview(w, recentText = '', { maxChars = 1350, lastUserText = undefined } = {}) {
  if (!w) {
    return {
      text: '', backgroundLayer: '', immediateLayer: '', continuityLayer: '',
      activeHintsCount: 0, injectedTitles: [], injectedDirectiveIds: [], skippedDirectives: [], charCount: 0,
      stageMode: 'normal', routing: resolveStageRouting(null, ''), firewallStrippedCount: 0,
    };
  }
  const curTick = Number(w.tick) || 0;
  const hay = String(recentText || '');
  const oocScanText = lastUserText !== undefined ? String(lastUserText || '') : hay;
  const routing = resolveStageRouting(w, oocScanText);
  const isClimaxBlank = routing.effectiveMode === 'climax_blank';

  const activeChars = (w.entities || []).filter(e => e.status === 'active' && e.kind === 'character');
  const inSceneChars = hay
    ? activeChars.filter(e => matchEntityInText(e, hay))
    : activeChars.slice(0, 6);
  const inSceneIds = new Set(inSceneChars.map(e => e.id));
  const offSceneChars = activeChars.filter(e => !inSceneIds.has(e.id));
  const orgs = (w.entities || []).filter(e => e.status === 'active' && isOrgEntity(e)).slice(0, 6);
  const locs = (w.entities || []).filter(e => e.status === 'active' && isLocationEntity(e)).slice(0, 6);

  // Layer 1: Background overview (Depth 3)
  const bgLines = [];
  if (offSceneChars.length) {
    bgLines.push('离场人物概况：' + offSceneChars.slice(0, 10).map(e => `${escCell(e.name, 40)}(${escCell(e.state?.location || '未知', 30)}·${escCell(e.state?.doing || '日常', 40)})`).join('；'));
  }
  if (orgs.length) {
    bgLines.push('活跃组织/势力：' + orgs.map(o => `${escCell(o.name, 40)}(${escCell(o.state?.doing || '运转中', 40)})`).join('；'));
  }
  if (locs.length) {
    bgLines.push('关键地点：' + locs.map(l => escCell(l.name, 40)).join('、'));
  }
  const scoreEventRel = (ev, idx, total) => {
    let sc = idx / Math.max(1, total);
    const blob = `${ev.title || ''} ${ev.description || ''} ${(ev.participants || []).join(' ')}`;
    if (inSceneChars.some(e => matchEntityInText(e, blob))) sc += 2;
    if (hay && ev.title && hay.includes(ev.title)) sc += 1.5;
    if (ev.visibility === 'public') sc += 0.3;
    return sc;
  };
  const allPubEvents = isClimaxBlank
    ? []
    : (w.events || []).filter(ev => (ev.visibility === 'public' || ev.visibility === 'rumor') && ev.narrativeLevel === 'inject');
  const pubEvents = allPubEvents
    .map((ev, idx) => ({ ev, sc: scoreEventRel(ev, idx, allPubEvents.length) }))
    .sort((a, b) => b.sc - a.sc)
    .slice(0, 4)
    .map(x => x.ev);
  if (pubEvents.length) {
    bgLines.push('公开动态：' + pubEvents.map(ev => `[${ev.visibility === 'rumor' ? '传闻' : '公开'}]${escCell(ev.title, 40)}（${escCell(ev.description, 72)}）`).join('；'));
  }
  // Auto-gated by epistemic perception only (NEVER manual reveal; 'unseen' stays strictly locked!)
  const perceptiblePub = (w.npcTheaterLogs || [])
    .filter(l => ['witnessed', 'informed', 'public'].includes(l.perception || l.visibility) && l.mainChatBridge)
    .slice(0, 3);
  if (perceptiblePub.length) {
    bgLines.push('已知/可闻幕后动向（已发生者正文须延续不可打断）：' + perceptiblePub.map(l => `${escCell(l.entityName, 24)}：${escCell(l.mainChatBridge, 100)}`).join('；'));
  }
  const sleepingChars = (w.entities || []).filter(e => e.kind === 'character' && e.status === 'sleeping').map(e => escCell(e.name, 24)).slice(0, 12);
  const deadChars = (w.entities || []).filter(e => e.kind === 'character' && e.status === 'dead').map(e => escCell(e.name, 24)).slice(0, 12);
  if (sleepingChars.length || deadChars.length) {
    const idxParts = [];
    if (sleepingChars.length) idxParts.push(`休眠(${sleepingChars.join('、')})`);
    if (deadChars.length) idxParts.push(`已故·勿再出场(${deadChars.join('、')})`);
    bgLines.push('状态索引：' + idxParts.join('｜'));
  }
  const backgroundLayer = bgLines.length
    ? `[ORIGIN 世界背景层]\n${bgLines.join('\n')}\n[/ORIGIN 世界背景层]`
    : '';

  // Layer 2: Immediate in-scene entity state (Depth 1)
  const sceneLines = [];
  for (const e of inSceneChars.slice(0, 6)) {
    const pub = e.state?.publicGoal ? `｜目标：${escCell(e.state.publicGoal, 60)}` : '';
    const attireStr = e.state?.attire ? `｜着装：${escCell(e.state.attire, 48)}` : '';
    const fromClue = (e.lastState?.location && e.state?.location && e.lastState.location !== e.state.location)
      ? `（原在${escCell(e.lastState.location, 24)}）`
      : '';
    sceneLines.push(`- ${escCell(e.name, 40)}：${escCell(e.state?.doing || '日常', 80)}｜情绪：${escCell(e.state?.mood || '平静', 30)}｜位置：${escCell(e.state?.location || '未知', 40)}${fromClue}${attireStr}${pub}`);
  }
  const immediateLayer = sceneLines.length
    ? `[ORIGIN 当前场景层]\n仅呈现当前场景中可直接观察到的言行、神态、衣着与公开动向；${WORLD_BEHAVIOR_RULES.directorSceneGate}\n${sceneLines.join('\n')}\n[/ORIGIN 当前场景层]`
    : '';

  // Layer 3: Narrative continuity + per-type templated director directives (Depth 0)
  // Priority-based assembly reserving exact header/footer budget so active director hints
  // are NEVER silently sheared off by verbose backstage guides or closing-tag truncation.
  // Also dynamically borrows unused char budget from Depth 3 & Depth 1 (zero extra token cost)
  // so 5-way co-injection (routing + auto-director + hints + backstage bridges + commitments) fits cleanly.
  const clipLayerWithClosingTag = (layerText, closingTag, budget) => {
    if (!layerText || layerText.length <= budget) return layerText;
    const suffix = `…\n${closingTag}`;
    if (budget <= suffix.length) return closingTag.slice(0, budget);
    return `${layerText.slice(0, budget - suffix.length)}${suffix}`;
  };
  const budgetBg = Math.floor(maxChars * 0.34);
  const budgetImm = Math.floor(maxChars * 0.30);
  const fwBg = sanitizePublicInjection(backgroundLayer);
  const fwImm = sanitizePublicInjection(immediateLayer);
  const clippedBg = clipLayerWithClosingTag(fwBg.text, '[/ORIGIN 世界背景层]', budgetBg);
  const clippedImm = clipLayerWithClosingTag(fwImm.text, '[/ORIGIN 当前场景层]', budgetImm);
  const bgUnused = Math.max(0, budgetBg - clippedBg.length);
  const immUnused = Math.max(0, budgetImm - clippedImm.length);
  const budgetCont = Math.max(240, maxChars - budgetBg - budgetImm) + bgUnused + immUnused;

  const injectedTitles = [];
  const injectedDirectiveIds = [];
  const skippedDirectives = [];
  const eligibleDirs = [];
  for (const d of w.directives || []) {
    if (d.status !== 'active') {
      if (d.status === 'scheduled') skippedDirectives.push({ id: d.id, title: d.title, reason: `未到激活轮次（${getDirectiveRemaining(d, w).label}）` });
      continue;
    }
    if (isDirectiveWaiting(d, w)) {
      skippedDirectives.push({ id: d.id, title: d.title, reason: `未到激活轮次（${getDirectiveRemaining(d, w).label}）` });
      continue;
    }
    if (isDirectiveExpired(d, w)) {
      skippedDirectives.push({ id: d.id, title: d.title, reason: '已超出有效期' });
      continue;
    }
    if (d.scope === 'backend_only') {
      skippedDirectives.push({ id: d.id, title: d.title, reason: '仅后台与 NPC 幕后（不直接进正文）' });
      continue;
    }
    if (d.pausedByDetour) {
      skippedDirectives.push({ id: d.id, title: d.title, reason: '玩家已抽身转向，轻节拍自动暂停回归自由生态' });
      continue;
    }
    if (d.triggerCondition && !isTriggerConditionMatched(d.triggerCondition, hay)) {
      skippedDirectives.push({ id: d.id, title: d.title, reason: `等待触发条件：${d.triggerCondition}` });
      continue;
    }
    if (isClimaxBlank && !d.permanent && d.type === 'direction') {
      skippedDirectives.push({ id: d.id, title: d.title, reason: '高潮留白让戏中，暂缓伏笔推进' });
      continue;
    }
    if (d.type === 'hint') {
      const targetInScene = (Array.isArray(d.targetIds) && d.targetIds.some(id => inSceneIds.has(id)))
        || (Array.isArray(d.targetNames) && d.targetNames.some(n => matchEntityInText(activeChars.find(e => e.name === n) || { name: n, aliases: [] }, hay)));
      if (d.scope === 'in_scene_only' && hay && !targetInScene) {
        skippedDirectives.push({ id: d.id, title: d.title, reason: `目标（${d.targetNames.join('、')}）未在近期对话中出场` });
        continue;
      }
      if (!d.targetNames.length) {
        skippedDirectives.push({ id: d.id, title: d.title, reason: '缺少有效目标人物' });
        continue;
      }
    }
    eligibleDirs.push(d);
  }

  const CONT_HEAD = '[ORIGIN 叙事连续与引导层]\n';
  const CONT_TAIL = '\n[/ORIGIN 叙事连续与引导层]';
  const contBodyBudget = Math.max(80, budgetCont - CONT_HEAD.length - CONT_TAIL.length);
  const contLines = [];
  let contUsed = 0;
  const tryPushContLine = (line, { allowClip = false } = {}) => {
    if (!line) return false;
    const sep = contLines.length ? 1 : 0;
    if (contUsed + sep + line.length <= contBodyBudget) {
      contLines.push(line);
      contUsed += sep + line.length;
      return true;
    }
    if (allowClip) {
      const avail = contBodyBudget - contUsed - sep;
      if (avail >= 24) {
        const clipped = `${line.slice(0, avail - 1)}…`;
        contLines.push(clipped);
        contUsed += sep + clipped.length;
        return true;
      }
    }
    return false;
  };

  // Priority 0: Causal Director stage routing & beat emphasis (first-class pillar alongside Hints & Backstage)
  if (routing.directorBeatLine) {
    tryPushContLine(routing.directorBeatLine, { allowClip: true });
  }

  // Priority 1: Active director hints/directions (counted ONLY if actually injected!)
  let activeHintsCount = 0;
  for (const d of eligibleDirs.slice(0, 6)) {
    const fading = isDirectiveFading(d, w);
    const baseLabel = getIntensityLabel(d.type, d.intensity);
    const label = fading ? `${baseLabel}·平滑淡出` : baseLabel;
    const rule = fading ? (FADE_OUT_RULES[d.type] || FADE_OUT_RULES.hint) : getIntensityRule(d.type, d.intensity);
    let line;
    if (d.type === 'hint') {
      line = `- [潜意识暗示→${d.targetNames.join('、')}｜${label}] ${escCell(d.content, 200)}（${rule}${fading ? '' : '允许角色按自身人设犹豫或抗拒，勿让其自知被暗示'}）`;
    } else if (d.type === 'direction') {
      const activeBeat = Array.isArray(d.beats) ? d.beats.find(b => b.status === 'active') : null;
      const beatSuffix = activeBeat ? `｜当前节拍：${escCell(activeBeat.text, 64)}` : '';
      const effRule = routing.oocPreempted ? getIntensityRule('direction', 'subtle') : rule;
      line = `- [剧情伏笔｜${label}] ${escCell(d.content, 180)}${beatSuffix}（${effRule}）`;
    } else {
      line = `- [氛围节奏｜${label}] ${escCell(d.content, 200)}（${rule}）`;
    }
    if (tryPushContLine(line, { allowClip: activeHintsCount === 0 })) {
      activeHintsCount += 1;
      injectedTitles.push(d.title);
      if (d.id) injectedDirectiveIds.push(d.id);
    } else {
      skippedDirectives.push({ id: d.id, title: d.title, reason: '引导层字符预算不足，未注入正文' });
    }
  }

  // Priority 2: In-scene NPC theater bridges
  const inSceneTheater = (w.npcTheaterLogs || [])
    .filter(l => ['in_scene', 'witnessed', 'predicted_or_sensed', 'informed'].includes(l.perception || l.visibility) && l.mainChatBridge)
    .slice(0, 4);
  for (const tl of inSceneTheater) {
    const tag = tl.governingRule === 'npc_controls_main'
      ? '幕后已发生·动作锁定不可打断'
      : '在场同步·正文优先管制';
    tryPushContLine(`- [${tag}·${escCell(tl.entityName, 24)}] ${escCell(tl.mainChatBridge, 160)}`, { allowClip: true });
  }

  // Priority 3: Backstage guides (global & per-NPC)
  if (w.npcBackstageGuide && String(w.npcBackstageGuide).trim()) {
    tryPushContLine(`- [NPC幕后总体导向·最高优先] ${escCell(w.npcBackstageGuide, 220)}`, { allowClip: true });
  }
  const perGuides = w.npcBackstageGuides || {};
  for (const e of inSceneChars.slice(0, 4)) {
    const ng = String(perGuides[e.id] || '').trim();
    if (ng) tryPushContLine(`- [单独幕后导向→${escCell(e.name, 24)}｜服从总体导向] ${escCell(ng, 140)}`, { allowClip: true });
  }

  // Priority 4: Visible commitments (strict visibility whitelist — unknown/corrupted values fail closed!)
  const PUBLIC_COMM_VIS = new Set(['public', 'local', 'participants']);
  const activeComms = (w.commitments || [])
    .filter(c => (c.status === 'active' || c.status === 'delayed') && PUBLIC_COMM_VIS.has(resolveVisibility(c.visibility, 'private')) && (!hay || inSceneIds.has(c.ownerId) || (c.partnerId && inSceneIds.has(c.partnerId))))
    .map((c, idx) => {
      const kind = c.clockKind || inferClockKind(c.content);
      let sc = idx * 0.01;
      if (inSceneIds.has(c.ownerId) || (c.partnerId && inSceneIds.has(c.partnerId))) sc += 2;
      if (kind === 'objective_deadline') sc += 1;
      return { c, kind, sc };
    })
    .sort((a, b) => b.sc - a.sc)
    .slice(0, 4);
  for (const { c, kind } of activeComms) {
    const clockTag = kind === 'objective_deadline' ? '期限承诺' : '未完承诺';
    tryPushContLine(`- [${clockTag}] ${escCell(c.ownerName, 30)}${c.partnerName ? `→${escCell(c.partnerName, 30)}` : ''}：${escCell(c.content, 90)}`, { allowClip: false });
  }

  const clippedCont = contLines.length
    ? `${CONT_HEAD}${contLines.join('\n')}${CONT_TAIL}`
    : '';

  const fwCont = sanitizePublicInjection(clippedCont);
  const firewallStrippedCount = fwBg.strippedCount + fwImm.strippedCount + fwCont.strippedCount;

  const finalCont = clipLayerWithClosingTag(fwCont.text, '[/ORIGIN 叙事连续与引导层]', budgetCont);
  const combined = [clippedBg, clippedImm, finalCont].filter(Boolean).join('\n\n');
  return {
    text: combined,
    backgroundLayer: clippedBg,
    immediateLayer: clippedImm,
    continuityLayer: finalCont,
    activeHintsCount,
    injectedTitles,
    injectedDirectiveIds,
    skippedDirectives,
    charCount: combined.length,
    stageMode: routing.effectiveMode,
    routing,
    firewallStrippedCount,
  };
}
