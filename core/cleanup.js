import { getWorld, saveWorld, snapshot, audit, now, clone, uid, isLikelySameCharacterName, IMPORTANCE_RANK, inferImportanceFromRole } from './store.js';
import { scanCharacters, isGenericCardName, looksLikeWorldOrTitleName } from './adapter.js';

const stableKey = v => String(v ?? '').trim().toLowerCase();

export function isManualEntity(e) {
  return e?.source?.type === 'manual' || e?.provenance?.created === 'manual';
}

export function isTombstoned(w, { anchor = '', name = '', scopeKey = '' }) {
  if (!w || !Array.isArray(w.tombstones)) return false;
  const nk = stableKey(name);
  return w.tombstones.some(t => {
    if (t.scopeKey && scopeKey && t.scopeKey !== scopeKey) return false;
    if (anchor && t.anchor && t.anchor === anchor) return true;
    if (nk && t.nameKey && t.nameKey === nk && !t.anchor) return true;
    return false;
  });
}

export function addTombstone(w, entity, reason = 'manual-cleanup') {
  w.tombstones ||= [];
  const anchor = entity.source?.anchor || '';
  const nameKey = stableKey(entity.name);
  const scopeKey = entity.source?.scopeKey || '';
  if (w.tombstones.some(t => (anchor && t.anchor === anchor && t.scopeKey === scopeKey) || (!anchor && t.nameKey === nameKey && t.scopeKey === scopeKey))) {
    return;
  }
  w.tombstones.push({ id: uid('tomb'), anchor, name: entity.name, nameKey, scopeKey, reason, at: now() });
  if (w.tombstones.length > 500) w.tombstones.shift();
}

export function clearTombstoneForAnchor(w, anchor, name = '') {
  if (!w || !Array.isArray(w.tombstones)) return;
  const nk = stableKey(name);
  w.tombstones = w.tombstones.filter(t => !(anchor && t.anchor === anchor) && !(nk && t.nameKey === nk && !t.anchor));
}

export function classifyEntities(w, scope) {
  const cards = scope.cards || [];
  const byAnchor = new Map(cards.map(c => [c.anchor, c]));
  const byIndex = new Map(cards.map(c => [String(c.sourceIndex), c]));
  const cardNames = new Set(cards.map(c => stableKey(c.name)));

  const keep = [];
  const definiteRemove = [];
  const pendingReview = [];

  for (const e of w.entities) {
    if (isManualEntity(e)) { keep.push({ entity: e, reason: 'manual-protected' }); continue; }
    if (e.kind && e.kind !== 'character') { keep.push({ entity: e, reason: 'world-level-entity' }); continue; }

    // Flag any previously mistakenly registered world/book title as definite remove
    if (looksLikeWorldOrTitleName(e.name)) {
      definiteRemove.push({ entity: e, reason: 'world-or-book-title-not-character' });
      continue;
    }

    const src = e.source && typeof e.source === 'object' ? e.source : {};
    const anchor = src.anchor || '';
    const parentAnchor = src.parentAnchor || '';
    const isCardManaged = src.managedBy === 'origin-card-sync' || src.type === 'character-card' || src.type === 'world-card-npc' || src.type === 'worldbook' || e.provenance?.created === 'character-card';
    const isLegacyOrUnknown = src.type === 'legacy' || src.type === 'unknown' || !src.type || typeof e.source === 'string';

    if (e.identity?.realityStatus === 'non_character') {
      definiteRemove.push({ entity: e, reason: 'non-character-source' });
      continue;
    }

    // Match extracted NPCs from active world/character card via parentAnchor
    if (parentAnchor && byAnchor.has(parentAnchor) && (!src.scopeKey || src.scopeKey === scope.scopeKey)) {
      keep.push({ entity: e, reason: 'matched-parent-card' });
      continue;
    }

    if (anchor && byAnchor.has(anchor) && (!src.scopeKey || src.scopeKey === scope.scopeKey)) {
      keep.push({ entity: e, reason: 'matched-current-anchor' });
      continue;
    }

    if (isCardManaged && src.scopeKey && src.scopeKey !== scope.scopeKey) {
      definiteRemove.push({ entity: e, reason: 'different-chat-scope' });
      continue;
    }

    if (isCardManaged && src.scopeKey === scope.scopeKey) {
      if (!scope.rosterComplete) { pendingReview.push({ entity: e, reason: 'group-roster-incomplete' }); continue; }
      const matchedByIdx = src.index !== undefined ? byIndex.get(String(src.index)) : null;
      const expected = stableKey(matchedByIdx?.name);
      const actual = stableKey(e.name);
      const canonical = stableKey(e.profile?.aiParsed?.identity?.canonicalName);
      const keepByIdx = matchedByIdx && (actual === expected || canonical === expected || (isGenericCardName(matchedByIdx.rawCardName || matchedByIdx.name) && canonical && canonical === actual));
      if (keepByIdx) keep.push({ entity: e, reason: 'matched-current-index' });
      else definiteRemove.push({ entity: e, reason: 'removed-from-current-roster' });
      continue;
    }

    if (isLegacyOrUnknown) {
      if (cardNames.has(stableKey(e.name))) keep.push({ entity: e, reason: 'matched-current-name' });
      else if (src.type === 'legacy' || e.provenance?.kind === 'legacy') definiteRemove.push({ entity: e, reason: 'legacy-out-of-scope' });
      else pendingReview.push({ entity: e, reason: 'unknown-source-absent-from-roster' });
      continue;
    }

    if (!cardNames.has(stableKey(e.name))) pendingReview.push({ entity: e, reason: 'unmatched-external-source' });
    else keep.push({ entity: e, reason: 'matched-current-name' });
  }

  return { keep, definiteRemove, pendingReview };
}

