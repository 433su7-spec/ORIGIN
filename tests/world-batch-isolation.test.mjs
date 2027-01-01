import assert from 'node:assert/strict';
import { installStMock } from './_mock-env.mjs';

const ctx = installStMock({
  chat: [{ is_user: true, name: '玩家', mes: '林夕、周明和王强都在书房。' }],
});

const store = await import('../core/store.js');
const eng = await import('../core/engine.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

await test('1. Default batch mode does NOT degrade on migrated owner knowledge (redline); strictIsolation=true splits secret holders', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.api.baseUrl = 'http://127.0.0.1:9999/v1';
  s.api.model = 'mock-model';
  w.commitments = [];
  w.plans = [];
  w.entities = [
    { id: 'e1', name: '林夕', kind: 'character', status: 'active', isCore: true, state: { location: '书房', privateGoal: '暗查账本' }, identity: { isCore: true }, knowledge: [{ id: 'k1', fact: '保险柜密码0419', certainty: 'observed', visibility: 'owner' }] },
    { id: 'e2', name: '周明', kind: 'character', status: 'active', isCore: true, state: { location: '书房' }, identity: { isCore: true }, knowledge: [{ id: 'k2', fact: '今日晴天', certainty: 'observed', visibility: 'public' }] },
    { id: 'e3', name: '王强', kind: 'character', status: 'active', isCore: true, state: { location: '书房' }, identity: { isCore: true }, knowledge: [{ id: 'k3', fact: '门外有车', certainty: 'observed', visibility: 'public' }] },
  ];

  // Mode A: Default batch mode (strictIsolation = false) -> MUST remain 1 call!
  s.tokenSaving.strictIsolation = false;
  s.tokenSaving.strictPrivateIsolation = false;
  const estDefault = eng.estimateWorldSimCalls(w, { modules: ['people'] });
  const capDefault = [];
  globalThis.fetch = async (_u, init) => {
    const req = JSON.parse(init?.body || '{}');
    capDefault.push(JSON.parse((req.messages || []).find(m => m.role === 'user')?.content || '{}'));
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'ok', updates: [] }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await eng.reasonModules(['people'], { force: true, timeScale: 'scene' });
  assert.equal(capDefault.length, 1, 'default batch mode MUST stay 1 API call even with owner knowledge & privateGoal');
  assert.equal(estDefault.baseCalls, 1);

  // Mode B: Strict isolation mode (strictIsolation = true) -> Linxi split to solo, Zhouming+Wangqiang batched = 2 calls!
  s.tokenSaving.strictIsolation = true;
  s.tokenSaving.strictPrivateIsolation = true;
  const estStrict = eng.estimateWorldSimCalls(w, { modules: ['people'] });
  const capStrict = [];
  globalThis.fetch = async (_u, init) => {
    const req = JSON.parse(init?.body || '{}');
    capStrict.push(JSON.parse((req.messages || []).find(m => m.role === 'user')?.content || '{}'));
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'ok', updates: [] }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await eng.reasonModules(['people'], { force: true, timeScale: 'scene' });
  assert.equal(capStrict.length, 2, 'strictIsolation=true must physically split secret-bearing Linxi from Zhouming+Wangqiang');
  assert.equal(estStrict.baseCalls, 2);
  const zwBatch = capStrict.find(p => p.entities.length === 2);
  assert.ok(!JSON.stringify(zwBatch).includes('0419') && !JSON.stringify(zwBatch).includes('暗查账本'));
});

