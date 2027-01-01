import { getCtx, now, fnv1a, clone } from './store.js';

export const context = () => getCtx();

export function chars() {
  const c = getCtx();
  return Array.isArray(c?.characters) ? c.characters.map((raw, index) => ({ raw, index })) : [];
}

export function cardData(raw) {
  if (raw?.data && typeof raw.data === 'object') return raw.data;
  if (raw?.character && typeof raw.character === 'object') return raw.character;
  return raw || {};
}

const KNOWN_FIELDS = new Set([
  'name', 'char_name', 'description', 'char_description', 'personality', 'char_personality',
  'scenario', 'world_scenario', 'first_mes', 'firstMessage', 'alternate_greetings',
  'mes_example', 'example_dialogue', 'creator_notes', 'creatorNotes',
  'system_prompt', 'post_history_instructions', 'personality_summary', 'tags',
  'creator', 'character_version', 'character_book', 'world_info', 'extensions',
]);

const str = (v) => {
  if (typeof v === 'string') return v.trim();
  if (Array.isArray(v)) return v.map(x => typeof x === 'string' ? x.trim() : JSON.stringify(x)).filter(Boolean).join('\n');
  if (v && typeof v === 'object') return JSON.stringify(v, null, 2);
  return '';
};

/**
 * Unified worldbook entry enabled check across SillyTavern native (`disable: true`),
 * V2/V3 embedded cards (`disabled: true`), and normalized entries (`enabled: false`).
 */
export function isLoreEntryEnabled(e) {
  return Boolean(e && typeof e === 'object' && e.disable !== true && e.disabled !== true && e.enabled !== false);
}

export function resolvePlayerName(c) {
  // SillyTavern: name1 is the user/player; name2 is the active character in 1-on-1 chat.
  const raw = c?.name1 || c?.userName || c?.user_name || '';
  return String(raw).trim() || '玩家';
}

export function isGenericCardName(v) {
  const s = String(v ?? '').trim();
  if (/^(<user>|\{\{user\}\}|<char>|\{\{char\}\}|narrator|旁白|系统|宿主|总结器)$/i.test(s)) return true;
  return /^(assistant|user|system|unknown|角色|未命名|未命名角色|char|character)(?:\s*[-_]?\s*\d+)?$/i.test(s);
}

/** Detect story/worldbook/simulator card titles that are NOT a real person's name. */
/** Detect memory/summary/utility plugin names (e.g. ST-BaiBai-Book) that are NOT characters. */
export function isPluginOrMemoryName(v) {
  const s = String(v ?? '').trim();
  if (!s) return false;
  if (/(柏宝书|柏宝|白白书|st[-_\s]*baibai|baibai[-_\s]*book|baibai|记忆插件|自动总结|向量记忆|长期记忆|短期记忆|剧情总结|记忆库|记忆书|摘要库|前情提要|历史记录|对话归档|插件|扩展)/i.test(s)) return true;
  if (/(memory[-_\s]*(book|bank|log|plugin|store|sync|summary)|auto[-_\s]*summary|summary[-_\s]*book|chat[-_\s]*summary|recap[-_\s]*log|vector[-_\s]*db|rag[-_\s]*store|\.git$)/i.test(s)) return true;
  return false;
}

export function looksLikeWorldOrTitleName(v) {
  const s = String(v ?? '').trim();
  if (!s) return true;
  if (isGenericCardName(s)) return true;
  if (isPluginOrMemoryName(s)) return true;
  if (/^关于.{3,}这件事$/i.test(s)) return true;
  if (/(世界书|世界观|设定集|模拟器|剧情卡|故事卡|群像|合集|扮演器|生成器|酒馆|规则书|大纲|百科|档案馆|人物志|角色表|npc列表|系统指令|记忆库|总结|摘要)$/i.test(s)) return true;
  if (/(simulator|worldbook|lorebook|scenario|rpg|sandbox|world\s*card|story\s*card|cast\s*list|directory)/i.test(s)) return true;
  if (/[《》【】\[\]]/.test(s) && s.length > 8) return true;
  // Long Chinese sentence-like titles without a western middot separator
  if (!/[·•.\s]/.test(s) && s.length >= 11 && /[的了着我在你他她这那只还都也就]/.test(s)) return true;
  return false;
}

const LORE_RULE_NOISE = /^(规则|系统规则|输出格式|提示词|状态栏|输出要求|变量|指令|宏|正则|模板|注意事项|说明文档|目录|总纲|地理志|历史年表|年表|时间线|地图|境界体系|功法列表|物品栏|道具|装备|货币|rule|system|format|prompt|template|status|mvu|regex|changelog|readme|css|html)/i;
const LORE_ORG_RULE_NOISE = /^(规则|系统规则|输出格式|提示词|状态栏|输出要求|变量|指令|宏|正则|模板|注意事项|说明文档|目录|rule|system|format|prompt|template|status|mvu|regex|changelog|readme|css|html)/i;
const LORE_CHAR_HINT = /(人物|角色|npc|主角|配角|反派|路人|弟子|师兄|师姐|师妹|师弟|师尊|掌门|长老|宗主|峰主|护法|执事|阁主|公主|皇子|皇帝|王爷|少爷|小姐|侍女|丫鬟|管家|医生|老师|教授|同学|队长|会长|老板|掌柜|店员|挚友|恋人|道侣|姓名|名字|称呼|年龄|性别|性格|外貌|身份|出身|经历|背景|人设|外号|character|profile|bio|persona|age:|gender:|personality:)/i;
const LORE_ORG_HINT = /(组织|宗门|门派|势力|家族|世家|皇朝|王国|帝国|联盟|商会|阁|堂|殿|宫|帮|派|会|团|局|部|司|署|院|府|城|镇|村|峰|谷|山|海|坊市|集市|酒楼|客栈|秘境|遗迹|地点|场所|法宝|丹药|符箓|灵器|武器|道具|物品|资源|宝物|令牌|秘籍|功法|faction|org|guild|sect|clan|empire|kingdom|location|place|city|item|artifact|relic|resource)/i;