export function archiveAndRemoveByIds(w, entitiesToRemove, reason, { recordTombstone = true } = {}) {
  if (!entitiesToRemove.length) return 0;
  const ids = new Set(entitiesToRemove.map(e => e.id));
  const names = new Set(entitiesToRemove.map(e => e.name));

  w.meta ||= {};
  w.meta.outOfScopeArchive = Array.isArray(w.meta.outOfScopeArchive) ? w.meta.outOfScopeArchive : [];
  for (const e of entitiesToRemove) {
    w.meta.outOfScopeArchive.push({ ...clone(e), archivedAt: now(), archiveReason: reason });
    if (recordTombstone && !isManualEntity(e)) addTombstone(w, e, reason);
  }
  if (w.meta.outOfScopeArchive.length > 500) w.meta.outOfScopeArchive = w.meta.outOfScopeArchive.slice(-500);

  w.entities = w.entities.filter(e => !ids.has(e.id));

  for (const e of w.entities) {
    if (Array.isArray(e.relationships)) e.relationships = e.relationships.filter(r => (r.targetId ? !ids.has(r.targetId) : !names.has(r.target || r.name)));
    if (Array.isArray(e.commitments)) e.commitments = e.commitments.filter(c => (c.partnerId ? !ids.has(c.partnerId) : !names.has(c.partner || c.target)));
    if (Array.isArray(e.knowledge)) e.knowledge = e.knowledge.filter(k => (k.aboutId ? !ids.has(k.aboutId) : !names.has(k.about)));
  }

  w.plans = w.plans.filter(p => p.source === 'manual' || (p.ownerId ? !ids.has(p.ownerId) : !names.has(p.owner)));
  w.rumors = w.rumors.filter(r => (r.ownerId ? !ids.has(r.ownerId) : !names.has(r.owner)));
  w.commitments = w.commitments.filter(c => c.source === 'manual' || !((c.ownerId && ids.has(c.ownerId)) && (!c.partnerId || ids.has(c.partnerId))));
  if (Array.isArray(w.npcTheaterLogs)) {
    w.npcTheaterLogs = w.npcTheaterLogs.filter(l => !(l?.entityId && ids.has(l.entityId)));
  }
  if (Array.isArray(w.pendingInitiatives)) {
    w.pendingInitiatives = w.pendingInitiatives.filter(pi => !(pi?.fromId && ids.has(pi.fromId)) && !(pi?.targetId && ids.has(pi.targetId)));
  }
  if (w.npcBackstageGuides && typeof w.npcBackstageGuides === 'object') {
    for (const delId of ids) delete w.npcBackstageGuides[delId];
  }
  if (Array.isArray(w.relationChains)) {
    w.relationChains = w.relationChains.filter(c => !(c?.initiatorId && ids.has(c.initiatorId)) && !(c?.targetId && ids.has(c.targetId)));
  }

  const liveNames = new Set(w.entities.map(e => e.name));
  w.events = w.events.filter(ev => {
    if (Array.isArray(ev.participantIds) && ev.participantIds.length) {
      ev.participantIds = ev.participantIds.filter(pid => !ids.has(pid));
      if (Array.isArray(ev.participants)) ev.participants = ev.participants.filter(n => liveNames.has(n));
      return !(ev.source === 'model-proposal' && ev.participantIds.length === 0);
    }
    if (Array.isArray(ev.participants) && ev.participants.length) {
      const kept = ev.participants.filter(n => !names.has(n));
      ev.participants = kept;
      return !(ev.source === 'model-proposal' && kept.length === 0);
    }
    return true;
  });

  w.interactions = w.interactions.filter(ix => {
    if (Array.isArray(ix.participantIds) && ix.participantIds.length) {
      ix.participantIds = ix.participantIds.filter(pid => !ids.has(pid));
      if (Array.isArray(ix.participants)) ix.participants = ix.participants.filter(n => liveNames.has(n));
      return !(ix.source === 'model-inference' && ix.participantIds.length === 0);
    }
    if (Array.isArray(ix.participants) && ix.participants.length) {
      const kept = ix.participants.filter(n => !names.has(n));
      ix.participants = kept;
      return !(ix.source === 'model-inference' && kept.length === 0);
    }
    return true;
  });

  // Clean dangling references in director hints, delayed queue, and pending cleanup
  if (Array.isArray(w.directives)) {
    for (const d of w.directives) {
      if (Array.isArray(d.targetIds) && d.targetIds.length) {
        const before = d.targetIds.length;
        d.targetIds = d.targetIds.filter(tid => !ids.has(tid));
        if (Array.isArray(d.targetNames)) {
          d.targetNames = d.targetNames.filter(n => liveNames.has(n));
        }
        if (d.type === 'hint' && before > 0 && d.targetIds.length === 0 && (d.status === 'active' || d.status === 'scheduled')) {
          d.status = 'cancelled';
          d.updatedAt = now();
        }
      }
    }
  }
  if (Array.isArray(w.delayedQueue)) {
    for (const dv of w.delayedQueue) {
      if (Array.isArray(dv.participantIds)) dv.participantIds = dv.participantIds.filter(pid => !ids.has(pid));
      if (Array.isArray(dv.participants)) dv.participants = dv.participants.filter(n => liveNames.has(n));
    }
  }
  if (Array.isArray(w.pendingCleanup)) {
    w.pendingCleanup = w.pendingCleanup.filter(p => !ids.has(p.id));
  }

  // Preserving w.snapshots intact so pre-cleanup rollback can actually restore removed entities.
  return entitiesToRemove.length;
}

