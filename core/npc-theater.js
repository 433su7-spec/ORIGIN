import {
  getWorld,
  getSettings,
  saveWorld,
  uid,
  now,
  audit,
  isCharacterEntity,
  isPlayerEntity,
  isOrgEntity,
  isLocationEntity,
  isResourceEntity,
  selectActiveTargetNpcs,
  fnv1a32,
} from './store.js';
import { chatMessages, scanCharacters, stripPromptNoise, compactJson } from './adapter.js';
import { callModel } from './llm.js';
import { isFieldLocked } from './cleanup.js';
import { getBackendHintsForEntity, getBackendGlobalDirectives } from './director.js';
import { recordEntityKnowledge, updateRelationshipStanding } from './cognition.js';

const clean = (v, max = 600) => String(v ?? '').trim().slice(0, max);
const sameOrigin = (a, b) => { try { return Boolean(a && b) && new URL(a).origin === new URL(b).origin; } catch { return false; } };

export function countReadableChars(text) {
  return String(text || '').replace(/\s+/g, '').length;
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
        maxTokens: Math.max(4000, Number(n.maxTokens ?? 6000)),
        timeoutMs: Math.max(30000, Number(n.timeoutMs ?? 90000)),
      },
      model: n.model,
    };
  }
  return {
    isDedicated: false,
    apiOverride: {
      maxTokens: Math.max(6000, Number(s?.api?.maxTokens ?? 5000)),
      timeoutMs: Math.max(90000, Number(s?.api?.timeoutMs ?? 60000)),
    },
    model: s?.api?.model || '',
  };
}