/**
 * Zero-Token precision worldbook selector:
 * scores every enabled entry by keyword hits in recent chat, known entity names,
 * and task-specific hints (`character` | `org` | `context`), then packs ONLY the
 * highest-scoring entries up to BOTH `maxEntries` and `maxTotalChars`.
 */
export function selectRelevantLoreEntries(worldbookEntries, {
  contextText = '',
  knownNames = [],
  maxEntries = 18,
  maxTotalChars = 5400,
  perEntryMaxChars = 650,
  mode = 'context',
  broad = false,
} = {}) {
  if (!Array.isArray(worldbookEntries) || !worldbookEntries.length) return [];
  const ctx = String(contextText || '').toLowerCase();
  const names = (Array.isArray(knownNames) ? knownNames : [])
    .map(n => String(n || '').trim().toLowerCase())
    .filter(n => n.length >= 2);
  const hintRe = mode === 'org' ? LORE_ORG_HINT : LORE_CHAR_HINT;

  const scored = [];
  for (let i = 0; i < worldbookEntries.length; i++) {
    const e = worldbookEntries[i];
    if (!isLoreEntryEnabled(e)) continue;
    const content = String(e.content || '').trim();
    if (content.length < 16) continue;
    const title = String(e.name || e.comment || '').trim();
    if (mode === 'character' && LORE_RULE_NOISE.test(title)) continue;
    if (mode === 'org' && LORE_ORG_RULE_NOISE.test(title)) continue;

    let score = 0;
    const keys = Array.isArray(e.keys) ? e.keys : [];
    const titleLow = title.toLowerCase();
    const headLow = content.slice(0, 320).toLowerCase();

    // 1. Direct keyword trigger hits against recent chat (highest precision)
    if (ctx) {
      let keyHits = 0;
      for (const k of keys) {
        const kl = String(k || '').trim().toLowerCase();
        if (kl.length >= 2 && ctx.includes(kl)) keyHits += 1;
      }
      if (keyHits > 0) score += Math.min(60, keyHits * 20);
      if (titleLow.length >= 2 && ctx.includes(titleLow)) score += 28;
    }

    // 2. Known entity name hits
    for (const nm of names) {
      if (titleLow.includes(nm) || headLow.includes(nm)) {
        score += 18;
        break;
      }
    }

    // 3. Domain hint match (character / org / resource)
    if (hintRe.test(title)) score += 16;
    else if (hintRe.test(content.slice(0, 320))) score += 8;

    // 4. Memory plugin entries (e.g. 柏宝书 / ST-BaiBai-Book) carry valuable plot continuity in context/org modes
    if (mode !== 'character' && isPluginOrMemoryName(title)) score += 10;

    // 5. Mildly penalize unhit oversized dumps so compact relevant entries win budget
    if (score === 0 && !broad) continue;
    if (score === 0 && content.length > 1500) score -= 5;

    scored.push({ e, score, content, title, idx: i });
  }

  scored.sort((a, b) => (b.score - a.score) || (a.content.length - b.content.length) || (a.idx - b.idx));

  const picked = [];
  let usedChars = 0;
  for (const item of scored) {
    if (picked.length >= maxEntries) break;
    const clipped = item.content.length > perEntryMaxChars
      ? `${item.content.slice(0, perEntryMaxChars)}…`
      : item.content;
    if (picked.length > 0 && usedChars + clipped.length > maxTotalChars) continue;
    picked.push({
      ...item.e,
      name: item.title || item.e.name || '',
      content: clipped,
      _relevanceScore: item.score,
    });
    usedChars += clipped.length;
  }
  return picked;
}

/** Filter embedded worldbook entries likely describing characters/NPCs vs pure system/format rules. */
export function selectCharacterLoreEntries(worldbookEntries, maxEntries = 28, { broad = true, contextText = '', knownNames = [], maxTotalChars = 9000 } = {}) {
  return selectRelevantLoreEntries(worldbookEntries, {
    contextText,
    knownNames,
    maxEntries,
    maxTotalChars,
    perEntryMaxChars: 650,
    mode: 'character',
    broad,
  });
}

export function cardAnchor(raw, index) {
  const d = cardData(raw);
  if (raw?.avatar && String(raw.avatar).trim()) return `avatar:${String(raw.avatar).trim()}`;
  if (d?.avatar && String(d.avatar).trim()) return `avatar:${String(d.avatar).trim()}`;
  if (raw?.id !== undefined && raw?.id !== null && String(raw.id).trim()) return `id:${String(raw.id).trim()}`;
  if (d?.id !== undefined && d?.id !== null && String(d.id).trim()) return `id:${String(d.id).trim()}`;
  const contentHash = fnv1a(`${raw?.name || ''}|${d?.description || ''}|${d?.personality || ''}`);
  return `hash:${contentHash}:idx:${String(index)}`;
}

function stableChatKey(c, scope, id) {
  const chatId = c?.chatId || c?.chat_id || c?.chatMetadata?.chat_id || c?.chatMetadata?.chatId || '';
  const suffix = chatId ? String(chatId) : `no-chat-id:${fnv1a((c?.chat || []).slice(0, 2).map(m => m?.mes || '').join('|'))}`;
  return `${scope}:${String(id)}:${suffix}`;
}

