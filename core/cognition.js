import { now, uid, inferClockKind } from './store.js';
import {
  VALID_VISIBILITIES,
  VALID_KNOWLEDGE_VISIBILITIES,
  parseLocationStructure,
  isSameScopeLocation,
  resolveVisibility,
  canEntityKnow,
  canEntitySeeCommitment,
  canEntitySeePlan,
  canShareKnowledge,
  filterCommitmentsForEntities,
  filterPlansForEntities,
  hasEntityPrivateSecrets,
  partitionBatchByAuthGroup,
  migrateLegacyVisibility,
  projectEntitiesForWorldModule,
  resolveModelPlanVisibility,
  resolveModelEventVisibility,
  verifyPropagationSource,
  verifyPlayerVisibleSource,
} from './knowledge-access.js';

export {
  VALID_VISIBILITIES,
  VALID_KNOWLEDGE_VISIBILITIES,
  parseLocationStructure,
  isSameScopeLocation,
  resolveVisibility,
  canEntityKnow,
  canEntitySeeCommitment,
  canEntitySeePlan,
  canShareKnowledge,
  filterCommitmentsForEntities,
  filterPlansForEntities,
  hasEntityPrivateSecrets,
  partitionBatchByAuthGroup,
  migrateLegacyVisibility,
  projectEntitiesForWorldModule,
  resolveModelPlanVisibility,
  resolveModelEventVisibility,
  verifyPropagationSource,
  verifyPlayerVisibleSource,
};

const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);

/**
 * Default-closed visibility inference for entity knowledge (v4.5.13):
 * Delegates enum normalization to core/knowledge-access.js.
 * Strictly separates certainty from visibility (missing visibility defaults to 'owner').
 */
export function normalizeKnowledgeVisibility(
  rawVis,
  certainty = 'inferred',
  source = '',
  { allowPublic = false, allowRumor = false, allowParticipants = false, allowLocal = false, trustedProgram = false } = {}
) {
  const v = String(rawVis || '').trim().toLowerCase();
  if (v === 'owner' || v === 'private') return 'owner';
  if (v === 'public') return (trustedProgram === true || allowPublic === true) ? 'public' : 'owner';
  if (v === 'rumor') return (trustedProgram === true || allowRumor === true) ? 'rumor' : 'owner';
  if (v === 'participants') return (trustedProgram === true || allowParticipants === true) ? 'participants' : 'owner';
  if (v === 'local') return (trustedProgram === true || allowLocal === true) ? 'local' : 'owner';
  return resolveVisibility('', 'owner');
}

/** Strict fail-closed check: delegates to core/knowledge-access.js:canShareKnowledge(). */
export function isKnowledgePubliclyShareable(k) {
  return canShareKnowledge(k);
}

/** Backward-compatible wrapper delegating to partitionBatchByAuthGroup(). */
export function partitionEntitiesByAuthGroups(w, entities = [], { strictPrivate = false, strictIsolation = false, checkPrivateCommitments = true, maxCommitments = 6 } = {}) {
  return partitionBatchByAuthGroup(w, entities, {
    strictIsolation: Boolean(strictIsolation || strictPrivate),
    checkPrivateCommitments,
    maxCommitments,
  });
}

/**
 * Add or refresh knowledge for a single entity without leaking to others.
 * certainty: observed | told | inferred | rumor
 * visibility: owner (default fail-closed) | public | rumor
 */
