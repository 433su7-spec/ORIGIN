import assert from 'node:assert/strict';

import { installStMock } from './_mock-env.mjs';

installStMock({
  chatId: 'test_v4520_liveness',
  chat: [
    { is_user: true, name: '玩家', mes: '我在客厅喝茶，看看今天有什么安排。' },
    { is_user: false, name: '林夕', mes: '林夕在客厅整理文件，打算下午去图书馆查旧档案。' },
  ],
});

const store = await import('../core/store.js');
const ka = await import('../core/knowledge-access.js');
const eng = await import('../core/engine.js');
const nt = await import('../core/npc-theater.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function resetEnv() {
  const s = store.getSettings();
  s.api.baseUrl = 'http://127.0.0.1:9999/v1';
  s.api.key = 'test-key';
  s.api.model = 'test-model';
  s.tokenSaving.maxAutoFallbackChars = 6;
  s.tokenSaving.strictIsolation = false;
  s.tokenSaving.strictPrivateIsolation = false;
  s.batch = { mode: 'world', worldLayerBatch: false };
  const w = store.getWorld();
  w.tick = 1;
  w.chatRound = 2;
  w.entities = [];
  w.plans = [];
  w.commitments = [];
  w.events = [];
  w.delayedQueue = [];
  w.interactions = [];
  w.npcTheaterLogs = [];
  w.knowledge = { world: [], player: [] };
  return { w, s };
}

await test('1. [v4.5.20 Fix 1] Untagged card NPCs & NPCs with private backstage logs keep doing/location/publicGoal in world projection, while private/unseen/stateVisibility:private stay isolated', async () => {
  const { w } = resetEnv();
  const cardNpc = {
    id: 'e_card',
    name: '程初',
    kind: 'character',
    status: 'active',
    state: { location: '宿舍', doing: '整理社团布置名单', publicGoal: '办好明天上午的活动', privateGoal: '暗中试探玩家态度' },
  };
  const theaterNpc = {
    id: 'e_back',
    name: '周明',
    kind: 'character',
    status: 'active',
    state: { location: '图书馆', doing: '翻查校史馆档案', publicGoal: '核实旧合同' },
  };
  const explicitPrivNpc = {
    id: 'e_priv',
    name: '暗影刺客',
    kind: 'character',
    status: 'active',
    visibility: 'private',
    state: { location: '地下暗道', doing: '磨刀', publicGoal: '潜伏' },
  };
  const unseenNpc = {
    id: 'e_unseen',
    name: '未登场线人',
    kind: 'character',
    status: 'active',
    state: { location: '码头', doing: '发密电', publicGoal: '接头' },
  };
  const privStateNpc = {
    id: 'e_pstate',
    name: '顾沉',
    kind: 'character',
    status: 'active',
    stateVisibility: 'private',
    state: { location: '密室', doing: '藏匿账本', publicGoal: '掩人耳目' },
  };
  w.entities = [cardNpc, theaterNpc, explicitPrivNpc, unseenNpc, privStateNpc];
  w.npcTheaterLogs = [
    { id: 'log_zm', entityId: 'e_back', entityName: '周明', visibility: 'offscreen_secret', worldVisibility: 'private', summary: '周明私下翻阅旧卷宗' },
    { id: 'log_un', entityId: 'e_unseen', entityName: '未登场线人', visibility: 'unseen', worldVisibility: 'private', summary: '暗中潜伏' },
  ];

  const proj = ka.projectEntitiesForWorldModule(w, w.entities, { fields: ['id', 'name', 'kind', 'doing', 'location', 'publicGoal'] });
  const names = proj.map(x => x.name);
  assert.ok(names.includes('程初'), 'untagged card NPC MUST be projected');
  assert.ok(names.includes('周明'), 'normal NPC with private backstage log MUST NOT be evicted');
  assert.ok(!names.includes('暗影刺客'), 'explicit visibility:private NPC MUST stay blocked');
  assert.ok(!names.includes('未登场线人'), 'unseen theater-log NPC MUST stay blocked');

  const cc = proj.find(x => x.name === '程初');
  assert.equal(cc.doing, '整理社团布置名单');
  assert.equal(cc.location, '宿舍');
  assert.equal(cc.publicGoal, '办好明天上午的活动');
  assert.equal(cc.privateGoal, undefined, 'privateGoal MUST NEVER be projected');

  const zm = proj.find(x => x.name === '周明');
  assert.equal(zm.doing, '翻查校史馆档案');
  assert.equal(zm.publicGoal, '核实旧合同');

  const gc = proj.find(x => x.name === '顾沉');
  assert.ok(gc, 'stateVisibility:private entity retains identity');
  assert.equal(gc.doing, undefined, 'stateVisibility:private MUST withhold doing');
  assert.equal(gc.location, undefined, 'stateVisibility:private MUST withhold location');
  assert.equal(gc.publicGoal, undefined, 'stateVisibility:private MUST withhold publicGoal');
});

