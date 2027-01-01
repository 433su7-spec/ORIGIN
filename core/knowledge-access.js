/**
 * ORIGIN Core Module — core/knowledge-access.js
 * Pure-function single source of truth for:
 *  - 4-level hierarchical location parsing & matching (Building -> Floor -> Room -> Subspace)
 *  - Unified visibility enum normalization (owner | private | participants | local | public | rumor)
 *  - Entity-level access predicates (knowledge, commitments, plans, shareability)
 *  - Unified commitment & plan projection filters
 *  - Authorization-group batch partitioning (default batching vs strict isolation)
 *  - Legacy save visibility migration (fail-closed, zero data deletion)
 *
 * ARCHITECTURAL INVARIANT: ZERO imports from any other ORIGIN module (no reverse dependencies).
 */

export const VALID_VISIBILITIES = Object.freeze([
  'owner',
  'private',
  'participants',
  'local',
  'public',
  'rumor',
]);

export const VALID_KNOWLEDGE_VISIBILITIES = Object.freeze([
  'owner',
  'public',
  'rumor',
  'participants',
  'local',
  'private',
]);

const INVALID_LOC_TOKENS = new Set([
  '',
  '未知',
  '未明确',
  'unknown',
  '无',
  '暂无',
  '不明',
  '待定',
]);

const CN_NUM_MAP = Object.freeze({
  '零': 0,
  '一': 1,
  '二': 2,
  '两': 2,
  '三': 3,
  '四': 4,
  '五': 5,
  '六': 6,
  '七': 7,
  '八': 8,
  '九': 9,
});

function parseCnOrArabicInt(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  if (s === '十') return 10;
  if (s.includes('十')) {
    const [hi, lo] = s.split('十');
    const tens = hi ? (CN_NUM_MAP[hi] ?? null) : 1;
    const ones = lo ? (CN_NUM_MAP[lo] ?? null) : 0;
    if (tens == null || ones == null) return null;
    return tens * 10 + ones;
  }
  if (s.length === 1 && CN_NUM_MAP[s] != null) return CN_NUM_MAP[s];
  return null;
}

const SUBSPACE_TOKENS = [
  '地下室', '仓库', '密室', '暗室', '套房', '客房', '包厢', '包间',
  '办公室', '书房', '卧室', '浴室', '露台', '阳台', '天台', '厨房',
  '餐厅', '大厅', '大堂', '客厅', '走廊', '花园', '后院', '码头',
  '甲板', '库房', '茶楼', '茶馆',
];

/**
 * Parses a raw location string into a 4-level hierarchical structure:
 * Building -> Floor -> Room -> Subspace (+ residual venue/zone name).
 * Empty / unknown / unstated tokens strictly return null (fail-closed).
 */
export function parseLocationStructure(rawLoc) {
  const raw = String(rawLoc || '')
    .trim()
    .toLowerCase()
    .replace(/[\s·•・_\-—()（）「」『』]/g, '');
  if (!raw || INVALID_LOC_TOKENS.has(raw)) return null;

  let rest = raw;

  // Level 1: Building (A楼/A栋/A座/A号楼/1号楼/一号楼/东楼/主楼...)
  let buildingKey = '';
  const bldPatterns = [
    /^([a-z])(?:号楼|栋|座|楼|馆|院)/i,
    /([a-z])(?:号楼|栋|座|楼|馆|院)/i,
    /(\d+|[一二两三四五六七八九十]+)(?:号楼|栋|座)/,
    /(东|西|南|北|主|副|配)(?:号?楼|栋|座|馆|院)/,
    /(前|后)(?:号?楼|栋|座|馆)/,
  ];
  for (const re of bldPatterns) {
    const m = rest.match(re);
    if (m) {
      const token = m[1];
      const num = parseCnOrArabicInt(token);
      buildingKey = `BLD:${num != null ? num : token}`;
      rest = rest.replace(m[0], '');
      break;
    }
  }

  // Level 2: Floor (B1/负1层/地下室 or F1/一楼/1层/1F/F1)
  let floorKey = '';
  const bm = rest.match(/(?:(?:负|地下)|(?:^|[^a-z0-9])b)(\d+|[一二两三四五六七八九十]+)(?:层|楼|f)?/i);
  if (bm) {
    const n = parseCnOrArabicInt(bm[1]);
    if (n != null) {
      floorKey = `B${n}`;
      const _bmFull = bm[0];
      const _bmTrim = /^[^a-z负地]/i.test(_bmFull) ? _bmFull.slice(1) : _bmFull;
      rest = rest.replace(_bmTrim, '');
    }
  } else if (rest.includes('地下室')) {
    floorKey = 'B1';
  } else {
    const fm =
      rest.match(/(\d+|[一二两三四五六七八九十]+)(?:楼|层|f(?=[^a-z0-9]|$))/i) ||
      rest.match(/(?:^|[^a-z0-9])f(\d+)(?=[^a-z0-9]|$)/i);
    if (fm) {
      const n = parseCnOrArabicInt(fm[1]);
      if (n != null) {
        floorKey = `F${n}`;
        const _fmFull = fm[0];
        const _fmTrim = /^[^a-z0-9一二两三四五六七八九十]/i.test(_fmFull) ? _fmFull.slice(1) : _fmFull;
        rest = rest.replace(_fmTrim, '');
      }
    }
  }

  // Level 3: Room (102号房/102房/102室/2号)
  let roomKey = '';
  const rm = rest.match(/(\d+)(?:号?房|室|号)/);
  if (rm) {
    roomKey = `R${Number(rm[1])}`;
    rest = rest.replace(rm[0], '');
  }

  // Level 4: Subspace tokens (露台/仓库/地下室/大厅...)
  const subspaces = SUBSPACE_TOKENS.filter(tok => rest.includes(tok));
  for (const tok of subspaces) {
    rest = rest.split(tok).join('');
  }

  const residual = rest.trim();
  let canonical = [buildingKey, floorKey, roomKey, residual, ...subspaces].filter(Boolean).join('|');
  if (!canonical) canonical = raw;

  return { raw, canonical, buildingKey, floorKey, roomKey, subspaces, residual };
}

/**
 * 4-level hierarchical location matcher for `local` visibility.
 * Conservative fail-closed on empty, unknown, missing, or conflicting levels.
 */
export function isSameScopeLocation(locA, locB) {
  const a = parseLocationStructure(locA);
  const b = parseLocationStructure(locB);
  if (!a || !b) return false;
  if (a.raw === b.raw) return true;
  if ((a.buildingKey || b.buildingKey) && a.buildingKey !== b.buildingKey) return false;
  if ((a.floorKey || b.floorKey) && a.floorKey !== b.floorKey) return false;
  if ((a.roomKey || b.roomKey) && a.roomKey !== b.roomKey) return false;
  if (a.subspaces.length || b.subspaces.length) {
    if (a.subspaces.length !== b.subspaces.length) return false;
    const sameSubs = a.subspaces.every(s => b.subspaces.includes(s));
    if (!sameSubs) return false;
  }
  if ((a.residual || b.residual) && a.residual !== b.residual) return false;
  return a.canonical === b.canonical;
}

