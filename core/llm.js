import { getSettings, getWorld, recordRejectedDraft } from './store.js';

const cleanBase = value => String(value || '')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/chat\/completions$/i, '')
  .replace(/\/models$/i, '');

const authHeaders = key => {
  const h = { 'Content-Type': 'application/json' };
  if (key) h.Authorization = `Bearer ${key}`;
  return h;
};

const makeAbortError = (reason = '用户已取消当前请求') => {
  const err = Error(reason);
  err.code = 'ABORTED';
  return err;
};

const makeBucket = () => ({
  consecutiveFailures: 0,
  openUntil: 0,
  threshold: 4,
  cooldownMs: 30000,
});

const circuits = {
  main: makeBucket(),
  npc: makeBucket(),
};

const getBucket = (scope = 'main') => circuits[scope === 'npc' ? 'npc' : 'main'];

// Reference-counted workflow task registry:
// Keeps task cancellation state alive across queue wait, fetch, body read, backoff sleep,
// sub-requests, parsing, and final commit until the entire workflow exits via endTask(taskId).
let taskSeq = 0;
let reqSeq = 0;
let queueSeq = 0;
const activeTasks = new Map();
const activeControllers = new Map();

export function createTaskId(prefix = 'task') {
  return `${prefix}:${++taskSeq}:${Date.now()}`;
}

export function beginTask(taskId, { scope = 'main', kind = 'workflow', priority = 1 } = {}) {
  const id = taskId || createTaskId(kind);
  let entry = activeTasks.get(id);
  if (!entry) {
    entry = {
      id,
      scope: scope === 'npc' ? 'npc' : 'main',
      kind,
      priority: Number.isFinite(Number(priority)) ? Number(priority) : 1,
      refCount: 0,
      aborted: false,
      reason: '',
      controllers: new Set(),
      sleepers: new Set(),
      waiters: new Set(),
      createdAt: Date.now(),
    };
    activeTasks.set(id, entry);
  }
  entry.refCount += 1;
  return entry;
}

export function endTask(taskId) {
  const entry = activeTasks.get(taskId);
  if (!entry) return;
  entry.refCount = Math.max(0, entry.refCount - 1);
  if (entry.refCount === 0 && entry.controllers.size === 0 && entry.sleepers.size === 0 && entry.waiters.size === 0) {
    activeTasks.delete(taskId);
  }
}

export function isTaskAborted(taskId) {
  if (!taskId) return false;
  return Boolean(activeTasks.get(taskId)?.aborted);
}

export function assertTaskNotAborted(taskId) {
  const entry = taskId ? activeTasks.get(taskId) : null;
  if (entry?.aborted) throw makeAbortError(entry.reason || '用户已取消当前请求');
}

function abortableSleep(ms, taskId) {
  const waitMs = Math.max(0, Number(ms) || 0);
  if (!taskId) return new Promise(r => setTimeout(r, waitMs));
  assertTaskNotAborted(taskId);
  const entry = activeTasks.get(taskId);
  return new Promise((resolve, reject) => {
    const sleeper = {
      timer: null,
      cancel(err) {
        if (sleeper.timer) { clearTimeout(sleeper.timer); sleeper.timer = null; }
        entry?.sleepers.delete(sleeper);
        reject(err);
      },
    };
    sleeper.timer = setTimeout(() => {
      sleeper.timer = null;
      entry?.sleepers.delete(sleeper);
      if (entry?.aborted) reject(makeAbortError(entry.reason || '用户已取消当前请求'));
      else resolve();
    }, waitMs);
    entry?.sleepers.add(sleeper);
  });
}

// Parse Retry-After header supporting both delta-seconds and HTTP-date formats (no forced 12s compression)
export const MAX_RETRY_AFTER_MS = 120000;
export function parseRetryAfterMs(headerVal) {
  if (!headerVal) return null;
  const s = String(headerVal).trim();
  if (!s) return null;
  const sec = Number(s);
  if (Number.isFinite(sec) && sec > 0) {
    return Math.max(500, Math.round(sec * 1000));
  }
  const ts = Date.parse(s);
  if (Number.isFinite(ts)) {
    const delta = ts - Date.now();
    if (delta > 0) return Math.max(500, Math.round(delta));
  }
  return null;
}

// Endpoint-grouped adaptive concurrency scheduler with manual-task priority (manual=2 > normal=1 > auto=0)
const endpointSchedulers = new Map();

function getScheduler(endpointKey = 'default') {
  const k = endpointKey || 'default';
  let sc = endpointSchedulers.get(k);
  if (!sc) {
    sc = { inFlight: 0, limit: 2, minLimit: 1, maxLimit: 2, okStreak: 0, throttleStreak: 0, queue: [] };
    endpointSchedulers.set(k, sc);
  }
  return sc;
}

function pickNextWaiterIndex(queue) {
  let bestIdx = -1;
  for (let i = 0; i < queue.length; i++) {
    const w = queue[i];
    if (!w || w.settled) continue;
    if (bestIdx < 0) { bestIdx = i; continue; }
    const best = queue[bestIdx];
    if (w.priority > best.priority || (w.priority === best.priority && w.seq < best.seq)) {
      bestIdx = i;
    }
  }
  return bestIdx;
}