export function extractProfile(raw, index) {
  const d = cardData(raw);
  const book = d.character_book || d.world_info || {};
  const fields = {};
  const fieldMap = {
    description: ['description', 'char_description'],
    personality: ['personality', 'char_personality'],
    scenario: ['scenario', 'world_scenario'],
    firstMessage: ['first_mes', 'firstMessage'],
    alternateGreetings: ['alternate_greetings'],
    exampleDialogue: ['mes_example', 'example_dialogue'],
    creatorNotes: ['creator_notes', 'creatorNotes'],
    systemPrompt: ['system_prompt'],
    postHistoryInstructions: ['post_history_instructions'],
    personalitySummary: ['personality_summary'],
    tags: ['tags'],
    creator: ['creator'],
    characterVersion: ['character_version'],
  };

  for (const [k, aliases] of Object.entries(fieldMap)) {
    for (const key of aliases) {
      const val = str(d[key]);
      if (d[key] !== undefined && d[key] !== null && val) {
        fields[k] = val;
        break;
      }
    }
  }

  const customFields = {};
  for (const [k, v] of Object.entries(d)) {
    if (KNOWN_FIELDS.has(k)) continue;
    const s = str(v);
    if (s) customFields[k] = s;
  }

  const entries = Array.isArray(book.entries) ? book.entries : Object.values(book.entries || {});
  const worldbook = {
    name: book.name || '',
    description: book.description || '',
    entries: entries
      .map((e, i) => ({
        uid: e?.uid ?? i,
        name: e?.name || e?.comment || '',
        keys: Array.isArray(e?.keys) ? e.keys : (Array.isArray(e?.key) ? e.key : []),
        content: str(e?.content),
        enabled: isLoreEntryEnabled(e),
        constant: Boolean(e?.constant),
      }))
      .filter(e => e.name || e.content),
  };

  let rawCardData = {};
  try { rawCardData = clone(d); } catch { rawCardData = {}; }

  const rawName = String(raw?.name || '').trim();
  const dataName = String(d.name || d.char_name || '').trim();
  const resolvedName = (!isGenericCardName(dataName) && dataName)
    || (!isGenericCardName(rawName) && rawName)
    || rawName || dataName || `未命名角色 ${index}`;

  const anchor = cardAnchor(raw, index);
  const contentFingerprint = fnv1a(JSON.stringify({ fields, customFields }));

  return {
    name: resolvedName,
    rawCardName: rawName || dataName || '',
    avatar: raw?.avatar || '',
    sourceIndex: String(index),
    anchor,
    contentFingerprint,
    looksLikeWorldCard: looksLikeWorldOrTitleName(resolvedName) || looksLikeWorldOrTitleName(worldbook.name),
    fields,
    customFields,
    worldbook,
    rawExtensions: d.extensions && typeof d.extensions === 'object' ? clone(d.extensions) : {},
    rawCardData,
    capturedAt: now(),
    provenance: '角色卡完整原始资料（世界书已分轨保存）',
  };
}

function groupMemberRefs(group) {
  const m = group?.members || group?.member_ids || group?.memberIds || [];
  if (!Array.isArray(m)) return [];
  return m
    .map(x => (typeof x === 'string' || typeof x === 'number' ? String(x) : String(x?.avatar || x?.id || x?.character_id || x?.name || '')))
    .map(s => s.trim())
    .filter(Boolean);
}

function findMember(ref, all) {
  const r = String(ref);
  return all.find(x => [x.raw?.avatar, x.raw?.id, x.raw?.character_id, x.raw?.name, String(x.index)]
    .filter(v => v !== undefined && v !== null && String(v).trim() !== '')
    .map(String)
    .includes(r)) || null;
}

export function currentChatCharacters() {
  const c = getCtx();
  if (!c) throw Error('无法读取 SillyTavern 上下文');
  const all = chars();
  const playerName = resolvePlayerName(c);

  if (c.groupId !== undefined && c.groupId !== null && String(c.groupId) !== '') {
    const groups = Array.isArray(c.groups) ? c.groups : [];
    const group = groups.find(g => String(g.id) === String(c.groupId));
    if (!group) throw Error('当前是群聊，但无法定位群组成员；为避免误扫整个角色库，已停止扫描');
    const refs = groupMemberRefs(group);
    const missingRefs = [];
    const selected = [];
    for (const ref of refs) {
      const hit = findMember(ref, all);
      if (hit) selected.push(hit);
      else missingRefs.push(ref);
    }
    const unique = [...new Map(selected.map(x => [cardAnchor(x.raw, x.index), x])).values()];
    if (!unique.length) throw Error('已找到当前群组，但没有匹配到群成员角色卡；未扫描全角色库');
    return {
      scope: 'group',
      scopeKey: stableChatKey(c, 'group', c.groupId),
      chatId: String(c.chatId || c.chat_id || ''),
      label: group.name || '当前群聊',
      playerName,
      missingRefs,
      rosterComplete: missingRefs.length === 0,
      cards: unique.map(x => ({ ...x, chatRole: 'group_member' })),
    };
  }

  if (c.characterId === undefined || c.characterId === null || String(c.characterId) === '') {
    throw Error('当前没有选中的单人角色或群聊；请先进入一个聊天再扫描');
  }
  const active = all.find(x => String(x.index) === String(c.characterId));
  if (!active) throw Error('无法定位当前聊天角色卡');
  return {
    scope: 'single',
    scopeKey: stableChatKey(c, 'character', cardAnchor(active.raw, active.index)),
    chatId: String(c.chatId || c.chat_id || ''),
    label: active.raw?.name || '当前角色',
    playerName,
    missingRefs: [],
    rosterComplete: true,
    cards: [{ ...active, chatRole: 'active_chat_character' }],
  };
}

export function scanCharacters() {
  const scope = currentChatCharacters();
  return {
    ...scope,
    cards: scope.cards.map(({ raw, index, chatRole }) => ({ ...extractProfile(raw, index), chatRole })),
  };
}

export function isHiddenRow(row) {
  return Boolean(
    !row
    || row.is_system
    || row.hidden
    || row.is_hidden
    || row.extra?.is_system
    || row.extra?.hidden
    || row.extra?.is_hidden
    || row.extra?.type === 'narrator_system'
  );
}