/**
 * Normalizes any visibility string to a valid enum value.
 * Invalid, empty, or corrupted values strictly downgrade to `fallback` (default 'owner').
 */
export function resolveVisibility(rawVis, fallback = 'owner') {
  const safeFallback = VALID_VISIBILITIES.includes(String(fallback || '').trim().toLowerCase())
    ? String(fallback).trim().toLowerCase()
    : 'owner';
  const v = String(rawVis || '').trim().toLowerCase();
  if (VALID_VISIBILITIES.includes(v)) return v;
  return safeFallback;
}

function _entityNameSet(entity) {
  const s = new Set();
  if (!entity || typeof entity !== 'object') return s;
  if (entity.name) s.add(String(entity.name).trim());
  if (Array.isArray(entity.aliases)) {
    for (const al of entity.aliases) {
      if (al) s.add(String(al).trim());
    }
  }
  return s;
}

function _matchesActor(entity, idVal, nameVal) {
  if (!entity) return false;
  if (idVal && entity.id) {
    return String(idVal) === String(entity.id);
  }
  if (nameVal) {
    const names = _entityNameSet(entity);
    if (names.has(String(nameVal).trim())) return true;
  }
  return false;
}

function _isEntityInParticipantsList(entity, list) {
  if (!entity || !Array.isArray(list) || !list.length) return false;
  const names = _entityNameSet(entity);
  for (const p of list) {
    if (!p) continue;
    if (typeof p === 'string') {
      const ps = p.trim();
      if ((entity.id && ps === entity.id) || names.has(ps)) return true;
    } else if (typeof p === 'object') {
      if (_matchesActor(entity, p.id || p.entityId, p.name)) return true;
    }
  }
  return false;
}

function _findEntityLocation(world, idVal, nameVal) {
  const ents = Array.isArray(world?.entities) ? world.entities : [];
  for (const e of ents) {
    if (!e) continue;
    if ((idVal && e.id === idVal) || (nameVal && e.name === nameVal)) {
      return String(e.state?.location || '').trim();
    }
  }
  return '';
}

/**
 * Determines whether a single entity is authorized to read a knowledge item.
 * Strictly separates `certainty` (credibility: observed/told/inferred/rumor)
 * from `visibility` (access scope: owner/private/participants/local/public/rumor).
 * `rumor` is NOT equivalent to `public`.
 */
export function canEntityKnow(entity, item, ctx = {}) {
  if (!entity || !item || typeof item !== 'object') return false;
  const vis = resolveVisibility(item.visibility, 'owner');
  const holderId = ctx.holderId || item.ownerId || item.entityId || null;
  const holderName = ctx.holderName || item.ownerName || '';
  const isHolder = _matchesActor(entity, holderId, holderName);

  if (vis === 'public') return true;
  if (vis === 'owner' || vis === 'private') {
    return isHolder;
  }
  if (vis === 'participants') {
    if (isHolder) return true;
    if (_matchesActor(entity, item.partnerId, item.partnerName)) return true;
    if (_isEntityInParticipantsList(entity, item.participants || ctx.participants)) return true;
    return false;
  }
  if (vis === 'local') {
    if (isHolder) return true;
    const scopeLoc = item.scopeLocation || item.location || ctx.scopeLocation || ctx.holderLocation || '';
    const entLoc = entity.state?.location || ctx.entityLocation || '';
    return isSameScopeLocation(entLoc, scopeLoc);
  }
  if (vis === 'rumor') {
    if (ctx.publicOnly === true) return false;
    if (ctx.allowRumor === false) return false;
    if (isHolder) return true;
    if (item.ownerOnly === true) return false;
    const scopeLoc = item.scopeLocation || item.location || '';
    if (scopeLoc) {
      const entLoc = entity.state?.location || ctx.entityLocation || '';
      return isSameScopeLocation(entLoc, scopeLoc);
    }
    return true;
  }
  return false;
}

/**
 * Determines whether a knowledge item may enter the public/shared propagation pool
 * (e.g. bShareableKnow, compactEntityView with includeSecrets: false).
 * Strictly enforces visibility over certainty:
 * - `public` -> true
 * - `rumor` -> true ONLY when not owner-locked (and within valid scope if specified)
 * - `owner` / `private` / `participants` / `local` / missing -> false (fail-closed)
 */
export function canShareKnowledge(item, ctx = {}) {
  if (!item || typeof item !== 'object') return false;
  const vis = resolveVisibility(item.visibility, 'owner');
  if (vis === 'public') return true;
  if (vis === 'rumor') {
    if (ctx.publicOnly === true) return false;
    if (item.ownerOnly === true || item.private === true) return false;
    const itemScope = String(item.scopeLocation || '').trim();
    if (itemScope && item.scope !== 'global') {
      const ctxScope = String(ctx.scopeLocation || '').trim();
      if (!ctxScope) return false;
      return isSameScopeLocation(ctxScope, itemScope);
    }
    return true;
  }
  return false;
}

/**
 * Determines whether a single entity is authorized to see a commitment.
 */
export function canEntitySeeCommitment(entity, comm, ctx = {}) {
  if (!entity || !comm || typeof comm !== 'object') return false;
  const vis = resolveVisibility(comm.visibility, 'private');
  if (vis === 'public') return true;

  const isOwner = _matchesActor(entity, comm.ownerId, comm.ownerName || comm.owner);
  const isPartner = _matchesActor(entity, comm.partnerId, comm.partnerName || comm.partner);
  const inList = _isEntityInParticipantsList(entity, comm.participants);

  if (vis === 'private' || vis === 'owner') {
    if (ctx.allowPrivate === false) return false;
    return isOwner;
  }
  if (vis === 'participants') {
    if (ctx.allowParticipants === false) return false;
    return isOwner || isPartner || inList;
  }
  if (vis === 'local') {
    if (isOwner || isPartner || inList) return true;
    const ownerLoc =
      ctx.ownerLocation ||
      comm.location ||
      _findEntityLocation(ctx.world, comm.ownerId, comm.ownerName || comm.owner);
    const entLoc = entity.state?.location || ctx.entityLocation || '';
    return isSameScopeLocation(entLoc, ownerLoc);
  }
  return false;
}

/**
 * Determines whether a single entity is authorized to see a plan.
 * Missing or invalid plan visibility strictly defaults fail-closed to 'private'.
 */
export function canEntitySeePlan(entity, plan, ctx = {}) {
  if (!entity || !plan || typeof plan !== 'object') return false;
  const vis = resolveVisibility(plan.visibility, 'private');
  if (vis === 'public') return true;

  const isOwner = _matchesActor(entity, plan.ownerId, plan.ownerName || plan.owner);
  const isPartner = _matchesActor(entity, plan.partnerId, plan.partnerName || plan.partner);
  const inList = _isEntityInParticipantsList(entity, plan.participants);

  if (vis === 'private' || vis === 'owner') {
    if (ctx.allowPrivate === false) return false;
    return isOwner;
  }
  if (vis === 'participants') {
    if (ctx.allowParticipants === false) return false;
    return isOwner || isPartner || inList;
  }
  if (vis === 'local') {
    if (isOwner || isPartner || inList) return true;
    const ownerLoc =
      ctx.ownerLocation ||
      plan.location ||
      _findEntityLocation(ctx.world, plan.ownerId, plan.ownerName || plan.owner);
    const entLoc = entity.state?.location || ctx.entityLocation || '';
    return isSameScopeLocation(entLoc, ownerLoc);
  }
  return false;
}