function dispatchQueued(sc) {
  while (sc.inFlight < sc.limit && sc.queue.length > 0) {
    const idx = pickNextWaiterIndex(sc.queue);
    if (idx < 0) { sc.queue.length = 0; break; }
    const [waiter] = sc.queue.splice(idx, 1);
    if (!waiter || waiter.settled) continue;
    waiter.settled = true;
    waiter.taskEntry?.waiters.delete(waiter);
    if (waiter.taskEntry?.aborted) {
      try { waiter.reject(makeAbortError(waiter.taskEntry.reason || '用户已取消当前请求')); } catch { /* ignore */ }
      continue;
    }
    sc.inFlight += 1;
    waiter.resolve();
  }
}

async function acquireRequestSlot(endpointKey, taskEntry, priority = 1) {
  assertTaskNotAborted(taskEntry?.id);
  const sc = getScheduler(endpointKey);
  if (sc.inFlight < sc.limit) {
    sc.inFlight += 1;
  } else {
    await new Promise((resolve, reject) => {
      const waiter = {
        resolve,
        reject,
        settled: false,
        taskEntry,
        scheduler: sc,
        priority: Number.isFinite(Number(priority)) ? Number(priority) : 1,
        seq: ++queueSeq,
      };
      taskEntry?.waiters.add(waiter);
      sc.queue.push(waiter);
    });
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    sc.inFlight = Math.max(0, sc.inFlight - 1);
    dispatchQueued(sc);
  };
}

function recordEndpointOutcome(endpointKey, outcome) {
  const sc = getScheduler(endpointKey);
  if (outcome === 'ok') {
    sc.throttleStreak = 0;
    sc.okStreak += 1;
    if (sc.limit < sc.maxLimit && sc.okStreak >= 3) {
      sc.limit += 1;
      sc.okStreak = 0;
      dispatchQueued(sc);
    }
  } else if (outcome === 'throttle') {
    sc.okStreak = 0;
    sc.throttleStreak += 1;
    if (sc.limit > sc.minLimit && sc.throttleStreak >= 2) {
      sc.limit = sc.minLimit;
    }
  }
}

function cancelTaskEntry(entry, reason) {
  if (!entry) return 0;
  const err = makeAbortError(reason || '用户已取消当前请求');
  entry.aborted = true;
  entry.reason = err.message;
  let count = 0;
  for (const waiter of [...entry.waiters]) {
    if (waiter.settled) continue;
    waiter.settled = true;
    entry.waiters.delete(waiter);
    if (waiter.scheduler?.queue) {
      const qIdx = waiter.scheduler.queue.indexOf(waiter);
      if (qIdx >= 0) waiter.scheduler.queue.splice(qIdx, 1);
    }
    count += 1;
    try { waiter.reject(err); } catch { /* ignore */ }
  }
  for (const sleeper of [...entry.sleepers]) {
    count += 1;
    try { sleeper.cancel(err); } catch { /* ignore */ }
  }
  for (const ctrl of [...entry.controllers]) {
    entry.controllers.delete(ctrl);
    activeControllers.delete(ctrl);
    count += 1;
    try { ctrl.abort(err); } catch { /* ignore */ }
  }
  // Do NOT delete entry while entry.refCount > 0; workflow finally will call endTask(entry.id)
  if (entry.refCount === 0 && entry.controllers.size === 0 && entry.sleepers.size === 0 && entry.waiters.size === 0) {
    activeTasks.delete(entry.id);
  }
  return count;
}

export function abortTask(taskId, reason = '用户已取消该任务') {
  const entry = activeTasks.get(taskId);
  if (!entry) return 0;
  return cancelTaskEntry(entry, reason);
}

export function abortScope(scope = 'main', reason = '用户已取消当前通道请求') {
  const target = scope === 'npc' ? 'npc' : 'main';
  let count = 0;
  for (const entry of [...activeTasks.values()]) {
    if (entry.scope === target) count += cancelTaskEntry(entry, reason);
  }
  const err = makeAbortError(reason);
  for (const [ctrl, meta] of [...activeControllers.entries()]) {
    if (meta.scope !== target) continue;
    activeControllers.delete(ctrl);
    count += 1;
    try { ctrl.abort(err); } catch { /* ignore */ }
  }
  return count;
}

export function abortAll(reason = '用户已取消当前所有请求') {
  let count = 0;
  for (const entry of [...activeTasks.values()]) {
    count += cancelTaskEntry(entry, reason);
  }
  const err = makeAbortError(reason);
  for (const [ctrl] of [...activeControllers.entries()]) {
    activeControllers.delete(ctrl);
    count += 1;
    try { ctrl.abort(err); } catch { /* ignore */ }
  }
  return count;
}

export function getActiveRequestCount(scope = null) {
  const target = scope ? (scope === 'npc' ? 'npc' : 'main') : null;
  let count = 0;
  for (const meta of activeControllers.values()) {
    if (!target || meta.scope === target) count += 1;
  }
  for (const sc of endpointSchedulers.values()) {
    for (const w of sc.queue) {
      if (w.settled) continue;
      if (!target || w.taskEntry?.scope === target) count += 1;
    }
  }
  return count;
}

export function abortActiveRequests(reason = '用户已取消当前请求', scope = null) {
  if (!scope) return abortAll(reason);
  if (scope === 'main' || scope === 'npc') return abortScope(scope, reason);
  return abortTask(scope, reason);
}

export function getCircuitState(scope = 'main') {
  const b = getBucket(scope);
  const open = Date.now() < b.openUntil;
  const npcOpen = Date.now() < circuits.npc.openUntil;
  return {
    scope: scope === 'npc' ? 'npc' : 'main',
    open,
    consecutiveFailures: b.consecutiveFailures,
    retryAfterSec: open ? Math.ceil((b.openUntil - Date.now()) / 1000) : 0,
    npc: {
      open: npcOpen,
      consecutiveFailures: circuits.npc.consecutiveFailures,
      retryAfterSec: npcOpen ? Math.ceil((circuits.npc.openUntil - Date.now()) / 1000) : 0,
    },
  };
}