export function recordEntityKnowledge(entity, { fact, source = '', sourceEntityId = null, transmissionPath = null, transmissionPathIds = null, verificationStatus = null, certainty = 'inferred', visibility = '', scopeLocation = '', about = '', aboutId = null, floor = 0, allowPublic = false, allowRumor = false, allowParticipants = false, allowLocal = false, allowPublicUpgrade = false, trustedProgram = false }) {
  const f = clean(fact, 320);
  if (!entity || !f) return false;
  const cert = ['observed', 'told', 'inferred', 'rumor'].includes(certainty) ? certainty : 'inferred';
  const safeVis = normalizeKnowledgeVisibility(visibility, cert, source, {
    allowPublic: Boolean(allowPublic),
    allowRumor: Boolean(allowRumor),
    allowParticipants: Boolean(allowParticipants),
    allowLocal: Boolean(allowLocal),
    trustedProgram: Boolean(trustedProgram),
  });
  entity.knowledge ||= [];
  const existing = entity.knowledge.find(k => k.fact === f);
  if (existing) {
    existing.lastFloor = floor || existing.lastFloor || 0;
    if (!existing.visibility) existing.visibility = safeVis;
    else if (allowPublicUpgrade === true && safeVis === 'public' && existing.visibility !== 'owner') existing.visibility = 'public';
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
  const safePathIds = Array.isArray(transmissionPathIds) && transmissionPathIds.length
    ? transmissionPathIds.slice(-6).map(x => clean(x, 80)).filter(Boolean)
    : [];
  entity.knowledge.push({
    id: uid('kn'),
    fact: f,
    source: clean(source, 140) || (cert === 'rumor' ? '传闻' : '未注明来源'),
    sourceEntityId: sourceEntityId || null,
    transmissionPath: safePath,
    ...(safePathIds.length ? { transmissionPathIds: safePathIds } : {}),
    verificationStatus: safeVerify,
    certainty: cert,
    visibility: safeVis,
    ...(scopeLocation ? { scopeLocation: clean(scopeLocation, 120) } : {}),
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
  const priorPathIds = Array.isArray(senderEntry?.transmissionPathIds) && senderEntry.transmissionPathIds.length
    ? senderEntry.transmissionPathIds
    : (sender.id ? [sender.id] : []);
  const nextPathIds = receiver.id && !priorPathIds.includes(receiver.id) ? [...priorPathIds, receiver.id] : priorPathIds;
  const inheritedVis = isKnowledgePubliclyShareable(senderEntry) ? senderEntry.visibility : 'owner';
  return recordEntityKnowledge(receiver, {
    fact,
    source: `听${sender.name}说`,
    sourceEntityId: sender.id,
    transmissionPath: [...priorPath, receiver.name],
    transmissionPathIds: nextPathIds,
    verificationStatus: 'unverified',
    certainty: 'told',
    visibility: inheritedVis,
    scopeLocation: senderEntry?.scopeLocation || '',
    allowPublic: inheritedVis === 'public',
    allowRumor: inheritedVis === 'rumor',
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
export function addCommitment(w, { ownerId, ownerName, partnerId = null, partnerName = '', content, floor = 0, source = 'simulation', visibility = 'participants' }) {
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
    clockKind: inferClockKind(body),
    status: 'active', // active | fulfilled | broken | delayed | cancelled
    visibility: ['public', 'local', 'participants', 'private'].includes(visibility) ? visibility : 'participants',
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

/**
 * Canonical actor identity comparator:
 * - When BOTH sides have non-empty IDs, ONLY ID equality decides (prevents duplicate-name cross-ID leaks).
 * - Only when at least one side lacks an ID, fall back to exact normalized full-name match.
 */
export function isSameActorIdentity(idA, nameA, idB, nameB) {
  const aId = String(idA || '').trim();
  const bId = String(idB || '').trim();
  if (aId && bId) return aId === bId;
  const aName = String(nameA || '').trim().toLowerCase();
  const bName = String(nameB || '').trim().toLowerCase();
  return Boolean(aName && bName && aName === bName);
}

export function updateRelationshipStanding(entity, targetId, targetName, signal, evidence = '', { covert = false, knownByEntity = true } = {}) {
  if (!entity || isSameActorIdentity(targetId, targetName, entity.id, entity.name)) return null;
  entity.relationships ||= [];
  let rel = entity.relationships.find(r => isSameActorIdentity(targetId, targetName, r.targetId, r.target));
  if (!rel) {
    rel = { targetId, target: clean(targetName, 80), standing: '陌生', level: 2, notes: '', evidence: [], updatedAt: now() };
    entity.relationships.push(rel);
  }
  // Unperceived / covert actions must NOT silently raise the target's standing toward the initiator
  if (covert === true || knownByEntity === false) {
    return rel;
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

/**
 * Merge partial personal-arc updates into an entity's persistent personalArc without wiping existing long-term fields.
 */
const PERSONAL_ARC_LIMITS = Object.freeze({
  coreGoal: 200,
  currentPursuit: 200,
  dilemma: 200,
  privateDesire: 200,
  lastChange: 220,
  lastOutcome: 180,
  nextAction: 200,
});
const VALID_ARC_STATUSES = Object.freeze(['pursuing', 'blocked', 'waiting', 'completed', 'idle']);
const CLEAR_SENTINELS = new Set(['__CLEAR__', '[CLEAR]', 'CLEAR', '<CLEAR>']);

export function syncPersonalArc(entity, patch = null, { tick = 0, fallbackOutcome = '', actionOutcome = '' } = {}) {
  if (!entity) return null;
  entity.personalArc = {
    coreGoal: '',
    currentPursuit: '',
    dilemma: '',
    privateDesire: '',
    lastChange: '',
    lastOutcome: '',
    nextAction: '',
    arcStatus: '',
    updatedTick: 0,
    ...(entity.personalArc && typeof entity.personalArc === 'object' ? entity.personalArc : {}),
  };
  const p = patch && typeof patch === 'object' ? patch : {};
  const clearSet = new Set(
    (Array.isArray(p.clearFields) ? p.clearFields : [])
      .map(f => String(f || '').trim())
      .filter(f => Object.prototype.hasOwnProperty.call(PERSONAL_ARC_LIMITS, f))
  );
  const ops = p.ops && typeof p.ops === 'object' ? p.ops : {};
  let changed = false;

  for (const [k, maxLen] of Object.entries(PERSONAL_ARC_LIMITS)) {
    const rawVal = p[k];
    const shouldClear =
      clearSet.has(k) ||
      ops[k] === 'clear' ||
      rawVal === null ||
      (typeof rawVal === 'string' && CLEAR_SENTINELS.has(rawVal.trim().toUpperCase()));

    if (shouldClear) {
      if (entity.personalArc[k] !== '') {
        entity.personalArc[k] = '';
        changed = true;
      }
      continue;
    }
    if (ops[k] === 'keep') continue;
    const val = clean(rawVal, maxLen);
    if (val && val !== entity.personalArc[k]) {
      entity.personalArc[k] = val;
      changed = true;
    }
  }

  // Lightweight state transition check for personal arc lifecycle
  const prevStatus = VALID_ARC_STATUSES.includes(entity.personalArc.arcStatus) ? entity.personalArc.arcStatus : '';
  let nextStatus = VALID_ARC_STATUSES.includes(p.arcStatus) ? p.arcStatus : '';
  if (!nextStatus && actionOutcome) {
    if (actionOutcome === 'completed') nextStatus = 'completed';
    else if (actionOutcome === 'blocked') nextStatus = 'blocked';
    else if (actionOutcome === 'waiting_with_reason') nextStatus = 'waiting';
    else if (actionOutcome === 'progressed' || actionOutcome === 'shifted') nextStatus = 'pursuing';
  }
  if (!nextStatus && !entity.personalArc.coreGoal && !entity.personalArc.currentPursuit && !entity.personalArc.nextAction) {
    nextStatus = 'idle';
  }
  if (nextStatus && nextStatus !== prevStatus) {
    entity.personalArc.arcStatus = nextStatus;
    changed = true;
  }

  if (!entity.personalArc.lastOutcome && fallbackOutcome && !clearSet.has('lastOutcome') && ops.lastOutcome !== 'clear') {
    entity.personalArc.lastOutcome = clean(fallbackOutcome, 180);
    changed = true;
  }
  if (changed && Number.isFinite(Number(tick))) {
    entity.personalArc.updatedTick = Number(tick) || entity.personalArc.updatedTick;
  }
  return entity.personalArc;
}

/**
 * Unified event visibility filter for world/org/public reasoning channels.
 * Unknown/missing visibility defaults to non-public; `local` NEVER leaks into global public/org channels unless scope matches.
 */
export function filterEventsForContext(events = [], { mode = 'public', scopeLocations = [], participantNames = [], limit = 8 } = {}) {
  if (!Array.isArray(events) || !events.length) return [];
  const locs = (Array.isArray(scopeLocations) ? scopeLocations : [scopeLocations]).filter(Boolean);
  const parts = new Set((Array.isArray(participantNames) ? participantNames : []).map(x => String(x || '').trim()).filter(Boolean));
  const filtered = events.filter(ev => {
    if (!ev || typeof ev !== 'object') return false;
    const vis = String(ev.visibility || '').trim();
    if (vis === 'public') return true;
    if (vis === 'rumor') {
      const evLoc = String(ev.scopeLocation || '').trim();
      if (evLoc && ev.scope !== 'global') {
        if (!locs.length) return false;
        return locs.some(loc => isSameScopeLocation(loc, evLoc));
      }
      return true;
    }
    if (vis === 'local' && mode === 'org') {
      const evParts = Array.isArray(ev.participants) ? ev.participants : [];
      if (evParts.some(p => parts.has(String(p || '').trim()))) return true;
      const evLoc = ev.scopeLocation || ev.location || '';
      if (evLoc && locs.some(loc => isSameScopeLocation(loc, evLoc))) return true;
      return false;
    }
    return false;
  });
  return limit > 0 ? filtered.slice(-limit) : filtered;
}

const VALID_CHAIN_STATUSES = ['active', 'waiting', 'shifted', 'resolved'];
const VALID_CHAIN_VISIBILITIES = ['private', 'participants', 'local', 'public'];

/**
 * Create or advance a continuous NPC-to-NPC relationship event chain.
 * Strict privacy separation:
 * - initiatorGoal & initiatorFollowUp are private to the initiator.
 * - targetFollowUp is private to the target.
 * - sharedFollowUp / observableSignal / actualOutcome (post-reaction) are visible according to `visibility`.
 * Multiple parallel chains between the same pair are preserved when action/topic differs.
 */
export function upsertRelationChain(w, payload = {}) {
  if (!w || !payload || typeof payload !== 'object') return null;
  w.relationChains ||= [];
  const chainId = clean(payload.chainId || payload.id || '', 80);
  const existingById = chainId ? (w.relationChains.find(c => c && c.id === chainId) || null) : null;
  // Preserve raw caller-supplied identity fields BEFORE backfilling from existingById so third-party updates cannot spoof roles
  const rawActorId = clean(payload.actorId || '', 80);
  const rawActorName = clean(payload.actorName || '', 80);
  const rawInitId = clean(payload.initiatorId || '', 80);
  const rawInitName = clean(payload.initiatorName || '', 80);
  const rawTargetId = clean(payload.targetId || '', 80);
  const rawTargetName = clean(payload.targetName || '', 80);
  const initiatorId = rawInitId || clean(existingById?.initiatorId || '', 80);
  const initiatorName = rawInitName || clean(existingById?.initiatorName || '', 80);
  const targetId = rawTargetId || clean(existingById?.targetId || '', 80);
  const targetName = rawTargetName || clean(existingById?.targetName || '', 80);
  if ((!initiatorId && !initiatorName) || (!targetId && !targetName)) return null;
  if (!existingById && isSameActorIdentity(initiatorId, initiatorName, targetId, targetName)) {
    return null;
  }
  const actionType = clean(payload.action || 'contact', 32);
  const topicKey = clean(payload.topicKey || '', 60);
  const actorRole = payload.actorRole === 'target' ? 'target' : (payload.actorRole === 'shared' ? 'shared' : 'initiator');
  const sameActor = isSameActorIdentity;

  let chain = null;
  if (chainId) {
    chain = w.relationChains.find(c => c && c.id === chainId) || null;
  }
  if (!chain) {
    chain = w.relationChains.find(c => {
      if (!c || c.status === 'resolved') return false;
      const samePair =
        (sameActor(c.initiatorId, c.initiatorName, initiatorId, initiatorName) && sameActor(c.targetId, c.targetName, targetId, targetName)) ||
        (sameActor(c.initiatorId, c.initiatorName, targetId, targetName) && sameActor(c.targetId, c.targetName, initiatorId, initiatorName));
      if (!samePair) return false;
      if (topicKey && c.topicKey) return c.topicKey === topicKey;
      return !actionType || !c.action || c.action === actionType;
    }) || null;
  }

  const nextStatus = VALID_CHAIN_STATUSES.includes(payload.status) ? payload.status : '';
  const hasExplicitVis = payload.visibility !== undefined;
  const visValid = VALID_CHAIN_VISIBILITIES.includes(payload.visibility);
  const vis = !hasExplicitVis ? 'participants' : (visValid ? payload.visibility : 'private');
  const visibilityCorrupted = hasExplicitVis && !visValid;
  const scopeLocation = clean(payload.scopeLocation || '', 60);
  const initFollow = clean(
    payload.initiatorFollowUp || (actorRole === 'initiator' ? payload.followUp : '') || '',
    180
  );
  const tgtFollow = clean(
    payload.targetFollowUp || (actorRole === 'target' ? payload.followUp : '') || '',
    180
  );
  const sharedFollow = clean(
    payload.sharedFollowUp || (actorRole === 'shared' ? payload.followUp : '') || '',
    180
  );

  if (!chain) {
    const cause = clean(payload.cause || payload.observableSignal || '', 180);
    if (!cause) return null;
    chain = {
      id: uid('rc'),
      initiatorId,
      initiatorName,
      targetId,
      targetName,
      action: actionType,
      topicKey,
      visibility: vis,
      ...(visibilityCorrupted ? { visibilityCorrupted: true } : {}),
      scopeLocation,
      cause,
      initiatorGoal: clean(payload.initiatorGoal || '', 180),
      initiatorFollowUp: initFollow,
      targetFollowUp: tgtFollow,
      sharedFollowUp: sharedFollow,
      observableSignal: clean(payload.observableSignal || cause, 180),
      targetReaction: clean(payload.targetReaction || 'pending', 32),
      actualOutcome: clean(payload.actualOutcome || '', 220),
      relationImpact: clean(payload.relationImpact || '', 160),
      status: nextStatus || 'active',
      createdFloor: Number(payload.floor) || 0,
      updatedFloor: Number(payload.floor) || 0,
      updatedTick: Number(payload.tick) || 0,
      updatedAt: now(),
      history: [{
        at: now(),
        floor: Number(payload.floor) || 0,
        note: clean(payload.actualOutcome || payload.observableSignal || cause, 160),
      }],
    };
    w.relationChains.push(chain);
  } else {
    // Strict caller identity verification using ONLY raw caller-supplied fields (never backfilled existingById fields!)
    const hasExplicitActor = Boolean(rawActorId || rawActorName);
    const actorMatchesInit = hasExplicitActor && sameActor(chain.initiatorId, chain.initiatorName, rawActorId, rawActorName);
    const actorMatchesTarget = hasExplicitActor && sameActor(chain.targetId, chain.targetName, rawActorId, rawActorName);
    const rawInitProvided = Boolean(rawInitId || rawInitName);
    const rawTgtProvided = Boolean(rawTargetId || rawTargetName);
    const rawInitMatchesInit = rawInitProvided && sameActor(chain.initiatorId, chain.initiatorName, rawInitId, rawInitName);
    const rawInitMatchesTarget = rawInitProvided && sameActor(chain.targetId, chain.targetName, rawInitId, rawInitName);
    const rawTgtMatchesTarget = rawTgtProvided && sameActor(chain.targetId, chain.targetName, rawTargetId, rawTargetName);
    const foreignInitCaller = rawInitProvided && !rawInitMatchesInit && !rawInitMatchesTarget;
    const foreignTgtCaller = rawTgtProvided && !rawTgtMatchesTarget && !sameActor(chain.initiatorId, chain.initiatorName, rawTargetId, rawTargetName);
    const callerIsInit = hasExplicitActor
      ? (actorMatchesInit && actorRole !== 'target')
      : (actorRole !== 'target' && rawInitMatchesInit && !foreignTgtCaller);
    const callerIsTarget = hasExplicitActor
      ? (actorMatchesTarget && !callerIsInit)
      : (!callerIsInit && !foreignInitCaller && (rawInitMatchesTarget || (rawTgtMatchesTarget && (actorRole === 'target' || !rawInitProvided))));
    // Reject unauthorized third-party updates completely so outsiders can NEVER mutate visibility, status, or shared fields
    if (!callerIsInit && !callerIsTarget) return null;
    if (payload.cause && !chain.cause) chain.cause = clean(payload.cause, 180);
    if (payload.initiatorGoal && callerIsInit) {
      chain.initiatorGoal = clean(payload.initiatorGoal, 180);
    }
    if (initFollow && callerIsInit) chain.initiatorFollowUp = initFollow;
    if (tgtFollow && callerIsTarget) chain.targetFollowUp = tgtFollow;
    if (sharedFollow) chain.sharedFollowUp = sharedFollow;
    if (payload.observableSignal) chain.observableSignal = clean(payload.observableSignal, 180);
    if (payload.targetReaction) chain.targetReaction = clean(payload.targetReaction, 32);
    if (payload.actualOutcome) chain.actualOutcome = clean(payload.actualOutcome, 220);
    if (payload.relationImpact) chain.relationImpact = clean(payload.relationImpact, 160);
    if (payload.visibility !== undefined && (chain.visibility !== 'private' || callerIsInit)) {
      if (VALID_CHAIN_VISIBILITIES.includes(payload.visibility)) {
        chain.visibility = payload.visibility;
        delete chain.visibilityCorrupted;
      } else {
        chain.visibility = 'private';
        chain.visibilityCorrupted = true;
      }
    }
    if (scopeLocation) chain.scopeLocation = scopeLocation;
    if (nextStatus) chain.status = nextStatus;
    chain.updatedFloor = Number(payload.floor) || chain.updatedFloor || 0;
    chain.updatedTick = Number(payload.tick) || chain.updatedTick || 0;
    chain.updatedAt = now();
    chain.history ||= [];
    const stepNote = clean(payload.actualOutcome || sharedFollow || payload.targetReaction || '', 160);
    if (stepNote) {
      chain.history.push({ at: now(), floor: chain.updatedFloor, note: stepNote });
      if (chain.history.length > 8) chain.history = chain.history.slice(-8);
    }
  }
  return chain;
}

/**
 * Epistemically safe projection of active/recent relationChains enforcing BOTH actor role AND 4-level visibility:
 * - private: initiator ONLY (target & outsiders receive nothing).
 * - participants: initiator & target (target never sees initiatorGoal / initiatorFollowUp / legacy followUp).
 * - local: initiator & target, plus same-location NPCs as observers (stripped of all private goals/followUps).
 * - public: initiator & target, plus other NPCs as public_observers (stripped of all private goals/followUps).
 */
export function projectRelationChainsForNpc(w, entity, maxItems = 6) {
  if (!w || !entity || !Array.isArray(w.relationChains)) return [];
  const sameSelf = (id, name) => isSameActorIdentity(id, name, entity.id, entity.name);
  const out = [];
  for (let i = w.relationChains.length - 1; i >= 0; i--) {
    const c = w.relationChains[i];
    if (!c) continue;
    const rawVisValid = VALID_CHAIN_VISIBILITIES.includes(c.visibility) && !c.visibilityCorrupted;
    const vis = rawVisValid ? c.visibility : 'private';
    const isInit = sameSelf(c.initiatorId, c.initiatorName);
    const isTgt = !isInit && sameSelf(c.targetId, c.targetName);
    const reacted = Boolean(c.targetReaction && c.targetReaction !== 'pending');

    if (vis === 'private') {
      if (!isInit) continue;
    } else if (vis === 'participants') {
      if (!isInit && !isTgt) continue;
    } else if (vis === 'local') {
      if (!isInit && !isTgt && !isSameScopeLocation(entity.state?.location, c.scopeLocation)) continue;
    } else if (vis === 'public') {
      // Allowed for participants & public observers
    } else {
      continue;
    }

    if (isInit) {
      out.push({
        chainId: c.id,
        role: 'initiator',
        counterpart: c.targetName,
        action: c.action || 'contact',
        cause: c.cause || '',
        ...(c.initiatorGoal ? { myPrivateGoal: c.initiatorGoal } : {}),
        ...(c.initiatorFollowUp || c.followUp ? { myPrivateFollowUp: c.initiatorFollowUp || c.followUp } : {}),
        observableSignal: c.observableSignal || '',
        targetReaction: c.targetReaction || 'pending',
        actualOutcome: c.actualOutcome || '',
        relationImpact: c.relationImpact || '',
        sharedFollowUp: c.sharedFollowUp || '',
        status: c.status || 'active',
        visibility: vis,
      });
    } else if (isTgt) {
      out.push({
        chainId: c.id,
        role: 'target',
        counterpart: c.initiatorName,
        action: c.action || 'contact',
        observableSignal: (vis !== 'private' && c.observableSignal) ? c.observableSignal : '',
        targetReaction: c.targetReaction || 'pending',
        actualOutcome: reacted ? (c.actualOutcome || '') : '',
        relationImpact: reacted ? (c.relationImpact || '') : '',
        sharedFollowUp: c.sharedFollowUp || '',
        ...(c.targetFollowUp ? { myFollowUp: c.targetFollowUp } : {}),
        status: c.status || 'active',
        visibility: vis,
      });
    } else {
      // Local or public third-party observer: strictly public/observable facts only, ZERO private motives or followUps
      out.push({
        chainId: c.id,
        role: vis === 'local' ? 'local_observer' : 'public_observer',
        actors: [c.initiatorName, c.targetName].filter(Boolean),
        action: c.action || 'contact',
        observableSignal: (vis !== 'private' && c.observableSignal) ? c.observableSignal : '',
        targetReaction: c.targetReaction || 'pending',
        actualOutcome: reacted ? (c.actualOutcome || '') : '',
        relationImpact: reacted ? (c.relationImpact || '') : '',
        sharedFollowUp: c.sharedFollowUp || '',
        status: c.status || 'active',
        visibility: vis,
      });
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Lightweight safe recall of archived relationChain summaries when an NPC revisits prior relationships.
 * Never returns private goals or private follow-ups; enforces visibility boundaries.
 */
export function recallArchivedRelationChains(w, entity, { counterpartId = '', counterpart = '', counterpartAliases = [], action = '', maxItems = 3 } = {}) {
  const archive = Array.isArray(w?.meta?.relationChainArchive) ? w.meta.relationChainArchive : [];
  if (!entity || !archive.length) return [];
  const sameSelf = (id, name) => isSameActorIdentity(id, name, entity.id, entity.name);
  const cpId = String(counterpartId || '').trim();
  const cpName = String(counterpart || '').trim().toLowerCase();
  const aliasSet = new Set(
    [cpName, ...(Array.isArray(counterpartAliases) ? counterpartAliases : [])]
      .map(x => String(x || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const hasCounterpartFilter = Boolean(cpId || aliasSet.size > 0);
  const matchesCounterpart = (actorId, actorName) => {
    const aId = String(actorId || '').trim();
    const aName = String(actorName || '').trim().toLowerCase();
    if (cpId && aId) return cpId === aId;
    if (cpId && !aId && aliasSet.size === 0) return false;
    return Boolean(aName && aliasSet.has(aName));
  };
  const act = String(action || '').trim();
  const out = [];
  for (let i = archive.length - 1; i >= 0; i--) {
    const a = archive[i];
    if (!a) continue;
    const isInit = sameSelf(a.initiatorId, a.initiatorName);
    const isTgt = !isInit && sameSelf(a.targetId, a.targetName);
    const rawVisValid = VALID_CHAIN_VISIBILITIES.includes(a.visibility) && !a.visibilityCorrupted;
    const vis = rawVisValid ? a.visibility : 'private';
    if (vis === 'private' && !isInit) continue;
    if (vis === 'participants' && !isInit && !isTgt) continue;
    if (vis === 'local' && !isInit && !isTgt && !isSameScopeLocation(entity.state?.location, a.scopeLocation)) continue;
    if (hasCounterpartFilter) {
      const initMatch = !isInit && matchesCounterpart(a.initiatorId, a.initiatorName);
      const tgtMatch = !isTgt && matchesCounterpart(a.targetId, a.targetName);
      if (!initMatch && !tgtMatch) continue;
    }
    if (act && a.action && a.action !== act) continue;
    out.push({
      id: a.id || '',
      initiatorId: a.initiatorId || '',
      targetId: a.targetId || '',
      pair: a.pair || `${a.initiatorName || '?'}→${a.targetName || '?'}`,
      action: a.action || 'contact',
      status: a.status || 'resolved',
      summary: a.summary || '',
      updatedTick: Number(a.updatedTick) || 0,
    });
    if (out.length >= maxItems) break;
  }
  return out;
}
