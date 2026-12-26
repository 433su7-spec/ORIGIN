import { now, uid } from './store.js';

const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);

/**
 * Add or refresh knowledge for a single entity without leaking to others.
 * certainty: observed | told | inferred | rumor
 */
export function recordEntityKnowledge(entity, { fact, source = '', sourceEntityId = null, transmissionPath = null, verificationStatus = null, certainty = 'inferred', about = '', aboutId = null, floor = 0 }) {
  const f = clean(fact, 320);
  if (!entity || !f) return false;
  const cert = ['observed', 'told', 'inferred', 'rumor'].includes(certainty) ? certainty : 'inferred';
  entity.knowledge ||= [];
  const existing = entity.knowledge.find(k => k.fact === f);
  if (existing) {
    existing.lastFloor = floor || existing.lastFloor || 0;
    // Upgrade certainty only on stronger direct evidence
    const rank = { rumor: 1, inferred: 2, told: 3, observed: 4 };
    if (rank[cert] > (rank[existing.certainty] || 0)) {
      existing.certainty = cert;
      existing.source = clean(source, 140) || existing.source;
    }
    return false;
  }
  const safeVerify = ['confirmed', 'unverified', 'disputed'].includes(verificationStatus)
    ? verificationStatus
    : (cert === 'observed' ? 'confirmed' : 'unverified');
  const safePath = Array.isArray(transmissionPath) && transmissionPath.length
    ? transmissionPath.slice(-6).map(x => clean(x, 60)).filter(Boolean)
    : [];
  entity.knowledge.push({
    id: uid('kn'),
    fact: f,
    source: clean(source, 140) || (cert === 'rumor' ? '传闻' : '未注明来源'),
    sourceEntityId: sourceEntityId || null,
    transmissionPath: safePath,
    verificationStatus: safeVerify,
    certainty: cert,
    about: clean(about, 100),
    aboutId,
    createdFloor: floor,
    lastFloor: floor,
    at: now(),
  });
  return true;
}

export function recordWorldTruth(w, { fact, source = 'world-event', eventId = null, floor = 0, publicStatus = 'secret' }) {
  const f = clean(fact, 360);
  if (!w || !f) return false;
  w.knowledge ||= { world: [], player: [] };
  if (w.knowledge.world.some(k => k.fact === f)) return false;
  w.knowledge.world.push({
    id: uid('wt'),
    fact: f,
    source: clean(source, 120),
    eventId,
    publicStatus: ['secret', 'rumor', 'public'].includes(publicStatus) ? publicStatus : 'secret',
    floor,
    at: now(),
  });
  return true;
}

export function recordPlayerKnowledge(w, { fact, source = '亲历/正文可见', certainty = 'observed', floor = 0 }) {
  const f = clean(fact, 320);
  if (!w || !f) return false;
  w.knowledge ||= { world: [], player: [] };
  if (w.knowledge.player.some(k => k.fact === f)) return false;
  w.knowledge.player.push({
    id: uid('pk'),
    fact: f,
    source: clean(source, 120),
    certainty: ['observed', 'told', 'inferred', 'rumor'].includes(certainty) ? certainty : 'observed',
    floor,
    at: now(),
  });
  return true;
}

/** Code-derived transfer: when A explicitly tells B something, B gets a 'told' entry with A as source. */
export function transferKnowledge(sender, receiver, fact, floor = 0) {
  if (!sender || !receiver || sender.id === receiver.id) return false;
  const senderEntry = (sender.knowledge || []).find(k => k.fact === clean(fact, 320));
  const priorPath = Array.isArray(senderEntry?.transmissionPath) && senderEntry.transmissionPath.length
    ? senderEntry.transmissionPath
    : [sender.name];
  return recordEntityKnowledge(receiver, {
    fact,
    source: `听${sender.name}说`,
    sourceEntityId: sender.id,
    transmissionPath: [...priorPath, receiver.name],
    verificationStatus: senderEntry?.verificationStatus === 'confirmed' ? 'unverified' : 'unverified',
    certainty: 'told',
    floor,
  });
}

/** Lightweight deterministic audit of cognition paths and dangling entity references (zero API tokens). */
export function auditCognitionConsistency(w) {
  const issues = [];
  const entityIds = new Set((w?.entities || []).map(e => e.id));
  for (const e of w?.entities || []) {
    for (const k of e.knowledge || []) {
      if (k.aboutId && !entityIds.has(k.aboutId)) {
        issues.push({ type: 'dangling_knowledge_about', entityId: e.id, entityName: e.name, detail: `认知引用了已不存在的实体：${k.about || k.aboutId}` });
      }
      if (k.sourceEntityId && !entityIds.has(k.sourceEntityId)) {
        issues.push({ type: 'dangling_knowledge_source', entityId: e.id, entityName: e.name, detail: `认知来源实体已不存在：${k.source}` });
      }
      if (k.certainty === 'told' && !k.sourceEntityId && (!Array.isArray(k.transmissionPath) || !k.transmissionPath.length)) {
        issues.push({ type: 'untracked_told_source', entityId: e.id, entityName: e.name, detail: `二手告知缺少传播来源路径：${k.fact.slice(0, 40)}` });
      }
    }
  }
  return issues;
}