export function resetCircuit(scope = null) {
  if (!scope || scope === 'all') {
    for (const k of Object.keys(circuits)) {
      circuits[k].consecutiveFailures = 0;
      circuits[k].openUntil = 0;
    }
    return;
  }
  const b = getBucket(scope);
  b.consecutiveFailures = 0;
  b.openUntil = 0;
}

export function estimateTokens(text) {
  const s = String(text || '');
  return Math.ceil(s.length / 2.6);
}

/**
 * CJK-aware mixed Chinese/English token estimator with conservative safety margin
 * dedicated to batch input budgeting (does not alter legacy estimateTokens()).
 */
export function estimateBatchTokens(text) {
  const s = String(text || '');
  if (!s) return 0;
  let cjk = 0;
  let ascii = 0;
  let other = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff)
      || (code >= 0x3400 && code <= 0x4dbf)
      || (code >= 0x3000 && code <= 0x303f)
      || (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += 1;
    } else if (code <= 0x7f) {
      ascii += 1;
    } else {
      other += 1;
    }
  }
  const raw = cjk * 1.45 + ascii * 0.35 + other * 0.65;
  return Math.ceil(raw * 1.12);
}

function stripReasoningTrace(text) {
  const s = String(text || '');
  const openTagRe = /^<think(?:ing)?(?:\s[^>]*)?>/i;
  const closeTagRe = /^<\/think(?:ing)?\s*>/i;

  let out = '';
  let thinkDepth = 0;
  const containerStack = []; // Tracks both JSON objects ('}') and arrays (']')
  let inString = false;
  let escape = false;

  for (let i = 0; i < s.length; ) {
    const ch = s[i];

    // Inside a JSON string literal (inside either a JSON object or array):
    // treat <think> / </think> as ordinary string text, never as reasoning tags.
    if (thinkDepth === 0 && inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      i += 1;
      continue;
    }

    if (ch === '<') {
      const slice = s.slice(i);
      const openM = openTagRe.exec(slice);
      if (openM) {
        thinkDepth += 1;
        i += openM[0].length;
        continue;
      }
      const closeM = closeTagRe.exec(slice);
      if (closeM) {
        if (thinkDepth > 0) {
          thinkDepth -= 1;
        } else {
          // Orphan closing </think> (missing opening tag): discard everything before it.
          out = '';
          containerStack.length = 0;
          inString = false;
          escape = false;
        }
        i += closeM[0].length;
        continue;
      }
    }

    if (thinkDepth > 0) {
      i += 1;
      continue;
    }

    if (ch === '{') {
      containerStack.push('}');
    } else if (ch === '[') {
      containerStack.push(']');
    } else if ((ch === '}' || ch === ']') && containerStack.length > 0) {
      if (containerStack[containerStack.length - 1] === ch) {
        containerStack.pop();
      } else {
        // Recover cleanly if stray prose bracket preceded a real JSON container
        const matchIdx = containerStack.lastIndexOf(ch);
        if (matchIdx >= 0) containerStack.length = matchIdx;
      }
    } else if (ch === '"' && containerStack.length > 0) {
      inString = true;
    }
    out += ch;
    i += 1;
  }

  return out.trim();
}

function extractFencedBlocks(text) {
  const blocks = [];
  const re = /```(json)?\s*([\s\S]*?)```/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const body = (m[2] || '').trim();
    if (body) blocks.push({ isJson: Boolean(m[1]), body });
  }
  return blocks;
}

function scanBalancedContainers(s) {
  const results = [];
  let start = -1;
  const stack = [];
  let inString = false;
  let escape = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (start < 0) {
      if (ch === '{') { start = i; stack.push('}'); }
      else if (ch === '[') { start = i; stack.push(']'); }
      continue;
    }
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') { stack.push('}'); }
    else if (ch === '[') { stack.push(']'); }
    else if (ch === '}' || ch === ']') {
      if (stack.length > 0 && stack[stack.length - 1] === ch) {
        stack.pop();
        if (stack.length === 0) {
          results.push(s.slice(start, i + 1));
          start = -1;
        }
      } else {
        // Mismatched container (e.g. prose bracket): reset and continue scanning
        stack.length = 0;
        start = -1;
      }
    }
  }
  if (start >= 0 && !results.length) {
    results.push(s.slice(start));
  }
  return results;
}