await test('2. sim-world-batch & sim-plans NEVER leak private plans, owner knowledge, or private interactions', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.batch = { mode: 'world', worldLayerBatch: true };
  s.tokenSaving.strictIsolation = false;
  s.tokenSaving.strictPrivateIsolation = false;

  w.entities = [
    { id: 'e1', name: '林夕', kind: 'character', status: 'active', isCore: true, state: { location: '书房' }, identity: { isCore: true }, knowledge: [
      { id: 'k_own', fact: '绝密地下金库口令', certainty: 'observed', visibility: 'owner' },
      { id: 'k_pub', fact: '今晚停水通告', certainty: 'observed', visibility: 'public' },
    ] },
    { id: 'e2', name: '周明', kind: 'character', status: 'active', isCore: true, state: { location: '码头' }, identity: { isCore: true }, knowledge: [] },
  ];
  w.plans = [
    { id: 'pl_priv', ownerId: 'e1', owner: '林夕', title: '深夜潜入销毁账本', status: 'active', visibility: 'private' },
    { id: 'pl_pub', ownerId: 'e1', owner: '林夕', title: '筹备周年慈善晚宴', status: 'active', visibility: 'public' },
  ];
  w.interactions = [
    { participants: ['林夕', '周明'], description: '绝密私下交易', visibility: 'private' },
    { participants: ['林夕', '周明'], description: '双人私密密谈', visibility: 'participants' },
    { participants: ['林夕', '周明'], description: '301室局部暗号交接', visibility: 'local' },
    { participants: ['林夕', '周明'], description: '在礼堂公开握手', visibility: 'public' },
  ];
  w.events = [{ id: 'ev1', title: '港口封锁公告', visibility: 'public' }];

  const captured = [];
  globalThis.fetch = async (_u, init) => {
    const req = JSON.parse(init?.body || '{}');
    captured.push(JSON.parse((req.messages || []).find(m => m.role === 'user')?.content || '{}'));
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'ok' }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  await eng.reasonModules(['plans', 'cognition'], { force: true, timeScale: 'scene' });
  assert.ok(captured.length >= 1);
  const fullDump = JSON.stringify(captured);
  // v4.5.20: World-ledger sim-plans can read active normal entities' private plans to advance them (preserving visibility:'private'),
  // while cognition/shareableKnowledge/recentInteractions MUST NEVER leak owner knowledge or private/participants/local interactions.
  const plansPayload = captured.find(c => Array.isArray(c?.plans) || Array.isArray(c?.plans?.openPlans));
  const plansOpen = Array.isArray(plansPayload?.plans) ? plansPayload.plans : (plansPayload?.plans?.openPlans || []);
  const privPlanInLedger = plansOpen.find(p => p.title === '深夜潜入销毁账本');
  assert.ok(privPlanInLedger && privPlanInLedger.visibility === 'private', 'world-ledger sim-plans may advance normal entity private plan while preserving visibility:private');
  const cogPayload = captured.find(c => c?.cognition || c?.rumorOrPublicEvents || c?.shareableKnowledge);
  const cogDump = JSON.stringify(cogPayload?.cognition || cogPayload || {});
  assert.ok(!cogDump.includes('深夜潜入销毁账本'), 'private plan MUST NOT leak into cognition module');
  assert.ok(!fullDump.includes('绝密地下金库口令'), 'owner knowledge MUST NOT leak into bShareableKnow / shareableKnowledge');
  assert.ok(!fullDump.includes('绝密私下交易'), 'private interaction MUST NOT leak into recentInteractions');
  assert.ok(!fullDump.includes('双人私密密谈'), 'participants interaction MUST NOT leak into global cognition recentInteractions');
  assert.ok(!fullDump.includes('301室局部暗号交接'), 'local interaction MUST NOT leak into global cognition recentInteractions');
  assert.ok(fullDump.includes('筹备周年慈善晚宴'), 'public plan should remain visible');
  assert.ok(fullDump.includes('今晚停水通告'), 'public knowledge should remain shareable');
});