export async function cleanOutsideCurrentChat({ includePendingIds = null } = {}) {
  const w = getWorld();
  const scope = scanCharacters();
  if (!w || !scope.cards.length) throw Error('当前聊天没有可确认的人物角色卡；未修改现有档案');

  const { definiteRemove, pendingReview } = classifyEntities(w, scope);
  const removeList = definiteRemove.map(x => x.entity);

  if (Array.isArray(includePendingIds) && includePendingIds.length) {
    const idSet = new Set(includePendingIds);
    for (const item of pendingReview) if (idSet.has(item.entity.id)) removeList.push(item.entity);
  }

  const remainingPending = pendingReview
    .filter(item => !removeList.some(r => r.id === item.entity.id))
    .map(item => ({ id: item.entity.id, name: item.entity.name, reason: item.reason, sourceType: item.entity.source?.type || 'unknown' }));
  w.pendingCleanup = remainingPending;

  let removed = 0;
  if (removeList.length) {
    snapshot(w, `清理杂项人物前：${scope.label}`);
    removed = archiveAndRemoveByIds(w, removeList, 'not-in-current-chat-roster', { recordTombstone: true });
    audit(w, 'roster-cleanup', `清理 ${removed} 条非当前聊天/标题杂项；待确认 ${remainingPending.length} 条`);
  }
  await saveWorld();
  return { removed, pending: remainingPending.length, total: scope.cards.length, label: scope.label, scope: scope.scope, rosterComplete: scope.rosterComplete, missingRefs: scope.missingRefs || [] };
}