function stripNoise(text) {
  const cleaned = stripReasoningTrace(text);
  const blocks = extractFencedBlocks(cleaned);
  if (blocks.length) {
    const jsonBlocks = blocks.filter(b => b.isJson);
    const chosen = jsonBlocks.length ? jsonBlocks[jsonBlocks.length - 1] : blocks[blocks.length - 1];
    return chosen.body;
  }
  return cleaned
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/\s*```$/g, '')
    .trim();
}

function repairJsonSafely(input) {
  const s = String(input || '');
  let out = '';
  let inString = false;
  let escape = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escape) {
        out += ch;
        escape = false;
      } else if (ch === '\\') {
        out += ch;
        escape = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else if (ch.charCodeAt(0) < 0x20) {
        // Drop other raw control chars inside JSON string values
      } else {
        out += ch;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      // Skip trailing commas outside strings when followed only by whitespace and } or ]
      let j = i + 1;
      while (j < s.length && /\s/.test(s[j])) j++;
      if (j < s.length && (s[j] === '}' || s[j] === ']')) continue;
    }
    out += ch;
  }
  return out;
}

export function extractBalancedJson(text) {
  const s = stripNoise(text);
  const containers = scanBalancedContainers(s);
  const objects = containers.filter(c => c.startsWith('{'));
  if (objects.length) return objects[objects.length - 1];
  return containers.length ? containers[containers.length - 1] : s;
}

export function parseJsonRobust(text) {
  const cleaned = stripReasoningTrace(text);
  const candidates = [];
  const pushUnique = (v) => {
    const trimmed = String(v || '').trim();
    if (trimmed && !candidates.includes(trimmed)) candidates.push(trimmed);
  };

  // 1. Prefer fenced ```json blocks from last to first, then generic fenced blocks
  const blocks = extractFencedBlocks(cleaned);
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (blocks[i].isJson) {
      pushUnique(blocks[i].body);
      for (const c of scanBalancedContainers(blocks[i].body).reverse()) pushUnique(c);
    }
  }
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (!blocks[i].isJson) {
      pushUnique(blocks[i].body);
      for (const c of scanBalancedContainers(blocks[i].body).reverse()) pushUnique(c);
    }
  }

  // 2. Fallback: fast-path pure JSON container, then balanced {} objects (last first) before [] arrays
  // (avoids trailing footnote-like [1] in prose overriding a preceding JSON object while still extracting top-level arrays).
  const plain = cleaned.replace(/```(?:json)?\s*/gi, '').replace(/\s*```$/g, '').trim();
  if ((plain.startsWith('{') && plain.endsWith('}')) || (plain.startsWith('[') && plain.endsWith(']'))) {
    pushUnique(plain);
  }
  const scanned = scanBalancedContainers(plain);
  for (let i = scanned.length - 1; i >= 0; i--) {
    if (scanned[i].startsWith('{')) pushUnique(scanned[i]);
  }
  for (let i = scanned.length - 1; i >= 0; i--) {
    if (!scanned[i].startsWith('{')) pushUnique(scanned[i]);
  }
  pushUnique(plain);

  for (const candidate of candidates) {
    const attempts = [
      candidate,
      repairJsonSafely(candidate),
      repairJsonSafely(candidate.replace(/[\u201c\u201d]/g, '"')),
    ];
    for (const v of attempts) {
      try {
        const parsed = JSON.parse(v);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch { /* try next */ }
    }
  }
  throw Error('JSON parse failed');
}

