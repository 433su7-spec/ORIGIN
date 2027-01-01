import { getWorld, saveWorld, snapshot, audit, now, clone, uid, isLikelySameCharacterName, extractLatinTokens, isPlayerEntity, withWorldCommitLock, IMPORTANCE_RANK, inferImportanceFromRole, bumpWorldRev } from './store.js';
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
    if (removed > 0) bumpWorldRev(w);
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
  if (dupe.state?.attire && !String(keeper.state?.attire || '').trim() && !keeper.manualLocks?.['state.attire']) {
    keeper.state ||= {};
    keeper.state.attire = dupe.state.attire;
  }
  const kImp = inferImportanceFromRole(keeper.identity?.storyRole, keeper.importance);
  const dImp = inferImportanceFromRole(dupe.identity?.storyRole, dupe.importance);
  const bestImp = (IMPORTANCE_RANK[dImp] || 0) > (IMPORTANCE_RANK[kImp] || 0) ? dImp : kImp;
  if (!keeper.manualLocks?.isCore) {
    keeper.importance = bestImp;
    if (keeper.isCore || dupe.isCore || bestImp === 'core') keeper.isCore = true;
  }
  const keeperName = String(keeper.name || '').trim();
  const aliasPool = [
    ...(Array.isArray(keeper.aliases) ? keeper.aliases : []),
    String(dupe.name || '').trim(),
    ...(Array.isArray(dupe.aliases) ? dupe.aliases : []),
  ]
    .map(x => String(x || '').trim().slice(0, 32))
    .filter(x => x && x !== keeperName);
  keeper.aliases = [...new Set(aliasPool)].slice(0, 8);
}