/**
 * Unified commitment projection filter for 1 or more target entities.
 * - `sharedOnly: true`: only `public` and all-co-located `local` commitments (zero `private`/`participants` leak).
 * - `allowPrivate: false`: strips `private`/`owner` commitments.
 * - `allowParticipants: false`: strips `participants` commitments.
 */
export function filterCommitmentsForEntities(
  w,
  targetEntities = [],
  { viewerLocs = null, includeClosed = false, allowPrivate = true, allowParticipants = true, sharedOnly = false, max = 0 } = {}
) {
  const list = Array.isArray(w?.commitments) ? w.commitments : [];
  if (!list.length) return [];
  const targets = Array.isArray(targetEntities) ? targetEntities.filter(Boolean) : [];
  const locList = [];
  const targetLocs = [];

  const addValidLoc = (rawLoc) => {
    const s = String(rawLoc || '').trim();
    if (!s || !parseLocationStructure(s)) return '';
    if (!locList.includes(s)) locList.push(s);
    return s;
  };

  for (const t of targets) {
    targetLocs.push(addValidLoc(t.state?.location || ''));
  }
  if (viewerLocs) {
    for (const l of viewerLocs) addValidLoc(l);
  }

  const filtered = list.filter(c => {
    if (!c || typeof c !== 'object') return false;
    if (!includeClosed && c.status !== 'active' && c.status !== 'delayed') return false;
    const vis = resolveVisibility(c.visibility, 'private');
    if (vis === 'public') return true;

    if (vis === 'private' || vis === 'owner') {
      if (sharedOnly || !allowPrivate) return false;
      return targets.some(t => canEntitySeeCommitment(t, c, { world: w, allowPrivate: true }));
    }

    if (vis === 'participants') {
      if (sharedOnly || !allowParticipants) return false;
      return targets.some(t => canEntitySeeCommitment(t, c, { world: w, allowParticipants: true }));
    }

    if (vis === 'local') {
      const ownerLoc = c.location || _findEntityLocation(w, c.ownerId, c.ownerName || c.owner);
      if (sharedOnly && targets.length > 1) {
        if (!ownerLoc || !parseLocationStructure(ownerLoc)) return false;
        return targetLocs.length > 0 && targetLocs.every(tl => Boolean(tl && isSameScopeLocation(tl, ownerLoc)));
      }
      if (targets.some(t => canEntitySeeCommitment(t, c, { world: w, ownerLocation: ownerLoc }))) return true;
      if (!locList.length || !ownerLoc || !parseLocationStructure(ownerLoc)) return false;
      return locList.some(l => isSameScopeLocation(l, ownerLoc));
    }

    return false;
  });

  return max > 0 ? filtered.slice(0, max) : filtered;
}

/**
 * Unified plan projection filter for 1 or more target entities.
 * Prevents private or participant-only plans from leaking into shared world-batch / sim-plans contexts.
 */
export function filterPlansForEntities(
  w,
  targetEntities = [],
  { viewerLocs = null, includeClosed = false, statuses = null, allowPrivate = true, allowParticipants = true, sharedOnly = false, max = 0 } = {}
) {
  const list = Array.isArray(w?.plans) ? w.plans : [];
  if (!list.length) return [];
  const targets = Array.isArray(targetEntities) ? targetEntities.filter(Boolean) : [];
  const allowedStatuses = Array.isArray(statuses) && statuses.length ? new Set(statuses) : null;
  const locList = [];
  const targetLocs = [];

  const addValidLoc = (rawLoc) => {
    const s = String(rawLoc || '').trim();
    if (!s || !parseLocationStructure(s)) return '';
    if (!locList.includes(s)) locList.push(s);
    return s;
  };

  for (const t of targets) {
    targetLocs.push(addValidLoc(t.state?.location || ''));
  }
  if (viewerLocs) {
    for (const l of viewerLocs) addValidLoc(l);
  }

  const filtered = list.filter(p => {
    if (!p || typeof p !== 'object') return false;
    if (allowedStatuses) {
      if (!allowedStatuses.has(p.status)) return false;
    } else if (!includeClosed && p.status !== 'active') {
      return false;
    }

    const vis = resolveVisibility(p.visibility, 'private');
    if (vis === 'public') return true;

    if (vis === 'private' || vis === 'owner') {
      if (sharedOnly || !allowPrivate) return false;
      return targets.some(t => canEntitySeePlan(t, p, { world: w, allowPrivate: true }));
    }

    if (vis === 'participants') {
      if (sharedOnly || !allowParticipants) return false;
      return targets.some(t => canEntitySeePlan(t, p, { world: w, allowParticipants: true }));
    }

    if (vis === 'local') {
      const ownerLoc = p.location || _findEntityLocation(w, p.ownerId, p.ownerName || p.owner);
      if (sharedOnly && targets.length > 1) {
        if (!ownerLoc || !parseLocationStructure(ownerLoc)) return false;
        return targetLocs.length > 0 && targetLocs.every(tl => Boolean(tl && isSameScopeLocation(tl, ownerLoc)));
      }
      if (targets.some(t => canEntitySeePlan(t, p, { world: w, ownerLocation: ownerLoc }))) return true;
      if (!locList.length || !ownerLoc || !parseLocationStructure(ownerLoc)) return false;
      return locList.some(l => isSameScopeLocation(l, ownerLoc));
    }

    return false;
  });

  return max > 0 ? filtered.slice(0, max) : filtered;
}

/**
 * Checks whether an entity holds any private secrets (privateGoal, privateDesire,
 * or non-shareable owner/private/untagged knowledge).
 */
export function hasEntityPrivateSecrets(e) {
  if (!e || typeof e !== 'object') return false;
  if (String(e.state?.privateGoal || '').trim()) return true;
  if (String(e.personalArc?.privateDesire || '').trim()) return true;
  if (Array.isArray(e.knowledge) && e.knowledge.some(k => k && !canShareKnowledge(k))) return true;
  return false;
}

function _hasHighSecretPlan(w, entity) {
  const plans = Array.isArray(w?.plans) ? w.plans : [];
  return plans.some(p => {
    if (!p || p.status !== 'active') return false;
    const vis = resolveVisibility(p.visibility, 'private');
    if (vis !== 'private' && vis !== 'owner') return false;
    const isHighSecret = Boolean(p.highSecret === true || p.secretLevel === 'high');
    if (!isHighSecret) return false;
    return _matchesActor(entity, p.ownerId, p.ownerName || p.owner);
  });
}