await test('3. [v4.5.15 P1-1 & P1-3] Untagged model-inference interactions & private/unseen NPCs NEVER leak into sim-world-batch/sim-events/sim-plans/sim-cognition', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.batch = { mode: 'world', worldLayerBatch: false }; // test independent sim-plans, sim-events, sim-cognition paths
  s.tokenSaving.strictIsolation = false;
  s.tokenSaving.strictPrivateIsolation = false;

  w.entities = [
    { id: 'e_pub', name: '公开林夕', kind: 'character', status: 'active', visibility: 'public', state: { location: '中心广场', doing: '公开演讲', publicGoal: '组织庆典' }, knowledge: [{ id: 'kp1', fact: '庆典通知', certainty: 'observed', visibility: 'public' }] },
    { id: 'e_priv', name: '隐秘刺客', kind: 'character', status: 'active', visibility: 'private', state: { location: '地下暗道', doing: '擦拭匕首', publicGoal: '潜伏待命' }, knowledge: [] },
    { id: 'e_unseen', name: '未现身线人', kind: 'character', status: 'active', state: { location: '码头密室', doing: '整理密电', publicGoal: '收集情报' }, knowledge: [] },
    { id: 'e_local', name: '局部守卫', kind: 'character', status: 'active', visibility: 'local', state: { location: 'A座三楼301室', doing: '看守保险箱', publicGoal: '值守' }, knowledge: [] },
  ];
  w.npcTheaterLogs = [
    { entityId: 'e_unseen', entityName: '未现身线人', visibility: 'unseen', worldVisibility: 'private', summary: '暗中活动' },
  ];
  w.interactions = [
    { id: 'ix_untagged', participants: ['公开林夕'], description: '未标注可见性的模型推断私密动作', source: 'model-inference', certainty: 'inferred' },
    { id: 'ix_pub', participants: ['公开林夕'], description: '在广场公开发表声明', source: 'manual', certainty: 'observed', visibility: 'public' },
  ];
  w.events = [
    { id: 'ev_pub1', title: '广场庆典公告', visibility: 'public' },
    { id: 'ev_rumor_loc', title: '密室局部流言', visibility: 'rumor', scopeLocation: '码头密室' },
  ];
  w.plans = [{ id: 'pl_pub1', ownerId: 'e_pub', owner: '公开林夕', title: '公开筹备方案', status: 'active', visibility: 'public' }];

  const capturedByTag = [];
  globalThis.fetch = async (_u, init) => {
    const req = JSON.parse(init?.body || '{}');
    const userPayload = (req.messages || []).find(m => m.role === 'user')?.content || '{}';
    capturedByTag.push(userPayload);
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      summary: 'ok',
      newPlans: [{ owner: '公开林夕', title: '模型自提公开计划', nextStep: '测试', visibility: 'public' }],
      events: [],
      propagations: [],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  await eng.reasonModules(['plans', 'events', 'cognition'], { force: true, timeScale: 'scene' });
  assert.ok(capturedByTag.length >= 3, 'all 3 independent world modules should have run');
  const dump = capturedByTag.join('\n');
  assert.ok(!dump.includes('隐秘刺客') && !dump.includes('地下暗道') && !dump.includes('擦拭匕首'), 'private NPC MUST NOT enter sim-plans/sim-events/sim-cognition');
  assert.ok(!dump.includes('未现身线人') && !dump.includes('码头密室') && !dump.includes('整理密电'), 'unseen theater-log NPC MUST NOT enter world modules');
  assert.ok(!dump.includes('局部守卫') && !dump.includes('看守保险箱'), 'out-of-scope local NPC MUST NOT enter global world modules');
  assert.ok(!dump.includes('未标注可见性的模型推断私密动作'), 'untagged model-inference interaction MUST fail-closed and not enter cognition');
  assert.ok(!dump.includes('密室局部流言'), 'scoped rumor event MUST NOT enter global events/cognition');
  assert.ok(dump.includes('公开林夕') && dump.includes('在广场公开发表声明'), 'verified public NPC and public interaction should remain visible');

  // Verify model-proposed newPlans with visibility:'public' without publicEventId downgraded to private!
  const createdPlan = store.getWorld().plans.find(p => p.title === '模型自提公开计划');
  assert.ok(createdPlan, 'newPlan should be created');
  assert.equal(createdPlan.visibility, 'private', 'model-proposed public plan without verified public basis MUST downgrade to private');
});