function remapEntityReferences(w, remap) {
  if (!w || !(remap instanceof Map) || remap.size === 0) return;
  const entityById = new Map((w.entities || []).map(ent => [ent.id, ent]));
  const nameRemap = new Map();
  for (const [oldId, newId] of remap.entries()) {
    const oldEnt = entityById.get(oldId);
    const newEnt = entityById.get(newId);
    if (oldEnt?.name && newEnt?.name && oldEnt.name !== newEnt.name) {
      nameRemap.set(oldEnt.name, newEnt.name);
    }
  }
  for (const d of w.directives || []) {
    if (Array.isArray(d.targetIds) && d.targetIds.some(id => remap.has(id))) {
      d.targetIds = [...new Set(d.targetIds.map(id => remap.get(id) || id))];
      if (Array.isArray(d.targetNames)) {
        d.targetNames = [...new Set(d.targetNames.map(n => nameRemap.get(n) || n))];
      }
    }
  }
  for (const h of w.hints || []) {
    if (h.targetEntityId && remap.has(h.targetEntityId)) h.targetEntityId = remap.get(h.targetEntityId);
    if (h.entityId && remap.has(h.entityId)) h.entityId = remap.get(h.entityId);
  }
  for (const log of w.npcTheaterLogs || []) {
    if (log.entityId && remap.has(log.entityId)) {
      log.entityId = remap.get(log.entityId);
      const ent = entityById.get(log.entityId);
      if (ent?.name) log.entityName = ent.name;
    }
  }
  for (const log of w.npcTheaterArchive || []) {
    if (log.entityId && remap.has(log.entityId)) {
      log.entityId = remap.get(log.entityId);
      const ent = entityById.get(log.entityId);
      if (ent?.name) log.entityName = ent.name;
    }
  }
  for (const pl of w.plans || []) {
    if (pl.ownerId && remap.has(pl.ownerId)) {
      pl.ownerId = remap.get(pl.ownerId);
      const ent = entityById.get(pl.ownerId);
      if (ent?.name) pl.owner = ent.name;
    } else if (pl.owner && nameRemap.has(pl.owner)) {
      pl.owner = nameRemap.get(pl.owner);
    }
    if (pl.targetId && remap.has(pl.targetId)) pl.targetId = remap.get(pl.targetId);
    if (pl.entityId && remap.has(pl.entityId)) pl.entityId = remap.get(pl.entityId);
  }
  for (const rm of w.rumors || []) {
    if (!rm) continue;
    if (rm.ownerId && remap.has(rm.ownerId)) {
      rm.ownerId = remap.get(rm.ownerId);
      const ent = entityById.get(rm.ownerId);
      if (ent?.name) rm.owner = ent.name;
    } else if (rm.owner && nameRemap.has(rm.owner)) {
      rm.owner = nameRemap.get(rm.owner);
    }
  }
  const remapParticipants = (list) => {
    for (const item of list || []) {
      if (!item) continue;
      if (Array.isArray(item.participantIds) && item.participantIds.some(pid => remap.has(pid))) {
        item.participantIds = [...new Set(item.participantIds.map(pid => remap.get(pid) || pid))];
      }
      if (Array.isArray(item.participants) && item.participants.some(n => nameRemap.has(n))) {
        item.participants = [...new Set(item.participants.map(n => nameRemap.get(n) || n))];
      }
    }
  };
  remapParticipants(w.events);
  remapParticipants(w.interactions);
  remapParticipants(w.delayedQueue);
  for (const cm of w.commitments || []) {
    if (cm.ownerId && remap.has(cm.ownerId)) {
      cm.ownerId = remap.get(cm.ownerId);
      const ent = entityById.get(cm.ownerId);
      if (ent?.name) cm.owner = ent.name;
    } else if (cm.owner && nameRemap.has(cm.owner)) {
      cm.owner = nameRemap.get(cm.owner);
    }
    if (cm.partnerId && remap.has(cm.partnerId)) {
      cm.partnerId = remap.get(cm.partnerId);
      const ent = entityById.get(cm.partnerId);
      if (ent?.name) cm.partner = ent.name;
    } else if (cm.partner && nameRemap.has(cm.partner)) {
      cm.partner = nameRemap.get(cm.partner);
    }
  }
  for (const ent of w.entities || []) {
    for (const k of ent.knowledge || []) {
      if (k.aboutId && remap.has(k.aboutId)) {
        k.aboutId = remap.get(k.aboutId);
        const aboutEnt = entityById.get(k.aboutId);
        if (aboutEnt?.name && k.about) k.about = aboutEnt.name;
      } else if (k.about && nameRemap.has(k.about)) {
        k.about = nameRemap.get(k.about);
      }
      if (k.sourceEntityId && remap.has(k.sourceEntityId)) k.sourceEntityId = remap.get(k.sourceEntityId);
    }
    if (Array.isArray(ent.relationships)) {
      for (const r of ent.relationships) {
        if (r.targetId && remap.has(r.targetId)) {
          r.targetId = remap.get(r.targetId);
          const tgtEnt = entityById.get(r.targetId);
          if (tgtEnt?.name) {
            if (r.target) r.target = tgtEnt.name;
            if (r.name) r.name = tgtEnt.name;
          }
        } else {
          if (r.target && nameRemap.has(r.target)) r.target = nameRemap.get(r.target);
          if (r.name && nameRemap.has(r.name)) r.name = nameRemap.get(r.name);
        }
        if (r.entityId && remap.has(r.entityId)) r.entityId = remap.get(r.entityId);
      }
      ent.relationships = ent.relationships.filter(r => !(r?.targetId && r.targetId === ent.id));
    }
    if (Array.isArray(ent.commitments)) {
      for (const c of ent.commitments) {
        if (c.partnerId && remap.has(c.partnerId)) {
          c.partnerId = remap.get(c.partnerId);
          const pEnt = entityById.get(c.partnerId);
          if (pEnt?.name) {
            if (c.partner) c.partner = pEnt.name;
            if (c.target) c.target = pEnt.name;
          }
        } else {
          if (c.partner && nameRemap.has(c.partner)) c.partner = nameRemap.get(c.partner);
          if (c.target && nameRemap.has(c.target)) c.target = nameRemap.get(c.target);
        }
      }
    }
  }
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
  if (nameRemap.size && Array.isArray(w.meta?.autoDirector?.proposals)) {
    for (const p of w.meta.autoDirector.proposals) {
      if (Array.isArray(p?.involvedNpcs)) {
        p.involvedNpcs = [...new Set(p.involvedNpcs.map(n => nameRemap.get(n) || n))];
      }
    }
  }
}