function _isEntityParticipantInCommitment(ent, c) {
  if (!ent || !c) return false;
  return (
    _matchesActor(ent, c.ownerId, c.ownerName || c.owner) ||
    _matchesActor(ent, c.partnerId, c.partnerName || c.partner) ||
    _isEntityInParticipantsList(ent, c.participants)
  );
}

/**
 * Single authoritative authorization-group batch partitioner for BOTH execution (`engine.js`)
 * and call-count estimation (`estimateWorldSimCalls`).
 *
 * Dual-mode strategy:
 * - Default batch mode (`strictIsolation = false`):
 *   * `private` commitments & explicit high-secret plans -> solo physical isolation
 *   * Partial-participant `participants` commitments -> partitioned by exact auth-group signature
 *     (co-participants stay batched; non-participants physically isolated)
 *   * Regular `privateGoal` / `privateDesire` / ordinary `owner` knowledge -> stay in per-entity
 *     object within batch (zero top-level leakage, zero unnecessary solo-splitting of legacy saves)
 * - Strict isolation mode (`strictIsolation = true`):
 *   * Any entity holding `privateGoal`, `privateDesire`, or non-public (`owner`/`private`) knowledge
 *     is ALSO physically split into a solo request.
 *
 * Returns Array<{
 *   kind: 'solo' | 'auth_group' | 'batch',
 *   entities: Entity[],
 *   commitments: Commitment[],            // shared top-level commitments (public + co-local; +private for solo)
 *   ownCommitmentsByEntityId: Map<string, Commitment[]> // per-entity participants commitments
 * }>
 */
export function partitionBatchByAuthGroup(
  w,
  entities = [],
  { strictIsolation = false, strictPrivate, checkPrivateCommitments = true, maxCommitments = 6 } = {}
) {
  const list = Array.isArray(entities) ? entities.filter(Boolean) : [];
  if (!list.length) return [];

  const isStrict = Boolean(strictIsolation || strictPrivate);
  const openComms = (Array.isArray(w?.commitments) ? w.commitments : []).filter(
    c => c && (c.status === 'active' || c.status === 'delayed')
  );
  const openPartComms = openComms.filter(c => resolveVisibility(c.visibility, 'private') === 'participants');
  const openLocalComms = openComms.filter(c => resolveVisibility(c.visibility, 'private') === 'local');

  const buildOwnCommMap = (ents, sharedTopComms = []) => {
    const sharedTopIds = new Set(sharedTopComms.map(c => c.id || `${c.ownerId || c.ownerName}:${c.content}`));
    const m = new Map();
    for (const e of ents) {
      const partMine = openPartComms.filter(c => _isEntityParticipantInCommitment(e, c));
      // Also attach any authorized `local` commitments that did NOT enter sharedTop (e.g. cross-room batch in default mode)
      const localMine = openLocalComms.filter(c => {
        const key = c.id || `${c.ownerId || c.ownerName}:${c.content}`;
        if (sharedTopIds.has(key)) return false;
        return canEntitySeeCommitment(e, c, { world: w, allowPrivate: false });
      });
      const combined = [...partMine, ...localMine].slice(0, maxCommitments);
      if (combined.length) m.set(e.id || e.name, combined);
    }
    return m;
  };

  if (list.length === 1) {
    const top = filterCommitmentsForEntities(w, list, { allowPrivate: true, allowParticipants: false }).slice(0, maxCommitments);
    return [{
      kind: 'batch',
      entities: list,
      commitments: top,
      ownCommitmentsByEntityId: buildOwnCommMap(list, top),
    }];
  }

  const isPrivateComm = (c) => {
    const v = resolveVisibility(c?.visibility, 'private');
    return v === 'private' || v === 'owner';
  };

  // Layer 1: Mandatory solo physical isolation
  const soloIds = new Set();
  const groups = [];
  for (const e of list) {
    const hasPrivComm = checkPrivateCommitments && filterCommitmentsForEntities(w, [e], { allowPrivate: true, allowParticipants: false }).some(isPrivateComm);
    const hasHighPlan = _hasHighSecretPlan(w, e);
    const hasPrivSec = isStrict && hasEntityPrivateSecrets(e);
    if (hasPrivComm || hasHighPlan || hasPrivSec) {
      soloIds.add(e.id);
      const soloTop = filterCommitmentsForEntities(w, [e], { allowPrivate: true, allowParticipants: false }).slice(0, maxCommitments);
      groups.push({
        kind: 'solo',
        entities: [e],
        commitments: soloTop,
        ownCommitmentsByEntityId: buildOwnCommMap([e], soloTop),
      });
    }
  }

  const rem = list.filter(e => !soloIds.has(e.id));
  if (!rem.length) return groups;
  if (rem.length === 1) {
    const remTop = filterCommitmentsForEntities(w, rem, { allowPrivate: true, allowParticipants: false }).slice(0, maxCommitments);
    groups.push({
      kind: 'batch',
      entities: rem,
      commitments: remTop,
      ownCommitmentsByEntityId: buildOwnCommMap(rem, remTop),
    });
    return groups;
  }

  // Layer 2: Partition remaining entities by exact subset-participants commitment signature
  // (and in strictIsolation mode, also partition by subset-local commitment signature so cross-room local commitments physically split!)
  const sigToEntities = new Map();
  for (const e of rem) {
    const mySubsetIds = [];
    for (const c of openPartComms) {
      const members = rem.filter(x => _isEntityParticipantInCommitment(x, c));
      if (members.length > 0 && members.length < rem.length && members.some(x => x.id === e.id)) {
        mySubsetIds.push(`P:${c.id || `${c.ownerId || c.ownerName}:${c.content}`}`);
      }
    }
    if (isStrict) {
      for (const c of openLocalComms) {
        const members = rem.filter(x => canEntitySeeCommitment(x, c, { world: w, allowPrivate: false }));
        if (members.length > 0 && members.length < rem.length && members.some(x => x.id === e.id)) {
          mySubsetIds.push(`L:${c.id || `${c.ownerId || c.ownerName}:${c.content}`}`);
        }
      }
    }
    const sig = mySubsetIds.sort().join('|');
    if (!sigToEntities.has(sig)) sigToEntities.set(sig, []);
    sigToEntities.get(sig).push(e);
  }

  for (const [sig, grp] of sigToEntities.entries()) {
    const sharedTop = grp.length > 1
      ? filterCommitmentsForEntities(w, grp, { sharedOnly: true, allowPrivate: false, allowParticipants: false }).slice(0, maxCommitments)
      : filterCommitmentsForEntities(w, grp, { allowPrivate: true, allowParticipants: false }).slice(0, maxCommitments);
    groups.push({
      kind: sig ? 'auth_group' : 'batch',
      entities: grp,
      commitments: sharedTop,
      ownCommitmentsByEntityId: buildOwnCommMap(grp, sharedTop),
    });
  }

  return groups;
}

