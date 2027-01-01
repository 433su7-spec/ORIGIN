import assert from 'node:assert/strict';
import { installStMock } from './_mock-env.mjs';

installStMock({
  chat: [
    { is_user: true, name: '玩家', mes: '今天王都庆典人山人海，大家都在广场看烟花。' },
  ],
});

const store = await import('../core/store.js');
const eng = await import('../core/engine.js');
const cog = await import('../core/cognition.js');
const ka = await import('../core/knowledge-access.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

await test('1. [Invariant 1] Public event elevation blocked vs structured/program-authorized public preserved (real state write)', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.api.baseUrl = 'http://127.0.0.1:9999/v1';
  s.api.model = 'mock-model';
  s.batch = { mode: 'world', worldLayerBatch: false };

  w.entities = [
    { id: 'org_royal', name: '王室议会', kind: 'organization', status: 'active', visibility: 'public', state: { location: '王宫广场', publicGoal: '筹办王都庆典' }, provenance: {} },
    { id: 'e_lx', name: '林夕', kind: 'character', status: 'active', visibility: 'public', state: { location: '王宫广场', doing: '观礼' }, provenance: {} },
  ];
  w.events = [
    { id: 'ev_fest_pub', title: '王都庆典', description: '王都庆典在中央广场举行，贵族参加烟花表演', visibility: 'public', status: 'active' },
  ];
  w.plans = [
    { id: 'pl_royal_fest', ownerId: 'org_royal', owner: '王室议会', title: '王都庆典烟花筹办计划', status: 'active', visibility: 'public' },
  ];
  w.knowledge = { world: [], player: [] };
  w.delayedQueue = [];

  // Negative + Positive in real engine.reasonModules(['events']) write-back
  globalThis.fetch = async () => {
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      summary: 'ok',
      events: [
        {
          title: '王都庆典附近发生秘密政变',
          description: '贵族趁烟花表演发动政变夺权',
          visibility: 'public',
          narrativeLevel: 'inject',
          parentEventId: 'ev_fest_pub',
          verifiedPublicBasis: true,
          participants: ['林夕'],
        },
        {
          title: '王室议会宣布庆典烟花正式启幕',
          description: '王都庆典烟花表演按计划开始',
          visibility: 'public',
          narrativeLevel: 'inject',
          planId: 'pl_royal_fest',
          participants: ['王室议会'],
        },
      ],
      delayedEvents: [],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await eng.reasonModules(['events'], { force: true, timeScale: 'scene' });

  const wAfter = store.getWorld();
  const coupEv = wAfter.events.find(e => e.title === '王都庆典附近发生秘密政变');
  assert.ok(coupEv, 'coup event persisted in world.events');
  assert.equal(coupEv.visibility, 'private', 'NEGATIVE: coup piggybacking on public festival MUST land as private');
  assert.equal(coupEv.narrativeLevel, 'db_only', 'NEGATIVE: downgraded event MUST clamp narrativeLevel to db_only');
  assert.equal(wAfter.knowledge.player.some(k => k.fact.includes('秘密政变')), false, 'NEGATIVE: coup MUST NOT leak into world.knowledge.player');

  const paradeEv = wAfter.events.find(e => e.title === '王室议会宣布庆典烟花正式启幕');
  assert.ok(paradeEv, 'structured public org plan event persisted');
  assert.equal(paradeEv.visibility, 'public', 'POSITIVE: structured public org planId event lands as public');
  assert.equal(
    ka.resolveModelEventVisibility(wAfter, { title: '程序授权公开事件', visibility: 'public' }, { programAuthorizedVisibility: 'public' }),
    'public',
    'POSITIVE: caller-controlled programAuthorizedVisibility grants public'
  );
});

await test('2. [Invariant 2] A->B->C multi-hop with scopeLocation & transmissionPathIds vs A->B->A cycle block & cross-location block', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.batch = { mode: 'world', worldLayerBatch: false };

  w.entities = [
    { id: 'e_a', name: '林夕', kind: 'character', status: 'active', visibility: 'public', state: { location: '酒馆' }, knowledge: [
      { id: 'k_tavern', fact: '酒馆掌柜今晚私藏走私账本', certainty: 'rumor', visibility: 'rumor', scopeLocation: '酒馆', transmissionPath: ['林夕'], transmissionPathIds: ['e_a'] },
    ], provenance: {} },
    { id: 'e_b', name: '周明', kind: 'character', status: 'active', visibility: 'public', state: { location: '酒馆' }, knowledge: [], provenance: {} },
    { id: 'e_c', name: '王强', kind: 'character', status: 'active', visibility: 'public', state: { location: '酒馆' }, knowledge: [], provenance: {} },
    { id: 'e_d', name: '陈远', kind: 'character', status: 'active', visibility: 'public', state: { location: '北城门' }, knowledge: [], provenance: {} },
  ];
  w.events = [];
  w.interactions = [];

  // Hop 1: A -> B (verified scoped rumor)
  const vAB = ka.verifyPropagationSource(w, { fact: '酒馆掌柜今晚私藏走私账本' }, w.entities[1]);
  assert.equal(vAB.verified, true, 'A->B in same scopeLocation must verify');
  assert.equal(vAB.scopeLocation, '酒馆');
  assert.deepEqual(vAB.transmissionPathIds, ['e_a', 'e_b']);
  cog.recordEntityKnowledge(w.entities[1], {
    fact: '酒馆掌柜今晚私藏走私账本',
    source: '听林夕说',
    sourceEntityId: vAB.sourceEntityId,
    transmissionPath: vAB.transmissionPath,
    transmissionPathIds: vAB.transmissionPathIds,
    certainty: 'rumor',
    visibility: vAB.visibility,
    scopeLocation: vAB.scopeLocation,
    allowRumor: true,
    floor: 1,
  });

  // Hop 2: B -> C (real state write) AND cross-location B -> D (blocked)
  w.entities[0].knowledge = []; // only B holds it now to test B->C and B->A cleanly
  const vBC = ka.verifyPropagationSource(w, { fact: '酒馆掌柜今晚私藏走私账本' }, w.entities[2]);
  assert.equal(vBC.verified, true, 'POSITIVE: B->C in same scopeLocation must verify');
  cog.recordEntityKnowledge(w.entities[2], {
    fact: '酒馆掌柜今晚私藏走私账本',
    source: '听周明说',
    sourceEntityId: vBC.sourceEntityId,
    transmissionPath: vBC.transmissionPath,
    transmissionPathIds: vBC.transmissionPathIds,
    certainty: 'rumor',
    visibility: vBC.visibility,
    scopeLocation: vBC.scopeLocation,
    allowRumor: true,
    floor: 2,
  });
  assert.equal(w.entities[2].knowledge.length, 1);
  assert.equal(w.entities[2].knowledge[0].visibility, 'rumor');
  assert.equal(w.entities[2].knowledge[0].scopeLocation, '酒馆');
  assert.deepEqual(w.entities[2].knowledge[0].transmissionPathIds, ['e_a', 'e_b', 'e_c']);
  assert.deepEqual(w.entities[2].knowledge[0].transmissionPath, ['林夕', '周明', '王强']);

  // Negative 1: B -> A cycle blocked by transmissionPathIds
  const vBA = ka.verifyPropagationSource(w, { fact: '酒馆掌柜今晚私藏走私账本' }, w.entities[0]);
  assert.equal(vBA.verified, false, 'NEGATIVE: B->A cycle MUST be blocked by transmissionPathIds');
  assert.equal(w.entities[0].knowledge.length, 0, 'A knowledge untouched');

  // Negative 2: Cross-location D blocked
  const vBD = ka.verifyPropagationSource(w, { fact: '酒馆掌柜今晚私藏走私账本' }, w.entities[3]);
  assert.equal(vBD.verified, false, 'NEGATIVE: cross-location D MUST be blocked');
  assert.equal(w.entities[3].knowledge.length, 0, 'D knowledge remains empty');

  // Negative 3: Legacy save without transmissionPathIds -> exact name match blocks cycle
  const legacyWorld = {
    entities: [
      { id: 'leg_a', name: '旧档林夕', kind: 'character', state: { location: '酒馆' }, knowledge: [] },
      { id: 'leg_b', name: '旧档周明', kind: 'character', state: { location: '酒馆' }, knowledge: [
        { id: 'k_leg', fact: '旧档酒馆传闻线索', certainty: 'rumor', visibility: 'rumor', transmissionPath: ['旧档林夕', '旧档周明'] },
      ] },
    ],
  };
  const vLegBack = ka.verifyPropagationSource(legacyWorld, { fact: '旧档酒馆传闻线索' }, legacyWorld.entities[0], {
    shareableKnowledge: [{ holder: '旧档周明', fact: '旧档酒馆传闻线索', visibility: 'rumor', transmissionPath: ['旧档林夕', '旧档周明'] }],
  });
  assert.equal(vLegBack.verified, false, 'NEGATIVE: legacy name-only transmissionPath MUST block cycle back to 旧档林夕');
});

