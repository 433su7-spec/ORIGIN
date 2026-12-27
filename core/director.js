import { uid, now, isOrgEntity, isLocationEntity, WORLD_BEHAVIOR_RULES, getCtx } from './store.js';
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
    at: now(),
  };
  w.directives.unshift(item);
  if (w.directives.length > 60) w.directives.length = 60;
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
      return {
        id: d.id,
        type: d.type,
        fading,
        intensity: fading ? `${getIntensityLabel(d.type, d.intensity)}·平滑淡出` : getIntensityLabel(d.type, d.intensity),
        content: d.content,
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
export function buildInjectedPromptPreview(w, recentText = '', { maxChars = 1350 } = {}) {
  if (!w) {
    return {
      text: '', backgroundLayer: '', immediateLayer: '', continuityLayer: '',
      activeHintsCount: 0, injectedTitles: [], skippedDirectives: [], charCount: 0,
    };
  }
  const curTick = Number(w.tick) || 0;
  const hay = String(recentText || '');

  const activeChars = (w.entities || []).filter(e => e.status === 'active' && e.kind === 'character');
  const inSceneChars = hay
    ? activeChars.filter(e => hay.includes(e.name))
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
  const pubEvents = (w.events || [])
    .filter(ev => (ev.visibility === 'public' || ev.visibility === 'rumor') && ev.narrativeLevel === 'inject')
    .slice(-4);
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
    ? `[ORIGIN 当前场景层]\n严禁泄露未公开秘密、私人计划或后台数值；${WORLD_BEHAVIOR_RULES.directorSceneGate}\n${sceneLines.join('\n')}\n[/ORIGIN 当前场景层]`
    : '';

  // Layer 3: Narrative continuity + per-type templated director directives (Depth 0)
  // Priority-based assembly reserving exact header/footer budget so active director hints
  // are NEVER silently sheared off by verbose backstage guides or closing-tag truncation.
  const budgetBg = Math.floor(maxChars * 0.34);
  const budgetImm = Math.floor(maxChars * 0.30);
  const budgetCont = Math.max(240, maxChars - budgetBg - budgetImm);

  const injectedTitles = [];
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
    if (d.type === 'hint') {
      if (d.scope === 'in_scene_only' && hay && !d.targetNames.some(n => hay.includes(n))) {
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
      line = `- [剧情伏笔｜${label}] ${escCell(d.content, 200)}（${rule}）`;
    } else {
      line = `- [氛围节奏｜${label}] ${escCell(d.content, 200)}（${rule}）`;
    }
    if (tryPushContLine(line, { allowClip: activeHintsCount === 0 })) {
      activeHintsCount += 1;
      injectedTitles.push(d.title);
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
    .filter(c => (c.status === 'active' || c.status === 'delayed') && (!c.visibility || PUBLIC_COMM_VIS.has(c.visibility)) && (!hay || inSceneIds.has(c.ownerId) || (c.partnerId && inSceneIds.has(c.partnerId))))
    .slice(-4);
  for (const c of activeComms) {
    tryPushContLine(`- [未完承诺] ${escCell(c.ownerName, 30)}${c.partnerName ? `→${escCell(c.partnerName, 30)}` : ''}：${escCell(c.content, 90)}`, { allowClip: false });
  }

  const clippedCont = contLines.length
    ? `${CONT_HEAD}${contLines.join('\n')}${CONT_TAIL}`
    : '';

  const clipLayerWithClosingTag = (layerText, closingTag, budget) => {
    if (!layerText || layerText.length <= budget) return layerText;
    const suffix = `…\n${closingTag}`;
    if (budget <= suffix.length) return closingTag.slice(0, budget);
    return `${layerText.slice(0, budget - suffix.length)}${suffix}`;
  };
  const clippedBg = clipLayerWithClosingTag(backgroundLayer, '[/ORIGIN 世界背景层]', budgetBg);
  const clippedImm = clipLayerWithClosingTag(immediateLayer, '[/ORIGIN 当前场景层]', budgetImm);
  const combined = [clippedBg, clippedImm, clippedCont].filter(Boolean).join('\n\n');
  return {
    text: combined,
    backgroundLayer: clippedBg,
    immediateLayer: clippedImm,
    continuityLayer: clippedCont,
    activeHintsCount,
    injectedTitles,
    skippedDirectives,
    charCount: combined.length,
  };
}