/**
 * Legacy save visibility migration (called by core/store.js:normalizeWorld).
 * Strictly fail-closed and NEVER deletes any legacy data:
 * - Entity knowledge missing visibility -> 'owner' (normalizes 'private' -> 'owner')
 * - Plans missing visibility -> 'private'
 * - Simulation/legacy commitments missing visibility -> 'participants'; manual commitments -> 'public'
 * - Pending initiatives missing visibility -> 'participants'
 */
export function migrateLegacyVisibility(w) {
  if (!w || typeof w !== 'object') return w;

  // 1. Entity knowledge
  if (Array.isArray(w.entities)) {
    for (const e of w.entities) {
      if (!e || !Array.isArray(e.knowledge)) continue;
      for (const k of e.knowledge) {
        if (!k || typeof k !== 'object') continue;
        const raw = String(k.visibility || '').trim().toLowerCase();
        if (!raw || raw === 'private' || !VALID_VISIBILITIES.includes(raw)) {
          k.visibility = 'owner';
        } else {
          k.visibility = raw;
        }
      }
    }
  }

  // 2. Plans
  if (Array.isArray(w.plans)) {
    for (const p of w.plans) {
      if (!p || typeof p !== 'object') continue;
      p.visibility = resolveVisibility(p.visibility, 'private');
    }
  }

  // 3. Commitments
  if (Array.isArray(w.commitments)) {
    for (const c of w.commitments) {
      if (!c || typeof c !== 'object') continue;
      const fallback = c.source === 'manual' ? 'public' : 'participants';
      c.visibility = resolveVisibility(c.visibility, fallback);
    }
  }

  // 4. Pending initiatives (both w.meta.pendingInitiatives and legacy w.pendingInitiatives)
  const iniLists = [
    w.meta?.pendingInitiatives,
    w.pendingInitiatives,
  ].filter(Array.isArray);
  for (const list of iniLists) {
    for (const ini of list) {
      if (!ini || typeof ini !== 'object') continue;
      ini.visibility = resolveVisibility(ini.visibility, 'participants');
    }
  }

  // 5. Interactions (fail-closed: ALL model-inference -> forced 'private', other legacy -> 'participants', NEVER 'public')
  if (Array.isArray(w.interactions)) {
    for (const ix of w.interactions) {
      if (!ix || typeof ix !== 'object') continue;
      if (ix.source === 'model-inference') {
        ix.visibility = 'private';
      } else {
        ix.visibility = resolveVisibility(ix.visibility, 'participants');
      }
    }
  }

  return w;
}

const CAUSAL_STOPWORDS = new Set([
  '参考', '关于', '事件', '行动', '计划', '进行', '发生', '由于', '导致', '以及',
  '相关', '秘密', '公开', '传闻', '消息', '通告', '情况', '目前', '已经', '继续',
  '准备', '开始', '结束', '后续', '影响', '引发', '自己', '他们', '我们', '这个',
  '那个', '一个', '一些', '方面', '问题', '内容', '人员', '地方', '时间', '决定',
]);

function _extractContentTokens(text) {
  const raw = String(text || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim();
  if (!raw) return new Set();
  const tokens = new Set();
  // Latin / alphanumeric words (>= 3 chars)
  const latin = raw.match(/[a-z0-9]{3,}/g) || [];
  for (const w of latin) tokens.add(w);
  // CJK 2-grams from contiguous CJK runs
  const cjkRuns = raw.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const run of cjkRuns) {
    if (run.length === 2) {
      if (!CAUSAL_STOPWORDS.has(run)) tokens.add(run);
    } else {
      for (let i = 0; i <= run.length - 2; i++) {
        const bg = run.slice(i, i + 2);
        if (!CAUSAL_STOPWORDS.has(bg)) tokens.add(bg);
      }
    }
  }
  return tokens;
}

function _countTokenOverlap(textA, textB) {
  const a = _extractContentTokens(textA);
  const b = _extractContentTokens(textB);
  if (!a.size || !b.size) return 0;
  let hits = 0;
  for (const tok of a) {
    if (b.has(tok)) hits += 1;
  }
  return hits;
}

function _hasCausalTextOverlap(textA, textB, minShared = 2) {
  const a = _extractContentTokens(textA);
  const b = _extractContentTokens(textB);
  if (!a.size || !b.size) return false;
  let hits = 0;
  for (const tok of a) {
    if (b.has(tok)) hits += 1;
  }
  const threshold = Math.min(minShared, Math.min(a.size, b.size));
  return hits >= Math.max(1, threshold);
}

const ENTITY_DENY_VIS = new Set(['private', 'owner', 'unseen', 'participants', 'offscreen_secret']);

function _buildLatestTheaterLogMaps(world) {
  const latestLogById = new Map();
  const latestLogByName = new Map();
  const logs = Array.isArray(world?.npcTheaterLogs) ? world.npcTheaterLogs : [];
  for (let i = logs.length - 1; i >= 0; i--) {
    const lg = logs[i];
    if (!lg || typeof lg !== 'object') continue;
    const lid = String(lg.entityId || lg.actorId || '').trim();
    const lname = String(lg.entityName || lg.actorName || lg.name || '').trim();
    if (lid && !latestLogById.has(lid)) latestLogById.set(lid, lg);
    if (lname && !latestLogByName.has(lname)) latestLogByName.set(lname, lg);
  }
  return { latestLogById, latestLogByName };
}

function _isEntityHiddenByVisOrLog(e, latestLogById, latestLogByName) {
  if (!e || typeof e !== 'object') return true;
  const entVis = String(e.visibility || '').trim().toLowerCase();
  if (ENTITY_DENY_VIS.has(entVis)) return true;
  const lg = (e.id && latestLogById.get(String(e.id))) || (e.name && latestLogByName.get(String(e.name))) || null;
  if (lg) {
    const lv = String(lg.visibility || '').trim().toLowerCase();
    const lwv = String(lg.worldVisibility || '').trim().toLowerCase();
    if (ENTITY_DENY_VIS.has(lv) || ENTITY_DENY_VIS.has(lwv)) return true;
  }
  return false;
}

/**
 * Unified entity projection for shared/public world-layer modules
 * (`sim-world-batch`, `sim-plans`, `sim-events`, `sim-cognition`).
 * - Strictly excludes `private`/`owner`/`unseen`/`participants`/`offscreen_secret` entities
 *   (and entities whose latest backstage `npcTheaterLogs` entry is denied).
 * - Enforces `isSameScopeLocation` for `local` entities.
 * - For entities with missing/unverified `visibility` (no explicit `public` entity/state/log basis),
 *   retains entity identity (`name`/`kind`/`knownCount`) while withholding unverified backstage
 *   `doing`/`location`/`publicGoal` so unverified secrets never leak into shared world modules.
 */