export function chatMessages() {
  const c = getCtx();
  if (!Array.isArray(c?.chat)) return [];
  return c.chat.map((m, i) => {
    const text = String(m?.mes ?? m?.message ?? '');
    const swipe = Number(m?.swipe_id) || 0;
    const hidden = isHiddenRow(m);
    return {
      id: i,
      role: m?.is_user ? 'user' : m?.is_system ? 'system' : 'assistant',
      name: String(m?.name || ''),
      text,
      hidden,
      swipe,
      textHash: fnv1a(text),
    };
  });
}

export function countAssistantMessages() {
  const c = getCtx();
  if (!Array.isArray(c?.chat)) return 0;
  let n = 0;
  for (let i = 0; i < c.chat.length; i++) {
    const m = c.chat[i];
    if (m && !isHiddenRow(m) && !m.is_user) n++;
  }
  return n;
}

export function eventApi() {
  const c = getCtx();
  return { source: c?.eventSource, types: c?.event_types || {} };
}

/**
 * Clean-room prompt noise & CoT scrubber (saves tokens & prevents leaking scratchpads/status bars).
 * Strips thinking/CoT blocks, status/details/variable XML blocks, HTML comments, and EJS snippets.
 */
/**
 * Detect whether a chat reply is an upstream proxy/Cloudflare/HTTP HTML error page
 * rather than actual RP prose, so auto-run never wastes API calls on gateway errors.
 */
export function looksLikeErrorReply(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return false;
  // Structural HTML error pages (Cloudflare / Nginx / Reverse proxy)
  if (/^<(?:!doctype\s+html|html)\b/i.test(s)) return true;
  if (/<title[^>]*>[^<]*(?:\b(?:4\d\d|5\d\d)\b|bad gateway|gateway time-?out|service unavailable|too many requests|access denied|attention required|cloudflare|error)\b/i.test(s)) {
    return true;
  }
  if (/cloudflare\s+ray\s+id|attention\s+required!\s*\|\s*cloudflare/i.test(s)) return true;
  // Plain-text short gateway error messages (e.g. "502 Bad Gateway", "Error 524: A timeout occurred")
  const compact = s.replace(/\s+/g, ' ');
  if (compact.length <= 420 && /^(?:http\s+)?(?:error\s+)?(?:40[0134]|429|50[0234]|52[0-6])\b.*(?:bad gateway|gateway time-?out|service unavailable|too many requests|timeout|cloudflare|internal server error|unauthorized|forbidden)/i.test(compact)) {
    return true;
  }
  return false;
}

// Maintainable context noise tag rule table (v3.8.1):
// - unclosedMode: 'truncate' drops truncated trailing thinking/variable blocks;
//   'preserve' ONLY removes balanced closed blocks so unclosed metadata tags never swallow normal story prose.
// - unwrapIfOnlyContent: ONLY unwrap when no non-whitespace prose remains outside the tag.
export const CONTEXT_NOISE_TAG_RULES = Object.freeze([
  // Thinking / reasoning / variable-update blocks
  { tag: 'think', unclosedMode: 'truncate' },
  { tag: 'thinking', unclosedMode: 'truncate' },
  { tag: 'cot', unclosedMode: 'truncate' },
  { tag: 'thought', unclosedMode: 'truncate' },
  { tag: 'thought_process', unclosedMode: 'truncate' },
  { tag: 'scratchpad', unclosedMode: 'truncate' },
  { tag: '思考', unclosedMode: 'truncate' },
  { tag: '思维链', unclosedMode: 'truncate' },
  { tag: '推理', unclosedMode: 'truncate' },
  { tag: 'UpdateVariable', unclosedMode: 'preserve' },
  // Plugin metadata / auxiliary non-story blocks (balanced-only, never swallow prose on unclosed tag)
  { tag: 'Analysis', unclosedMode: 'preserve' },
  { tag: 'JSONPatch', unclosedMode: 'preserve' },
  { tag: 'StatusPlaceHolderImpl', unclosedMode: 'preserve' },
  { tag: 'status', unclosedMode: 'preserve' },
  { tag: '状态栏', unclosedMode: 'preserve' },
  { tag: 'details', unclosedMode: 'preserve' },
  { tag: 'variables', unclosedMode: 'preserve' },
  { tag: 'time_loc', unclosedMode: 'preserve' },
  { tag: 'aftertalk', unclosedMode: 'preserve' },
  { tag: 'tableedit', unclosedMode: 'preserve' },
  { tag: 'tucao', unclosedMode: 'preserve' },
  { tag: 'options', unclosedMode: 'preserve' },
  { tag: 'disclaimer', unclosedMode: 'preserve' },
  { tag: 'summary', unclosedMode: 'preserve' },
  { tag: 'review', unclosedMode: 'preserve' },
  { tag: 'refine', unclosedMode: 'preserve' },
  { tag: 'recall', unclosedMode: 'preserve' },
  { tag: 'itsuki', unclosedMode: 'preserve' },
  // Conditional auxiliary wrapper: strip when alongside story prose, unwrap if it is the sole content
  { tag: 'output', unclosedMode: 'preserve', unwrapIfOnlyContent: true },
]);