function mergeEntityProfileInto(keeper, dupe) {
  if (!keeper || !dupe) return;
  const kp = keeper.profile?.aiParsed;
  const dp = dupe.profile?.aiParsed;
  if (dp) {
    keeper.profile ||= { aiParsed: clone(dp) };
    if (!kp) {
      keeper.profile.aiParsed = clone(dp);
    } else {
      const mergeStrArr = (a, b, limit = 10) => {
        const out = Array.isArray(a) ? [...a] : [];
        for (const item of Array.isArray(b) ? b : []) {
          const s = typeof item === 'string' ? item.trim() : JSON.stringify(item);
          if (s && !out.some(x => (typeof x === 'string' ? x.trim() : JSON.stringify(x)) === s)) out.push(item);
        }
        return out.slice(0, limit);
      };
      kp.personality ||= {};
      for (const k of ['surfaceTraits', 'deepTraits', 'values', 'flaws', 'contradictions']) {
        kp.personality[k] = mergeStrArr(kp.personality[k], dp.personality?.[k], 8);
      }
      kp.behavior ||= {};
      for (const k of ['likes', 'dislikes', 'habits']) {
        kp.behavior[k] = mergeStrArr(kp.behavior[k], dp.behavior?.[k], 8);
      }
      kp.current ||= {};
      for (const k of ['goals', 'relationships', 'shortTermPlans', 'longTermPlans']) {
        kp.current[k] = mergeStrArr(kp.current[k], dp.current?.[k], 8);
      }
      kp.evidence = mergeStrArr(kp.evidence, dp.evidence, 24);
      kp.lockedStages = mergeStrArr(kp.lockedStages, dp.lockedStages, 8);
      if (dp.core?.oneLine && (!kp.core?.oneLine || kp.core.oneLine.length < 4)) {
        kp.core ||= {};
        kp.core.oneLine = dp.core.oneLine;
      }
    }
  }
  if (dupe.identity?.storyRole && dupe.identity.storyRole !== '未明确' && (!keeper.identity?.storyRole || keeper.identity.storyRole === '未明确')) {
    keeper.identity ||= {};
    keeper.identity.storyRole = dupe.identity.storyRole;
    if (dupe.identity.roleReason) keeper.identity.roleReason = dupe.identity.roleReason;
  }
  if (dupe.state?.lastMentionFloor) {
    keeper.state ||= {};
    keeper.state.lastMentionFloor = Math.max(Number(keeper.state.lastMentionFloor || 0), Number(dupe.state.lastMentionFloor || 0));
  }
  const kImp = inferImportanceFromRole(keeper.identity?.storyRole, keeper.importance);
  const dImp = inferImportanceFromRole(dupe.identity?.storyRole, dupe.importance);
  const bestImp = (IMPORTANCE_RANK[dImp] || 0) > (IMPORTANCE_RANK[kImp] || 0) ? dImp : kImp;
  if (!keeper.manualLocks?.isCore) {
    keeper.importance = bestImp;
    if (keeper.isCore || dupe.isCore || bestImp === 'core') keeper.isCore = true;
  }
}