await test('3. [Invariant 3] Player knowledge blocks unwitnessed rumor & place/event co-word false positives, allows real witness quote & public events', async () => {
  const w = store.getWorld();
  w.entities = [
    { id: 'e_p1', name: '林夕', kind: 'character', status: 'active', visibility: 'public', state: { location: '王都广场' }, knowledge: [
      { id: 'k_global_rumor', fact: '城南仓库藏着走私军火', certainty: 'rumor', visibility: 'rumor' },
    ] },
  ];
  w.events = [
    { id: 'ev_rum_only', title: '城南军火走私传闻', description: '坊间流言称城南仓库藏着走私军火', visibility: 'rumor' },
  ];
  w.interactions = [];
  w.knowledge = { world: [], player: [] };

  // Negative 1: Unwitnessed global rumor MUST NOT auto-enter player knowledge
  assert.equal(
    ka.verifyPlayerVisibleSource(w, { fact: '城南仓库藏着走私军火' }, { recentVisibleMessages: [{ role: 'assistant', text: '广场上风平浪静。' }] }),
    false,
    'NEGATIVE: unwitnessed global rumor MUST NOT enter world.knowledge.player'
  );

  // Negative 2: Chat only mentions festival crowd; model claims coup -> MUST NOT enter player knowledge
  assert.equal(
    ka.verifyPlayerVisibleSource(w, { fact: '王都庆典背后有人密谋政变' }, {
      recentVisibleMessages: [{ role: 'assistant', text: '今天王都庆典人山人海，大家都在王都广场看烟花。' }],
    }),
    false,
    'NEGATIVE: co-occurring place/event words MUST NOT trigger false player witness'
  );

  // Positive 1: Semantic paraphrase backed by verbatim evidenceQuote (>= 6 chars) from visible chat
  assert.equal(
    ka.verifyPlayerVisibleSource(w, {
      fact: '王宫发生了武装政变',
      evidenceQuote: '卫兵突然倒戈，王宫大门被攻破',
    }, {
      recentVisibleMessages: [{ role: 'assistant', text: '火光冲天，卫兵突然倒戈，王宫大门被攻破，人群四散奔逃。' }],
    }),
    true,
    'POSITIVE: verbatim evidenceQuote from visible chat allows semantic witness fact'
  );

  // Positive 2: Verified public event enters player knowledge cleanly
  w.events.push({ id: 'ev_real_pub', title: '王都宵禁令', description: '市政厅正式颁布今晚全城宵禁令', visibility: 'public' });
  assert.equal(
    ka.verifyPlayerVisibleSource(w, { fact: '市政厅颁布今晚全城宵禁令' }, {}),
    true,
    'POSITIVE: verified public event enters player knowledge'
  );
});

