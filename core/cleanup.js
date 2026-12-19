import { getWorld, saveWorld, snapshot, audit, now, clone, uid } from './store.js';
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

export function deduplicateEntities(w) {
  const seen = new Map();
  const dupes = [];
  for (const e of w.entities) {
    if (isManualEntity(e) || e.kind !== 'character') continue;
    const key = e.source?.anchor ? `a:${e.source.anchor}:${e.source.scopeKey || ''}` : `n:${stableKey(e.name)}:${e.source?.scopeKey || ''}`;
    if (seen.has(key)) dupes.push(e);
    else seen.set(key, e);
  }
  if (dupes.length) {
    archiveAndRemoveByIds(w, dupes, 'duplicate-record', { recordTombstone: false });
    audit(w, 'dedupe', `合并清理重复自动记录 ${dupes.length} 条`);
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