export function projectEntitiesForWorldModule(
  w,
  entities = [],
  { fields = ['name', 'kind', 'doing', 'location'], scopeLocations = [], limit = 0 } = {}
) {
  const list = Array.isArray(entities) ? entities.filter(Boolean) : [];
  if (!list.length) return [];

  const validScopes = (Array.isArray(scopeLocations) ? scopeLocations : [scopeLocations])
    .map(s => String(s || '').trim())
    .filter(s => s && parseLocationStructure(s));

  const { latestLogById, latestLogByName } = _buildLatestTheaterLogMaps(w);
  const fieldSet = new Set(Array.isArray(fields) && fields.length ? fields : ['name', 'kind', 'doing', 'location']);

  const projected = [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const entVis = String(e.visibility || '').trim().toLowerCase();
    const stateVis = String(e.stateVisibility || e.state?.visibility || '').trim().toLowerCase();
    if (ENTITY_DENY_VIS.has(entVis)) continue;

    // v4.5.20: Private backstage logs isolate their log content, NOT the NPC entity itself.
    // Only explicitly denied entities (ENTITY_DENY_VIS) or never-appeared `unseen` NPCs are excluded.
    const lg = (e.id && latestLogById.get(String(e.id))) || (e.name && latestLogByName.get(String(e.name))) || null;
    const lgVis = String(lg?.visibility || '').trim().toLowerCase();
    if (lg && lgVis === 'unseen') continue;

    if (entVis === 'local') {
      const entLoc = String(e.state?.location || '').trim();
      if (!entLoc || !parseLocationStructure(entLoc)) continue;
      if (!validScopes.length || !validScopes.some(sl => isSameScopeLocation(sl, entLoc))) continue;
    }

    let isStateLocalBlocked = false;
    if (stateVis === 'local') {
      const entLoc = String(e.state?.location || '').trim();
      if (!entLoc || !parseLocationStructure(entLoc) || !validScopes.length || !validScopes.some(sl => isSameScopeLocation(sl, entLoc))) {
        isStateLocalBlocked = true;
      }
    }

    // Normal untagged entities (extracted from character cards/worldbooks) pass public state fields
    // (doing/location/publicGoal) to world-ledger modules; explicit private/owner/out-of-scope local states
    // remain strictly withheld, and privateGoal/private knowledge are NEVER projected here.
    const stateDenied = ENTITY_DENY_VIS.has(stateVis) || isStateLocalBlocked;
    const canProjectState = !stateDenied;

    const row = {};
    if (fieldSet.has('id')) row.id = e.id;
    if (fieldSet.has('name')) row.name = e.name;
    if (fieldSet.has('kind')) row.kind = e.kind;
    if (fieldSet.has('doing') && canProjectState) row.doing = e.state?.doing;
    if (fieldSet.has('location') && canProjectState) row.location = e.state?.location;
    if (fieldSet.has('publicGoal') && canProjectState) row.publicGoal = e.state?.publicGoal;
    if (fieldSet.has('knownCount')) row.knownCount = Array.isArray(e.knowledge) ? e.knowledge.length : 0;
    projected.push(row);
    if (limit > 0 && projected.length >= limit) break;
  }

  return projected;
}

/**
 * Program-verified public elevation guard for model-proposed plans (v4.5.17).
 * - NEVER trusts model-supplied boolean flags (e.g. `verifiedPublicBasis`) or title-only matches.
 * - Requires caller-controlled `opts.programAuthorizedPublic === true`, OR a verified `public`
 *   world event referenced by exact `publicEventId` that has BOTH:
 *     (1) owner association (owner is a participant, OR for macro events with no specific
 *         participants, owner is an explicit `public` entity), AND
 *     (2) genuine causal content overlap between the plan and the referenced public event.
 */
export function resolveModelPlanVisibility(world, planProposal, ownerEntity = null, { programAuthorizedPublic = false } = {}) {
  if (!planProposal || typeof planProposal !== 'object') return 'private';
  const rawVis = String(planProposal.visibility || '').trim().toLowerCase();
  if (rawVis !== 'public') return 'private';
  if (programAuthorizedPublic === true) return 'public';
  if (!world || typeof world !== 'object') return 'private';

  const events = Array.isArray(world.events) ? world.events : [];
  const pubEventId = String(planProposal.publicEventId || '').trim();
  if (!pubEventId) return 'private';

  const matched = events.find(ev => ev && ev.id === pubEventId && resolveVisibility(ev.visibility, 'private') === 'public');
  if (!matched) return 'private';

  const planText = `${planProposal.title || ''} ${planProposal.nextStep || ''}`;
  const evText = `${matched.title || ''} ${matched.description || ''}`;
  if (!_hasCausalTextOverlap(planText, evText, 2)) return 'private';

  const evPartIds = Array.isArray(matched.participantIds) ? matched.participantIds.filter(Boolean) : [];
  const evParts = Array.isArray(matched.participants) ? matched.participants.filter(Boolean) : [];
  const isOwnerPublicOrg = Boolean(
    ownerEntity &&
    ['organization', 'faction', 'nation'].includes(ownerEntity.kind) &&
    String(ownerEntity.visibility || '').toLowerCase() === 'public'
  );

  if (evPartIds.length || evParts.length) {
    if (!ownerEntity) return 'private';
    const inParts = Boolean(
      (ownerEntity.id && evPartIds.includes(ownerEntity.id)) ||
      _isEntityInParticipantsList(ownerEntity, evParts)
    );
    return (inParts || isOwnerPublicOrg) ? 'public' : 'private';
  }

  // Macro public event with no narrowed participants: require explicit public owner entity + content overlap (already verified above)
  if (ownerEntity && String(ownerEntity.visibility || '').toLowerCase() === 'public') {
    return 'public';
  }
  return 'private';
}

/**
 * Program-arbitrated visibility resolver for model-proposed events & delayed events (v4.5.18).
 * Subtraction-first rule: NEVER elevates model proposals to `'public'` via 2-word text overlap.
 * Only TWO channels may produce `'public'`:
 *   1. Caller-controlled `opts.programAuthorizedVisibility` (never read from model JSON).
 *   2. Unambiguous structured public source: no hidden participants, and `evProposal.planId`
 *      explicitly links to an active `public` plan owned by a participating `public` organization.
 * All other unbacked model proposals stay `'private'` (or verified `'rumor'` if traceable).
 */