await test('2. [v4.5.20 Fix 2a] sim-offscreen-people prompt includes full JSON schema (not vague reference to in-scene channel)', async () => {
  const { w } = resetEnv();
  w.entities = [
    { id: 'e_off', name: '苏晴', kind: 'character', status: 'active', isCore: true, identity: { isCore: true }, state: { location: '画室', doing: '准备参展画作', publicGoal: '完成毕业展投稿' }, knowledge: [] },
  ];

  let capturedOffSys = '';
  globalThis.fetch = async (_u, init) => {
    const req = JSON.parse(init?.body || '{}');
    const sys = (req.messages || []).find(m => m.role === 'system')?.content || '';
    if (sys.includes('纯幕后人物自主推理引擎')) capturedOffSys = sys;
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'ok', updates: [] }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  await eng.reasonModules(['people'], { force: true, timeScale: 'scene' });
  assert.ok(capturedOffSys.length > 0, 'sim-offscreen-people should have been called');
  assert.ok(capturedOffSys.includes('"updates"') && capturedOffSys.includes('"plans"') && capturedOffSys.includes('"commitments"') && capturedOffSys.includes('"events"') && capturedOffSys.includes('"delayedEvents"'), 'offScreenSys MUST contain full JSON schema');
  assert.ok(!capturedOffSys.includes('格式与在场通道一致'), 'offScreenSys MUST NOT rely on vague cross-call reference');
});