function stripBalancedNoiseTag(text, { tag, unclosedMode = 'preserve', unwrapIfOnlyContent = false }) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tokenRe = new RegExp(`<(\\/)?${escaped}(?=[\\s/>])([^>]*)>`, 'gi');
  const spans = []; // { start, end, innerStart, innerEnd, orphan?: boolean }
  let depth = 0;
  let openStart = -1;
  let innerStart = -1;
  let m;
  while ((m = tokenRe.exec(text)) !== null) {
    const isClose = Boolean(m[1]);
    const attrs = m[2] || '';
    const isSelfClosing = !isClose && /\/\s*$/.test(attrs);
    if (isSelfClosing) {
      if (depth === 0) spans.push({ start: m.index, end: tokenRe.lastIndex, innerStart: m.index, innerEnd: m.index });
      continue;
    }
    if (!isClose) {
      if (depth === 0) {
        openStart = m.index;
        innerStart = tokenRe.lastIndex;
      }
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0) {
        spans.push({ start: openStart, end: tokenRe.lastIndex, innerStart, innerEnd: m.index });
        openStart = -1;
        innerStart = -1;
      }
    } else {
      // Orphan closing tag at top level: remove only the stray tag itself
      spans.push({ start: m.index, end: tokenRe.lastIndex, innerStart: m.index, innerEnd: m.index, orphan: true });
    }
  }
  if (depth > 0 && openStart >= 0 && unclosedMode === 'truncate') {
    spans.push({ start: openStart, end: text.length, innerStart, innerEnd: text.length });
  }
  if (!spans.length) return text;

  let stripped = '';
  let cursor = 0;
  for (const sp of spans) {
    if (sp.start > cursor) stripped += text.slice(cursor, sp.start);
    cursor = sp.end;
  }
  if (cursor < text.length) stripped += text.slice(cursor);

  if (!unwrapIfOnlyContent) return stripped;

  const isJsonLikeBlock = (part) => {
    const body = part.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    if (!body || !((body.startsWith('{') && body.endsWith('}')) || (body.startsWith('[') && body.endsWith(']')))) return false;
    try {
      const parsed = JSON.parse(body);
      return parsed !== null && typeof parsed === 'object';
    } catch {
      return /^\{[\s\S]*\}$/.test(body) && /"[^"]+"\s*:/.test(body);
    }
  };

  // Strip standalone fenced JSON blocks and single-/multi-line raw JSON blocks embedded inside a prose <output> block
  const cleanEmbeddedFencedJson = (part) => {
    const noFenced = part.replace(/```(?:json)?\s*([\s\S]*?)```/gi, (full, code) => (
      isJsonLikeBlock(code.trim()) ? '' : full
    ));
    const lines = noFenced.split('\n');
    const kept = [];
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        if (isJsonLikeBlock(trimmed)) continue;
        const openCh = trimmed[0];
        const closeCh = openCh === '{' ? '}' : ']';
        let depth = 0;
        let inStr = false;
        let esc = false;
        let matchedEnd = -1;
        for (let j = i; j < lines.length; j++) {
          const line = lines[j];
          for (let k = 0; k < line.length; k++) {
            const ch = line[k];
            if (inStr) {
              if (esc) { esc = false; continue; }
              if (ch === '\\') { esc = true; continue; }
              if (ch === '"') inStr = false;
              continue;
            }
            if (ch === '"') { inStr = true; continue; }
            if (ch === openCh) depth++;
            else if (ch === closeCh) depth--;
            if (depth < 0) break;
          }
          if (depth < 0) break;
          if (depth === 0 && !inStr) {
            if (line.trim().endsWith(closeCh)) {
              const candidate = lines.slice(i, j + 1).join('\n').trim();
              if (isJsonLikeBlock(candidate)) matchedEnd = j;
            }
            break;
          }
        }
        if (matchedEnd >= i) {
          i = matchedEnd;
          continue;
        }
      }
      kept.push(lines[i]);
    }
    return kept.join('\n').trim();
  };

  // Evaluate each <output> span independently so JSON spans are ALWAYS stripped even when mixed with prose spans
  const spanMeta = spans.map((sp) => {
    if (sp.orphan || sp.innerEnd <= sp.innerStart) return { sp, isJson: true, cleaned: '' };
    const rawInner = text.slice(sp.innerStart, sp.innerEnd).trim();
    if (!rawInner || isJsonLikeBlock(rawInner)) return { sp, isJson: true, cleaned: '' };
    const cleaned = cleanEmbeddedFencedJson(rawInner);
    if (!cleaned || isJsonLikeBlock(cleaned)) return { sp, isJson: true, cleaned: '' };
    return { sp, isJson: false, cleaned };
  });

  const outsideLen = stripped.replace(/\s+/g, '').length;
  const proseLen = spanMeta.filter(m => !m.isJson).reduce((acc, m) => acc + m.cleaned.replace(/\s+/g, '').length, 0);
  const allowProseUnwrap = proseLen > 0 && (
    outsideLen === 0 ||
    (outsideLen < 20 && proseLen >= 12 && proseLen > outsideLen * 2)
  );
  if (!allowProseUnwrap) return stripped;

  let unwrapped = '';
  let uCursor = 0;
  for (const item of spanMeta) {
    if (item.sp.start > uCursor) unwrapped += text.slice(uCursor, item.sp.start);
    if (!item.isJson && item.cleaned) unwrapped += item.cleaned;
    uCursor = item.sp.end;
  }
  if (uCursor < text.length) unwrapped += text.slice(uCursor);
  return unwrapped;
}

export function stripPromptNoise(raw) {
  let s = String(raw ?? '');
  if (!s) return '';
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<%[\s\S]*?%>/g, '');
  for (const rule of CONTEXT_NOISE_TAG_RULES) {
    s = stripBalancedNoiseTag(s, rule);
  }
  // Remaining bare / self-closing placeholder tags (after balanced pairs are stripped)
  s = s.replace(/<(?:StatusPlaceHolderImpl|status_placeholder|mem_placeholder|summary_placeholder)(?=[\s/>])[^>]*\/?>/gi, '');
  s = s.replace(/\n{3,}/g, '\n\n').trim();
  return s;
}

/**
 * Recursively strip empty strings, empty arrays, null, and undefined before JSON.stringify
 * so LLM payloads never waste tokens on empty placeholder keys.
 */
export function compactJson(value) {
  const prune = (v) => {
    if (v === null || v === undefined || v === '') return undefined;
    if (Array.isArray(v)) {
      const a = v.map(prune).filter(x => x !== undefined);
      return a.length ? a : undefined;
    }
    if (typeof v === 'object') {
      const o = {};
      for (const [k, val] of Object.entries(v)) {
        const pv = prune(val);
        if (pv !== undefined) o[k] = pv;
      }
      return Object.keys(o).length ? o : undefined;
    }
    return v;
  };
  return JSON.stringify(prune(value) ?? {});
}

