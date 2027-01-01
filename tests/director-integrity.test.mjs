import assert from 'node:assert/strict';
import { installStMock } from './_mock-env.mjs';

installStMock({
  chat: [{ is_user: true, name: '玩家', mes: '林夕在书房整理文件。' }],
});

const store = await import('../core/store.js');
const adMod = await import('../core/auto-director.js');
const ar = await import('../core/auto-runner.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

await test('1. requiredOutcomes (4 outcomes): 3-of-4 partial completion preserves proposal & records remainingOutcomes; 4-of-4 fulfills', async () => {
  const w = store.normalizeWorld({
    entities: [{ id: 'e_d1', name: '林夕', kind: 'character', status: 'active', visibility: 'public', state: { location: '书房' } }],
    meta: {
      autoDirector: {
        mode: 'review',
        proposals: [
          {
            id: 'prop_4out',
            status: 'adopted',
            title: '港务风波收尾',
            hook: '林夕依次完成四项关键动作',
            requiredOutcomes: ['拿到海关通关印章', '核对走私账本', '通知港口总督', '公开查封码头仓库'],
            involvedNpcs: ['林夕'],
          },
        ],
      },
    },
  });

  // Only 3 of 4 outcomes completed -> MUST NOT fulfill, MUST record remainingOutcomes
  const rPart = await adMod.runAutoDirector(w, {
    visibleMsgs: [{ role: 'assistant', text: '林夕已经拿到海关通关印章，连夜核对走私账本，并派人通知港口总督，但仓库尚未查封。' }],
    callModelFn: async () => ({
      decision: 'keep_blank',
      reason: 'partial',
      fulfilledProposals: [{ id: 'prop_4out', evidence: '林夕已经拿到海关通关印章，连夜核对走私账本，并派人通知港口总督' }],
    }),
  });
  assert.ok(!rPart.fulfilledProposalIds.includes('prop_4out'), '3-of-4 partial completion must NOT fulfill proposal');
  assert.deepEqual(rPart.partialFulfillment?.prop_4out?.remainingOutcomes, ['公开查封码头仓库']);
  adMod.applyAutoDirectorResult(w, rPart);
  assert.equal(w.meta.autoDirector.proposals[0].status, 'adopted', 'proposal must stay active when partially fulfilled');
  assert.deepEqual(w.meta.autoDirector.proposals[0].remainingOutcomes, ['公开查封码头仓库']);

  // All 4 of 4 outcomes completed -> MUST fulfill
  const rFull = await adMod.runAutoDirector(w, {
    visibleMsgs: [{ role: 'assistant', text: '林夕拿到海关通关印章、核对走私账本、通知港口总督后，当众公开查封码头仓库。' }],
    callModelFn: async () => ({
      decision: 'keep_blank',
      reason: 'done',
      fulfilledProposals: [{ id: 'prop_4out', evidence: '林夕拿到海关通关印章、核对走私账本、通知港口总督后，当众公开查封码头仓库' }],
    }),
  });
  assert.ok(rFull.fulfilledProposalIds.includes('prop_4out'), '4-of-4 completion must fulfill proposal');
});

await test('2. simRev hard-prerequisite check: routine doing/progress MUST keep proposal; plan abandoned / hostile rupture / death drops it', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.api.baseUrl = 'http://127.0.0.1:9999/v1';
  s.api.model = 'mock-model';
  globalThis.fetch = async () => {
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      decision: 'propose', reason: 'ok',
      proposals: [{ rank: 'primary', style: 'plot_momentum', title: '书房密谈合作', hook: '林夕在书房提出联手调查方案', involvedNpcs: ['林夕'] }],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  // Case A: routine doing & plan progress tweak -> MUST KEEP proposal!
  w.entities = [{ id: 'e_sr', name: '林夕', kind: 'character', status: 'active', visibility: 'public', state: { location: '书房', doing: '翻看档案', publicGoal: '调查走私案' }, relationships: [{ target: '玩家', standing: '盟友' }] }];
  w.plans = [{ id: 'pl_sr', ownerId: 'e_sr', owner: '林夕', title: '查清走私线', status: 'active', visibility: 'public', progress: 20, nextStep: '核对单据' }];
  const rKeep = await ar.runDirectorChannel(null, {
    force: true, forcePropose: true, reason: 'qa-keep-doing',
    onBeforeCommit: async () => {
      w.entities[0].state.doing = '泡了一杯茶继续整理线索';
      w.plans[0].progress = 45;
      w.plans[0].nextStep = '比对船期表';
      store.bumpSimRev(w);
    },
  });
  assert.ok(!rKeep.skipped, 'routine doing progression and plan progress tweak MUST NOT drop valid proposal');

  // Case B: linked plan becomes abandoned -> MUST DROP!
  const rPlanDrop = await ar.runDirectorChannel(null, {
    force: true, forcePropose: true, reason: 'qa-plan-abandoned',
    onBeforeCommit: async () => {
      w.plans[0].status = 'abandoned';
      store.bumpSimRev(w);
    },
  });
  assert.equal(rPlanDrop.skipped, true);
  assert.equal(rPlanDrop.reason, 'sim-rev-superseded');

  // Case C: key relationship hostile rupture -> MUST DROP!
  w.plans[0].status = 'active';
  const rRelDrop = await ar.runDirectorChannel(null, {
    force: true, forcePropose: true, reason: 'qa-rel-rupture',
    onBeforeCommit: async () => {
      w.entities[0].relationships[0].standing = '彻底决裂敌对';
      store.bumpSimRev(w);
    },
  });
  assert.equal(rRelDrop.skipped, true);
  assert.equal(rRelDrop.reason, 'sim-rev-superseded');
});


await test('3. Multi-turn rolling-window requiredOutcomes: Turn 1 rolls out of 4-msg window, Turn 2 accumulates fulfilledOutcomes, Turn 3 fulfills cleanly', async () => {
  const w = store.normalizeWorld({
    entities: [{ id: 'e_mt', name: '林夕', kind: 'character', status: 'active', visibility: 'public', state: { location: '密室入口' } }],
    meta: {
      autoDirector: {
        mode: 'review',
        proposals: [
          {
            id: 'prop_mt',
            status: 'adopted',
            title: '潜入密室取证',
            hook: '林夕分步拿到铜钥匙、打开暗门并取走账本',
            requiredOutcomes: ['拿到铜钥匙', '打开暗门', '取走账本'],
            involvedNpcs: ['林夕'],
          },
        ],
      },
    },
  });

  // Turn 1: completes 1st outcome ("拿到铜钥匙")
  const r1 = await adMod.runAutoDirector(w, {
    visibleMsgs: [{ role: 'assistant', text: '林夕在抽屉夹层里成功拿到铜钥匙。' }],
    callModelFn: async () => ({
      decision: 'keep_blank',
      reason: 'turn1',
      fulfilledProposals: [{ id: 'prop_mt', evidence: '林夕在抽屉夹层里成功拿到铜钥匙' }],
    }),
  });
  assert.ok(!r1.fulfilledProposalIds.includes('prop_mt'));
  adMod.applyAutoDirectorResult(w, r1);
  assert.deepEqual(w.meta.autoDirector.proposals[0].fulfilledOutcomes, ['拿到铜钥匙']);
  assert.deepEqual(w.meta.autoDirector.proposals[0].remainingOutcomes, ['打开暗门', '取走账本']);

  // Turn 2: 4 filler messages push Turn 1 completely out of msgs.slice(-4); now completes 2nd outcome ("打开暗门")
  const r2 = await adMod.runAutoDirector(w, {
    visibleMsgs: [
      { role: 'assistant', text: '走廊里传来脚步声，林夕屏住呼吸。' },
      { role: 'user', text: '我示意她继续观察。' },
      { role: 'assistant', text: '脚步声渐渐远去了。' },
      { role: 'assistant', text: '林夕借着微光顺利打开暗门。' },
    ],
    callModelFn: async () => ({
      decision: 'keep_blank',
      reason: 'turn2',
      fulfilledProposals: [{ id: 'prop_mt', evidence: '林夕借着微光顺利打开暗门' }],
    }),
  });
  assert.ok(!r2.fulfilledProposalIds.includes('prop_mt'));
  adMod.applyAutoDirectorResult(w, r2);
  assert.deepEqual(w.meta.autoDirector.proposals[0].fulfilledOutcomes, ['拿到铜钥匙', '打开暗门'], 'fulfilledOutcomes must accumulate across turns');
  assert.deepEqual(w.meta.autoDirector.proposals[0].remainingOutcomes, ['取走账本'], 'must NOT regress to missing Turn 1 outcome');

  // Turn 3: completes final outcome ("取走账本") -> MUST fulfill!
  const r3 = await adMod.runAutoDirector(w, {
    visibleMsgs: [{ role: 'assistant', text: '林夕从石台抽屉里一把取走账本，转身撤离。' }],
    callModelFn: async () => ({
      decision: 'keep_blank',
      reason: 'turn3',
      fulfilledProposals: [{ id: 'prop_mt', evidence: '林夕从石台抽屉里一把取走账本' }],
    }),
  });
  assert.ok(r3.fulfilledProposalIds.includes('prop_mt'), 'final remaining outcome must fulfill proposal without re-requiring rolled-out Turn 1 text');
  adMod.applyAutoDirectorResult(w, r3);
  assert.equal(w.meta.autoDirector.proposals[0].status, 'fulfilled');
  assert.deepEqual(w.meta.autoDirector.proposals[0].remainingOutcomes, []);
  assert.deepEqual(w.meta.autoDirector.proposals[0].fulfilledOutcomes, ['拿到铜钥匙', '打开暗门', '取走账本']);
});

await test('4. simRev privacy boundary: private plan completion & internal currentPursuit shift MUST NOT drop public director proposal', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.api.baseUrl = 'http://127.0.0.1:9999/v1';
  s.api.model = 'mock-model';
  globalThis.fetch = async () => {
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      decision: 'propose', reason: 'ok',
      proposals: [{ rank: 'primary', style: 'character_intimate', title: '书房公开茶叙', hook: '林夕在书房邀玩家共商公开事宜', involvedNpcs: ['林夕'] }],
    }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  w.entities = [{
    id: 'e_priv_b', name: '林夕', kind: 'character', status: 'active', visibility: 'public',
    state: { location: '书房', doing: '泡茶', publicGoal: '筹备晚宴' },
    personalArc: { coreGoal: '查清家族旧案', currentPursuit: '暗中联系线人' },
  }];
  w.plans = [{ id: 'pl_priv_only', ownerId: 'e_priv_b', owner: '林夕', title: '私密销毁旧信', status: 'active', visibility: 'private' }];

  const res = await ar.runDirectorChannel(null, {
    force: true, forcePropose: true, reason: 'qa-priv-plan-no-drop',
    onBeforeCommit: async () => {
      w.plans[0].status = 'completed';
      w.entities[0].personalArc.currentPursuit = '彻底转向调查另一条秘密线索';
      store.bumpSimRev(w);
    },
  });
  assert.ok(!res.skipped, 'private plan completion and internal currentPursuit change MUST NOT drop unrelated public director proposal');
});

await test('5. [v4.5.15 P2-1] Speaker-only NPC without public/scene/local proof MUST NOT expose publicGoal', async () => {
  const w = store.getWorld();
  w.entities = [
    {
      id: 'e_spk_only',
      name: '电话那头的顾沉',
      kind: 'character',
      status: 'active',
      state: { location: '秘密安全屋', doing: '转移证物', publicGoal: '表面宣称出国休假' },
    },
  ];
  w.npcTheaterLogs = [];
  const dirCtx = adMod.projectWorldFactsForDirector(w, [
    { role: 'assistant', name: '电话那头的顾沉', text: '“我这边信号不好，回头再说。”' },
  ]);
  const npc = (dirCtx.publicNpcs || []).find(n => n.id === 'e_spk_only');
  assert.ok(npc, 'direct speaker should appear in publicNpcs by name');
  assert.equal(npc.location, '', 'speaker-only NPC must not leak backstage location');
  assert.equal(npc.doing, '', 'speaker-only NPC must not leak backstage doing');
  assert.equal(npc.publicGoal, '', 'speaker-only NPC must not leak unverified publicGoal');
});

console.log(`\ndirector-integrity.test.mjs: ${passed}/${passed} passed.`);