await test('4. [Invariant 4] NPC inferred+owner autonomy preserved & stateVisibility=local strictly enforces scopeLocations', async () => {
  const lx = { id: 'e_lx', name: '林夕', kind: 'character', status: 'active', visibility: 'public', stateVisibility: 'local', state: { location: 'A楼1层办公室', doing: '在办公室秘密开会', publicGoal: '内部复盘' }, knowledge: [] };
  const zm = { id: 'e_zm', name: '周明', kind: 'character', status: 'active', visibility: 'public', state: { location: '广场' }, knowledge: [] };
  const w = { entities: [lx, zm], npcTheaterLogs: [] };

  // NPC autonomous inference writes cleanly as owner, invisible to others
  const added = cog.recordEntityKnowledge(lx, { fact: '周明可能在隐瞒账本去向', source: '个人推测', certainty: 'inferred' });
  assert.equal(added, true);
  assert.equal(lx.knowledge[0].visibility, 'owner');
  assert.equal(lx.knowledge[0].certainty, 'inferred');
  assert.equal(ka.canEntityKnow(lx, lx.knowledge[0], { holderId: lx.id }), true);
  assert.equal(ka.canEntityKnow(zm, lx.knowledge[0], { holderId: lx.id }), false);
  assert.equal(ka.canShareKnowledge(lx.knowledge[0]), false);

  // stateVisibility=local on a public entity: blocked without matching scopeLocations, allowed with matching scopeLocations
  const projNoScope = ka.projectEntitiesForWorldModule(w, [lx], { fields: ['name', 'kind', 'doing', 'location'] });
  assert.equal(projNoScope.length, 1, 'public entity identity stays visible');
  assert.equal(projNoScope[0].doing, undefined, 'NEGATIVE: stateVisibility=local without scope MUST withhold doing');
  assert.equal(projNoScope[0].location, undefined, 'NEGATIVE: stateVisibility=local without scope MUST withhold location');

  const projMatchScope = ka.projectEntitiesForWorldModule(w, [lx], { fields: ['name', 'kind', 'doing', 'location'], scopeLocations: ['A栋一楼办公室'] });
  assert.equal(projMatchScope[0].doing, '在办公室秘密开会', 'POSITIVE: matching scopeLocations exposes local doing');
  assert.equal(projMatchScope[0].location, 'A楼1层办公室', 'POSITIVE: matching scopeLocations exposes local location');
});

