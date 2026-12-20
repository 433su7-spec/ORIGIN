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

const sleep = ms => new Promise(r => setTimeout(r, ms));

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

const getBucket = (scope = 'main') => {
  const key = scope === 'npc' ? 'npc' : 'main';
  return circuits[key];
};

const activeControllers = new Set();

export function getActiveRequestCount() {
  return activeControllers.size;
}

export function abortActiveRequests(reason = '用户已取消当前请求') {
  const err = Error(reason);
  err.code = 'ABORTED';
  let count = 0;
  for (const ctrl of [...activeControllers]) {
    try {
      ctrl.abort(err);
      count += 1;
    } catch { /* ignore */ }
  }
  activeControllers.clear();
  return count;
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
  if (!scope) {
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

function estimateTokens(text) {
  const s = String(text || '');
  return Math.ceil(s.length / 2.6);
}

function stripNoise(text) {
  return String(text || '')
    .replace(/<think(?:ing)?[\s\S]*?<\/think(?:ing)?>/gi, '')
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/\s*```$/g, '')
    .trim();
}

export function extractBalancedJson(text) {
  const s = stripNoise(text);
  let start = -1, depth = 0, inString = false, escape = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (start < 0) {
      if (ch === '{') { start = i; depth = 1; }
      continue;
    }
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return s.slice(start, i + 1);
  }
  return start >= 0 ? s.slice(start) : s;
}

export function parseJsonRobust(text) {
  const candidate = extractBalancedJson(text);
  const attempts = [
    candidate,
    candidate.replace(/,\s*([}\]])/g, '$1'),
    candidate.replace(/[\u201c\u201d]/g, '"').replace(/,\s*([}\]])/g, '$1'),
  ];
  for (const v of attempts) {
    try {
      const parsed = JSON.parse(v);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch { /* try next */ }
  }
  throw Error('JSON parse failed');
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const ctrl = new AbortController();
  activeControllers.add(ctrl);
  const timer = setTimeout(() => ctrl.abort(Error(`请求超时（>${Math.round(timeoutMs / 1000)}s）`)), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (ctrl.signal.aborted) throw ctrl.signal.reason || Error('API 请求超时');
    throw e;
  } finally {
    clearTimeout(timer);
    activeControllers.delete(ctrl);
  }
}

async function sendCompletion(base, headers, payload, task, timeoutMs, maxRetries, scopeLabel = '统一 API') {
  let activePayload = { ...payload };
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      let res = await fetchWithTimeout(`${base}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(activePayload),
      }, timeoutMs);
      let raw = await res.text();

      // Broad compatibility fallback when provider rejects response_format.
      if (!res.ok && activePayload.response_format && (res.status === 400 || res.status === 422)
        && /response_format|json_object|unsupported|not support|invalid.*param|schema/i.test(raw)) {
        activePayload = { ...activePayload };
        delete activePayload.response_format;
        res = await fetchWithTimeout(`${base}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify(activePayload),
        }, timeoutMs);
        raw = await res.text();
      }

      // Compatibility fallback when newer reasoning/OpenAI models reject max_tokens in favor of max_completion_tokens.
      if (!res.ok && activePayload.max_tokens !== undefined && (res.status === 400 || res.status === 422)
        && /max_completion_tokens/i.test(raw)) {
        activePayload = { ...activePayload, max_completion_tokens: activePayload.max_tokens };
        delete activePayload.max_tokens;
        res = await fetchWithTimeout(`${base}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify(activePayload),
        }, timeoutMs);
        raw = await res.text();
      }

      if (!res.ok) {
        const retriable = res.status === 429 || res.status >= 500;
        const isPolicy = /content_policy_violation|content[_\s-]?policy|内容策略|安全策略|refused|blocked/i.test(raw);
        const err = isPolicy
          ? Error(`${scopeLabel}被模型厂商内容策略拒绝（${task} · HTTP ${res.status}）。请更换 NPC 幕后模型/供应商，或调整输入/导向措辞后重试。`)
          : Error(`${scopeLabel}请求失败（${task}）HTTP ${res.status}: ${raw.slice(0, 260)}`);
        err.retriable = retriable;
        if (isPolicy) err.code = 'CONTENT_POLICY';
        if (!retriable || attempt >= maxRetries) throw err;
        lastErr = err;
        const raRaw = res.headers?.get?.('retry-after');
        const raSec = raRaw ? Number(raRaw) : NaN;
        const delayMs = Number.isFinite(raSec) && raSec > 0 ? Math.min(10000, Math.max(500, raSec * 1000)) : 600 * (attempt + 1);
        await sleep(delayMs);
        continue;
      }

      let data;
      try { data = JSON.parse(raw); } catch { throw Error('API 返回内容不是有效 JSON 响应'); }
      const choice = data.choices?.[0];
      const rawContent = choice?.message?.content ?? choice?.text ?? data.content ?? data.text;
      const content = typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent) ? rawContent.map(x => x?.text || '').join('') : '';
      if (!content.trim()) throw Error('模型没有返回正文');
      const truncated = ['length', 'max_tokens'].includes(choice?.finish_reason);
      const usageTokens = Number(data.usage?.total_tokens) || 0;
      return { content, truncated, finishReason: choice?.finish_reason || '', usageTokens };
    } catch (e) {
      lastErr = e;
      if (e?.code === 'ABORTED' || e?.code === 'CONTENT_POLICY' || e?.retriable === false || attempt >= maxRetries || /HTTP 40[0-4]/i.test(String(e?.message || ''))) throw e;
      await sleep(500 * (attempt + 1));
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
  const headers = authHeaders(api.key);
  const timeoutMs = Math.max(8000, Number(options.timeoutMs ?? api.timeoutMs ?? 60000));
  const maxRetries = Math.max(0, Math.min(3, Number(options.maxRetries ?? api.maxRetries ?? 2)));
  const payload = {
    model: api.model,
    messages: [...messages],
    temperature: Number(options.temperature ?? api.temperature ?? 0.7),
    max_tokens: Number(options.maxTokens ?? api.maxTokens ?? 5000),
  };
  if (options.json !== false) payload.response_format = { type: 'json_object' };

  const w = getWorld();
  const estIn = estimateTokens(messages.map(m => m.content || '').join('\n'));
  try {
    let activeBase = base;
    let res;
    try {
      res = await sendCompletion(activeBase, headers, payload, task, timeoutMs, maxRetries, scopeLabel);
    } catch (firstErr) {
      const alt = alternateBaseUrl(activeBase);
      if (alt && alt !== activeBase && /HTTP 40[45]/i.test(String(firstErr?.message || ''))) {
        activeBase = alt;
        res = await sendCompletion(activeBase, headers, payload, task, timeoutMs, maxRetries, scopeLabel);
      } else {
        throw firstErr;
      }
    }
    bucket.consecutiveFailures = 0;
    if (w?.meta?.lastApiStats) {
      w.meta.lastApiStats.calls += 1;
      w.meta.lastApiStats.estimatedTokens += res.usageTokens || (estIn + estimateTokens(res.content));
    }
    if (res.truncated) {
      recordRejectedDraft(w, { task, target: options.target || '', reason: `输出被截断（finish_reason=${res.finishReason}）`, rawOutput: res.content });
      const err = Error(`模型输出被截断（finish_reason=${res.finishReason || 'length'}）`);
      err.code = 'TRUNCATED';
      err.rawOutput = res.content;
      throw err;
    }

    try {
      return parseJsonRobust(res.content);
    } catch {
      if (options.repair === false) {
        recordRejectedDraft(w, { task, target: options.target || '', reason: 'JSON 解析失败（未启用修复）', rawOutput: res.content });
        throw Error(`模型输出无法解析为 JSON（${task}）：${res.content.slice(0, 260)}`);
      }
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
          max_tokens: Math.min(3500, Math.max(1200, Number(payload.max_tokens) || 2500)),
        },
        `${task}/JSON修复`,
        timeoutMs,
        1
      );
      try {
        const obj = parseJsonRobust(repaired.content);
        if (obj?._repair_error) {
          recordRejectedDraft(w, { task, target: options.target || '', reason: `修复器判定无法恢复：${obj._repair_error}`, rawOutput: res.content });
          const err = Error('模型输出截断或无法恢复，已保留失败草稿与旧档案');
          err.code = 'TRUNCATED';
          throw err;
        }
        return obj;
      } catch (e2) {
        recordRejectedDraft(w, { task, target: options.target || '', reason: `JSON 修复仍失败：${e2.message}`, rawOutput: res.content });
        throw Error(`模型输出与自动语法修复均失败（${task}），失败草稿已保存至诊断页。`);
      }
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
      const res = await fetchWithTimeout(`${base}/models`, {
        method: 'GET',
        headers: authHeaders(api.key),
      }, Math.max(8000, Number(api.timeoutMs) || 20000));
      const raw = await res.text();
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