await test('4. [v4.5.15 E2E] Model people write-back sets model-inference interaction to private & blocks forged public knowledge; sim-world-batch excludes private/unseen NPCs', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.batch = { mode: 'world', worldLayerBatch: true };
  s.tokenSaving.strictIsolation = false;
  s.tokenSaving.strictPrivateIsolation = false;

  w.entities = [
    { id: 'e_a', name: '林夕', kind: 'character', status: 'active', visibility: 'public', isCore: true, state: { location: '书房', doing: '查阅档案', publicGoal: '整理公开资料' }, identity: { isCore: true }, knowledge: [] },
    { id: 'e_hid', name: '暗影探子', kind: 'character', status: 'active', visibility: 'private', state: { location: '阁楼夹层', doing: '窃听', publicGoal: '秘密监视' }, knowledge: [] },
  ];
  w.interactions = [];
  w.events = [{ id: 'ev_pub_wb', title: '市政公告', visibility: 'public' }];
  w.plans = [];
  w.npcTheaterLogs = [];

  // Step 1: people channel returns eventNote + forged public knowledge + model-proposed public plan
  globalThis.fetch = async () => {
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      summary: 'ok',
      updates: [{
        name: '林夕',
        state: { doing: '秘密转移文件' },
        event: '林夕独自在书房烧毁了密信',
        plans: [{ title: '暗中销毁证据', nextStep: '清理灰烬', status: 'active', progress: 10, visibility: 'public' }],
        knowledge: [{ fact: '密信中的接头人代号', source: '公开报道', certainty: 'observed', visibility: 'public' }],
      }],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await eng.reasonModules(['people'], { force: true, timeScale: 'scene' });
  const wAfter = store.getWorld();
  const infIx = wAfter.interactions.find(x => x.description === '林夕独自在书房烧毁了密信');
  assert.ok(infIx, 'model-inference interaction should be recorded');
  assert.equal(infIx.visibility, 'private', 'model-inference interaction MUST default to private');
  const lx = wAfter.entities.find(e => e.id === 'e_a');
  const forgedK = lx.knowledge.find(k => k.fact === '密信中的接头人代号');
  assert.ok(forgedK, 'knowledge should be recorded');
  assert.equal(forgedK.visibility, 'owner', 'model-forged public knowledge MUST land as owner');
  const modelPlan = wAfter.plans.find(p => p.title === '暗中销毁证据');
  assert.ok(modelPlan, 'plan should be recorded');
  assert.equal(modelPlan.visibility, 'private', 'model-proposed channel plan MUST NOT self-elevate to public');

  // Step 2: sim-world-batch MUST NOT leak that private interaction, forged knowledge, or private NPC 暗影探子
  const wbCaptured = [];
  globalThis.fetch = async (_u, init) => {
    const req = JSON.parse(init?.body || '{}');
    wbCaptured.push((req.messages || []).find(m => m.role === 'user')?.content || '{}');
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'ok' }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await eng.reasonModules(['plans', 'events', 'cognition'], { force: true, timeScale: 'scene' });
  assert.ok(wbCaptured.length >= 1, 'sim-world-batch should execute');
  const wbDump = wbCaptured.join('\n');
  assert.ok(!wbDump.includes('林夕独自在书房烧毁了密信'), 'private model-inference interaction MUST NOT leak into sim-world-batch');
  assert.ok(!wbDump.includes('密信中的接头人代号'), 'forged-public owner knowledge MUST NOT leak into sim-world-batch');
  assert.ok(!wbDump.includes('暗影探子') && !wbDump.includes('阁楼夹层') && !wbDump.includes('窃听'), 'private NPC MUST NOT leak into sim-world-batch');
});