await test('5. [Invariant 5] Legacy save migration preserves all records & legacy name-only transmissionPath stays compatible', async () => {
  const legacy = store.normalizeWorld({
    schema: 4,
    version: '4.5.0',
    entities: [
      {
        id: 'e_old1', name: '旧林夕', kind: 'character', status: 'active', state: { location: '茶馆' },
        knowledge: [
          { id: 'k_old_r', fact: '茶馆后院藏有密信', certainty: 'rumor', visibility: 'rumor', transmissionPath: ['旧林夕'] },
          { id: 'k_old_u', fact: '未标注旧记忆', certainty: 'observed' },
        ],
      },
      { id: 'e_old2', name: '旧周明', kind: 'character', status: 'active', state: { location: '茶馆' }, knowledge: [] },
    ],
    plans: [{ id: 'p_old1', ownerId: 'e_old1', owner: '旧林夕', title: '旧计划', status: 'active' }],
  });
  assert.equal(legacy.entities[0].knowledge.length, 2, 'zero data deletion');
  assert.equal(legacy.entities[0].knowledge[1].visibility, 'owner');
  assert.equal(legacy.plans[0].visibility, 'private');

  // Legacy rumor without transmissionPathIds still propagates cleanly to 旧周明 and gets upgraded with transmissionPathIds
  const vNext = ka.verifyPropagationSource(legacy, { fact: '茶馆后院藏有密信' }, legacy.entities[1]);
  assert.equal(vNext.verified, true, 'legacy rumor propagates cleanly to new recipient');
  assert.deepEqual(vNext.transmissionPathIds, ['e_old1', 'e_old2']);
});