function buildNpcRosterSnapshot(w, target) {
  const allActive = (w.entities || []).filter(e => isCharacterEntity(e) && e.status === 'active');
  return allActive.map(e => ({
    name: e.name,
    isPlayer: isPlayerEntity(e, w),
    isTarget: e.id === target.id,
    role: e.identity?.storyRole || '',
    location: e.state?.location || '未知',
    doing: e.state?.doing || '',
    mood: e.state?.mood || '平静',
    publicGoal: e.state?.publicGoal || e.state?.goal || '',
    relationshipWithTarget: (target.relationships || []).find(r => r.target === e.name || r.targetId === e.id)?.standing || '',
  }));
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
    const scope = scanCharacters();
    const first = scope?.cards?.[0];
    if (!first) return '';
    return [first.description, first.scenario].filter(Boolean).join('\n').slice(0, 750);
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
export async function runNpcTheater({ targetEntityId = null, force = false, includeAll = false } = {}) {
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
    return `${m.name}: ${t.length > cap ? `…${t.slice(-cap)}` : t}`;
  }).join('\n');

  let allTargets;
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
    const coreOnlyNpc = !includeAll && (getSettings().tokenSaving?.coreOnlyNpc !== false);
    const picked = selectActiveTargetNpcs(w, {
      coreOnly: coreOnlyNpc,
      fallbackRecentText: recentChatText,
      maxFallback: getSettings().tokenSaving?.maxAutoFallbackChars || 4,
    });
    allTargets = picked.list;
    selectionMeta = {
      mode: picked.mode,
      selectedCount: picked.list.length,
      totalActive: picked.totalActive,
      coreCount: picked.coreCount,
    };
  }
  if (!allTargets.length) {
    throw Error(targetEntityId ? '目标人物不存在或未处于活跃状态' : '当前没有可推演的活跃 NPC（已自动排除玩家主角）');
  }
  const lastAssistantMsg = [...msgs].reverse().find(m => m.role === 'assistant') || msgs.at(-1);
  const latestEndingAnchor = String(lastAssistantMsg?.cleanText || '').slice(-400);
  const floor = msgs.at(-1)?.id ?? 0;
  const worldview = extractWorldviewSummary();
  const assets = buildWorldAssetsContext(w);
  const globalDirectives = getBackendGlobalDirectives(w);
  const { apiOverride, isDedicated, model } = getEffectiveNpcApi();

  const backstageGuide = clean(w.npcBackstageGuide || '', 800);
  w.npcBackstageGuides ||= {};
  const generated = [];
  const failures = [];
  let skippedCached = 0;
  const sameBatchEvents = [];
  for (const e of allTargets) {
   try {
    const ai = e.profile?.aiParsed || {};
    const hints = getBackendHintsForEntity(w, e.id);
    const inSceneHint = recentChatText.includes(e.name);
    const roster = buildNpcRosterSnapshot(w, e);
    const npcGuide = clean(w.npcBackstageGuides[e.id] || '', 600);
    // CRITICAL FIX: Per-NPC start time MUST come strictly from THIS NPC's last backstage log,
    // or '新剧情开始' if this NPC has never been run yet — NEVER from global w.meta.latestWorldTime
    // (which already equals the END of main chat and caused "最后时间 → 最后时间"!).
    const prevSelfLog = w.npcTheaterLogs.find(l => l.entityId === e.id);
    const prevFloor = Number.isFinite(Number(prevSelfLog?.endFloor)) ? Number(prevSelfLog.endFloor) : null;
    const windowStart = prevSelfLog?.endTimeLabel
      ? clean(prevSelfLog.endTimeLabel, 80)
      : '新剧情开始';
    const allChatMsgs = chatMessages().filter(m => !m.hidden);
    const spanMsgs = prevFloor != null
      ? allChatMsgs.filter(m => Number(m.id) > prevFloor).slice(-16)
      : allChatMsgs.slice(-16);
    const recentOtherBackstage = [
      ...sameBatchEvents,
      ...w.npcTheaterLogs
        .filter(l => l.entityId !== e.id)
        .slice(0, 6)
        .map(l => ({
          entityName: l.entityName,
          timeSpan: l.timeSpan,
          endTimeLabel: l.endTimeLabel,
          summary: clean(l.narrative, 180),
          affectedActors: l.affectedActors || [],
          awareActors: l.awareActors || [],
          perception: l.perception,
        })),
    ].slice(0, 8);
    const fingerprint = fnv1a32(compactJson({
      id: e.id,
      floor,
      tail: recentChatText.slice(-300),
      time: w.meta?.latestWorldTime || '',
      guide: backstageGuide,
      npcGuide,
      windowStart,
      state: e.state || {},
      hints: hints.map(h => h.id || h.content),
      dirs: globalDirectives.map(d => d.id || d.content),
      batch: sameBatchEvents.length,
    }));
    const cached = !force && w.npcTheaterLogs.find(l => l.entityId === e.id && l.contextHash === fingerprint && Number(l.charCount) >= 350);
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
2. 【字数硬指标】narrative（独立幕后正文）**不得少于 350 个汉字**（建议 420~680 字），细腻写清这段时间窗口内的动作、心理、暗流与客观结果。
3. 【导向层级与多维驱动（严格优先级：总体导向 > 单独导向）】
   - **① 总体导向（最高优先级，全局约束）**：见 user.backstageGuide；
   - **② 该角色单独幕后导向（次级优先级，服从总体导向）**：见 user.npcGuide；
   - 若②与①有任何冲突，**必须无条件以①总体导向为准**，在不违背总体导向的前提下执行②单独导向！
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
6. 【完全自主意志】在符合时间窗口与世界观能力的前提下，允许角色做出一切他/她能做到的事（帮扶、复仇、权衡算计、交易、竞争、抢夺、感情背叛或暗中截胡等，包括对主角不利的行动），结果严格按自身能力边界判定。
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
  "narrative": "至少 350 字、严格截止至正文结束时间的幕后正文",
  "mainChatBridge": "仅当 perception 不是 unseen 时填写 1~2 句正文衔接或动作锁定提示；若 perception 为 unseen 必须留空字符串",
  "stateUpdate": {"doing":"","mood":"","location":"","publicGoal":"","nextStep":""},
  "knowledgeGained": [{"fact":"","source":"","certainty":"observed|told|inferred|rumor"}],
  "relationSignals": [{"target":"","signal":"hostile|betray|distrust|conflict|warm|trust|cooperate","evidence":""}]
}`;

    const userPayload = {
      worldview,
      worldAssets: assets,
      globalDirectives,
      backstageGuide,
      recentChat: msgs,
      worldTime: {
        worldTick: Number(w.tick) || 0,
        chatRound: Number(w.chatRound) || 0,
        previousLatestTime: w.meta?.latestWorldTime || '尚未标注',
        stagnantTicks: Number(e.stagnantTicks) || 0,
        likelyInScene: inSceneHint,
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
        lastState: e.lastState || null,
        knownFacts: (e.knowledge || []).slice(-10).map(k => ({ fact: k.fact, certainty: k.certainty })),
        relationships: (e.relationships || []).slice(-8),
      },
      npcGuide,
      guidePrecedence: '总体导向 > 单独导向',
      strictTimeWindow: {
        start: windowStart,
        prevEndFloor: prevFloor,
        currentFloor: floor,
        hardEnd: '最新正文结束时间（严禁越过，也严禁写成最后时间→最后时间！）',
      },
      spanChatSinceLastBackstage: spanMsgs.map(m => { const t = String(m.text || ''); return `${m.name}: ${t.length > 700 ? `…${t.slice(-700)}` : t}`; }),
      latestMainChatEndingAnchor: latestEndingAnchor,
      recentOtherBackstage,
      hints,
      roster,
    };

    const out = await callModel('npc-theater', [
      { role: 'system', content: sys },
      { role: 'user', content: JSON.stringify(userPayload) },
    ], {
      apiOverride,
      circuitScope: isDedicated ? 'npc' : 'main',
      target: isDedicated ? 'npc-theater-api' : 'npc-theater-fallback',
    });

    const validPerceptions = ['in_scene', 'witnessed', 'predicted_or_sensed', 'informed', 'unseen'];
    let perception = validPerceptions.includes(out.perception)
      ? out.perception
      : (inSceneHint ? 'in_scene' : 'unseen');
    const rawAware = Array.isArray(out.awareActors) ? out.awareActors.map(x => clean(x, 40)).filter(Boolean) : [];
    const pName = String(w.meta?.player?.name || '').trim();
    const playerAware = rawAware.some(n => (pName && n === pName) || /^(主角|玩家|user|<user>|\{\{user\}\})$/i.test(n));
    // Code-level epistemic safeguard: if model claims witnessed/informed but explicitly lists awareActors WITHOUT the player and not in scene, force unseen!
    if ((perception === 'witnessed' || perception === 'informed') && !playerAware && !inSceneHint) {
      perception = 'unseen';
    }
    const governingRule = (perception === 'in_scene') ? 'main_controls_npc' : 'npc_controls_main';
    let narrative = clean(out.narrative, 4500);
    let charCount = countReadableChars(narrative);

    // 350-char hard floor guard: run one targeted expansion pass if first draft fell short
    let expandedRetry = false;
    if (charCount < 350) {
      try {
        const expOut = await callModel('npc-theater-expand', [
          { role: 'system', content: '你是 NPC 幕后扩写器。请在不改变既定事实、时间区间与感知判定的前提下，将以下草稿扩写润色为至少 420 个汉字的完整独立幕后正文（增加具体动作、环境感官、心理博弈与行动结果）。只输出 JSON：{"narrative":"扩写后的正文"}' },
          { role: 'user', content: compactJson({ npc: e.name, timeSpan: out.timeSpan, perception, goal: out.goal, schemes: out.schemes, draft: narrative }) },
        ], {
          apiOverride,
          circuitScope: isDedicated ? 'npc' : 'main',
          temperature: 0.75,
          maxTokens: 2500,
          target: `${e.name}-expand`,
        });
        const expText = clean(expOut?.narrative || '', 4500);
        if (countReadableChars(expText) > charCount) {
          narrative = expText;
          charCount = countReadableChars(narrative);
          expandedRetry = true;
        }
      } catch { /* keep original narrative if expansion fails */ }
    }
    const rawEnd = clean(out.endTimeLabel || '', 80);
    const endTimeLabel = (!rawEnd || /最新正文结束时间/.test(rawEnd))
      ? clean(w.meta?.latestWorldTime || `第 ${Number(w.chatRound) || 0} 轮结束`, 80)
      : rawEnd;
    let timeSpan = clean(out.timeSpan || `${windowStart} → ${endTimeLabel}`, 120);
    if (!timeSpan.includes('→') || (windowStart !== endTimeLabel && timeSpan.startsWith(endTimeLabel))) {
      timeSpan = `${windowStart} → ${endTimeLabel}`;
    }

    if (out.endTimeLabel) {
      w.meta ||= {};
      w.meta.latestWorldTime = endTimeLabel;
    }

    const su = out.stateUpdate || {};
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
      relatedToMainChat: Boolean(perception !== 'unseen' || inSceneHint || out.relatedToMainChat),
      timeSpan,
      windowStart,
      endFloor: floor,
      endSwipe: Number(allVisible.at(-1)?.swipe ?? msgs.at(-1)?.swipe ?? 0),
      npcGuideUsed: npcGuide,
      endTimeLabel,
      endStateMatchCheck: clean(out.endStateMatchCheck || '', 260),
      perception,
      visibility: perception === 'unseen' ? 'offscreen_secret' : (perception === 'in_scene' || perception === 'predicted_or_sensed') ? 'in_scene' : 'public',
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
      links: Array.isArray(out.links) ? out.links.map(x => clean(x, 160)).filter(Boolean).slice(0, 6) : [],
      narrative,
      charCount,
      contextHash: fingerprint,
      expandedRetry,
      mainChatBridge: perception === 'unseen' ? '' : clean(out.mainChatBridge || '', 320),
    };

    w.npcTheaterLogs.unshift(logEntry);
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
      entityName: logEntry.entityName,
      timeSpan: logEntry.timeSpan,
      endTimeLabel: logEntry.endTimeLabel,
      summary: clean(logEntry.narrative, 180),
      affectedActors: logEntry.affectedActors,
      awareActors: logEntry.awareActors,
      perception: logEntry.perception,
    });

    // Sync concise live state back to entity (respecting manual locks; NEVER touching e.profile!)
    const prevLoc = e.state?.location || '';
    const prevDoing = e.state?.doing || '';
    for (const k of ['doing', 'mood', 'location', 'publicGoal', 'nextStep']) {
      const val = clean(su[k], k === 'publicGoal' ? 200 : 140);
      if (val && !isFieldLocked(e, `state.${k}`)) {
        e.state ||= {};
        e.state[k] = val;
      }
    }
    if (e.state?.publicGoal && !isFieldLocked(e, 'state.publicGoal')) e.state.goal = e.state.publicGoal;
    if ((e.state?.doing !== prevDoing) || (e.state?.location !== prevLoc)) {
      e.lastState = { location: prevLoc, doing: prevDoing, tick: Number(w.tick) || 0 };
      e.stagnantTicks = 0;
    }

    for (const k of Array.isArray(out.knowledgeGained) ? out.knowledgeGained.slice(0, 4) : []) {
      if (k?.fact) recordEntityKnowledge(e, { fact: k.fact, source: k.source || '幕后经历', certainty: k.certainty || 'inferred', floor });
    }
    for (const rs of Array.isArray(out.relationSignals) ? out.relationSignals.slice(0, 4) : []) {
      if (rs?.target && rs?.signal) {
        const tgt = w.entities.find(x => x.name === rs.target);
        updateRelationshipStanding(e, tgt?.id || null, rs.target, rs.signal, rs.evidence || '');
      }
    }
   } catch (npcErr) {
     failures.push({ entityId: e.id, entityName: e.name, error: String(npcErr?.message || npcErr).slice(0, 180) });
     console.warn(`[ORIGIN] NPC 幕后推演跳过「${e.name}」:`, npcErr);
   }
  }

  if (!generated.length && failures.length) {
    throw Error(failures[0].error);
  }
  audit(w, 'npc-theater-run', `推演 ${generated.length - skippedCached} 名新 NPC 幕后，复用缓存 ${skippedCached} 名，跳过失败 ${failures.length} 名（${isDedicated ? '独立API' : '主API回退'}）`);
  await saveWorld();
  return { count: generated.length, skippedCached, failures, logs: generated, selectionMeta, isDedicated, model };
}

export function deleteTheaterLog(w, logId) {
  if (!w?.npcTheaterLogs) return false;
  const idx = w.npcTheaterLogs.findIndex(x => x.id === logId);
  if (idx < 0) return false;
  w.npcTheaterLogs.splice(idx, 1);
  return true;
}