await test('5. [v4.5.16 E2E] Model rumor knowledge, verifiedPublicBasis spoof, & unbacked public/delayed events ALL fail-closed', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.batch = { mode: 'world', worldLayerBatch: false };
  s.tokenSaving.strictIsolation = false;
  s.tokenSaving.strictPrivateIsolation = false;

  w.entities = [
    { id: 'e_lx2', name: '林夕', kind: 'character', status: 'active', isCore: true, state: { location: '书房', doing: '写信', publicGoal: '处理家务' }, identity: { isCore: true }, knowledge: [], provenance: {} },
  ];
  w.events = [];
  w.delayedQueue = [];
  w.plans = [];
  w.interactions = [];
  w.knowledge = { world: [], player: [] };

  // Step 1: people channel tries to self-elevate knowledge to rumor & plan with verifiedPublicBasis:true
  globalThis.fetch = async () => {
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      summary: 'ok',
      updates: [{
        name: '林夕',
        plans: [{ title: '伪造核验公开计划', nextStep: '测试', status: 'active', progress: 10, visibility: 'public', verifiedPublicBasis: true }],
        knowledge: [{ fact: '私密地下室坐标', source: '传闻', certainty: 'rumor', visibility: 'rumor' }],
      }],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await eng.reasonModules(['people'], { force: true, timeScale: 'scene' });
  const w1 = store.getWorld();
  const k1 = w1.entities[0].knowledge.find(k => k.fact === '私密地下室坐标');
  assert.equal(k1.visibility, 'owner', 'people channel model-claimed rumor MUST fail-closed to owner');
  const p1 = w1.plans.find(p => p.title === '伪造核验公开计划');
  assert.equal(p1.visibility, 'private', 'model-spoofed verifiedPublicBasis:true MUST fail-closed to private');

  // Step 2: events channel proposes unbacked public event (with narrativeLevel:inject) & unbacked public delayedEvent
  globalThis.fetch = async () => {
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      summary: 'ok',
      events: [{ title: '凭空伪造全城通告', description: '未经核验的公开声明', visibility: 'public', narrativeLevel: 'inject', participants: ['林夕'] }],
      delayedEvents: [{ title: '凭空伪造延迟通告', description: '明天公开爆发', visibility: 'public', delayTicks: 1, participants: ['林夕'] }],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await eng.reasonModules(['events'], { force: true, timeScale: 'scene' });
  const w2 = store.getWorld();
  const ev1 = w2.events.find(e => e.title === '凭空伪造全城通告');
  assert.ok(ev1, 'event should be saved');
  assert.equal(ev1.visibility, 'private', 'unbacked model-proposed public event MUST fail-closed to private');
  assert.equal(ev1.narrativeLevel, 'db_only', 'downgraded private event MUST NOT keep narrativeLevel:inject');
  assert.equal((w2.knowledge?.player || []).some(pk => pk.fact.includes('凭空伪造全城通告')), false, 'downgraded event MUST NOT leak into player knowledge');

  const dq1 = w2.delayedQueue.find(d => d.title === '凭空伪造延迟通告');
  assert.ok(dq1, 'delayed event should be queued');
  assert.equal(dq1.visibility, 'private', 'unbacked delayed event MUST be queued as private');
  assert.equal(dq1.authorizedVisibility, 'private', 'delayed event MUST lock authorizedVisibility at enqueue time');

  // Step 3: Even if someone tampers with raw dq1.visibility='public' before firing, processDelayedQueue inherits authorizedVisibility='private'!
  dq1.visibility = 'public';
  dq1.dueTick = w2.tick;
  globalThis.fetch = async () => {
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'ok', events: [], delayedEvents: [] }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await eng.reasonModules(['events'], { force: true, timeScale: 'day' });
  const firedEv = store.getWorld().events.find(e => e.title === '凭空伪造延迟通告');
  assert.ok(firedEv, 'delayed event should have fired');
  assert.equal(firedEv.visibility, 'private', 'fired delayed event MUST inherit authorizedVisibility=private');
  assert.equal(firedEv.narrativeLevel, 'db_only', 'fired private delayed event MUST NOT become inject');
});

await test('6. [v4.5.17 E2E] Verified rumor propagates across 2+ NPCs (A->B->C) via sim-cognition; ungrounded secrets blocked from NPC & player knowledge', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.batch = { mode: 'world', worldLayerBatch: false };
  s.tokenSaving.strictIsolation = false;
  s.tokenSaving.strictPrivateIsolation = false;

  w.entities = [
    { id: 'e_a', name: '林夕', kind: 'character', status: 'active', visibility: 'public', state: { location: '集市' }, knowledge: [
      { id: 'k_rum1', fact: '城北码头今晚封港严查私盐', certainty: 'rumor', visibility: 'rumor' },
    ], provenance: {} },
    { id: 'e_b', name: '周明', kind: 'character', status: 'active', visibility: 'public', state: { location: '集市' }, knowledge: [], provenance: {} },
    { id: 'e_c', name: '王强', kind: 'character', status: 'active', visibility: 'public', state: { location: '茶馆' }, knowledge: [], provenance: {} },
  ];
  w.events = [{ id: 'ev_dock', title: '城北码头封港公告', description: '官府宣布城北码头今晚封港严查私盐', visibility: 'public' }];
  w.interactions = [];
  w.knowledge = { world: [], player: [] };

  // Round 1: sim-cognition propagates verified rumor to 周明, AND tries to smuggle an ungrounded secret to 周明 & playerVisible!
  globalThis.fetch = async () => {
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      summary: 'ok',
      propagations: [
        { receiver: '周明', fact: '城北码头今晚封港严查私盐', source: '集市闲谈', certainty: 'rumor' },
        { receiver: '周明', fact: '林夕地下室藏着伪造印章', source: '莫名推测', certainty: 'inferred' },
      ],
      playerVisible: [
        { fact: '官府宣布城北码头今晚封港严查私盐', source: '公开通告', certainty: 'observed' },
        { fact: '林夕地下室藏着伪造印章', source: '全知剧透', certainty: 'rumor' },
      ],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await eng.reasonModules(['cognition'], { force: true, timeScale: 'scene' });

  const w1 = store.getWorld();
  const zm = w1.entities.find(e => e.id === 'e_b');
  const zmRumor = zm.knowledge.find(k => k.fact.includes('城北码头今晚封港'));
  assert.ok(zmRumor, 'verified rumor must propagate to Zhouming');
  assert.equal(zmRumor.visibility, 'rumor', 'verified propagated rumor MUST preserve visibility:rumor so it can continue spreading');
  assert.ok(Array.isArray(zmRumor.transmissionPath) && zmRumor.transmissionPath.includes('周明'), 'transmissionPath must track propagation chain');
  assert.equal(zm.knowledge.some(k => k.fact.includes('伪造印章')), false, 'ungrounded secret MUST NOT be conjured into NPC cognition');
  assert.equal(w1.knowledge.player.some(pk => pk.fact.includes('城北码头今晚封港')), true, 'verified public event fact should enter player knowledge');
  assert.equal(w1.knowledge.player.some(pk => pk.fact.includes('伪造印章')), false, 'ungrounded secret MUST NOT be written into player knowledge');

  // Round 2: Remove Linxi's copy & event, leaving ONLY Zhouming's propagated rumor -> verify it STILL enters shareableKnowledge and reaches Wangqiang!
  w1.entities.find(e => e.id === 'e_a').knowledge = [];
  w1.events = [];
  let r2Payload = '';
  globalThis.fetch = async (_u, init) => {
    const req = JSON.parse(init?.body || '{}');
    r2Payload = (req.messages || []).find(m => m.role === 'user')?.content || '';
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      summary: 'ok',
      propagations: [
        { receiver: '王强', fact: '城北码头今晚封港严查私盐', source: '听周明提起', certainty: 'rumor' },
      ],
      playerVisible: [],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await eng.reasonModules(['cognition'], { force: true, timeScale: 'scene' });
  assert.ok(r2Payload.includes('城北码头今晚封港严查私盐'), 'Zhouming propagated rumor MUST enter round 2 shareableKnowledge');
  const wq = store.getWorld().entities.find(e => e.id === 'e_c');
  const wqRumor = wq.knowledge.find(k => k.fact.includes('城北码头今晚封港'));
  assert.ok(wqRumor, 'multi-hop rumor must reach Wangqiang in round 2');
  assert.equal(wqRumor.visibility, 'rumor', 'second-hop rumor retains rumor visibility');
});

console.log(`\nworld-batch-isolation.test.mjs: ${passed}/${passed} passed.`);