await test('6. [Invariant 6] Rumor structured parentEventId & stripped-name fallback allow real rumors, block entity/location co-word laundering', async () => {
  const w = {
    entities: [
      { id: 'e_lx', name: '林夕', aliases: ['林掌柜'], kind: 'character', status: 'active', visibility: 'public', state: { location: '青石酒馆' }, knowledge: [] },
      { id: 'e_hid', name: '暗影首领', kind: 'character', status: 'active', visibility: 'private', state: { location: '地窖' }, knowledge: [] },
    ],
    events: [
      { id: 'ev_pub_tavern', title: '青石酒馆税契风波', description: '林夕在青石酒馆当众质疑商队税契造假，引发众人围观议论', visibility: 'public', status: 'active' },
      { id: 'ev_cancelled', title: '已作废的码头封锁', description: '码头封锁传闻已被辟谣', visibility: 'rumor', status: 'debunked' },
    ],
    interactions: [
      { id: 'ix_pub_1', description: '林夕在青石酒馆高声斥责黑市商贩短斤缺两', visibility: 'public' },
    ],
  };

  // POSITIVE 1: valid public/rumor parentEventId directly authorizes rumor without needing 2-word text overlap
  assert.equal(
    ka.resolveModelEventVisibility(w, {
      title: '坊间议论商路或将受阻',
      description: '茶客私下猜测近日商队往来会变紧张',
      visibility: 'rumor',
      parentEventId: 'ev_pub_tavern',
    }, { resolvedParticipantIds: ['e_lx'] }),
    'rumor',
    'POSITIVE: valid public parentEventId directly authorizes rumor'
  );

  // POSITIVE 2: without parentEventId, substantive overlap remaining after stripping entity & location names allows rumor
  assert.equal(
    ka.resolveModelEventVisibility(w, {
      title: '商队税契造假传闻扩散',
      description: '街坊私下议论商队税契造假风波愈演愈烈',
      visibility: 'rumor',
    }, { resolvedParticipantIds: ['e_lx'] }),
    'rumor',
    'POSITIVE: substantive overlap after stripping entity/location names authorizes rumor fallback'
  );

  // NEGATIVE 1: secret event sharing ONLY entity name + location name ("林夕" + "青石酒馆") MUST NOT be laundered into rumor
  assert.equal(
    ka.resolveModelEventVisibility(w, {
      title: '林夕在青石酒馆密室毒杀线人',
      description: '林夕于青石酒馆后院暗中销毁密信并灭口',
      visibility: 'rumor',
    }, { resolvedParticipantIds: ['e_lx'] }),
    'private',
    'NEGATIVE: entity+location co-word alone MUST NOT launder a secret event into rumor'
  );

  // NEGATIVE 2: debunked/cancelled parentEventId or all-hidden participants MUST fail closed to private
  assert.equal(
    ka.resolveModelEventVisibility(w, {
      title: '码头封锁流言再起',
      description: '传闻码头即将封锁',
      visibility: 'rumor',
      parentEventId: 'ev_cancelled',
    }, { resolvedParticipantIds: ['e_lx'] }),
    'private',
    'NEGATIVE: debunked parentEventId MUST NOT authorize rumor'
  );
  assert.equal(
    ka.resolveModelEventVisibility(w, {
      title: '暗影密谋趁乱夺权',
      description: '暗影首领密令手下行动',
      visibility: 'rumor',
      parentEventId: 'ev_pub_tavern',
    }, { resolvedParticipantIds: ['e_hid'] }),
    'private',
    'NEGATIVE: all-hidden participants MUST stay private even with valid parentEventId'
  );
});

console.log(`\nbaseline-invariants.test.mjs: ${passed}/${passed} passed.`);
