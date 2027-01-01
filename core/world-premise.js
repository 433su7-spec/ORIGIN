/**
 * ORIGIN v4.3.0 — Autonomous Worldbook Premise Recognition Engine.
 *
 * Dual-layer architecture with 6 anti-waste guardrails:
 *   Layer 1: Zero-token heuristic classifier with negation-window reversal
 *            (e.g. "纯爱无NTR" adds ntr_drama to excludedGenres with -6 penalty).
 *   Layer 2: Controlled lightweight LLM call (<=2400 chars input, maxTokens 1600,
 *            temperature 0.15) with strict enum & excludedGenres whitelist validation.
 *
 * Guardrails:
 *   1. Strict input/output token caps.
 *   2. FNV-1a sourceHash cache skip when detectedBy === 'llm'.
 *   3. No silent LLM rerun on small hash drift (sets meta.worldPremiseStale = true).
 *   4. Short-circuit < 80 effective chars or mode === 'scan-fast' to Layer 1.
 *   5. Per-chat in-flight Promise lock (inFlightPremiseByChat).
 *   6. 10-minute failure cooldown (meta.premiseFailCooldownUntil).
 */

import { collectPremiseSources, loadActiveWorldbookEntries } from './adapter.js';
import { callModel as defaultCallModel } from './llm.js';
import {
  GENRE_LABELS,
  GENRE_RECOMMENDED_PACING,
  VALID_GENRES,
  VALID_NTR_MODES,
  normalizeGenre,
  normalizeNtrMode,
  normalizePacing,
  normalizeWorldPremise,
} from './npc-momentum.js';

export const PREMISE_MAX_INPUT_CHARS = 2400;
export const PREMISE_LLM_MAX_TOKENS = 1600;
export const PREMISE_LLM_TEMPERATURE = 0.15;
export const PREMISE_MIN_LLM_CHARS = 80;
export const PREMISE_FAIL_COOLDOWN_MS = 10 * 60 * 1000;

// Step 1: Positive idioms & double negatives that must NEVER trigger exclusion
const POSITIVE_IDIOM_OR_DOUBLE_NEG_RE = /(?:不禁|情不自禁|(?:无法|不可|难以|绝难|未能)避免|不能没有|并非没有|不乏)(?:任何|一切|产生|出现|发生|的|\s){0,6}$/;