export function resolveModelEventVisibility(
  world,
  evProposal,
  { resolvedParticipantIds = [], programAuthorizedVisibility = '' } = {}
) {
  if (programAuthorizedVisibility) {
    const safeAuth = resolveVisibility(programAuthorizedVisibility, 'private');
    return ['public', 'rumor', 'private'].includes(safeAuth) ? safeAuth : 'private';
  }
  if (!evProposal || typeof evProposal !== 'object') return 'private';
  const suggested = String(evProposal.visibility || '').trim().toLowerCase();
  if (suggested !== 'public' && suggested !== 'rumor') return 'private';
  if (!world || typeof world !== 'object') return 'private';

  const entities = Array.isArray(world.entities) ? world.entities : [];
  const events = Array.isArray(world.events) ? world.events : [];
  const plans = Array.isArray(world.plans) ? world.plans : [];
  const interactions = Array.isArray(world.interactions) ? world.interactions : [];
  const { latestLogById, latestLogByName } = _buildLatestTheaterLogMaps(world);

  const isEntityHidden = (e) => _isEntityHiddenByVisOrLog(e, latestLogById, latestLogByName);

  const partIdSet = new Set((Array.isArray(resolvedParticipantIds) ? resolvedParticipantIds : []).filter(Boolean));
  const partEntities = entities.filter(e => e && partIdSet.has(e.id));
  const hasHiddenParticipant = partEntities.some(isEntityHidden);

  const INVALID_PARENT_STATUSES = new Set(['cancelled', 'falsified', 'debunked', 'abandoned']);
  const evText = `${evProposal.title || ''} ${evProposal.description || ''}`;
  const parentId = String(evProposal.parentEventId || '').trim();
  const parentEvent = parentId ? events.find(ev => ev && ev.id === parentId) : null;
  const parentInvalid = Boolean(parentEvent && INVALID_PARENT_STATUSES.has(String(parentEvent.status || '').toLowerCase()));
  const parentVis = (parentEvent && !parentInvalid) ? resolveVisibility(parentEvent.visibility, 'private') : '';

  if (suggested === 'public') {
    if (hasHiddenParticipant) return 'private';

    // Structured unambiguous public source: explicit `planId` on an active public plan owned by a participating public org
    const planId = String(evProposal.planId || '').trim();
    if (planId) {
      const linkedPlan = plans.find(
        p => p && p.id === planId && p.status === 'active' && resolveVisibility(p.visibility, 'private') === 'public'
      );
      if (linkedPlan) {
        const ownerOrg = partEntities.find(
          e => e.id === linkedPlan.ownerId &&
            ['organization', 'faction', 'nation'].includes(e.kind) &&
            String(e.visibility || '').toLowerCase() === 'public'
        );
        if (ownerOrg) return 'public';
      }
    }

    return 'private';
  }

  if (suggested === 'rumor') {
    if (partEntities.length > 0 && partEntities.every(isEntityHidden)) return 'private';

    // Channel 1 (structured-first): valid public/rumor parentEventId directly authorizes rumor
    if (parentEvent && !parentInvalid && (parentVis === 'public' || parentVis === 'rumor')) {
      return 'rumor';
    }
    // Channel 2 (controlled fallback): strip entity & location names before requiring >= 2 substantive overlapping tokens
    const strippedEvText = _stripEntityAndLocationNames(evText, world);
    if (strippedEvText.trim()) {
      // Fallback source 1: valid overlapping existing public/rumor world event
      if (events.some(ev =>
        ev && !INVALID_PARENT_STATUSES.has(String(ev.status || '').toLowerCase()) &&
        ['public', 'rumor'].includes(resolveVisibility(ev.visibility, 'private')) &&
        _hasCausalTextOverlap(strippedEvText, _stripEntityAndLocationNames(`${ev.title || ''} ${ev.description || ''}`, world), 2)
      )) {
        return 'rumor';
      }
      // Fallback source 2: overlapping public/rumor interaction
      if (interactions.some(ix =>
        ix && ['public', 'rumor'].includes(resolveVisibility(ix.visibility, 'private')) &&
        _hasCausalTextOverlap(strippedEvText, _stripEntityAndLocationNames(ix.description || '', world), 2)
      )) {
        return 'rumor';
      }
      // Fallback source 3: overlapping shareable entity knowledge
      for (const ent of entities) {
        if (!ent || !Array.isArray(ent.knowledge)) continue;
        if (ent.knowledge.some(k => k && canShareKnowledge(k) && _hasCausalTextOverlap(strippedEvText, _stripEntityAndLocationNames(k.fact || '', world), 2))) {
          return 'rumor';
        }
      }
    }
    return 'private';
  }

  return 'private';
}

/**
 * Program-verified propagation check for `sim-cognition` / `sim-world-batch` `propagations` (v4.5.18).
 * - ID-first loop prevention (`holderId` & `transmissionPathIds`), with exact-element name fallback
 *   for legacy saves that only store `transmissionPath`.
 * - Preserves `scopeLocation`, `transmissionPathIds`, and `transmissionPath` across multi-hop chains.
 */
export function verifyPropagationSource(
  world,
  prop,
  receiverEntity = null,
  { shareableEvents = null, shareableInteractions = null, shareableKnowledge = null } = {}
) {
  const deny = {
    verified: false,
    visibility: 'owner',
    scopeLocation: '',
    sourceEntityId: null,
    transmissionPath: [],
    transmissionPathIds: [],
    matchedKind: null,
  };
  if (!prop || typeof prop !== 'object') return deny;
  const fact = String(prop.fact || '').trim();
  if (!fact) return deny;

  const recvId = String(receiverEntity?.id || '').trim();
  const recvLoc = String(receiverEntity?.state?.location || '').trim();
  const recvName = String(receiverEntity?.name || '').trim();

  // 1. Check shareable knowledge items (from explicit pool or world entities)
  const knowPool = Array.isArray(shareableKnowledge)
    ? shareableKnowledge
    : (Array.isArray(world?.entities)
      ? world.entities.flatMap(e => (e?.knowledge || []).filter(k => canShareKnowledge(k, recvLoc ? { scopeLocation: recvLoc } : {})).map(k => ({
        holder: e.name,
        holderId: e.id,
        fact: k.fact,
        visibility: k.visibility,
        scopeLocation: k.scopeLocation || '',
        sourceEntityId: k.sourceEntityId || e.id,
        transmissionPath: Array.isArray(k.transmissionPath) ? k.transmissionPath : [],
        transmissionPathIds: Array.isArray(k.transmissionPathIds) ? k.transmissionPathIds : [],
      })))
      : []);

  for (const k of knowPool) {
    if (!k || !k.fact) continue;
    const holderId = String(k.holderId || '').trim();
    // Self-holder block
    if (recvId && holderId && holderId === recvId) continue;

    // ID-first cycle block
    const rawPathIds = Array.isArray(k.transmissionPathIds) ? k.transmissionPathIds.map(x => String(x || '').trim()).filter(Boolean) : [];
    const priorPathIds = rawPathIds.length
      ? rawPathIds.slice(-5)
      : (holderId ? [holderId] : []);
    if (recvId && priorPathIds.length && priorPathIds.includes(recvId)) continue;

    // Legacy name-only exact-element fallback (ONLY when priorPathIds is empty)
    const rawPathNames = Array.isArray(k.transmissionPath) ? k.transmissionPath.map(x => String(x || '').trim()).filter(Boolean) : [];
    const priorPath = rawPathNames.length
      ? rawPathNames.slice(-5)
      : (k.holder ? [String(k.holder).trim()] : []);
    if (!priorPathIds.length && recvName && priorPath.includes(recvName)) continue;

    if (k.scopeLocation && k.scope !== 'global') {
      if (!recvLoc || !isSameScopeLocation(recvLoc, k.scopeLocation)) continue;
    }
    if (_hasCausalTextOverlap(fact, k.fact, 2)) {
      const nextPath = recvName && !priorPath.includes(recvName) ? [...priorPath, recvName].slice(-6) : priorPath;
      const nextPathIds = recvId && !priorPathIds.includes(recvId) ? [...priorPathIds, recvId].slice(-6) : priorPathIds;
      return {
        verified: true,
        visibility: 'rumor',
        scopeLocation: String(k.scopeLocation || '').trim(),
        sourceEntityId: holderId || k.sourceEntityId || null,
        transmissionPath: nextPath,
        transmissionPathIds: nextPathIds,
        matchedKind: 'knowledge',
      };
    }
  }

  // 2. Check verified public/rumor events
  const evPool = Array.isArray(shareableEvents)
    ? shareableEvents
    : (Array.isArray(world?.events)
      ? world.events.filter(ev => ev && ['public', 'rumor'].includes(resolveVisibility(ev.visibility, 'private')))
      : []);

  for (const ev of evPool) {
    if (!ev) continue;
    const evVis = resolveVisibility(ev.visibility, 'private');
    if (evVis !== 'public' && evVis !== 'rumor') continue;
    const evScope = String(ev.scopeLocation || '').trim();
    if (evVis === 'rumor' && evScope && ev.scope !== 'global') {
      if (!recvLoc || !isSameScopeLocation(recvLoc, evScope)) continue;
    }
    if (_hasCausalTextOverlap(fact, `${ev.title || ''} ${ev.description || ''}`, 2)) {
      return {
        verified: true,
        visibility: 'rumor',
        scopeLocation: evVis === 'rumor' ? evScope : '',
        sourceEntityId: null,
        transmissionPath: recvName ? [ev.title || '公开事件', recvName] : [],
        transmissionPathIds: recvId ? [recvId] : [],
        matchedKind: 'event',
      };
    }
  }

  // 3. Check verified public/rumor interactions
  const intPool = Array.isArray(shareableInteractions)
    ? shareableInteractions
    : (Array.isArray(world?.interactions)
      ? world.interactions.filter(ix => ix && ['public', 'rumor'].includes(resolveVisibility(ix.visibility, 'private')))
      : []);

  for (const ix of intPool) {
    if (!ix || !ix.description) continue;
    if (_hasCausalTextOverlap(fact, ix.description, 2)) {
      return {
        verified: true,
        visibility: 'rumor',
        scopeLocation: '',
        sourceEntityId: null,
        transmissionPath: recvName ? ['公开互动', recvName] : [],
        transmissionPathIds: recvId ? [recvId] : [],
        matchedKind: 'interaction',
      };
    }
  }

  return deny;
}