/** Second-hand rumors fade out if nobody mentions them within decayFloors, keeping direct observations intact. */
export function decayRumors(w, currentFloor) {
  const decayFloors = Math.max(2, Number(w?.settings?.rumorDecayFloors) || 6);
  const maxRumors = Math.max(1, Number(w?.settings?.maxRumorsPerEntity) || 4);
  let removed = 0;

  for (const e of w.entities || []) {
    if (!Array.isArray(e.knowledge) || !e.knowledge.length) continue;
    const direct = e.knowledge.filter(k => k.certainty !== 'rumor');
    let rumors = e.knowledge.filter(k => k.certainty === 'rumor');
    const before = rumors.length;
    rumors = rumors.filter(k => (currentFloor - (Number(k.lastFloor) || 0)) < decayFloors);
    if (rumors.length > maxRumors) {
      rumors = rumors.sort((a, b) => (Number(b.lastFloor) || 0) - (Number(a.lastFloor) || 0)).slice(0, maxRumors);
    }
    removed += before - rumors.length;
    e.knowledge = [...direct, ...rumors];
  }
  return removed;
}

/**
 * Append-only, frozen-content commitment ledger.
 * Once written, `content` is frozen; only `status` and `result` can change.
 * Active and delayed commitments ('active' | 'delayed') are never evicted by cap limits.
 */
export function addCommitment(w, { ownerId, ownerName, partnerId = null, partnerName = '', content, floor = 0, source = 'simulation' }) {
  const body = clean(content, 240);
  if (!w || !ownerId || !body) return null;
  w.commitments ||= [];
  const dup = w.commitments.find(c => c.ownerId === ownerId && c.content === body && (c.status === 'active' || c.status === 'delayed'));
  if (dup) return dup;
  w.seq ||= { commitment: 0, event: 0, entity: 0 };
  w.seq.commitment += 1;
  const item = {
    id: `C${w.seq.commitment}`,
    ownerId,
    ownerName: clean(ownerName, 80),
    partnerId,
    partnerName: clean(partnerName, 80),
    content: body, // frozen
    status: 'active', // active | fulfilled | broken | delayed | cancelled
    result: '',
    source,
    createdFloor: floor,
    updatedAt: now(),
    history: [{ status: 'active', at: now(), note: '建立承诺（内容冻结）' }],
  };
  w.commitments.push(item);

  // Evict only the exact excess count of oldest closed entries if an owner exceeds 8 items
  const own = w.commitments.filter(c => c.ownerId === ownerId);
  let excess = own.length - 8;
  if (excess > 0) {
    const removable = own
      .filter(c => c.status !== 'active' && c.status !== 'delayed')
      .sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)));
    const dropSet = new Set();
    while (excess > 0 && removable.length > 0) {
      dropSet.add(removable.shift());
      excess -= 1;
    }
    if (dropSet.size > 0) {
      w.commitments = w.commitments.filter(c => !dropSet.has(c));
    }
  }
  return item;
}

export function updateCommitmentStatus(w, commitmentId, nextStatus, result = '') {
  const allowed = ['active', 'fulfilled', 'broken', 'delayed', 'cancelled'];
  if (!allowed.includes(nextStatus)) throw Error(`无效的承诺状态：${nextStatus}`);
  const item = (w.commitments || []).find(c => c.id === commitmentId);
  if (!item) throw Error(`找不到承诺 ${commitmentId}`);
  item.status = nextStatus;
  if (result) item.result = clean(result, 240);
  item.updatedAt = now();
  item.history ||= [];
  item.history.push({ status: nextStatus, at: now(), note: item.result || nextStatus });
  return item;
}

/** Update relationship standing with hysteresis: worsening applies immediately; softening moves at most 1 step per turn. */
const STANDING_ORDER = ['敌对', '提防', '陌生', '相熟', '交好', '亲近'];

export function updateRelationshipStanding(entity, targetId, targetName, signal, evidence = '') {
  if (!entity || (targetId && targetId === entity.id) || (targetName && targetName === entity.name)) return null;
  entity.relationships ||= [];
  let rel = entity.relationships.find(r => (targetId && r.targetId === targetId) || r.target === targetName);
  if (!rel) {
    rel = { targetId, target: clean(targetName, 80), standing: '陌生', level: 2, notes: '', evidence: [], updatedAt: now() };
    entity.relationships.push(rel);
  }
  const currentIdx = Math.max(0, STANDING_ORDER.indexOf(rel.standing));
  let nextIdx = currentIdx;
  if (signal === 'hostile' || signal === 'betray') nextIdx = 0;
  else if (signal === 'distrust' || signal === 'conflict') nextIdx = Math.max(0, currentIdx - 1);
  else if (signal === 'warm' || signal === 'trust' || signal === 'cooperate') nextIdx = Math.min(STANDING_ORDER.length - 1, currentIdx + 1); // hysteresis: +1 max
  rel.level = nextIdx;
  rel.standing = STANDING_ORDER[nextIdx];
  if (evidence) {
    rel.evidence ||= [];
    rel.evidence.push({ signal, detail: clean(evidence, 200), at: now() });
    if (rel.evidence.length > 6) rel.evidence = rel.evidence.slice(-6);
  }
  rel.updatedAt = now();
  return rel;
}