// Step 2: Character personality/loyalty negation (never bans a genre; for ntr_drama yields 0 score)
const BEHAVIOR_TRAIT_NEG_RE = /(?:从不|从来不|从来没有|从没|从未|绝不会|决不会|不会|不敢|不愿|不肯|不善|不擅|不懂|懒得|羞于|嘴上不|嘴硬不|发誓不|誓不|不想(?![写看走搞]))(?:会|去|再|轻易|主动|故意|乱)?[\s"'“”‘’《》【】()（）·\-]{0,2}$/;

// Step 3: Author/world-level genre exclusion prefix
const NEGATION_PREFIX_RE = /(?:不会出现|不会有|不会存在|不会包含|不会含有|不会带有|不会加入|不会引入|不会涉及|不会发生|不会产生|不可能出现|不可能有|不可能发生|不存在|并无|毫无|明确禁止|绝对不要|绝对不|坚决不|绝无|绝不|拒绝|谢绝|排斥|排除|不包含|不含|不涉及|不接受|不希望|不想写|不想看|不想走|不写|别写|千万别|千万不要|不允许|不准|不可|不得|不要|严禁|禁止|杜绝|避免|切忌|切勿|切莫|请勿|勿|避雷|纯爱无|并非|不是|没有|不走|不搞|无|非|不|(?<!不)禁)(?:任何|一切|丝毫|半点|这种|此类|过分|多余|形式|类型|成分|元素|要素|题材|内容|剧情|情节|路线|方向|出现|存在|包含|含有|带有|加入|引入|涉及|产生|发生|写|有|的|[\s"'“”‘’《》【】()（）·\-：:]){0,12}$/;

// Past-trauma / ex-partner guards for broad drama terms (e.g. "曾被前任出轨伤害", "遭遇出轨创伤")
const PAST_EX_TRAUMA_PREFIX_RE = /(?:前任|前男友|前女友|前夫|前妻|曾被|曾经被|遭到过|遭遇过|经历过|曾经的|过去的)(?:[^。！？!?\n；;，,]{0,8})$/;
const PAST_TRAUMA_SUFFIX_RE = /^(?:创伤|阴影|伤害|经历|往事|过去|后)/;

// Split NTR terms: core exclusive NTR markers (1 hit decisive) vs broad relationship-drama markers (need >=2 non-trauma hits)
const CORE_NTR_TERMS = new Set([
  'ntr', 'netorare', 'netori', '绿帽', '戴绿帽', '牛头人', '寝取',
  '黄毛', '苦主', '恶堕', '抢妻', '绿奴', 'cuckold',
]);
const BROAD_NTR_TERMS = new Set([
  '出轨', '偷情', '偷腥', '红杏出墙', '背德', '不伦', '横刀夺爱',
  '劈腿', '撬墙角', '挖墙脚', '情感背叛', '背叛恋人', '背叛伴侣',
  '背叛男友', '背叛女友', '背叛丈夫', '背叛妻子',
]);

const GENRE_KEYWORDS = Object.freeze({
  pure_romance: {
    strong: ['纯爱', '恋爱', '双向奔赴', '甜宠', '暗恋', '青梅竹马', '情侣', '恋人', '情书', '告白', '表白', '初恋', '1v1', 'happy ending', '甜宠he', '纯爱he'],
    normal: ['心动', '暧昧', '校园恋', '同居', '约会', '婚礼', '白头偕老', '专一', '独宠'],
  },
  comedy: {
    strong: ['搞笑', '喜剧', '沙雕', '爆笑', '无厘头', '吐槽', '段子', '玩梗', '逗比', '欢乐向'],
    normal: ['欢喜冤家', '误会', '社死', '整活', '脱线', '蠢萌', '幽默', '轻松搞笑'],
  },
  cultivation: {
    strong: ['修仙', '玄幻', '仙侠', '修真', '练气', '筑基', '金丹', '元婴', '化神', '渡劫', '飞升', '宗门', '灵根', '灵气'],
    normal: ['丹药', '法宝', '功法', '秘境', '长老', '道侣', '天劫', '修士', '妖兽', '剑修', '心魔', '神识'],
  },
  healing_assist: {
    strong: ['治愈', '救赎', '暖心', '温馨', '陪伴', '疗愈', '双向救赎', '慢热治愈'],
    normal: ['温柔', '安慰', '照顾', '扶持', '小确幸', '烟火气', '茶馆', '咖啡店', '田园'],
  },
  mystery_business: {
    strong: ['悬疑', '推理', '探案', '侦探', '商战', '职场', '刑侦', '谍战', '谜团', '破案'],
    normal: ['线索', '嫌疑', '真相', '幕后黑手', '资本', '收购', '股权', '审计', '董事会', '委托'],
  },
  revenge_scheme: {
    strong: ['复仇', '权谋', '宫斗', '宅斗', '黑化', '夺嫡', '朝堂', '算计', '报仇', '血海深仇'],
    normal: ['阴谋', '暗算', '布局', '反杀', '棋子', '政变', '皇位', '世家', '死敌', '卧薪尝胆', '背叛'],
  },
  ntr_drama: {
    strong: ['ntr', 'netorare', 'netori', '绿帽', '戴绿帽', '出轨', '牛头人', '横刀夺爱', '寝取', '黄毛', '苦主', '恶堕', '抢妻', '绿奴', 'cuckold'],
    normal: ['劈腿', '撬墙角', '挖墙脚', '戴绿', '夺爱', '情感背叛', '背叛恋人', '背叛伴侣', '背叛男友', '背叛女友', '背叛丈夫', '背叛妻子', '移情别恋', '脚踏两船', '偷情', '偷腥', '红杏出墙', '背德', '不伦'],
  },
  slice_of_life: {
    strong: ['日常', '轻松生活', '种田', '慢生活', '校园日常', '生活流', '都市日常', '平淡'],
    normal: ['上学', '打工', '做饭', '逛街', '放学', '周末', '邻里', '社团', '宿舍'],
  },
});

// Per-chat in-flight Promise lock
const inFlightPremiseByChat = new Map();

export function fnv1a32(str) {
  const s = String(str ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Layer 1: Zero-token heuristic classifier with negation-window reversal.
 * Checks an 8-char prefix before every keyword hit for negation markers:
 * when negated, applies a -6 penalty and records the genre in excludedGenres.
 */
export function classifyPremiseHeuristic(rawText) {
  const text = String(rawText || '').trim();
  const scores = {};
  const excludedSet = new Set();
  const evidence = [];
  const lower = text.toLowerCase();
  let coreNtrHits = 0;
  let broadNtrHits = 0;

  for (const genre of Object.keys(GENRE_KEYWORDS)) {
    const cfg = GENRE_KEYWORDS[genre];
    let score = 0;
    const hitTerms = [];

    const scanList = (words, weight) => {
      for (const word of words) {
        const wLower = word.toLowerCase();
        const isAscii = /^[a-z0-9]+$/i.test(wLower);
        const re = new RegExp(isAscii ? `\\b${escapeRe(wLower)}\\b` : escapeRe(wLower), 'gi');
        let match;
        let count = 0;
        while ((match = re.exec(lower)) !== null && count < 4) {
          count++;
          const idx = match.index;
          const prefixStart = Math.max(0, idx - 16);
          const rawPrefix = text.slice(prefixStart, idx);
          const prefix = rawPrefix.split(/[。！？!?\n；;，,]/).pop() || '';
          const trimmedPrefix = prefix.trim();
          const tailAfterWord = text.slice(idx + word.length, idx + word.length + 4);
          const isGenreScoped = /(?:题材|标签|内容|要素|元素|向|流|系|文|路线|主线)/.test(tailAfterWord);

          // 3-step orthogonal prefix pipeline:
          // ① Positive idiom / double negation -> direct positive
          // ② Character behavior/loyalty negation (non-genre-scoped) -> do NOT exclude; 0 score for ntr_drama
          // ③ Author/world-level genre negation -> exclude genre
          const isPositiveIdiom = POSITIVE_IDIOM_OR_DOUBLE_NEG_RE.test(trimmedPrefix);
          if (!isPositiveIdiom && BEHAVIOR_TRAIT_NEG_RE.test(trimmedPrefix) && !isGenreScoped) {
            if (genre !== 'ntr_drama') {
              score += weight * 0.6;
            }
            continue;
          }
          if (!isPositiveIdiom && NEGATION_PREFIX_RE.test(prefix)) {
            score -= 6;
            excludedSet.add(genre);
            continue;
          }

          // Past-trauma / ex-partner guard for broad NTR/drama backstory (e.g. "曾被前任出轨伤害", "遭遇出轨创伤")
          const isPastTraumaContext = genre === 'ntr_drama'
            && BROAD_NTR_TERMS.has(wLower)
            && (PAST_EX_TRAUMA_PREFIX_RE.test(trimmedPrefix) || PAST_TRAUMA_SUFFIX_RE.test(tailAfterWord.trim()));

          if (isPastTraumaContext) {
            score += weight * 0.25;
          } else {
            score += weight;
            if (genre === 'ntr_drama') {
              if (CORE_NTR_TERMS.has(wLower)) coreNtrHits++;
              else if (BROAD_NTR_TERMS.has(wLower)) broadNtrHits++;
            }
            if (hitTerms.length < 3) hitTerms.push(word);
          }
        }
      }
    };

    scanList(cfg.strong, 3);
    scanList(cfg.normal, 1.5);
    scores[genre] = score;

    if (score >= 3 && hitTerms.length && evidence.length < 3) {
      evidence.push(`${GENRE_LABELS[genre] || genre}: ${hitTerms.join('/')}`);
    }
  }

  // Disambiguate NTR vs pure_romance: only suppress pure_romance when core NTR terms hit >= 1
  // or non-trauma broad NTR terms hit >= 2 (prevents "前任出轨后纯爱重逢" from being misclassified).
  if (!excludedSet.has('ntr_drama') && scores.ntr_drama >= 3 && (coreNtrHits >= 1 || broadNtrHits >= 2)) {
    scores.pure_romance = 0;
  }

  // Filter out excluded genres from positive candidates
  const ranked = Object.entries(scores)
    .filter(([g, sc]) => !excludedSet.has(g) && sc > 0)
    .sort((a, b) => b[1] - a[1]);

  let primaryGenre = 'other';
  let subGenres = [];
  let confidence = 'low';

  if (ranked.length > 0) {
    const [top1G, top1S] = ranked[0];
    primaryGenre = top1G;
    if (top1S >= 9) confidence = 'high';
    else if (top1S >= 4.5) confidence = 'medium';
    else confidence = 'low';

    if (ranked.length > 1) {
      const [top2G, top2S] = ranked[1];
      if (top2S >= 3 && top2S >= top1S * 0.55) {
        subGenres.push(top2G);
      }
    }
    if (ranked.length > 2) {
      const [top3G, top3S] = ranked[2];
      if (top3S >= 3 && top3S >= top1S * 0.55) {
        subGenres.push(top3G);
      }
    }
  }

  const excludedGenres = [...excludedSet].filter(g => VALID_GENRES.includes(g)).slice(0, 6);
  const ntrMode = excludedSet.has('ntr_drama')
    ? 'forbidden'
    : primaryGenre === 'ntr_drama'
      ? 'core'
      : (subGenres.includes('ntr_drama') || coreNtrHits >= 1 || broadNtrHits >= 2)
        ? 'element'
        : 'none';
  const genreTone = [
    GENRE_LABELS[primaryGenre] || '通用题材',
    ...subGenres.map(g => GENRE_LABELS[g]).filter(Boolean),
  ].slice(0, 4);

  return normalizeWorldPremise({
    primaryGenre,
    subGenres,
    excludedGenres,
    ntrMode,
    genreTone,
    recommendedPacing: GENRE_RECOMMENDED_PACING[primaryGenre] || 'balanced',
    confidence,
    evidence: evidence.slice(0, 3),
    detectedBy: 'heuristic',
    sourceHash: fnv1a32(text),
    updatedAt: new Date().toISOString(),
  });
}

function validateLlmPremiseOutput(raw, heuristicFallback, sourceHash, { preserveUserLocked = false } = {}) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const excludedFromHeuristic = new Set(heuristicFallback?.excludedGenres || []);
  const excludedRaw = Array.isArray(obj.excludedGenres) ? obj.excludedGenres : [];
  const excludedMerged = [...new Set([
    ...excludedFromHeuristic,
    ...excludedRaw.map(x => String(x || '').trim().toLowerCase()).filter(x => VALID_GENRES.includes(x)),
  ])].slice(0, 6);
  const excludedSet = new Set(excludedMerged);

  let primaryGenre = normalizeGenre(obj.primaryGenre, heuristicFallback?.primaryGenre || 'other');
  if (excludedSet.has(primaryGenre)) {
    primaryGenre = heuristicFallback?.primaryGenre && !excludedSet.has(heuristicFallback.primaryGenre)
      ? heuristicFallback.primaryGenre
      : 'other';
  }

  const subGenres = (Array.isArray(obj.subGenres) ? obj.subGenres : [])
    .map(x => String(x || '').trim().toLowerCase())
    .filter(x => VALID_GENRES.includes(x) && x !== primaryGenre && !excludedSet.has(x))
    .slice(0, 3);

  const recPacingRaw = String(obj.recommendedPacing || '').trim().toLowerCase();
  const recommendedPacing = ['slow_burn', 'balanced', 'proactive', 'dramatic'].includes(recPacingRaw)
    ? normalizePacing(recPacingRaw)
    : (GENRE_RECOMMENDED_PACING[primaryGenre] || 'balanced');

  const genreTone = Array.isArray(obj.genreTone) && obj.genreTone.length
    ? obj.genreTone
    : [GENRE_LABELS[primaryGenre], ...subGenres.map(g => GENRE_LABELS[g])].filter(Boolean);

  const llmNtrRaw = String(obj.ntrMode || '').trim().toLowerCase();
  const hNtr = normalizeNtrMode(heuristicFallback?.ntrMode, 'none');
  let ntrMode = VALID_NTR_MODES.includes(llmNtrRaw)
    ? llmNtrRaw
    : (excludedSet.has('ntr_drama')
        ? 'forbidden'
        : primaryGenre === 'ntr_drama'
          ? 'core'
          : subGenres.includes('ntr_drama')
            ? 'element'
            : hNtr);
  if (excludedSet.has('ntr_drama') || hNtr === 'forbidden') {
    ntrMode = 'forbidden';
  }
  const finalExcluded = ntrMode === 'forbidden'
    ? [...new Set([...excludedMerged, 'ntr_drama'])].slice(0, 6)
    : excludedMerged.filter(g => g !== 'ntr_drama');

  return normalizeWorldPremise({
    primaryGenre,
    subGenres: ntrMode === 'forbidden' ? subGenres.filter(g => g !== 'ntr_drama') : subGenres,
    excludedGenres: finalExcluded,
    ntrMode,
    genreTone,
    coreConflictOrTheme: obj.coreConflictOrTheme || heuristicFallback?.coreConflictOrTheme || '',
    protagonistDynamic: obj.protagonistDynamic || '',
    worldRules: Array.isArray(obj.worldRules) ? obj.worldRules : [],
    factionsOrPowerMap: Array.isArray(obj.factionsOrPowerMap) ? obj.factionsOrPowerMap : [],
    recommendedPacing,
    confidence: ['high', 'medium', 'low'].includes(String(obj.confidence || '').toLowerCase())
      ? String(obj.confidence).toLowerCase()
      : (heuristicFallback?.confidence || 'medium'),
    evidence: (Array.isArray(obj.evidence) ? obj.evidence : []).slice(0, 3),
    detectedBy: 'llm',
    sourceHash,
    userLocked: Boolean(preserveUserLocked),
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Layer 2: Controlled lightweight LLM premise classification.
 */
export async function classifyPremiseWithLlm(rawText, {
  callModelFn = defaultCallModel,
  apiOverride = null,
  heuristic = null,
  taskId = '',
  priority = 2,
  telemetry = null,
  preserveUserLocked = false,
  maxTokens = null,
} = {}) {
  const text = String(rawText || '').trim().slice(0, PREMISE_MAX_INPUT_CHARS);
  const sourceHash = fnv1a32(text);
  const hBase = heuristic || classifyPremiseHeuristic(text);

  const sys = `你是 ORIGIN 世界书题材与主轴识别器。请仅依据提供的【已清洗世界书摘要】判断世界观题材与核心主轴，严禁脑补未出现的设定。
可选题材枚举 primaryGenre / subGenres / excludedGenres 只能从以下值中选择：
${VALID_GENRES.join(' | ')}
注意：
1. 必须独立判定 ntrMode（只能是 none | element | core | forbidden）：
   - forbidden：文本明确排雷或禁止 NTR（如“无NTR / 明确禁止NTR / 纯爱无雷 / 拒绝绿帽”），同时必须把 ntr_drama 放入 excludedGenres，严禁设为 primaryGenre 或 subGenres；
   - none：无 NTR 设定，或仅出现普通修罗场、情敌竞争、过往前任创伤背景（绝不把普通修罗场/情敌误判为 NTR）；
   - element：明确含 NTR 要素但并非唯一主轴；
   - core：世界书包含正向且核心的 NTR / 黄毛 / 苦主 / 绿帽 / 寝取 / 恶堕 设定，即使开头描写情侣恩爱，primaryGenre 也应为 ntr_drama。
2. 务必精简输出避免截断：coreConflictOrTheme 与 protagonistDynamic 各 1 句（不超过 50 字）；worldRules 与 factionsOrPowerMap 各最多 4 条（每条不超过 30 字）；evidence 最多 2 条原文短摘录（每条不超过 25 字）。
3. recommendedPacing 只能是 slow_burn | balanced | proactive | dramatic。
4. 只输出单个合法 JSON 对象：
{"primaryGenre":"","subGenres":[],"excludedGenres":[],"ntrMode":"none|element|core|forbidden","genreTone":[],"coreConflictOrTheme":"","protagonistDynamic":"","worldRules":[],"factionsOrPowerMap":[],"recommendedPacing":"","confidence":"high|medium|low","evidence":[]}`;

  const usr = `已清洗世界书与角色卡摘要（${text.length}字）：\n${text}`;
  const llmOut = await callModelFn('world-premise-detect', [
    { role: 'system', content: sys },
    { role: 'user', content: usr },
  ], {
    apiOverride,
    ...(Number(maxTokens) > 0 ? { maxTokens: Math.max(400, Number(maxTokens)) } : {}),
    temperature: PREMISE_LLM_TEMPERATURE,
    target: 'world-premise',
    taskId,
    priority,
    telemetry,
  });

  return validateLlmPremiseOutput(llmOut, hBase, sourceHash, { preserveUserLocked });
}

/**
 * Ensure world.meta.worldPremise is populated safely under all 6 anti-waste guardrails.
 */
export async function ensureWorldPremise(world, {
  chatKey = 'default',
  card = null,
  globalWorldbookEntries = null,
  mode = 'auto', // 'auto' | 'scan-fast' | 'force-llm'
  force = false,
  callModelFn = defaultCallModel,
  apiOverride = null,
  taskId = '',
  priority = 2,
  telemetry = null,
  nowMs = Date.now(),
  maxTokens = null,
} = {}) {
  if (!world || typeof world !== 'object') return null;
  world.meta ||= {};

  const existing = normalizeWorldPremise(world.meta.worldPremise || {});
  // Guardrail 1: Respect userLocked edits unconditionally
  if (existing.userLocked && !force) {
    return { premise: existing, action: 'skipped_user_locked', stale: Boolean(world.meta.worldPremiseStale) };
  }
  // Self-audit fix: preserve manual edits even if user didn't toggle userLocked (until explicit force re-detect)
  if (existing.detectedBy === 'manual' && !force && mode !== 'force-llm') {
    return { premise: existing, action: 'skipped_manual', stale: Boolean(world.meta.worldPremiseStale) };
  }

  const effectiveGlobalEntries = globalWorldbookEntries != null
    ? globalWorldbookEntries
    : await loadActiveWorldbookEntries(card, { force });
  const collected = collectPremiseSources({ card, globalWorldbookEntries: effectiveGlobalEntries, maxTotalChars: PREMISE_MAX_INPUT_CHARS });
  const sourceHash = fnv1a32(collected.text);

  // Guardrail 2: Cache hit when already LLM-detected with identical hash
  if (!force && mode !== 'force-llm' && existing.detectedBy === 'llm' && existing.sourceHash === sourceHash) {
    world.meta.worldPremiseStale = false;
    return { premise: existing, action: 'cache_hit', stale: false };
  }

  // Guardrail 3: Never silently re-run LLM on hash drift — flag stale for user click
  if (!force && mode !== 'force-llm' && existing.detectedBy === 'llm' && existing.sourceHash && existing.sourceHash !== sourceHash) {
    world.meta.worldPremiseStale = true;
    return { premise: existing, action: 'marked_stale', stale: true };
  }

  // Guardrail 4: Short-circuit short text (< 80 effective chars) or scan-fast mode to Layer 1
  if (mode === 'scan-fast' || collected.effectiveChars < PREMISE_MIN_LLM_CHARS) {
    const h = classifyPremiseHeuristic(collected.text);
    // Preserve any existing manual/rich prose if heuristic didn't produce them
    const merged = normalizeWorldPremise({
      ...h,
      sourceHash,
      userLocked: existing.userLocked,
      coreConflictOrTheme: existing.coreConflictOrTheme || h.coreConflictOrTheme,
      protagonistDynamic: existing.protagonistDynamic || h.protagonistDynamic,
      worldRules: existing.worldRules.length ? existing.worldRules : h.worldRules,
      factionsOrPowerMap: existing.factionsOrPowerMap.length ? existing.factionsOrPowerMap : h.factionsOrPowerMap,
    });
    world.meta.worldPremise = merged;
    world.meta.worldPremiseStale = false;
    const shortErr = collected.effectiveChars < PREMISE_MIN_LLM_CHARS ? `有效设定仅 ${collected.effectiveChars} 字（不足 ${PREMISE_MIN_LLM_CHARS} 字），已跳过 LLM` : '';
    return { premise: merged, action: 'heuristic_short_circuit', stale: false, error: shortErr };
  }

  // Guardrail 6: 10-minute fail cooldown (skip automatic LLM retries during cooldown)
  const cooldownUntil = Number(world.meta.premiseFailCooldownUntil) || 0;
  if (!force && mode !== 'force-llm' && cooldownUntil > nowMs) {
    if (!existing.primaryGenre) {
      const h = classifyPremiseHeuristic(collected.text);
      world.meta.worldPremise = h;
      return { premise: h, action: 'cooldown_fallback_heuristic', stale: false, error: '此前识别失败，冷却保护中（可稍后重试）' };
    }
    return { premise: existing, action: 'skipped_cooldown', stale: Boolean(world.meta.worldPremiseStale), error: '此前识别失败，冷却保护中（可稍后重试）' };
  }

  // Guardrail 5: Per-chat in-flight Promise lock
  const lockKey = String(chatKey || world.meta?.chatId || 'default');
  if (inFlightPremiseByChat.has(lockKey)) {
    const shared = await inFlightPremiseByChat.get(lockKey);
    return { premise: shared, action: 'deduped_in_flight', stale: false };
  }

  const heuristic = classifyPremiseHeuristic(collected.text);
  let lastLlmError = '';
  const job = (async () => {
    try {
      const llmPremise = await classifyPremiseWithLlm(collected.text, {
        callModelFn,
        apiOverride,
        heuristic,
        taskId,
        priority,
        telemetry,
        preserveUserLocked: Boolean(force && existing.userLocked),
        maxTokens,
      });
      world.meta.worldPremise = llmPremise;
      world.meta.worldPremiseStale = false;
      world.meta.premiseFailCooldownUntil = 0;
      return llmPremise;
    } catch (err) {
      lastLlmError = String(err?.message || err || 'LLM 识别失败').replace(/\s+/g, ' ').trim().slice(0, 120);
      // On LLM failure: set 10-minute cooldown & fall back cleanly to Layer 1 heuristic
      world.meta.premiseFailCooldownUntil = nowMs + PREMISE_FAIL_COOLDOWN_MS;
      const fallback = normalizeWorldPremise({
        ...heuristic,
        sourceHash,
        userLocked: existing.userLocked,
        coreConflictOrTheme: existing.coreConflictOrTheme || heuristic.coreConflictOrTheme,
        protagonistDynamic: existing.protagonistDynamic || heuristic.protagonistDynamic,
        worldRules: existing.worldRules.length ? existing.worldRules : heuristic.worldRules,
        factionsOrPowerMap: existing.factionsOrPowerMap.length ? existing.factionsOrPowerMap : heuristic.factionsOrPowerMap,
      });
      world.meta.worldPremise = fallback;
      return fallback;
    } finally {
      inFlightPremiseByChat.delete(lockKey);
    }
  })();

  inFlightPremiseByChat.set(lockKey, job);
  const result = await job;
  const fellBack = result.detectedBy === 'heuristic';
  return { premise: result, action: fellBack ? 'llm_failed_fallback_heuristic' : 'llm_detected', stale: false, error: fellBack ? lastLlmError : '' };
}

/**
 * Format a compact premise prompt snippet for downstream extraction / theater prompts.
 */
export function formatPremiseContextLine(rawPremise) {
  const n = normalizeWorldPremise(rawPremise || {});
  const parts = [];
  if (n.primaryGenre) {
    const label = GENRE_LABELS[n.primaryGenre] || n.primaryGenre;
    const sub = n.subGenres.map(g => GENRE_LABELS[g] || g).join('、');
    parts.push(`题材：${label}${sub ? `（副：${sub}）` : ''}`);
  }
  if (n.excludedGenres.length) {
    parts.push(`排除题材：${n.excludedGenres.map(g => GENRE_LABELS[g] || g).join('、')}`);
  }
  if (n.coreConflictOrTheme) parts.push(`主轴：${n.coreConflictOrTheme}`);
  if (n.protagonistDynamic) parts.push(`主角定位：${n.protagonistDynamic}`);
  return parts.join(' | ');
}