function maskUrlSecrets(text) {
  return String(text || '').replace(/([?&](?:api[_-]?key|key|token|access[_-]?token)=)[^&\s'"`<>]+/gi, '$1***');
}

function previewWithLength(text, maxLen = 220) {
  const s = maskUrlSecrets(text);
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen)}…（预览，共 ${s.length} 字）`;
}

function sanitizeErrorSnippet(raw, maxLen = 220) {
  const s = String(raw || '').trim();
  if (!s) return '（响应体为空）';
  if (/<(?:!doctype|html|head|body|title|h1|p|div)\b/i.test(s)) {
    const titleMatch = s.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const cleaned = s
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
    const merged = title && !cleaned.startsWith(title) ? `${title} - ${cleaned}` : cleaned;
    return previewWithLength(merged || '返回了 HTML 错误页', maxLen);
  }
  return previewWithLength(s.replace(/\s+/g, ' '), maxLen);
}

function formatHttpStatusHint(status) {
  switch (Number(status)) {
    case 401: return '（API Key 无效或已过期）';
    case 403: return '（无权访问该模型或被反代拦截）';
    case 404: return '（接口路径或模型名不存在，请检查 Base URL 是否含 /v1）';
    case 429: return '（触发频率或额度限流）';
    case 502:
    case 503: return '（上游模型服务暂时不可用或反代网关异常）';
    case 504: return '（上游网关响应超时）';
    case 522:
    case 524: return '（Cloudflare 网关超时，插件超时设置无法解除网关限制，请尝试更快模型或更换线路）';
    default: return '';
  }
}

function injectSystemInstruction(messages, instruction) {
  const list = Array.isArray(messages) ? messages.map(m => ({ ...m })) : [];
  if (list.length > 0 && list[0].role === 'system') {
    list[0].content = `${list[0].content || ''}\n\n${instruction}`;
    return list;
  }
  return [{ role: 'system', content: instruction }, ...list];
}

// Full HTTP lifecycle control: keeps AbortController and timeout active across BOTH fetch() AND res.text()
async function fetchTextWithTimeout(url, init, timeoutMs, meta = {}) {
  const scope = meta.scope === 'npc' ? 'npc' : 'main';
  const taskId = meta.taskId || '';
  const requestId = `req:${++reqSeq}`;
  const entry = taskId ? activeTasks.get(taskId) : null;
  if (entry?.aborted) throw makeAbortError(entry.reason || '用户已取消当前请求');

  const ctrl = new AbortController();
  activeControllers.set(ctrl, { scope, task: meta.task || '', taskId, requestId, endpointKey: meta.endpointKey || '' });
  entry?.controllers.add(ctrl);
  const timeoutErr = Error(`请求超时（>${Math.round(timeoutMs / 1000)}s）`);
  timeoutErr.code = 'TIMEOUT';
  const timer = setTimeout(() => ctrl.abort(timeoutErr), timeoutMs);

  let onAbort = null;
  const abortPromise = new Promise((_, reject) => {
    onAbort = () => {
      const reason = ctrl.signal.reason || timeoutErr;
      if (!reason.code) reason.code = 'TIMEOUT';
      reject(reason);
    };
    if (ctrl.signal.aborted) onAbort();
    else ctrl.signal.addEventListener('abort', onAbort, { once: true });
  });

  abortPromise.catch(() => {});
  try {
    const fetchP = fetch(url, { ...init, signal: ctrl.signal });
    fetchP.catch(() => {});
    const res = await Promise.race([fetchP, abortPromise]);
    if (ctrl.signal.aborted) throw ctrl.signal.reason || timeoutErr;
    const textP = res.text();
    textP.catch(() => {});
    const raw = await Promise.race([textP, abortPromise]);
    if (ctrl.signal.aborted) throw ctrl.signal.reason || timeoutErr;
    return { res, raw };
  } catch (e) {
    if (ctrl.signal.aborted) {
      const reason = ctrl.signal.reason || timeoutErr;
      if (!reason.code) reason.code = 'TIMEOUT';
      throw reason;
    }
    const origMsg = String(e?.message || e || '').trim();
    const isBrowserFetchBlock = e?.name === 'TypeError'
      || /\b(load failed|failed to fetch|networkerror|network request failed)\b/i.test(origMsg);
    if (isBrowserFetchBlock && !e?.code) {
      const isMixedContent = typeof globalThis.location?.protocol === 'string'
        && globalThis.location.protocol === 'https:'
        && /^http:\/\//i.test(String(url || ''));
      const reasonHint = isMixedContent
        ? '当前页面为 HTTPS，浏览器拦截了 HTTP 明文请求（Mixed Content）'
        : '常见于 iOS/TauriTavern WKWebView 触发跨域 CORS 限制（接口未返回 Access-Control-Allow-Origin）、VPN/代理阻断或 TLS 证书异常';
      const netErr = Error(`网络请求被拦截或连接失败（${origMsg || 'Load failed'}）。${reasonHint}。建议：先关闭 VPN 测试；若仍失败，请确认接口支持 CORS 或更换中转节点。`);
      netErr.code = 'NETWORK';
      netErr.cause = e;
      netErr.originalMessage = origMsg;
      throw netErr;
    }
    if (e && !e.code) e.code = 'NETWORK';
    throw e;
  } finally {
    clearTimeout(timer);
    if (onAbort) ctrl.signal.removeEventListener('abort', onAbort);
    activeControllers.delete(ctrl);
    entry?.controllers.delete(ctrl);
  }
}

function recordHttpApiCall(task = '', { isRetry = false, estTokens = 0 } = {}) {
  try {
    const w = getWorld();
    if (!w?.meta) return;
    w.meta.lastApiStats ||= { calls: 0, failures: 0, estimatedTokens: 0, retries: 0, repairs: 0 };
    const st = w.meta.lastApiStats;
    st.calls = (Number(st.calls) || 0) + 1;
    if (isRetry) st.retries = (Number(st.retries) || 0) + 1;
    if (String(task).endsWith('/JSON修复')) st.repairs = (Number(st.repairs) || 0) + 1;
    if (estTokens > 0) st.estimatedTokens = (Number(st.estimatedTokens) || 0) + estTokens;
  } catch { /* non-fatal */ }
}

function recordHttpApiTokens(tokens = 0) {
  if (!tokens || tokens <= 0) return;
  try {
    const w = getWorld();
    if (w?.meta?.lastApiStats) {
      w.meta.lastApiStats.estimatedTokens = (Number(w.meta.lastApiStats.estimatedTokens) || 0) + tokens;
    }
  } catch { /* non-fatal */ }
}

async function sendCompletion(base, headers, payload, task, timeoutMs, maxRetries, scopeLabel = '统一 API', circuitScope = 'main', taskId = '', endpointKey = '', maxRetryWaitMs = MAX_RETRY_AFTER_MS, telemetry = null) {
  let activePayload = { ...payload };
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    assertTaskNotAborted(taskId);
    try {
      if (telemetry) {
        telemetry.httpRequests = (telemetry.httpRequests || 0) + 1;
        if (attempt > 0) telemetry.retries = (telemetry.retries || 0) + 1;
      }
      recordHttpApiCall(task, { isRetry: attempt > 0 });
      let { res, raw } = await fetchTextWithTimeout(`${base}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(activePayload),
      }, timeoutMs, { scope: circuitScope, task, taskId, endpointKey });

      // Broad compatibility fallback when provider rejects response_format.
      if (!res.ok && activePayload.response_format && (res.status === 400 || res.status === 422)
        && /response_format|json_object|unsupported|not support|invalid.*param|schema/i.test(raw)) {
        assertTaskNotAborted(taskId);
        activePayload = { ...activePayload };
        delete activePayload.response_format;
        if (telemetry) { telemetry.httpRequests = (telemetry.httpRequests || 0) + 1; telemetry.retries = (telemetry.retries || 0) + 1; }
        recordHttpApiCall(task, { isRetry: true });
        ({ res, raw } = await fetchTextWithTimeout(`${base}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify(activePayload),
        }, timeoutMs, { scope: circuitScope, task, taskId, endpointKey }));
      }

      // Compatibility fallback when newer reasoning/OpenAI models reject max_tokens in favor of max_completion_tokens.
      if (!res.ok && activePayload.max_tokens !== undefined && (res.status === 400 || res.status === 422)
        && /max_completion_tokens/i.test(raw)) {
        assertTaskNotAborted(taskId);
        activePayload = { ...activePayload, max_completion_tokens: activePayload.max_tokens };
        delete activePayload.max_tokens;
        if (telemetry) { telemetry.httpRequests = (telemetry.httpRequests || 0) + 1; telemetry.retries = (telemetry.retries || 0) + 1; }
        recordHttpApiCall(task, { isRetry: true });
        ({ res, raw } = await fetchTextWithTimeout(`${base}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify(activePayload),
        }, timeoutMs, { scope: circuitScope, task, taskId, endpointKey }));
      }

      if (!res.ok) {
        const retriable = res.status === 429 || res.status >= 500;
        const isPolicy = /content_policy_violation|content[_\s-]?policy|内容策略|安全策略|refused|blocked/i.test(raw);
        const statusHint = formatHttpStatusHint(res.status);
        const snippet = sanitizeErrorSnippet(raw, 220);
        const err = isPolicy
          ? Error(`${scopeLabel}被模型厂商内容策略拒绝（${task} · HTTP ${res.status}）。请更换模型/供应商，或调整输入/导向措辞后重试。`)
          : Error(`${scopeLabel}请求失败（${task}）HTTP ${res.status}${statusHint}: ${snippet}`);
        err.retriable = retriable;
        if (isPolicy) err.code = 'CONTENT_POLICY';
        if (!retriable || attempt >= maxRetries) throw err;
        lastErr = err;
        if (res.status === 429) recordEndpointOutcome(endpointKey, 'throttle');
        assertTaskNotAborted(taskId);
        const raMs = parseRetryAfterMs(res.headers?.get?.('retry-after'));
        const waitLimitMs = Math.min(MAX_RETRY_AFTER_MS, Math.max(5000, Number(maxRetryWaitMs) || MAX_RETRY_AFTER_MS));
        if (raMs !== null && raMs > waitLimitMs) {
          const waitErr = Error(`${scopeLabel}触发限流（HTTP 429），服务商要求等待 ${Math.ceil(raMs / 1000)}s，超过当前允许等待上限（${Math.round(waitLimitMs / 1000)}s），已停止自动重试，请稍后手动重试或切换模型。`);
          waitErr.code = 'RATE_LIMIT_WAIT_EXCEEDED';
          waitErr.retryAfterMs = raMs;
          waitErr.retriable = false;
          throw waitErr;
        }
        const baseDelay = 600 * (2 ** attempt);
        const jitter = Math.floor(Math.random() * 250);
        const delayMs = raMs ?? Math.min(8000, baseDelay + jitter);
        await abortableSleep(delayMs, taskId);
        assertTaskNotAborted(taskId);
        continue;
      }

      let data;
      try { data = JSON.parse(raw); } catch { throw Error('API 返回内容不是有效 JSON 响应'); }
      const usageTokens = Number(data.usage?.total_tokens) || 0;
      if (telemetry && usageTokens > 0) {
        telemetry.usageTokens = (telemetry.usageTokens || 0) + usageTokens;
        telemetry.usageReported = true;
      }
      const choice = data.choices?.[0];
      const rawContent = choice?.message?.content ?? choice?.text ?? data.content ?? data.text;
      const content = typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent) ? rawContent.map(x => x?.text || '').join('') : '';
      if (!content.trim()) {
        const refusal = choice?.message?.refusal || data?.promptFeedback?.blockReason || (choice?.finish_reason === 'content_filter' ? 'content_filter' : '');
        if (refusal) {
          const policyErr = Error(`模型拒绝输出或触发内容安全策略（${previewWithLength(String(refusal), 120)}）`);
          policyErr.code = 'CONTENT_POLICY';
          policyErr.retriable = false;
          throw policyErr;
        }
        const reasoningText = String(choice?.message?.reasoning_content ?? choice?.message?.reasoning ?? '').trim();
        if (reasoningText && ['length', 'max_tokens'].includes(choice?.finish_reason)) {
          const truncErr = Error(`模型思考过程（${reasoningText.length} 字）耗尽了 max_tokens，正文为空；请调大 max_tokens 或切换非思考模型`);
          truncErr.code = 'TRUNCATED';
          truncErr.retriable = false;
          throw truncErr;
        }
        throw Error('模型没有返回正文');
      }
      const truncated = ['length', 'max_tokens'].includes(choice?.finish_reason);
      const estOutTok = usageTokens || (estimateTokens(JSON.stringify(activePayload.messages || '')) + estimateTokens(content));
      recordHttpApiTokens(estOutTok);
      return { content, truncated, finishReason: choice?.finish_reason || '', usageTokens };
    } catch (e) {
      lastErr = e;
      if (e?.code === 'TIMEOUT') recordEndpointOutcome(endpointKey, 'throttle');
      if (isTaskAborted(taskId)) throw makeAbortError(activeTasks.get(taskId)?.reason || '用户已取消当前请求');
      if (e?.code === 'ABORTED' || e?.code === 'TIMEOUT' || e?.code === 'CONTENT_POLICY' || e?.retriable === false || attempt >= maxRetries || /HTTP 40[0-4]/i.test(String(e?.message || ''))) throw e;
      await abortableSleep(Math.min(6000, 500 * (2 ** attempt) + Math.floor(Math.random() * 200)), taskId);
      assertTaskNotAborted(taskId);
    }
  }
  throw lastErr || Error(`${scopeLabel}调用失败（${task}）`);
}

