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
    if (!e || e.enabled === false) continue;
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
        enabled: e?.disable !== true && e?.enabled !== false,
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

export function chatMessages() {
  const c = getCtx();
  if (!Array.isArray(c?.chat)) return [];
  return c.chat.map((m, i) => {
    const text = String(m?.mes ?? m?.message ?? '');
    const swipe = Number(m?.swipe_id) || 0;
    return {
      id: i,
      role: m?.is_user ? 'user' : m?.is_system ? 'system' : 'assistant',
      name: String(m?.name || ''),
      text,
      hidden: Boolean(m?.is_system),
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
    if (m && !m.is_system && !m.is_user) n++;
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

export function stripPromptNoise(raw) {
  let s = String(raw ?? '');
  if (!s) return '';
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<%[\s\S]*?%>/g, '');
  // Self-closing placeholder/status tags
  s = s.replace(/<(?:StatusPlaceHolderImpl|status_placeholder|mem_placeholder|summary_placeholder)\b[^>]*\/?>/gi, '');
  const tags = [
    'think', 'cot', 'thinking', 'thought', 'thought_process', 'analysis', 'scratchpad',
    '思考', '思维链', '推理', 'status', '状态栏', 'details', 'updatevariable',
    'variables', 'time_loc', 'aftertalk', 'tableedit',
  ];
  for (const tag of tags) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${tag}>`, 'gi');
    s = s.replace(re, '');
    // Unclosed opening thinking/status tag (stream truncated mid-block)
    const unclosedRe = new RegExp(`<${tag}(?:\\s[^>]*)?>[\\s\\S]*$`, 'gi');
    if (['think', 'cot', 'thinking', 'thought', '思考', '思维链', 'updatevariable'].includes(tag)) {
      s = s.replace(unclosedRe, '');
    }
    const orphanRe = new RegExp(`^\\s*<\\/${tag}>\\s*`, 'gim');
    s = s.replace(orphanRe, '');
  }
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