// =========================================================================
// v4.3.0 Worldbook Premise Source Collection & 3-Layer Input Sanitization
// =========================================================================

const PREMISE_TITLE_BLACKLIST_RE = /(状态栏|系统提示词|系统指令|变量|正则|脚本|预设|破限|越狱|写作规范|文风|排版|记忆插件|柏宝书|白白书|思维链|格式要求|输出格式|ui\s*模板|\b(?:status\s*bar|system\s*prompt|mvu|var(?:iable)?s?|regex|css|html|jailbreak|baibai|summary\s*rule|cot|token|hud)\b|^(?:style|script)$|\b(?:css|ui|output|writing|formatting)\s*(?:style|script)\b)/i;
const PREMISE_HIGH_WEIGHT_RE = /(世界观|背景|总纲|设定|规则|法则|体系|境界|修炼|灵根|阵营|势力|宗门|国家|王朝|题材|基调|主线|核心冲突|禁忌|禁区|律法|社会结构|世界架构|genre|premise|world\s*rule|lore)/i;
const PREMISE_MID_WEIGHT_RE = /(开局|序章|场景|舞台|时间线|历史|时代|地点|主城|学院|公司|开场|scenario|intro|overview)/i;
const PREMISE_LOW_CHAR_RE = /(外貌|身材|三围|立绘|语音|台词|穿搭|服装|私服|色情|nsfw|动作描写|角色小传|人物档案|个人简介|生平)/i;

/**
 * Strip HTML/CSS/JS/MVU/JSON/YAML/macro noise for premise classification.
 * Aggressive compared to stripPromptNoise so formatting chrome never pollutes genre detection.
 */