export async function callModel(task, messages, options = {}) {
  const circuitScope = options.circuitScope === 'npc' ? 'npc' : 'main';
  const scopeLabel = circuitScope === 'npc' ? 'NPC 幕后独立 API' : '统一 API';
  const bucket = getBucket(circuitScope);
  const cs = getCircuitState(circuitScope);
  if (cs.open && !options.ignoreCircuit) {
    const label = circuitScope === 'npc' ? 'NPC 剧场独立 API' : '统一 API';
    throw Error(`${label} 连续失败触发熔断保护，请在 ${cs.retryAfterSec}s 后重试（或在诊断页手动复位熔断器）`);
  }
  const s = getSettings();
  const api = { ...(s.api || {}), ...(options.apiOverride || {}) };
  if (!api.baseUrl || !api.model) throw Error('请先在「模型工作流」配置统一 API 地址并选择模型');

  const base = cleanBase(api.baseUrl);
  const endpointKey = `${base}|${api.model}`;
  const headers = authHeaders(api.key);
  const timeoutMs = Math.max(8000, Number(options.timeoutMs ?? api.timeoutMs ?? 60000));
  const maxRetryWaitMs = Math.min(MAX_RETRY_AFTER_MS, Math.max(5000, Number(options.maxRetryWaitMs ?? MAX_RETRY_AFTER_MS)));
  const maxRetries = Math.max(0, Math.min(3, Number(options.maxRetries ?? api.maxRetries ?? 2)));
  const priority = Number.isFinite(Number(options.priority)) ? Number(options.priority) : 1;
  const rawCfgMax = Number(api.maxTokens);
  const configuredUserMax = (Number.isFinite(rawCfgMax) && rawCfgMax > 0) ? rawCfgMax : null;
  const rawOptMax = (options.maxTokens !== undefined && options.maxTokens !== null && options.maxTokens !== '')
    ? Number(options.maxTokens)
    : NaN;
  const fallbackMax = configuredUserMax ?? 5000;
  const rawRequestedMax = (Number.isFinite(rawOptMax) && rawOptMax > 0) ? rawOptMax : fallbackMax;
  const cappedMax = (!options.allowExceedUserCap && configuredUserMax != null)
    ? Math.min(rawRequestedMax, configuredUserMax)
    : rawRequestedMax;
  const minFloor = configuredUserMax != null ? Math.min(256, Math.round(configuredUserMax)) : 256;
  const effectiveMaxTokens = Math.max(minFloor, Math.round(cappedMax));
  const payload = {
    model: api.model,
    messages: [...messages],
    temperature: Number(options.temperature ?? api.temperature ?? 0.7),
    max_tokens: effectiveMaxTokens,
  };
  if (options.json !== false) payload.response_format = { type: 'json_object' };

  const taskEntry = beginTask(options.taskId, { scope: circuitScope, kind: task, priority });
  const taskId = taskEntry.id;
  const w = getWorld();
  const estIn = estimateTokens(messages.map(m => m.content || '').join('\n'));
  const telemetry = options.telemetry && typeof options.telemetry === 'object' ? options.telemetry : null;
  let releaseSlot = () => {};
  try {
    assertTaskNotAborted(taskId);
    releaseSlot = await acquireRequestSlot(endpointKey, taskEntry, priority);
    assertTaskNotAborted(taskId);

    let activeBase = base;
    let res;
    try {
      res = await sendCompletion(activeBase, headers, payload, task, timeoutMs, maxRetries, scopeLabel, circuitScope, taskId, endpointKey, maxRetryWaitMs, telemetry);
    } catch (firstErr) {
      if (isTaskAborted(taskId) || firstErr?.code === 'ABORTED') throw firstErr;
      const alt = alternateBaseUrl(activeBase);
      if (alt && alt !== activeBase && /HTTP 40[45]/i.test(String(firstErr?.message || ''))) {
        activeBase = alt;
        res = await sendCompletion(activeBase, headers, payload, task, timeoutMs, maxRetries, scopeLabel, circuitScope, taskId, endpointKey, maxRetryWaitMs, telemetry);
      } else {
        throw firstErr;
      }
    }
    assertTaskNotAborted(taskId);
    bucket.consecutiveFailures = 0;
    recordEndpointOutcome(endpointKey, 'ok');
    // lastApiStats.calls & estimatedTokens already recorded per real HTTP fetch in sendCompletion()

    // Universal truncation recovery: save raw draft, run 1 concise compact retry with system-level instruction.
    if (res.truncated) {
      recordRejectedDraft(w, { task, target: options.target || '', reason: `输出被截断（finish_reason=${res.finishReason}）`, rawOutput: res.content });
      if (options.truncationRetry !== false) {
        assertTaskNotAborted(taskId);
        const compactInstruction = '【重要：精简重输】上一轮输出因长度限制被截断。请严格保持相同 JSON 结构重新完整输出：大幅精简每项文字描述（控制在原长度 60% 以内），保留核心事实与闭合括号，严禁省略末尾括号或输出截断内容。';
        const compactMessages = injectSystemInstruction(payload.messages, compactInstruction);
        const userHardMax = Math.max(256, Number(payload.max_tokens) || 4000);
        const compactMaxTokens = userHardMax;
        const retryRes = await sendCompletion(
          activeBase,
          headers,
          { ...payload, messages: compactMessages, temperature: Math.min(0.3, Number(payload.temperature) || 0.3), max_tokens: compactMaxTokens },
          `${task}/截断精简重试`,
          timeoutMs,
          1,
          scopeLabel,
          circuitScope,
          taskId,
          endpointKey,
          maxRetryWaitMs,
          telemetry
        );
        assertTaskNotAborted(taskId);
        // retry HTTP call & tokens already recorded in sendCompletion()
        if (!retryRes.truncated) {
          try {
            return parseJsonRobust(retryRes.content);
          } catch {
            res = retryRes;
          }
        } else {
          recordRejectedDraft(w, { task: `${task}/截断精简重试`, target: options.target || '', reason: `精简重试仍被截断（finish_reason=${retryRes.finishReason}）`, rawOutput: retryRes.content });
          const err = Error(`模型输出被截断且精简重试仍超长（finish_reason=${retryRes.finishReason || 'length'}），已保留草稿未覆盖旧数据`);
          err.code = 'TRUNCATED';
          err.rawOutput = retryRes.content;
          throw err;
        }
      } else {
        const err = Error(`模型输出被截断（finish_reason=${res.finishReason || 'length'}）`);
        err.code = 'TRUNCATED';
        err.rawOutput = res.content;
        throw err;
      }
    }

    try {
      return parseJsonRobust(res.content);
    } catch {
      if (options.repair === false) {
        recordRejectedDraft(w, { task, target: options.target || '', reason: 'JSON 解析失败（未启用修复）', rawOutput: res.content });
        throw Error(`模型输出无法解析为 JSON（${task}）：${previewWithLength(res.content, 260)}`);
      }
      assertTaskNotAborted(taskId);
      const repaired = await sendCompletion(
        activeBase,
        headers,
        {
          ...payload,
          messages: [
            { role: 'system', content: '你是 JSON 修复器。只修复语法错误，不改动含义、不编造内容。只输出一个合法 JSON 对象。若内容已截断无法恢复，输出 {"_repair_error":"truncated_or_unrecoverable"}。' },
            { role: 'user', content: `修复以下 JSON：\n${res.content.slice(0, 18000)}` },
          ],
          temperature: 0,
          max_tokens: Math.max(256, Number(payload.max_tokens) || 4000),
        },
        `${task}/JSON修复`,
        timeoutMs,
        1,
        scopeLabel,
        circuitScope,
        taskId,
        endpointKey,
        maxRetryWaitMs,
        telemetry
      );
      assertTaskNotAborted(taskId);
      let obj;
      try {
        obj = parseJsonRobust(repaired.content);
      } catch (e2) {
        recordRejectedDraft(w, { task, target: options.target || '', reason: `JSON 修复仍失败：${e2.message}`, rawOutput: res.content });
        throw Error(`模型输出与自动语法修复均失败（${task}），失败草稿已保存至诊断页。`);
      }
      // Keep _repair_error outside parse catch so TRUNCATED code is NEVER swallowed!
      if (obj?._repair_error) {
        recordRejectedDraft(w, { task, target: options.target || '', reason: `修复器判定无法恢复：${obj._repair_error}`, rawOutput: res.content });
        const err = Error('模型输出截断或无法恢复，已保留失败草稿与旧档案');
        err.code = 'TRUNCATED';
        err.rawOutput = res.content;
        throw err;
      }
      return obj;
    }
  } catch (e) {
    if (e.code !== 'TRUNCATED' && e.code !== 'ABORTED' && e.code !== 'CONTENT_POLICY') {
      bucket.consecutiveFailures += 1;
      if (bucket.consecutiveFailures >= bucket.threshold) {
        bucket.openUntil = Date.now() + bucket.cooldownMs;
      }
    }
    if (w?.meta?.lastApiStats) w.meta.lastApiStats.failures += 1;
    throw e;
  } finally {
    releaseSlot();
    endTask(taskId);
  }
}