export function deduplicateEntities(w, { collectPairs = null } = {}) {
  const candidates = (w.entities || []).filter(e => !isManualEntity(e) && e.kind === 'character' && !isPlayerEntity(e, w));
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

  // Pass 1: exact / CJK suffix / Latin multi-token / cross-alias match
  for (const e of sorted) {
    const scopeKey = e.source?.scopeKey || '';
    const match = keepers.find(k => {
      if ((k.source?.scopeKey || '') !== scopeKey) return false;
      if (e.source?.anchor && k.source?.anchor && e.source.anchor === k.source.anchor) return true;
      return isLikelySameCharacterName(k.name, e.name, k.aliases, e.aliases);
    });
    if (match) {
      mergeEntityProfileInto(match, e);
      remap.set(e.id, match.id);
      if (Array.isArray(collectPairs)) collectPairs.push({ from: e.name, to: match.name });
      dupes.push(e);
    } else {
      keepers.push(e);
    }
  }

  // Pass 2: unique single-Latin-token ownership归并 (e.g. "Gaspard" -> "Gaspard de Valois", refuses if ambiguous)
  const remainingKeepers = [];
  const multiTokenKeepers = keepers.filter(k => extractLatinTokens(k.name).length >= 2);
  for (const e of keepers) {
    const toks = extractLatinTokens(e.name);
    if (toks.length === 1 && !/[\u4e00-\u9fff]/.test(String(e.name || ''))) {
      const tok = toks[0];
      const scopeKey = e.source?.scopeKey || '';
      const owners = multiTokenKeepers.filter(k =>
        k.id !== e.id
        && (k.source?.scopeKey || '') === scopeKey
        && extractLatinTokens(k.name).includes(tok)
      );
      if (owners.length === 1) {
        const owner = owners[0];
        mergeEntityProfileInto(owner, e);
        remap.set(e.id, owner.id);
        if (Array.isArray(collectPairs)) collectPairs.push({ from: e.name, to: owner.name });
        dupes.push(e);
        continue;
      }
    }
    remainingKeepers.push(e);
  }

  if (dupes.length) {
    remapEntityReferences(w, remap);
    archiveAndRemoveByIds(w, dupes, 'duplicate-record', { recordTombstone: false });
    audit(w, 'dedupe', `合并清理重复/简称人物记录 ${dupes.length} 条`);
  }
  return dupes.length;
}

export async function runManualDeduplicateEntities() {
  return withWorldCommitLock(async () => {
    const w = getWorld();
    if (!w) return { removed: 0, mergedPairs: [] };
    const prevSnapshots = Array.isArray(w.snapshots) ? [...w.snapshots] : [];
    snapshot(w, '一键合并重复人物前');
    const mergedPairs = [];
    const removed = deduplicateEntities(w, { collectPairs: mergedPairs });
    if (removed === 0) {
      w.snapshots = prevSnapshots;
      return { removed: 0, mergedPairs: [] };
    }
    bumpWorldRev(w);
    await saveWorld();
    return { removed, mergedPairs };
  });
}

