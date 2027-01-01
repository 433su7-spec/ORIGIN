import assert from 'node:assert/strict';
import { installStMock } from './_mock-env.mjs';

installStMock();
const store = await import('../core/store.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('1. v4.5.0 legacy save migration: fail-closed visibility backfill & zero data deletion', () => {
  const legacy = {
    schema: 4,
    version: '4.5.0',
    entities: [
      {
        id: 'e_old',
        name: '老档角色',
        kind: 'character',
        status: 'active',
        knowledge: [
          { id: 'k_untagged', fact: '未标注可见性的旧观察', certainty: 'observed' },
          { id: 'k_rumor_untagged', fact: '未标注可见性的旧传闻', certainty: 'rumor' },
          { id: 'k_priv', fact: '旧private字段', certainty: 'told', visibility: 'private' },
          { id: 'k_pub', fact: '明确公开的旧公告', certainty: 'observed', visibility: 'public' },
        ],
      },
    ],
    plans: [
      { id: 'p_old', ownerId: 'e_old', owner: '老档角色', title: '旧档未标注计划', status: 'active' },
      { id: 'p_pub', ownerId: 'e_old', owner: '老档角色', title: '旧档公开计划', status: 'active', visibility: 'public' },
    ],
    commitments: [
      { id: 'c_sim', ownerId: 'e_old', ownerName: '老档角色', content: '旧模拟承诺', status: 'active', source: 'simulation' },
      { id: 'c_man', ownerId: 'e_old', ownerName: '老档角色', content: '旧手动承诺', status: 'active', source: 'manual' },
    ],
    pendingInitiatives: [
      { id: 'pi_old', fromName: '老档角色', targetName: '玩家', action: '旧待响应动议', status: 'pending' },
    ],
    interactions: [
      { id: 'ix_inf', participants: ['老档角色'], description: '旧模型推断行动', source: 'model-inference', certainty: 'inferred' },
      { id: 'ix_inf_pub', participants: ['老档角色'], description: '旧档显式标public的模型推断互动', source: 'model-inference', certainty: 'inferred', visibility: 'public' },
      { id: 'ix_leg', participants: ['老档角色', '玩家'], description: '旧普通互动记录', source: 'chat', certainty: 'observed' },
      { id: 'ix_pub', participants: ['老档角色'], description: '旧明确公开互动', source: 'manual', visibility: 'public' },
    ],
  };

  const w = store.normalizeWorld(legacy);
  const ks = w.entities[0].knowledge;
  assert.equal(ks.length, 4, 'must NEVER delete any legacy knowledge record');
  assert.equal(ks.find(k => k.id === 'k_untagged').visibility, 'owner');
  assert.equal(ks.find(k => k.id === 'k_rumor_untagged').visibility, 'owner', 'missing visibility on rumor certainty must migrate fail-closed to owner');
  assert.equal(ks.find(k => k.id === 'k_priv').visibility, 'owner');
  assert.equal(ks.find(k => k.id === 'k_pub').visibility, 'public');

  assert.equal(w.plans.length, 2, 'must NEVER delete any legacy plan');
  assert.equal(w.plans.find(p => p.id === 'p_old').visibility, 'private');
  assert.equal(w.plans.find(p => p.id === 'p_pub').visibility, 'public');

  assert.equal(w.commitments.length, 2, 'must NEVER delete any legacy commitment');
  assert.equal(w.commitments.find(c => c.id === 'c_sim').visibility, 'participants');
  assert.equal(w.commitments.find(c => c.id === 'c_man').visibility, 'public');

  assert.equal(w.pendingInitiatives.length, 1, 'must NEVER delete any legacy pendingInitiative');
  assert.equal(w.pendingInitiatives[0].visibility, 'participants');

  assert.equal(w.interactions.length, 4, 'must NEVER delete any legacy interaction');
  assert.equal(w.interactions.find(x => x.id === 'ix_inf').visibility, 'private', 'legacy model-inference interaction must migrate to private');
  assert.equal(w.interactions.find(x => x.id === 'ix_inf_pub').visibility, 'private', 'legacy model-inference interaction with explicit public MUST be forced to private');
  assert.equal(w.interactions.find(x => x.id === 'ix_leg').visibility, 'participants', 'other legacy untagged interaction must migrate to participants, NEVER public');
  assert.equal(w.interactions.find(x => x.id === 'ix_pub').visibility, 'public');
});

console.log(`\nlegacy-migration.test.mjs: ${passed}/${passed} passed.`);