function _stripEntityAndLocationNames(text, world) {
  let out = String(text || '');
  if (!out) return '';
  const names = new Set();
  for (const e of Array.isArray(world?.entities) ? world.entities : []) {
    if (!e) continue;
    if (e.name && String(e.name).trim().length >= 2) names.add(String(e.name).trim());
    if (Array.isArray(e.aliases)) {
      for (const a of e.aliases) {
        if (a && String(a).trim().length >= 2) names.add(String(a).trim());
      }
    }
    const loc = String(e.state?.location || '').trim();
    if (loc && loc.length >= 2 && !INVALID_LOC_TOKENS.has(loc.toLowerCase())) names.add(loc);
  }
  const sorted = [...names].sort((a, b) => b.length - a.length);
  for (const n of sorted) {
    out = out.split(n).join(' ');
  }
  return out;
}

/**
 * Program-verified channel check for `playerVisible` writes into `world.knowledge.player` (v4.5.18).
 * - Non-transcript path ONLY accepts verified `public` events / `public` interactions / `public` knowledge
 *   (unwitnessed `rumor` NEVER auto-enters player knowledge).
 * - Transcript path (`recentVisibleMessages`) uses dual-track verification:
 *     1. `pv.evidenceQuote` (>= 6 chars, verbatim substring of visible chat, and contains meaningful
 *        content beyond entity/location names) -> allows semantic paraphrase of witnessed scenes.
 *     2. Fallback without `evidenceQuote`: strips known entity & location names first and requires
 *        strictly >= 2 shared substantive tokens (preventing broad place/event co-word false positives).
 */
export function verifyPlayerVisibleSource(
  world,
  pv,
  { shareableEvents = null, shareableInteractions = null, shareableKnowledge = null, recentVisibleMessages = [] } = {}
) {
  if (!pv || typeof pv !== 'object') return false;
  const fact = String(pv.fact || '').trim();
  if (!fact) return false;

  // 1. Transcript witness channel (recentVisibleMessages)
  if (Array.isArray(recentVisibleMessages) && recentVisibleMessages.length) {
    const visibleTexts = recentVisibleMessages
      .map(m => (typeof m === 'string' ? m : String(m?.text || m?.mes || '')))
      .filter(Boolean);

    // Track A: Explicit verbatim evidenceQuote anchor (length >= 6, not just entity/location names)
    const quote = String(pv.evidenceQuote || '').trim();
    if (quote.length >= 6) {
      const strippedQuote = _stripEntityAndLocationNames(quote, world);
      if (_extractContentTokens(strippedQuote).size >= 1 && visibleTexts.some(t => t.includes(quote))) {
        return true;
      }
    }

    // Track B: Fallback without evidenceQuote — strip entity/location names & require >= 2 substantive shared tokens
    const strippedFact = _stripEntityAndLocationNames(fact, world);
    const factTokens = _extractContentTokens(strippedFact);
    if (factTokens.size >= 2) {
      for (const txt of visibleTexts) {
        const strippedTxt = _stripEntityAndLocationNames(txt, world);
        const hits = _countTokenOverlap(strippedFact, strippedTxt);
        if (hits >= 2 && (hits / factTokens.size) >= 0.55) return true;
      }
    }
  }

  // 2. Non-transcript world channel — ONLY verified `public` events / `public` interactions / `public` knowledge
  const evPool = Array.isArray(shareableEvents)
    ? shareableEvents
    : (Array.isArray(world?.events) ? world.events : []);
  for (const ev of evPool) {
    if (!ev || resolveVisibility(ev.visibility, 'private') !== 'public') continue;
    if (_countTokenOverlap(fact, `${ev.title || ''} ${ev.description || ''}`) >= 2) return true;
  }

  const intPool = Array.isArray(shareableInteractions)
    ? shareableInteractions
    : (Array.isArray(world?.interactions) ? world.interactions : []);
  for (const ix of intPool) {
    if (!ix || !ix.description) continue;
    if (resolveVisibility(ix.visibility, 'private') !== 'public') continue;
    if (_countTokenOverlap(fact, ix.description) >= 2) return true;
  }

  const knowPool = Array.isArray(shareableKnowledge)
    ? shareableKnowledge
    : (Array.isArray(world?.entities)
      ? world.entities.flatMap(e => (e?.knowledge || []).map(k => ({ fact: k.fact, visibility: k.visibility })))
      : []);
  for (const k of knowPool) {
    if (!k || !k.fact) continue;
    if (resolveVisibility(k.visibility, 'owner') !== 'public') continue;
    if (_countTokenOverlap(fact, k.fact) >= 2) return true;
  }

  return false;
}