export async function mergeEntityInto(sourceId, targetId) {
  return withWorldCommitLock(async () => {
    const w = getWorld();
    if (!w || !sourceId || !targetId || sourceId === targetId) return null;
    const source = (w.entities || []).find(x => x.id === sourceId);
    const target = (w.entities || []).find(x => x.id === targetId);
    if (!source || !target) return null;
    if (isPlayerEntity(source, w)) throw Error('不能将玩家主角作为被合并源');
    const sourceName = source.name;
    const targetName = target.name;
    snapshot(w, `手动合并人物前：${sourceName} → ${targetName}`);
    mergeEntityProfileInto(target, source);
    remapEntityReferences(w, new Map([[source.id, target.id]]));
    archiveAndRemoveByIds(w, [source], 'manual-merge', { recordTombstone: false });
    bumpWorldRev(w);
    audit(w, 'manual-merge', `手动合并人物「${sourceName}」到「${targetName}」（已同步别名与全部引用）`);
    await saveWorld();
    return { sourceId, sourceName, targetId, targetName };
  });
}

export function setManualField(entity, fieldPath, value, locked = true) {
  if (!entity || !fieldPath) return;
  entity.manualLocks ||= {};
  let changed = false;
  if (fieldPath === 'name') {
    const next = String(value ?? '').trim() || entity.name;
    if (next !== entity.name) { entity.name = next; changed = true; }
  } else if (fieldPath === 'aliases') {
    const rawList = Array.isArray(value)
      ? value
      : String(value ?? '').split(/[,，、;/|]+/);
    const cleanList = [...new Set(rawList.map(x => String(x || '').trim().slice(0, 32)).filter(x => x && x !== entity.name))].slice(0, 8);
    if (JSON.stringify(cleanList) !== JSON.stringify(entity.aliases || [])) changed = true;
    entity.aliases = cleanList;
    value = cleanList;
  } else if (fieldPath.startsWith('state.')) {
    entity.state ||= {};
    const k = fieldPath.slice(6);
    if (entity.state[k] !== value) { entity.state[k] = value; changed = true; }
  } else if (fieldPath.startsWith('identity.')) {
    entity.identity ||= {};
    const k = fieldPath.slice(9);
    if (entity.identity[k] !== value) { entity.identity[k] = value; changed = true; }
  } else if (fieldPath === 'status') {
    if (entity.status !== value) { entity.status = value; changed = true; }
  }
  const hadLock = Object.prototype.hasOwnProperty.call(entity.manualLocks, fieldPath);
  if (locked) {
    if (!hadLock || JSON.stringify(entity.manualLocks[fieldPath]?.value) !== JSON.stringify(value)) changed = true;
    entity.manualLocks[fieldPath] = { at: now(), value };
  } else if (hadLock) {
    delete entity.manualLocks[fieldPath];
    changed = true;
  }
  entity.provenance ||= {};
  entity.provenance.manualEditedAt = now();
  if (changed) {
    const _w = getWorld();
    if (_w) bumpWorldRev(_w);
  }
}

export function isFieldLocked(entity, fieldPath) {
  return Boolean(entity?.manualLocks && Object.prototype.hasOwnProperty.call(entity.manualLocks, fieldPath));
}

/**
 * Manually delete a single entity safely: snapshot first, remove references across directives/plans/commitments/knowledge/relationships, and archive the record.
 */
export async function removeEntityById(entityId, reason = 'manual-delete') {
  return withWorldCommitLock(async () => {
    const w = getWorld();
    const target = (w?.entities || []).find(x => x.id === entityId);
    if (!target) return null;
    const name = target.name;
    snapshot(w, `手动删除人物前：${name}`);
    // Clean dangling references across directives, hints, plans, commitments, initiatives, guides, knowledge, and relationships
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
    if (Array.isArray(w.pendingInitiatives)) {
      w.pendingInitiatives = w.pendingInitiatives.filter(pi => pi?.fromId !== entityId && pi?.targetId !== entityId);
    }
    if (w.npcBackstageGuides && typeof w.npcBackstageGuides === 'object') {
      delete w.npcBackstageGuides[entityId];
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
    bumpWorldRev(w);
    audit(w, 'manual-delete', `手动删除实体「${name}」（已写入回溯快照与归档）`);
    await saveWorld();
    return { id: entityId, name };
  });
}