export function stripPremiseNoise(raw) {
  let s = stripPromptNoise(raw);
  if (!s) return '';
  // Remove HTML/CSS/script/details blocks
  s = s.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');
  s = s.replace(/<details\b[^>]*>[\s\S]*?<\/details>/gi, ' ');
  // Remove fenced code blocks (CSS, HTML, JSON, YAML, JS)
  s = s.replace(/```[\s\S]*?```/g, ' ');
  // Remove inline HTML tags
  s = s.replace(/<\/?[a-z][a-z0-9:-]*(?:\s[^<>]*?)?>/gi, ' ');
  // Remove SillyTavern macros {{...}}
  s = s.replace(/\{\{[\s\S]*?\}\}/g, ' ');
  // Remove JSON-like variable object lines & YAML frontmatter key: value noise
  s = s.replace(/^[ \t]*(?:"[^"]+"\s*:\s*.*|\$\w+.*|@[a-z_]+.*|[-*]\s*[a-z_][a-z0-9_]*\s*:\s*[{[].*)$/gim, ' ');
  // Remove bare CSS rule blocks like .foo { color: red; }
  s = s.replace(/[.#a-zA-Z0-9_-]+\s*\{[^{}]*:[^}]*\}/g, ' ');
  // Normalize whitespace
  s = s.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return s;
}

function measureCleanDensity(text) {
  const s = String(text || '').trim();
  if (!s) return { effectiveChars: 0, symbolRatio: 1 };
  const nonWs = s.replace(/\s+/g, '');
  if (!nonWs.length) return { effectiveChars: 0, symbolRatio: 1 };
  const wordChars = (nonWs.match(/[\u4e00-\u9fffA-Za-z0-9]/g) || []).length;
  const symbolChars = nonWs.length - wordChars;
  return {
    effectiveChars: wordChars,
    symbolRatio: symbolChars / nonWs.length,
  };
}

// Short-term per-book memory cache for SillyTavern external worldbooks (avoid spamming loadWorldInfo).
const _externalBookCache = new Map();
const EXTERNAL_BOOK_CACHE_TTL_MS = 30000;

export function clearWorldbookCache() {
  _externalBookCache.clear();
}

function toLoreEntryArray(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return Object.values(v);
  return [];
}

function collectActiveBookNames(card, ctx) {
  const names = [];
  const add = (val) => {
    if (Array.isArray(val)) {
      for (const item of val) add(item);
      return;
    }
    const name = String(val || '').trim();
    if (name && !names.includes(name)) names.push(name);
  };
  // 1. Character primary & extra bound worldbooks
  add(card?.rawExtensions?.world);
  add(card?.extensions?.world);
  add(card?.rawCardData?.extensions?.world);
  add(card?.rawExtensions?.extra_books);
  add(card?.extensions?.extra_books);
  add(card?.rawCardData?.extensions?.extra_books);
  // 2. Active chat bound worldbook
  add(ctx?.chatMetadata?.world_info);
  // 3. Globally selected worldbooks
  add(ctx?.worldInfoSettings?.selected_world_info);
  add(ctx?.worldInfo?.selected_world_info);
  if (typeof globalThis !== 'undefined') {
    add(globalThis.selected_world_info);
  }
  return names;
}

function normalizeLoadedLoreEntry(e, index, sourceBook = '') {
  if (!e || typeof e !== 'object') return null;
  const content = str(e.content);
  const name = String(e.name || e.title || e.comment || '').trim();
  if (!name && !content) return null;
  return {
    uid: e.uid ?? index,
    name,
    keys: Array.isArray(e.keys) ? e.keys : (Array.isArray(e.key) ? e.key : []),
    content,
    enabled: isLoreEntryEnabled(e),
    constant: Boolean(e.constant),
    _sourceBook: sourceBook,
  };
}

function mergeAndDedupLoreEntries(externalEntries = [], embeddedEntries = []) {
  const merged = [];
  const seenKey = new Set();
  const seenBookUid = new Set();
  const pushOne = (raw, idx, isExternal) => {
    const e = (raw && typeof raw === 'object' && ('_sourceBook' in raw || ('enabled' in raw && 'constant' in raw)))
      ? { ...raw, enabled: isLoreEntryEnabled(raw), constant: Boolean(raw.constant) }
      : normalizeLoadedLoreEntry(raw, idx, isExternal ? String(raw?._sourceBook || 'external') : 'embedded');
    if (!e) return;
    const normTitle = String(e.name || '').trim().toLowerCase();
    const head = String(e.content || '').trim().slice(0, 80);
    const dedupKey = `${normTitle}|${head}`;
    if (seenKey.has(dedupKey)) return;
    if (e._sourceBook && e._sourceBook !== 'embedded' && e.uid !== undefined && e.uid !== null) {
      const uidKey = `${e._sourceBook}#${String(e.uid)}`;
      if (seenBookUid.has(uidKey)) return;
      seenBookUid.add(uidKey);
    }
    seenKey.add(dedupKey);
    merged.push(e);
  };
  // External worldbooks come first so edited external JSON overrides stale embedded copies.
  externalEntries.forEach((e, i) => pushOne(e, i, true));
  embeddedEntries.forEach((e, i) => pushOne(e, i, false));
  return merged;
}

/**
 * Load all active worldbook entries across SillyTavern sources:
 * - Character bound external worldbook (`extensions.world` & `extensions.extra_books`)
 * - Chat bound worldbook (`ctx.chatMetadata.world_info`)
 * - Globally selected worldbooks (`worldInfoSettings.selected_world_info`)
 * - Optional legacy synchronous `ctx.worldInfo.entries` / `ctx.chatMetadata.world_info_entries`
 * - Embedded `card.worldbook.entries`
 * Uses native `ctx.loadWorldInfo(bookName)` when exposed (SillyTavern 1.12+) with TTL caching and safe fallback.
 */
export async function loadActiveWorldbookEntries(card = null, { ttlMs = EXTERNAL_BOOK_CACHE_TTL_MS, force = false } = {}) {
  const ctx = (() => {
    try { return typeof globalThis !== 'undefined' ? (globalThis.SillyTavern?.getContext?.() || null) : null; }
    catch { return null; }
  })();
  let targetCard = card;
  if (!targetCard) {
    try { targetCard = scanCharacters()?.cards?.[0] || null; } catch { targetCard = null; }
  }
  const bookNames = collectActiveBookNames(targetCard, ctx);
  const externalEntries = [];
  const loadFn = typeof ctx?.loadWorldInfo === 'function' ? ctx.loadWorldInfo.bind(ctx) : null;
  const nowMs = Date.now();

  if (loadFn && bookNames.length) {
    for (const bookName of bookNames) {
      try {
        const cached = !force ? _externalBookCache.get(bookName) : null;
        let entries;
        if (cached && (nowMs - cached.ts) < ttlMs) {
          entries = cached.entries;
        } else {
          const data = await loadFn(bookName);
          const rawArr = toLoreEntryArray(data?.entries ?? data);
          entries = rawArr.map((e, i) => normalizeLoadedLoreEntry(e, i, bookName)).filter(Boolean);
          _externalBookCache.set(bookName, { ts: nowMs, entries });
        }
        externalEntries.push(...entries);
      } catch {
        // Safely skip unavailable/corrupted books so TauriTavern or older hosts never break.
      }
    }
  }

  // Legacy synchronous fallback (if a host/test injects entries directly on context)
  if (!externalEntries.length && ctx) {
    try {
      const legacy = toLoreEntryArray(ctx?.worldInfo?.entries || ctx?.chatMetadata?.world_info_entries);
      for (let i = 0; i < legacy.length; i++) {
        const norm = normalizeLoadedLoreEntry(legacy[i], i, 'legacy_context');
        if (norm) externalEntries.push(norm);
      }
    } catch { /* optional */ }
  }

  const embeddedEntries = toLoreEntryArray(targetCard?.worldbook?.entries);
  return mergeAndDedupLoreEntries(externalEntries, embeddedEntries);
}

/**
 * Synchronous helper reading only already-cached external worldbook entries merged with embedded entries.
 */
export function getCachedExternalWorldbookEntries(card = null) {
  const ctx = (() => {
    try { return typeof globalThis !== 'undefined' ? (globalThis.SillyTavern?.getContext?.() || null) : null; }
    catch { return null; }
  })();
  let targetCard = card;
  if (!targetCard) {
    try { targetCard = scanCharacters()?.cards?.[0] || null; } catch { targetCard = null; }
  }
  const bookNames = collectActiveBookNames(targetCard, ctx);
  const externalEntries = [];
  for (const bookName of bookNames) {
    const cached = _externalBookCache.get(bookName);
    if (cached?.entries?.length) externalEntries.push(...cached.entries);
  }
  const embeddedEntries = toLoreEntryArray(targetCard?.worldbook?.entries);
  return mergeAndDedupLoreEntries(externalEntries, embeddedEntries);
}

/**
 * Filter, sanitize, score and sample lore entries for premise recognition (or general use).
 * Applies 3-layer gate: enabled filter -> title blacklist -> content strip & density gate -> weighted rank.
 */
export function selectPremiseLoreEntries(entries = [], { mode = 'premise', maxEntries = 10, maxChars = 2000 } = {}) {
  const list = Array.isArray(entries) ? entries : [];
  const scored = [];
  let droppedNoise = 0;

  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    // Layer 1: enabled entries only (respect disable:true, disabled:true, enabled:false)
    if (!isLoreEntryEnabled(e)) continue;
    const keysArr = Array.isArray(e.keys) ? e.keys : (Array.isArray(e.key) ? e.key : []);
    const title = String(e.name || e.title || e.comment || keysArr.join('/') || '').trim();
    const rawContent = String(e.content || '').trim();
    if (!rawContent) continue;

    // Layer 2: title blacklist for premise mode
    if (mode === 'premise' && title && PREMISE_TITLE_BLACKLIST_RE.test(title)) {
      droppedNoise++;
      continue;
    }

    // Layer 3: strip markup/code/macros + density gate
    const clean = mode === 'premise' ? stripPremiseNoise(rawContent) : stripPromptNoise(rawContent);
    const { effectiveChars, symbolRatio } = measureCleanDensity(clean);
    const isNtrOrWarning = mode === 'premise' && /(?:ntr|netorare|netori|绿帽|牛头人|寝取|黄毛|苦主|恶堕|排雷|避雷|雷点|禁雷|纯爱无|无\s*ntr|禁\s*ntr)/i.test(`${title}\n${clean}`);
    if (mode === 'premise' && ((!isNtrOrWarning && effectiveChars < 25) || (isNtrOrWarning && effectiveChars < 5) || symbolRatio > 0.45)) {
      droppedNoise++;
      continue;
    }

    let weight = 1.0;
    if (mode === 'premise') {
      const probe = `${title}\n${clean.slice(0, 120)}`;
      if (isNtrOrWarning) {
        weight = 3.6;
      } else if (PREMISE_HIGH_WEIGHT_RE.test(probe)) {
        weight = 3.0;
      } else if (e.constant || PREMISE_MID_WEIGHT_RE.test(probe)) {
        weight = 2.0;
      } else if (PREMISE_LOW_CHAR_RE.test(title) || clean.length > 900) {
        weight = 0.4;
      } else {
        weight = 1.0;
      }
    } else if (e.constant) {
      weight = 2.0;
    }

    scored.push({
      title: title.slice(0, 80),
      content: clean.slice(0, 520),
      constant: Boolean(e.constant),
      weight,
      effectiveChars,
    });
  }

  const lenTier = (n) => (n >= 120 && n <= 600 ? 2 : (n >= 60 ? 1 : 0));
  scored.sort((a, b) =>
    (b.weight - a.weight)
    || ((b.constant ? 1 : 0) - (a.constant ? 1 : 0))
    || (lenTier(b.effectiveChars) - lenTier(a.effectiveChars))
    || (b.effectiveChars - a.effectiveChars)
  );

  const picked = [];
  let usedChars = 0;
  for (const item of scored) {
    if (picked.length >= maxEntries) break;
    const chunkText = item.title ? `【${item.title}】${item.content}` : item.content;
    if (usedChars + chunkText.length > maxChars && picked.length > 0) {
      const remain = maxChars - usedChars;
      if (remain >= 60) {
        picked.push({ ...item, content: item.content.slice(0, remain - (item.title.length + 2)) });
        usedChars = maxChars;
      }
      break;
    }
    picked.push(item);
    usedChars += chunkText.length;
  }

  return { entries: picked, droppedNoise, totalKept: picked.length, totalCandidates: list.length };
}

/**
 * Collect sanitized premise text sources from character card(s), embedded worldbook,
 * and optional safe global worldbook entries exposed on SillyTavern host context.
 */
export function collectPremiseSources({ card = null, globalWorldbookEntries = null, maxTotalChars = 2400 } = {}) {
  const scope = card ? { cards: [card] } : scanCharacters();
  const primary = scope?.cards?.[0] || null;
  const cardParts = [];
  const rawLoreEntries = [];
  const toEntryArr = (v) => Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []);

  if (primary) {
    const desc = stripPremiseNoise(primary.fields?.description || primary.description || '');
    const scen = stripPremiseNoise(primary.fields?.scenario || primary.scenario || '');
    const sysP = stripPremiseNoise(primary.fields?.systemPrompt || primary.systemPrompt || '');
    const rawTags = primary.fields?.tags ?? primary.tags;
    const tags = (Array.isArray(rawTags)
      ? rawTags
      : (typeof rawTags === 'string' ? rawTags.split(/[\n,，、;；]+/) : [])
    ).map(x => String(x || '').trim()).filter(Boolean).slice(0, 20);
    if (tags.length) cardParts.push(`【标签】${tags.join('，')}`);
    if (scen) cardParts.push(`【场景/开场】${scen.slice(0, 500)}`);
    if (desc) cardParts.push(`【角色卡/世界概述】${desc.slice(0, 700)}`);
    if (sysP) cardParts.push(`【系统主旨】${sysP.slice(0, 350)}`);
    if (primary?.worldbook?.entries) {
      rawLoreEntries.push(...toEntryArr(primary.worldbook.entries));
    }
  }

  // Safely include optional host global worldbook entries (supports both Array and SillyTavern Object-map formats)
  const providedGlobal = toEntryArr(globalWorldbookEntries);
  if (providedGlobal.length) {
    const merged = mergeAndDedupLoreEntries(providedGlobal, rawLoreEntries);
    rawLoreEntries.length = 0;
    rawLoreEntries.push(...merged);
  } else {
    try {
      const ctx = typeof globalThis !== 'undefined' ? (globalThis.SillyTavern?.getContext?.() || null) : null;
      const gEntries = ctx?.worldInfo?.entries || ctx?.chatMetadata?.world_info_entries;
      const gArr = toEntryArr(gEntries);
      if (gArr.length) rawLoreEntries.push(...gArr);
    } catch { /* host global worldbook optional */ }
  }

  const cardText = cardParts.join('\n').trim();
  const cardBudget = 1000;
  const loreBudget = Math.max(1000, maxTotalChars - Math.min(cardText.length, cardBudget));
  const selected = selectPremiseLoreEntries(rawLoreEntries, {
    mode: 'premise',
    maxEntries: 10,
    maxChars: loreBudget,
  });

  const loreText = selected.entries
    .map(e => (e.title ? `【${e.title}】${e.content}` : e.content))
    .join('\n');

  const combined = [cardText.slice(0, cardBudget), loreText].filter(Boolean).join('\n').slice(0, maxTotalChars).trim();
  const { effectiveChars } = measureCleanDensity(combined);

  return {
    text: combined,
    cardName: String(primary?.name || '').trim(),
    effectiveChars,
    entryCount: selected.totalKept,
    droppedNoise: selected.droppedNoise,
    totalCandidates: selected.totalCandidates,
    selectedEntries: selected.entries,
  };
}