await test('3. [v4.5.20 Fix 2b & 0-Plan Start] 0-plan start -> sim-plans creates private plan -> next sim-plans & sim-events see it & produce causal private event without leaking to player', async () => {
  const { w, s } = resetEnv();
  s.batch = { mode: 'world', worldLayerBatch: false };
  w.entities = [
    { id: 'e_1', name: '林夕', kind: 'character', status: 'active', state: { location: '图书馆', doing: '查旧档案', publicGoal: '追查十年前的借阅记录' }, knowledge: [] },
    { id: 'e_2', name: '周明', kind: 'character', status: 'active', state: { location: '食堂', doing: '约人吃饭', publicGoal: '打听社团经费去向' }, knowledge: [] },
  ];
  w.plans = [];
  w.events = [];

  // Round 1: 0-plan start -> sim-plans sees activeEntities with doing/publicGoal & creates a plan (lands as visibility:'private')
  let r1PlanPrompt = '';
  let r1PlanUser = null;
  globalThis.fetch = async (_u, init) => {
    const req = JSON.parse(init?.body || '{}');
    r1PlanPrompt = (req.messages || []).find(m => m.role === 'system')?.content || '';
    r1PlanUser = JSON.parse((req.messages || []).find(m => m.role === 'user')?.content || '{}');
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      summary: '林夕立项查旧档',
      planUpdates: [],
      newPlans: [{ owner: '林夕', title: '追查十年前借阅记录', nextStep: '向管理员申请地下库房钥匙', visibility: 'private' }],
      commitmentUpdates: [],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  await eng.reasonModules(['plans'], { force: true, timeScale: 'scene' });
  assert.ok(r1PlanPrompt.includes('建立 1–2 项有前因依据的初始计划'), 'sim-plans prompt guides foundational plan creation when openPlans is empty');
  assert.equal(r1PlanUser.activeEntities.find(e => e.name === '林夕')?.doing, '查旧档案', 'sim-plans receives real doing for untagged entity');
  assert.equal(store.getWorld().plans.length, 1, 'initial plan created from 0-plan start');
  const createdPlan = store.getWorld().plans[0];
  assert.equal(createdPlan.visibility, 'private', 'model-created plan stays private');

  // Round 2: sim-plans + sim-events BOTH see that private plan (planId) and advance it + emit a causal private event (never leaking to player)
  const capturedPayloads = [];
  globalThis.fetch = async (_u, init) => {
    const req = JSON.parse(init?.body || '{}');
    const sys = (req.messages || []).find(m => m.role === 'system')?.content || '';
    const usr = JSON.parse((req.messages || []).find(m => m.role === 'user')?.content || '{}');
    capturedPayloads.push({ sys, usr });
    if (sys.includes('计划与承诺推理引擎')) {
      const pid = usr.plans?.[0]?.id || '';
      const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        summary: '林夕推进查档计划',
        planUpdates: pid ? [{ id: pid, status: 'active', progress: 35, nextStep: '核对1999年登记册', reason: '拿到地下库房钥匙' }] : [],
        newPlans: [],
        commitmentUpdates: [],
      }) } }] });
      return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
    }
    const pid = usr.openPlans?.[0]?.id || '';
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      summary: '林夕进入地下库房',
      directorTension: 'calm',
      directorMood: 'neutral',
      directorBeat: '暗线推进',
      events: [{
        title: '林夕私下进入图书馆地下库房',
        description: '林夕凭申请条进入地下库房翻找旧借阅册。',
        visibility: 'private',
        narrativeLevel: 'db_only',
        participants: ['林夕'],
        cause: '推进查旧档计划',
        planId: pid,
      }],
      delayedEvents: [],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  await eng.reasonModules(['plans', 'events'], { force: true, timeScale: 'scene' });
  const plansCall = capturedPayloads.find(x => x.sys.includes('计划与承诺推理引擎'));
  const eventsCall = capturedPayloads.find(x => x.sys.includes('事件与因果推理引擎'));
  assert.ok(plansCall?.usr?.plans?.some(p => p.id === createdPlan.id), 'sim-plans MUST see active private plan of normal entity');
  assert.ok(eventsCall?.usr?.openPlans?.some(p => p.id === createdPlan.id), 'sim-events MUST see active private plan of normal entity');

  const wFinal = store.getWorld();
  assert.equal(wFinal.plans[0].progress, 35, 'private plan progressed from 0 -> 35');
  const causalEv = wFinal.events.find(ev => ev.title === '林夕私下进入图书馆地下库房');
  assert.ok(causalEv, 'causal event generated from private plan');
  assert.equal(causalEv.visibility, 'private', 'event from private plan stays strictly private');
  assert.equal(causalEv.narrativeLevel, 'db_only', 'private event stays db_only');
  assert.equal(wFinal.knowledge.player.length, 0, 'private backstage event MUST NOT leak to player knowledge');
});

