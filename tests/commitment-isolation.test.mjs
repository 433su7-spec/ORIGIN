import assert from 'node:assert/strict';
import { installStMock } from './_mock-env.mjs';

const ctx = installStMock({
  chat: [{ is_user: true, name: '玩家', mes: '林夕、周明和王强都在海湾会客厅讨论。' }],
});

const store = await import('../core/store.js');
const eng = await import('../core/engine.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

await test('1. E2E inScene payload: co-participants batched with ownCommitments; non-participant Wangqiang physically isolated; private solo isolated', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.api.baseUrl = 'http://127.0.0.1:9999/v1';
  s.api.model = 'mock-model';
  s.tokenSaving.strictIsolation = false;
  s.tokenSaving.strictPrivateIsolation = false;

  w.entities = [
    { id: 'ent_lx', name: '林夕', kind: 'character', status: 'active', isCore: true, state: { location: '海湾会客厅' }, identity: { isCore: true } },
    { id: 'ent_zm', name: '周明', kind: 'character', status: 'active', isCore: true, state: { location: '海湾会客厅' }, identity: { isCore: true } },
    { id: 'ent_wq', name: '王强', kind: 'character', status: 'active', isCore: true, state: { location: '海湾会客厅' }, identity: { isCore: true } },
    { id: 'ent_sy', name: '沈夜', kind: 'character', status: 'active', isCore: true, state: { location: '海湾会客厅' }, identity: { isCore: true } },
  ];
  w.commitments = [
    { id: 'cm_pub', ownerId: 'ent_lx', ownerName: '林夕', content: '全员公开晚宴', status: 'active', visibility: 'public' },
    { id: 'cm_loc', ownerId: 'ent_lx', ownerName: '林夕', content: '会客厅共同茶话', status: 'active', visibility: 'local' },
    { id: 'cm_part_lz', ownerId: 'ent_lx', ownerName: '林夕', partnerId: 'ent_zm', partnerName: '周明', content: '林夕周明地下室密约', status: 'active', visibility: 'participants' },
    { id: 'cm_priv_sy', ownerId: 'ent_sy', ownerName: '沈夜', content: '沈夜独享暗杀誓言', status: 'active', visibility: 'private' },
  ];
  ctx.chat = [{ is_user: true, name: '玩家', mes: '林夕、周明、王强和沈夜都在海湾会客厅。' }];

  const captured = [];
  globalThis.fetch = async (_url, init) => {
    const req = JSON.parse(init?.body || '{}');
    const userMsg = (req.messages || []).find(m => m.role === 'user')?.content || '';
    captured.push(JSON.parse(userMsg));
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'ok', updates: [] }) } }] });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  const est = eng.estimateWorldSimCalls(w, { modules: ['people'] });
  await eng.reasonModules(['people'], { force: true, timeScale: 'scene' });

  // 3 groups: [沈夜 solo], [林夕+周明 auth_group], [王强 batch]
  assert.equal(captured.length, 3, 'must split into exactly 3 requests: Shenye solo, Linxi+Zhouming auth_group, Wangqiang');
  assert.equal(est.baseCalls, captured.length, 'estimateWorldSimCalls must match actual API call count 100%');

  const syReq = captured.find(p => (p.entities || []).some(e => e.name === '沈夜'));
  const lzReq = captured.find(p => (p.entities || []).some(e => e.name === '林夕'));
  const wqReq = captured.find(p => (p.entities || []).some(e => e.name === '王强'));

  assert.equal(syReq.entities.length, 1);
  assert.ok(syReq.activeCommitments.some(c => c.id === 'cm_priv_sy'));
  assert.ok(!JSON.stringify(lzReq).includes('cm_priv_sy') && !JSON.stringify(wqReq).includes('cm_priv_sy'));

  // Linxi + Zhouming share 1 auth_group; top-level activeCommitments has ONLY public/local; participants mounted in ownCommitments
  assert.equal(lzReq.entities.length, 2);
  assert.ok(!lzReq.activeCommitments.some(c => c.id === 'cm_part_lz'), 'top-level activeCommitments must NOT carry participants commitment');
  const lxView = lzReq.entities.find(e => e.name === '林夕');
  const zmView = lzReq.entities.find(e => e.name === '周明');
  assert.ok((lxView.ownCommitments || []).some(c => c.id === 'cm_part_lz'));
  assert.ok((zmView.ownCommitments || []).some(c => c.id === 'cm_part_lz'));

  // Wangqiang NEVER sees cm_part_lz or cm_priv_sy anywhere in his HTTP payload
  assert.equal(wqReq.entities.length, 1);
  assert.ok(!JSON.stringify(wqReq).includes('cm_part_lz') && !JSON.stringify(wqReq).includes('地下室密约'));
  assert.ok(wqReq.activeCommitments.some(c => c.id === 'cm_pub'));
});


await test('2. Cross-room local commitment: preserved in holder ownCommitments in default mode; physically split in strictIsolation mode', async () => {
  const { partitionBatchByAuthGroup } = await import('../core/knowledge-access.js');
  const w = {
    entities: [
      { id: 'ent_alice', name: '爱丽丝', kind: 'character', status: 'active', state: { location: '星海大厦3楼301室' } },
      { id: 'ent_bob', name: '鲍勃', kind: 'character', status: 'active', state: { location: '星海大厦3楼302室' } },
    ],
    commitments: [
      { id: 'c_local_301', ownerId: 'ent_alice', ownerName: '爱丽丝', content: '301室门后暗号', status: 'active', visibility: 'local' },
    ],
  };

  // Default batch mode: stays 1 batch call, NOT in top-level commitments, mounted on Alice ownCommitments, NOT on Bob
  const defGrps = partitionBatchByAuthGroup(w, w.entities, { strictIsolation: false });
  assert.equal(defGrps.length, 1, 'default batch mode must keep Alice and Bob in 1 batch');
  assert.equal(defGrps[0].commitments.length, 0, 'cross-room local commitment must NOT enter shared top-level commitments');
  assert.ok((defGrps[0].ownCommitmentsByEntityId.get('ent_alice') || []).some(c => c.id === 'c_local_301'), 'Alice MUST retain her local commitment in ownCommitmentsByEntityId');
  assert.ok(!(defGrps[0].ownCommitmentsByEntityId.get('ent_bob') || []).some(c => c.id === 'c_local_301'), 'Bob must NOT receive Alice 301-room local commitment');

  // Strict isolation mode: physically splits into 2 auth_group requests!
  const strictGrps = partitionBatchByAuthGroup(w, w.entities, { strictIsolation: true });
  assert.equal(strictGrps.length, 2, 'strictIsolation mode must physically split Alice (301) and Bob (302) on unshared local commitment');
  const bobGrp = strictGrps.find(g => g.entities.some(e => e.id === 'ent_bob'));
  const aliceGrp = strictGrps.find(g => g.entities.some(e => e.id === 'ent_alice'));
  assert.ok(aliceGrp.commitments.some(c => c.id === 'c_local_301'), 'Alice isolated group must receive her local commitment');
  assert.ok(!bobGrp.commitments.some(c => c.id === 'c_local_301') && !(bobGrp.ownCommitmentsByEntityId.get('ent_bob') || []).some(c => c.id === 'c_local_301'), 'Bob isolated group must NEVER receive c_local_301');
});

console.log(`\ncommitment-isolation.test.mjs: ${passed}/${passed} passed.`);