export function deduplicateEntities(w) {
  const candidates = (w.entities || []).filter(e => !isManualEntity(e) && e.kind === 'character');
  // Sort so card-origin entries and longer canonical names come first as keepers
  const scoreKeeper = (e) => {
    const isCard = e.source?.type === 'character-card' || e.source?.type === 'world-card-npc' ? 1000 : 0;
    const hasHints = ((w.directives || []).some(d => Array.isArray(d.targetIds) && d.targetIds.includes(e.id))
      || (w.hints || []).some(h => h.targetEntityId === e.id || h.entityId === e.id)) ? 500 : 0;
    const len = String(e.name || '').trim().length * 10;
    return isCard + hasHints + len;
  };
  const sorted = [...candidates].sort((a, b) => scoreKeeper(b) - scoreKeeper(a));
  const keepers = [];
  const dupes = [];
  const remap = new Map();

  for (const e of sorted) {
    const scopeKey = e.source?.scopeKey || '';
    const match = keepers.find(k => {
      if ((k.source?.scopeKey || '') !== scopeKey) return false;
      if (e.source?.anchor && k.source?.anchor && e.source.anchor === k.source.anchor) return true;
      return isLikelySameCharacterName(k.name, e.name);
    });
    if (match) {
      mergeEntityProfileInto(match, e);
      remap.set(e.id, match.id);
      dupes.push(e);
    } else {
      keepers.push(e);
    }
  }
  if (dupes.length) {
    // Remap ALL entity ID references across directives, theater logs/archive, plans, commitments, knowledge, and relationships
    for (const d of w.directives || []) {
      if (Array.isArray(d.targetIds) && d.targetIds.some(id => remap.has(id))) {
        d.targetIds = [...new Set(d.targetIds.map(id => remap.get(id) || id))];
      }
    }
    for (const h of w.hints || []) {
      if (h.targetEntityId && remap.has(h.targetEntityId)) h.targetEntityId = remap.get(h.targetEntityId);
      if (h.entityId && remap.has(h.entityId)) h.entityId = remap.get(h.entityId);
    }
    for (const log of w.npcTheaterLogs || []) {
      if (log.entityId && remap.has(log.entityId)) log.entityId = remap.get(log.entityId);
    }
    for (const log of w.npcTheaterArchive || []) {
      if (log.entityId && remap.has(log.entityId)) log.entityId = remap.get(log.entityId);
    }
    for (const pl of w.plans || []) {
      if (pl.ownerId && remap.has(pl.ownerId)) pl.ownerId = remap.get(pl.ownerId);
      if (pl.targetId && remap.has(pl.targetId)) pl.targetId = remap.get(pl.targetId);
      if (pl.entityId && remap.has(pl.entityId)) pl.entityId = remap.get(pl.entityId);
    }
    for (const cm of w.commitments || []) {
      if (cm.ownerId && remap.has(cm.ownerId)) cm.ownerId = remap.get(cm.ownerId);
      if (cm.partnerId && remap.has(cm.partnerId)) cm.partnerId = remap.get(cm.partnerId);
    }
    for (const ent of w.entities || []) {
      for (const k of ent.knowledge || []) {
        if (k.aboutId && remap.has(k.aboutId)) k.aboutId = remap.get(k.aboutId);
        if (k.sourceEntityId && remap.has(k.sourceEntityId)) k.sourceEntityId = remap.get(k.sourceEntityId);
      }
      for (const r of ent.relationships || []) {
        if (r.targetId && remap.has(r.targetId)) r.targetId = remap.get(r.targetId);
        if (r.entityId && remap.has(r.entityId)) r.entityId = remap.get(r.entityId);
      }
    }
    const entityById = new Map((w.entities || []).map(ent => [ent.id, ent]));
    if (Array.isArray(w.relationChains)) {
      w.relationChains = w.relationChains.filter(c => {
        if (!c) return false;
        if (c.initiatorId && remap.has(c.initiatorId)) {
          c.initiatorId = remap.get(c.initiatorId);
          const initEnt = entityById.get(c.initiatorId);
          if (initEnt?.name) c.initiatorName = initEnt.name;
        }
        if (c.targetId && remap.has(c.targetId)) {
          c.targetId = remap.get(c.targetId);
          const tgtEnt = entityById.get(c.targetId);
          if (tgtEnt?.name) c.targetName = tgtEnt.name;
        }
        // Remove degenerate self-loop chains created when duplicate records of the same person merge
        return !(c.initiatorId && c.targetId && c.initiatorId === c.targetId);
      });
    }
    if (Array.isArray(w.pendingInitiatives)) {
      w.pendingInitiatives = w.pendingInitiatives.filter(pi => {
        if (!pi) return false;
        if (pi.fromId && remap.has(pi.fromId)) {
          pi.fromId = remap.get(pi.fromId);
          const fromEnt = entityById.get(pi.fromId);
          if (fromEnt?.name) pi.fromName = fromEnt.name;
        }
        if (pi.targetId && remap.has(pi.targetId)) {
          pi.targetId = remap.get(pi.targetId);
          const tgtEnt = entityById.get(pi.targetId);
          if (tgtEnt?.name) pi.targetName = tgtEnt.name;
        }
        // Remove degenerate self-loop initiatives created when duplicate records of the same person merge
        return !(pi.fromId && pi.targetId && pi.fromId === pi.targetId);
      });
    }
    if (w.npcBackstageGuides && typeof w.npcBackstageGuides === 'object') {
      for (const [oldId, newId] of remap.entries()) {
        if (w.npcBackstageGuides[oldId] && !w.npcBackstageGuides[newId]) {
          w.npcBackstageGuides[newId] = w.npcBackstageGuides[oldId];
        }
        delete w.npcBackstageGuides[oldId];
      }
    }
    archiveAndRemoveByIds(w, dupes, 'duplicate-record', { recordTombstone: false });
    audit(w, 'dedupe', `合并清理重复/简称人物记录 ${dupes.length} 条`);
  }
  return dupes.length;
}