await test('4. [v4.5.20 Fix 3] NPC Theater sediments lightweight plan & private db_only event when starting from 0 plans without explicit worldEvent', async () => {
  const { w, s } = resetEnv();
  s.batch = { mode: 'world', worldLayerBatch: false };
  w.entities = [
    { id: 'e_nt1', name: '林夕', kind: 'character', status: 'active', isCore: true, identity: { isCore: true }, state: { location: '书房', doing: '整理信件', publicGoal: '调查失踪的钥匙' }, knowledge: [] },
  ];
  w.plans = [];
  w.events = [];

  globalThis.fetch = async () => {
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      entityId: 'e_nt1',
      name: '林夕',
      timeSpan: '午后→傍晚',
      endTimeLabel: '傍晚',
      perception: 'unseen',
      perceptionReason: '独自在书房',
      goal: '追查失踪的黄铜钥匙',
      motive: '担心书房暗格被打开',
      schemes: '翻查管家近期出入记录',
      affectedActors: [],
      awareActors: [],
      narrative: '林夕在书房翻出近半个月的值班表，发现周三夜里多出一笔未签名记录。',
      mainChatBridge: '书房门虚掩着，林夕神色若有所思。',
      stateUpdate: { doing: '比对值班表笔迹', mood: '警觉', location: '书房', attire: '', publicGoal: '调查失踪的钥匙', nextStep: '找管家核实周三夜班情况' },
      personalArcUpdate: { coreGoal: '查清钥匙下落', currentPursuit: '核对值班表', nextAction: '找管家核实周三夜班情况' },
      knowledgeGained: [],
      stepKind: 'approach',
      masterGoalProgressDelta: 15,
      masterGoalStage: '线索浮现',
      actionOutcome: 'progressed',
      waitReason: '',
      worldVisibility: 'private',
      observableEffects: [],
      initiatedInteractions: [],
      awarenessEvidence: [],
      planProgress: { id: '', title: '追查失踪的黄铜钥匙', delta: 20, status: 'active', reason: '在值班表中发现异常记录' },
      initiativeResponses: [],
      relationSignals: [],
      relationChainUpdates: [],
      worldEvent: null,
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  const res = await nt.runNpcTheater({ entityIds: ['e_nt1'], force: true });
  assert.ok(res?.logs?.length >= 1, 'NPC Theater should produce a log');
  const wAfter = store.getWorld();
  assert.equal(wAfter.plans.length, 1, 'NPC Theater MUST auto-create active plan from unmatched planProgress when starting from 0 plans');
  assert.equal(wAfter.plans[0].title, '追查失踪的黄铜钥匙');
  assert.equal(wAfter.plans[0].visibility, 'private', 'sedimented plan inherits private worldVisibility');
  assert.equal(wAfter.plans[0].progress, 20);

  assert.ok(wAfter.events.length >= 1, 'NPC Theater MUST sediment lightweight event on clear state progression even when worldEvent is null');
  const ev = wAfter.events[wAfter.events.length - 1];
  assert.equal(ev.visibility, 'private', 'sedimented backstage event MUST stay private');
  assert.equal(ev.narrativeLevel, 'db_only', 'sedimented private event MUST stay db_only');
});


await test('5. [v4.5.20 Follow-up] Multi-entity sim-plans checks participants/private commitments & sim-events carries lastEventTitle/lastHistoryNote', async () => {
  const { w, s } = resetEnv();
  s.batch = { mode: 'world', worldLayerBatch: false };
  w.entities = [
    { id: 'e_c1', name: '林夕', kind: 'character', status: 'active', state: { location: '咖啡馆', doing: '等周明', publicGoal: '履约碰面' }, knowledge: [] },
    { id: 'e_c2', name: '周明', kind: 'character', status: 'active', state: { location: '路上', doing: '赶往咖啡馆', publicGoal: '交还笔记本' }, knowledge: [] },
  ];
  w.plans = [
    { id: 'pl_track', ownerId: 'e_c1', owner: '林夕', title: '私下核对账目', status: 'active', progress: 30, visibility: 'private', history: [{ reason: '拿到第一批收据' }] },
  ];
  w.events = [
    { id: 'ev_priv_prev', title: '林夕私下核对了三张旧收据', visibility: 'private', planId: 'pl_track' },
  ];
  w.commitments = [
    { id: 'cm_part', ownerId: 'e_c1', owner: '林夕', partnerId: 'e_c2', partner: '周明', content: '下午三点在咖啡馆归还笔记本', status: 'active', visibility: 'participants' },
    { id: 'cm_priv', ownerId: 'e_c1', owner: '林夕', partner: '自己', content: '今晚前整理完证词', status: 'active', visibility: 'private' },
  ];

  const seen = [];
  globalThis.fetch = async (_u, init) => {
    const req = JSON.parse(init?.body || '{}');
    const sys = (req.messages || []).find(m => m.role === 'system')?.content || '';
    const usr = JSON.parse((req.messages || []).find(m => m.role === 'user')?.content || '{}');
    seen.push({ sys, usr });
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'ok', planUpdates: [], newPlans: [], commitmentUpdates: [], events: [], delayedEvents: [] }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  await eng.reasonModules(['plans', 'events'], { force: true, timeScale: 'scene' });
  const planCall = seen.find(x => x.sys.includes('计划与承诺推理引擎'));
  const evCall = seen.find(x => x.sys.includes('事件与因果推理引擎'));
  const commIds = (planCall?.usr?.commitments || []).map(c => c.id);
  assert.ok(commIds.includes('cm_part'), 'multi-entity sim-plans MUST receive participants commitment');
  assert.ok(commIds.includes('cm_priv'), 'multi-entity sim-plans MUST receive private commitment');
  const trackedPlan = (evCall?.usr?.openPlans || []).find(p => p.id === 'pl_track');
  assert.equal(trackedPlan?.lastEventTitle, '林夕私下核对了三张旧收据', 'sim-events openPlans includes lastEventTitle for dedup');
  assert.equal(trackedPlan?.lastHistoryNote, '拿到第一批收据', 'sim-events openPlans includes lastHistoryNote for dedup');
});

await test('6. [v4.5.20 Follow-up] NPC Theater blocked auto-created plan initializes progress=0 and does NOT count as structural progression', async () => {
  const { w, s } = resetEnv();
  s.batch = { mode: 'world', worldLayerBatch: false };
  w.entities = [
    { id: 'e_blk', name: '林夕', kind: 'character', status: 'active', isCore: true, identity: { isCore: true }, state: { location: '书房', doing: '等门禁开放', publicGoal: '进入档案室' }, knowledge: [] },
  ];
  w.plans = [];
  w.events = [];

  globalThis.fetch = async () => {
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      entityId: 'e_blk',
      name: '林夕',
      timeSpan: '午后',
      endTimeLabel: '午后',
      perception: 'unseen',
      perceptionReason: '独自在书房',
      goal: '进入地下档案室',
      motive: '核查旧文件',
      schemes: '寻找管理员',
      affectedActors: [],
      awareActors: [],
      narrative: '林夕试图进入档案室但门锁被更换，只能暂时原地等待。',
      mainChatBridge: '书房一时安静。',
      stateUpdate: { doing: '等门禁开放', mood: '焦躁', location: '书房', attire: '', publicGoal: '进入档案室', nextStep: '等待管理员回来' },
      personalArcUpdate: {},
      knowledgeGained: [],
      stepKind: 'prep',
      masterGoalProgressDelta: 0,
      masterGoalStage: '受阻',
      actionOutcome: 'blocked',
      waitReason: '门锁已换',
      worldVisibility: 'private',
      observableEffects: [],
      initiatedInteractions: [],
      awarenessEvidence: [],
      planProgress: { id: '', title: '进入地下档案室', delta: 15, status: 'blocked', reason: '门锁更换无法进入' },
      initiativeResponses: [],
      relationSignals: [],
      relationChainUpdates: [],
      worldEvent: null,
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  await nt.runNpcTheater({ entityIds: ['e_blk'], force: true });
  const wAfter = store.getWorld();
  const blkPlan = wAfter.plans.find(p => p.title === '进入地下档案室');
  assert.ok(blkPlan, 'blocked plan should still be recorded');
  assert.equal(blkPlan.status, 'blocked');
  assert.equal(blkPlan.progress, 0, 'blocked auto-created plan MUST initialize progress=0 (not 15)');
  const ent = wAfter.entities.find(e => e.id === 'e_blk');
  assert.ok((ent.stagnantTicks || 0) >= 1 || !ent.lastState, 'blocked auto-created plan MUST NOT falsely count as structural progress');
});

console.log(`\nv4520-world-liveness.test.mjs: ${passed}/${passed} passed.`);