export function alternateBaseUrl(rawBase) {
  const b = cleanBase(rawBase);
  if (!b) return '';
  return /\/v1$/i.test(b) ? b.replace(/\/v1$/i, '') : `${b}/v1`;
}

export async function discoverModels(config = {}) {
  const s = getSettings();
  const api = { ...s.api, ...config };
  if (!api.baseUrl) throw Error('请先填写 API Base URL');
  const primary = cleanBase(api.baseUrl);
  const alt = alternateBaseUrl(primary);
  const candidates = alt && alt !== primary ? [primary, alt] : [primary];
  let lastErr = null;
  for (const base of candidates) {
    try {
      const { res, raw } = await fetchTextWithTimeout(`${base}/models`, {
        method: 'GET',
        headers: authHeaders(api.key),
      }, Math.max(8000, Number(api.timeoutMs) || 20000));
      if (!res.ok) {
        lastErr = Error(`无法获取模型列表（HTTP ${res.status}）：${raw.slice(0, 300)}`);
        if (res.status === 404 || res.status === 405) continue;
        throw lastErr;
      }
      let data;
      try { data = JSON.parse(raw); } catch { throw Error('模型列表接口返回的不是 JSON'); }
      const items = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : [];
      const models = items.map(x => (typeof x === 'string' ? x : (x?.id || x?.name || ''))).filter(Boolean);
      if (models.length) return [...new Set(models)].sort((a, b) => a.localeCompare(b));
      lastErr = Error('接口可连接，但未返回可识别的模型 ID。你仍可手动填写模型名称。');
    } catch (e) {
      lastErr = e;
      if (!/HTTP 40[45]/i.test(String(e?.message || ''))) throw e;
    }
  }
  throw lastErr || Error('无法获取模型列表，请检查 API 地址与 Key。');
}