export function setManualField(entity, fieldPath, value, locked = true) {
  if (!entity) return;
  entity.manualLocks ||= {};
  if (fieldPath === 'name') entity.name = String(value ?? '').trim() || entity.name;
  else if (fieldPath.startsWith('state.')) { entity.state ||= {}; entity.state[fieldPath.slice(6)] = value; }
  else if (fieldPath.startsWith('identity.')) { entity.identity ||= {}; entity.identity[fieldPath.slice(9)] = value; }
  else if (fieldPath === 'status') entity.status = value;
  if (locked) entity.manualLocks[fieldPath] = { at: now(), value };
  else delete entity.manualLocks[fieldPath];
  entity.provenance ||= {};
  entity.provenance.manualEditedAt = now();
}

export function isFieldLocked(entity, fieldPath) {
  return Boolean(entity?.manualLocks && Object.prototype.hasOwnProperty.call(entity.manualLocks, fieldPath));
}

/**
 * Manually delete a single entity safely: snapshot first, remove references across directives/plans/commitments/knowledge/relationships, and archive the record.
 */
export async function removeEntityById(entityId, reason = 'manual-delete') {
  const w = getWorld();
  const target = (w?.entities || []).find(x => x.id === entityId);
  if (!target) return null;
  const name = target.name;
  snapshot(w, `手动删除人物前：${name}`);
  // Clean dangling references across directives, hints, plans, commitments, knowledge, and relationships
  for (const d of w.directives || []) {
    if (Array.isArray(d.targetIds) && d.targetIds.includes(entityId)) {
      const before = d.targetIds.length;
      d.targetIds = d.targetIds.filter(id => id !== entityId);
      if (Array.isArray(d.targetNames)) {
        const remainingIds = new Set(d.targetIds);
        const remainingNames = new Set((w.entities || []).filter(x => x.id !== entityId && remainingIds.has(x.id)).map(x => x.name));
        d.targetNames = d.targetNames.filter(n => remainingNames.has(n));
      }
      if (d.type === 'hint' && before > 0 && d.targetIds.length === 0 && (d.status === 'active' || d.status === 'scheduled')) {
        d.status = 'cancelled';
        d.updatedAt = now();
      }
    }
  }
  if (Array.isArray(w.relationChains)) {
    w.relationChains = w.relationChains.filter(c => c?.initiatorId !== entityId && c?.targetId !== entityId);
  }
  for (const h of w.hints || []) {
    if (h.targetEntityId === entityId) delete h.targetEntityId;
    if (h.entityId === entityId) delete h.entityId;
  }
  for (const ent of w.entities || []) {
    if (ent.id === entityId) continue;
    if (Array.isArray(ent.knowledge)) ent.knowledge = ent.knowledge.filter(k => k.aboutId !== entityId && k.sourceEntityId !== entityId);
    if (Array.isArray(ent.relationships)) ent.relationships = ent.relationships.filter(r => r.targetId !== entityId && r.entityId !== entityId);
  }
  for (const cm of w.commitments || []) {
    if (cm.partnerId === entityId) delete cm.partnerId;
  }
  archiveAndRemoveByIds(w, [target], reason, { recordTombstone: false });
  audit(w, 'manual-delete', `手动删除实体「${name}」（已写入回溯快照与归档）`);
  await saveWorld();
  return { id: entityId, name };
}
