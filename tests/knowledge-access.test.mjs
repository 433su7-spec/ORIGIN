import assert from 'node:assert/strict';
import {
  parseLocationStructure,
  isSameScopeLocation,
  resolveVisibility,
  canEntityKnow,
  canEntitySeeCommitment,
  canEntitySeePlan,
  canShareKnowledge,
  projectEntitiesForWorldModule,
  resolveModelPlanVisibility,
  resolveModelEventVisibility,
  verifyPropagationSource,
  verifyPlayerVisibleSource,
} from '../core/knowledge-access.js';
import {
  normalizeKnowledgeVisibility,
  recordEntityKnowledge,
  transferKnowledge,
  filterEventsForContext,
} from '../core/cognition.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('1. parseLocationStructure & isSameScopeLocation 4-level isolation & fail-closed', () => {
  assert.equal(parseLocationStructure(''), null);
  assert.equal(parseLocationStructure('未知'), null);
  assert.equal(parseLocationStructure('未明确'), null);
  assert.equal(parseLocationStructure('无'), null);
  assert.equal(parseLocationStructure('暂无'), null);
  assert.equal(isSameScopeLocation('未知', '未知'), false);
  assert.equal(isSameScopeLocation('未明确', '未明确'), false);
  assert.equal(
    isSameScopeLocation('中华人民共和国东海市星海新区星海大厦A座三楼301室', '中华人民共和国东海市星海新区星海大厦A座三楼302室'),
    false
  );
  assert.equal(isSameScopeLocation('松林大酒店3楼301室', '松林大酒店3层301号房'), true);
  assert.equal(isSameScopeLocation('A栋2楼书房', 'A楼二层书房'), true);
  assert.equal(isSameScopeLocation('A栋2楼书房', 'B栋2楼书房'), false);
  assert.equal(isSameScopeLocation('酒店大厅', '酒店地下室'), false);
});

test('2. resolveVisibility normalizes enum and fails closed on invalid/corrupt values', () => {
  assert.equal(resolveVisibility('PUBLIC'), 'public');
  assert.equal(resolveVisibility('participants'), 'participants');
  assert.equal(resolveVisibility('local'), 'local');
  assert.equal(resolveVisibility('rumor'), 'rumor');
  assert.equal(resolveVisibility('owner'), 'owner');
  assert.equal(resolveVisibility('private'), 'private');
  assert.equal(resolveVisibility(''), 'owner');
  assert.equal(resolveVisibility('corrupted_val'), 'owner');
  assert.equal(resolveVisibility('corrupted_val', 'private'), 'private');
  assert.equal(resolveVisibility(null, 'private'), 'private');
});

test('3. canEntityKnow strictly separates certainty from visibility (rumor !== public)', () => {
  const lx = { id: 'e_lx', name: '林夕', state: { location: '海湾会客厅' } };
  const zm = { id: 'e_zm', name: '周明', state: { location: '海湾会客厅' } };
  const wq = { id: 'e_wq', name: '王强', state: { location: '码头仓库' } };

  // certainty='rumor' with missing/owner visibility -> strictly owner-only!
  const kOwnerRumor = { fact: '林夕私下听来的小道消息', certainty: 'rumor', visibility: 'owner', ownerId: 'e_lx' };
  assert.equal(canEntityKnow(lx, kOwnerRumor), true);
  assert.equal(canEntityKnow(zm, kOwnerRumor), false);
  assert.equal(canShareKnowledge(kOwnerRumor), false);

  // visibility='rumor' is NOT equivalent to public (publicOnly=true must reject it!)
  const kRumor = { fact: '城东码头的传闻', certainty: 'rumor', visibility: 'rumor', scopeLocation: '码头仓库' };
  assert.equal(canEntityKnow(wq, kRumor), true);
  assert.equal(canEntityKnow(zm, kRumor), false, 'scoped rumor must not leak outside scopeLocation');
  assert.equal(canEntityKnow(wq, kRumor, { publicOnly: true }), false, 'rumor !== public');
  assert.equal(canShareKnowledge(kRumor, { publicOnly: true }), false, 'rumor !== public in publicOnly pool');
  assert.equal(canShareKnowledge(kRumor), false, 'scoped rumor MUST NOT enter global sharing pool without matching scopeLocation');
  assert.equal(canShareKnowledge(kRumor, { scopeLocation: '码头仓库' }), true, 'scoped rumor allowed within matching scopeLocation');
  assert.equal(canShareKnowledge(kRumor, { scopeLocation: '海湾会客厅' }), false, 'scoped rumor rejected for mismatched scopeLocation');
  const kGlobalRumor = { fact: '全城流传的旧闻', certainty: 'rumor', visibility: 'rumor' };
  assert.equal(canShareKnowledge(kGlobalRumor), true, 'global rumor without scopeLocation is eligible for rumor propagation pool');

  // public knowledge
  const kPub = { fact: '今晚停电通告', certainty: 'observed', visibility: 'public' };
  assert.equal(canEntityKnow(zm, kPub, { publicOnly: true }), true);
  assert.equal(canShareKnowledge(kPub, { publicOnly: true }), true);
});

test('4. canEntitySeeCommitment & canEntitySeePlan enforce 4-tier visibility', () => {
  const lx = { id: 'e_lx', name: '林夕', state: { location: '3楼301室' } };
  const zm = { id: 'e_zm', name: '周明', state: { location: '3楼301室' } };
  const wq = { id: 'e_wq', name: '王强', state: { location: '3楼302室' } };
  const w = { entities: [lx, zm, wq] };

  const cPriv = { id: 'c1', ownerId: 'e_lx', ownerName: '林夕', visibility: 'private', content: '自誓' };
  const cPart = { id: 'c2', ownerId: 'e_lx', ownerName: '林夕', partnerId: 'e_zm', partnerName: '周明', visibility: 'participants', content: '双人暗号' };
  const cLoc = { id: 'c3', ownerId: 'e_lx', ownerName: '林夕', visibility: 'local', content: '301室约定' };
  assert.equal(canEntitySeeCommitment(lx, cPriv, { world: w }), true);
  assert.equal(canEntitySeeCommitment(zm, cPriv, { world: w }), false);
  assert.equal(canEntitySeeCommitment(zm, cPart, { world: w }), true);
  assert.equal(canEntitySeeCommitment(wq, cPart, { world: w }), false);
  assert.equal(canEntitySeeCommitment(zm, cLoc, { world: w }), true);
  assert.equal(canEntitySeeCommitment(wq, cLoc, { world: w }), false);

  const pPriv = { id: 'p1', ownerId: 'e_lx', owner: '林夕', title: '秘密行动' }; // missing visibility -> private
  assert.equal(canEntitySeePlan(lx, pPriv, { world: w }), true);
  assert.equal(canEntitySeePlan(zm, pPriv, { world: w }), false);
});

test('5. [v4.5.15 P1-2] Forged public source & untrusted model visibility:public MUST NOT self-elevate or silently upgrade', () => {
  // Forged source text regex removed
  assert.equal(normalizeKnowledgeVisibility('', 'observed', '公开报道'), 'owner');
  assert.equal(normalizeKnowledgeVisibility('', 'observed', '世界公告'), 'owner');
  assert.equal(normalizeKnowledgeVisibility('', 'observed', '公共广播'), 'owner');
  // Untrusted direct visibility='public' without allowPublic=true downgrades to owner
  assert.equal(normalizeKnowledgeVisibility('public', 'observed', '公开事件'), 'owner');
  assert.equal(normalizeKnowledgeVisibility('public', 'observed', '公开事件', { allowPublic: true }), 'public');

  const ent = { id: 'e_k1', name: '林夕', knowledge: [] };
  recordEntityKnowledge(ent, { fact: '伪造公开情报', source: '公开报道', certainty: 'observed', visibility: 'public' });
  assert.equal(ent.knowledge[0].visibility, 'owner', 'model-claimed visibility:public without allowPublic must land as owner');

  // Existing participants/local/rumor MUST NOT silently upgrade to public without allowPublicUpgrade:true
  recordEntityKnowledge(ent, { fact: '局部密约情报', source: '密谈', certainty: 'told', visibility: 'participants', allowParticipants: true });
  recordEntityKnowledge(ent, { fact: '局部密约情报', source: '公开报道', certainty: 'observed', visibility: 'public', allowPublic: true });
  assert.equal(ent.knowledge[1].visibility, 'participants', 'existing participants knowledge must NOT silently upgrade without allowPublicUpgrade:true');

  // Explicit trusted upgrade works
  recordEntityKnowledge(ent, { fact: '局部密约情报', source: '官方广播', certainty: 'observed', visibility: 'public', allowPublic: true, allowPublicUpgrade: true });
  assert.equal(ent.knowledge[1].visibility, 'public');
});

test('6. [v4.5.15 P1-4 & P2-2] Scoped rumor events fail-closed in filterEventsForContext & model newPlans public guard', () => {
  const events = [
    { id: 'ev_pub', title: '全城停电公告', visibility: 'public' },
    { id: 'ev_rumor_global', title: '全城坊间流言', visibility: 'rumor' },
    { id: 'ev_rumor_scoped', title: '301室内部流言', visibility: 'rumor', scopeLocation: 'A座三楼301室' },
  ];
  const globalOut = filterEventsForContext(events, { mode: 'public', limit: 8 });
  assert.equal(globalOut.some(e => e.id === 'ev_pub'), true);
  assert.equal(globalOut.some(e => e.id === 'ev_rumor_global'), true);
  assert.equal(globalOut.some(e => e.id === 'ev_rumor_scoped'), false, 'scoped rumor event MUST NOT enter global context');

  const localMatch = filterEventsForContext(events, { mode: 'public', scopeLocations: ['A座3层301号房'], limit: 8 });
  assert.equal(localMatch.some(e => e.id === 'ev_rumor_scoped'), true, 'scoped rumor event allowed in matching scope');

  const w = { events };
  const pubOrg = { id: 'org_city', name: '市政厅', kind: 'organization', visibility: 'public' };
  const privChar = { id: 'e_lx', name: '林夕', kind: 'character' };
  assert.equal(resolveModelPlanVisibility(w, { title: '伪装公开计划', visibility: 'public' }, pubOrg), 'private', 'unbacked model public plan must fail-closed to private');
  assert.equal(resolveModelPlanVisibility(w, { title: '秘密囤积金条', visibility: 'public', publicEventId: 'ev_pub' }, privChar), 'private', 'unrelated private plan borrowing macro public event MUST fail-closed');
  assert.equal(resolveModelPlanVisibility(w, { title: '全城停电应急供电计划', visibility: 'public', publicEventId: 'ev_pub' }, pubOrg), 'public', 'public org plan causally linked to verified public event may be public');
  assert.equal(resolveModelPlanVisibility(w, { title: '全城坊间流言核查计划', visibility: 'public', publicEventId: 'ev_rumor_global' }, pubOrg), 'private', 'rumor event is not a verified public basis');
});

test('7. [v4.5.16 P1-1] Model knowledge CANNOT self-elevate to rumor/participants/local; program transferKnowledge still preserves verified rumor', () => {
  // Untrusted model outputs claiming rumor / participants / local MUST all land as owner
  assert.equal(normalizeKnowledgeVisibility('rumor', 'rumor', '小道消息'), 'owner');
  assert.equal(normalizeKnowledgeVisibility('participants', 'told', '私聊'), 'owner');
  assert.equal(normalizeKnowledgeVisibility('local', 'observed', '现场'), 'owner');
  // Program-authorized calls succeed cleanly
  assert.equal(normalizeKnowledgeVisibility('rumor', 'rumor', '传闻扩散', { allowRumor: true }), 'rumor');
  assert.equal(normalizeKnowledgeVisibility('participants', 'told', '参与者同步', { allowParticipants: true }), 'participants');
  assert.equal(normalizeKnowledgeVisibility('local', 'observed', '同地见证', { allowLocal: true }), 'local');

  const sender = { id: 'e_s', name: '林夕', knowledge: [] };
  const receiver = { id: 'e_r', name: '周明', knowledge: [] };
  recordEntityKnowledge(sender, { fact: '模型自标谣言', certainty: 'rumor', visibility: 'rumor' });
  assert.equal(sender.knowledge[0].visibility, 'owner', 'model-claimed rumor MUST fail-closed to owner');
  assert.equal(canShareKnowledge(sender.knowledge[0]), false, 'downgraded owner knowledge MUST NOT enter sharing pool');

  // Program-verified rumor still propagates via transferKnowledge
  recordEntityKnowledge(sender, { fact: '港口封锁流言', certainty: 'rumor', visibility: 'rumor', allowRumor: true });
  assert.equal(sender.knowledge[1].visibility, 'rumor');
  assert.equal(transferKnowledge(sender, receiver, '港口封锁流言', 3), true);
  assert.equal(receiver.knowledge[0].visibility, 'rumor', 'transferKnowledge must preserve program-verified rumor visibility');
});

test('8. [v4.5.16 P1-2 & P1-3 & P2-2] Delete verifiedPublicBasis spoof, arbitrate model events, & handle legacy offscreen_secret logs', () => {
  const pubOrg = { id: 'org1', name: '市政厅', kind: 'organization', visibility: 'public', state: { location: '市政广场' } };
  const pubChar = { id: 'e_p1', name: '林夕', kind: 'character', visibility: 'public', state: { location: '市政广场' } };
  const otherChar = { id: 'e_p2', name: '周明', kind: 'character', visibility: 'public', state: { location: '码头' } };
  const privChar = { id: 'e_h1', name: '暗影', kind: 'character', visibility: 'private', state: { location: '暗道' } };
  const w = {
    entities: [pubOrg, pubChar, otherChar, privChar],
    events: [
      { id: 'ev_pub_lx', title: '林夕公开演讲', visibility: 'public', participantIds: ['e_p1'], participants: ['林夕'] },
    ],
    plans: [],
    interactions: [],
    npcTheaterLogs: [],
  };

  // P1-2: Model-spoofed verifiedPublicBasis:true MUST BE REJECTED
  assert.equal(resolveModelPlanVisibility(w, { title: '伪造公开计划', visibility: 'public', verifiedPublicBasis: true }, otherChar), 'private');
  assert.equal(resolveModelPlanVisibility(null, { title: '通道伪造公开计划', visibility: 'public', verifiedPublicBasis: true }), 'private');
  // Unassociated participant referencing someone else's public event MUST BE REJECTED
  assert.equal(resolveModelPlanVisibility(w, { title: '搭便车公开计划', visibility: 'public', publicEventId: 'ev_pub_lx' }, otherChar), 'private');
  // Associated owner referencing verified public event with causal overlap -> public
  assert.equal(resolveModelPlanVisibility(w, { title: '林夕公开演讲答疑安排', visibility: 'public', publicEventId: 'ev_pub_lx' }, pubChar), 'public');
  // Caller-controlled 4th-arg programAuthorizedPublic -> public
  assert.equal(resolveModelPlanVisibility(w, { title: '程序核验计划', visibility: 'public' }, otherChar, { programAuthorizedPublic: true }), 'public');

  // P1-3 & v4.5.18: Model-proposed events only become public via programAuthorizedVisibility or structured public org planId
  w.plans.push({ id: 'pl_org_pub', ownerId: 'org1', owner: '市政厅', title: '市政广场庆典安保计划', status: 'active', visibility: 'public' });
  assert.equal(resolveModelEventVisibility(w, { title: '凭空伪造公开通告', visibility: 'public' }, { resolvedParticipantIds: ['e_p2'] }), 'private');
  assert.equal(resolveModelEventVisibility(w, { title: '涉及隐秘NPC的林夕公开演讲', visibility: 'public', parentEventId: 'ev_pub_lx' }, { resolvedParticipantIds: ['e_h1'] }), 'private');
  assert.equal(resolveModelEventVisibility(w, { title: '林夕公开演讲引发广场热议', visibility: 'public', parentEventId: 'ev_pub_lx' }, { resolvedParticipantIds: ['e_p1'] }), 'private', 'v4.5.18: 2-word parent overlap alone must NOT auto-elevate to public');
  assert.equal(resolveModelEventVisibility(w, { title: '林夕公开演讲引发广场热议', visibility: 'public' }, { resolvedParticipantIds: ['e_p1'], programAuthorizedVisibility: 'public' }), 'public', 'programAuthorizedVisibility grants public cleanly');
  assert.equal(resolveModelEventVisibility(w, { title: '市政厅发布广场庆典安保通告', visibility: 'public', planId: 'pl_org_pub' }, { resolvedParticipantIds: ['org1'] }), 'public', 'structured public org planId grants public cleanly');

  // v4.5.20: Private/offscreen_secret theater log isolates log content ONLY (never evicts the normal NPC entity);
  // unseen theater log or explicit entity visibility:'private' still strictly hides the entity.
  const wLog = {
    entities: [
      { id: 'e_sec', name: '顾沉', kind: 'character', status: 'active', state: { location: '仓库', doing: '转移箱子', privateGoal: '暗中调包' } },
      { id: 'e_unseen_log', name: '幽灵线人', kind: 'character', status: 'active', state: { location: '暗巷', doing: '潜伏' } },
    ],
    npcTheaterLogs: [
      { entityId: 'e_sec', entityName: '顾沉', visibility: 'offscreen_secret', worldVisibility: 'private', summary: '私密幕后行动' },
      { entityId: 'e_unseen_log', entityName: '幽灵线人', visibility: 'unseen', worldVisibility: 'private', summary: '未现身暗中活动' },
    ],
  };
  const projLog = projectEntitiesForWorldModule(wLog, wLog.entities, { fields: ['name', 'doing', 'location'] });
  assert.equal(projLog.length, 1, 'normal NPC with private theater log stays projected while unseen NPC stays hidden');
  assert.equal(projLog[0].name, '顾沉');
  assert.equal(projLog[0].privateGoal, undefined, 'privateGoal is NEVER projected to world modules');
  wLog.npcTheaterLogs.push({ entityId: 'e_unseen_log', entityName: '幽灵线人', visibility: 'public', worldVisibility: 'public', summary: '公开现身大厅' });
  assert.equal(projectEntitiesForWorldModule(wLog, wLog.entities).length, 2, 'newer public log restores unseen entity cleanly');
});

test('9. [v4.5.17 P1 & P2] Adversarial bypasses blocked: unrelated parentEventId, cause text spoof, random public org attach, bare 2-NPC rumor, & untagged entity state projection', () => {
  const pubOrg = { id: 'org_palace', name: '王室议会', kind: 'organization', visibility: 'public', state: { location: '王宫', publicGoal: '筹办王都庆典游行' } };
  const npcA = { id: 'e_a', name: '林夕', kind: 'character', visibility: 'public', state: { location: '广场', doing: '观礼' } };
  const npcB = { id: 'e_b', name: '周明', kind: 'character', visibility: 'public', state: { location: '广场', doing: '交谈' } };
  const untaggedNpc = { id: 'e_ut', name: '无标记路人', kind: 'character', state: { location: '地下暗室', doing: 'secret_meeting', publicGoal: '隐藏目标' } };

  const w = {
    entities: [pubOrg, npcA, npcB, untaggedNpc],
    events: [
      { id: 'ev_fest', title: '王都庆典', description: '王都广场盛大庆典游行开幕', visibility: 'public' },
    ],
    plans: [],
    interactions: [],
    npcTheaterLogs: [],
  };

  // Entry A: citing real public parentEventId for an UNRELATED secret coup -> MUST fail-closed to private
  assert.equal(
    resolveModelEventVisibility(w, { title: '地下室秘密政变', description: '密谋夺取军权', visibility: 'public', parentEventId: 'ev_fest' }, { resolvedParticipantIds: ['e_a'] }),
    'private',
    'unrelated event citing public parentEventId MUST fail-closed to private'
  );
  // v4.5.18: Unbacked model proposal citing parentEventId stays private even with shared words; programAuthorizedVisibility grants public
  assert.equal(
    resolveModelEventVisibility(w, { title: '王都庆典附近发生政变', description: '贵族趁烟花表演发动政变', visibility: 'public', parentEventId: 'ev_fest' }, { resolvedParticipantIds: ['e_a'] }),
    'private',
    'v4.5.18: coup citing public festival parentEventId with shared words MUST stay private'
  );
  assert.equal(
    resolveModelEventVisibility(w, { title: '王都庆典游行烟花引燃看台', description: '庆典游行现场突发火情', visibility: 'public' }, { resolvedParticipantIds: ['e_a'], programAuthorizedVisibility: 'public' }),
    'public',
    'program-authorized public follow-up succeeds'
  );

  // Entry B: spoofing public event title in cause text -> MUST fail-closed to private
  assert.equal(
    resolveModelEventVisibility(w, { title: '密室暗杀交易', description: '黑市雇佣杀手', cause: '参考王都庆典', visibility: 'public' }, {}),
    'private',
    'cause text mentioning public event title MUST NOT grant public visibility'
  );

  // Entry C: attaching public org to an UNRELATED event -> MUST fail-closed to private
  assert.equal(
    resolveModelEventVisibility(w, { title: '黑市走私毒药', description: '码头深夜交接违禁品', visibility: 'public' }, { resolvedParticipantIds: ['org_palace'] }),
    'private',
    'randomly attaching public org to unrelated event MUST fail-closed to private'
  );
  // Legitimate public org structured plan progression -> public
  w.plans.push({ id: 'pl_fest_parade', ownerId: 'org_palace', owner: '王室议会', title: '王都庆典游行筹办', status: 'active', visibility: 'public' });
  assert.equal(
    resolveModelEventVisibility(w, { title: '王室议会宣布王都庆典游行路线', description: '王都庆典游行正式启程', visibility: 'public', planId: 'pl_fest_parade' }, { resolvedParticipantIds: ['org_palace'] }),
    'public',
    'public org structured planId progression should succeed'
  );

  // P1-4: Two public NPCs listed as participants with ZERO traceable propagation source -> MUST fail-closed to private
  assert.equal(
    resolveModelEventVisibility(w, { title: '凭空捏造的皇室私生子秘闻', description: '毫无来源的秘密传闻', visibility: 'rumor' }, { resolvedParticipantIds: ['e_a', 'e_b'] }),
    'private',
    'bare 2 public NPCs without traceable propagation source MUST NOT create rumor'
  );

  // P2-1: Private plan borrowing unrelated macro public event ID -> MUST fail-closed to private
  assert.equal(
    resolveModelPlanVisibility(w, { title: '深夜潜入藏宝库', nextStep: '撬开暗锁', visibility: 'public', publicEventId: 'ev_fest' }, npcA),
    'private',
    'unrelated plan borrowing macro public event ID MUST fail-closed to private'
  );

  // v4.5.20: Normal untagged entity (e.g. extracted from character card) projects doing/location/publicGoal
  // to world-ledger modules, while explicit stateVisibility:'private' withholds state and privateGoal never leaks.
  const privStateNpc = { id: 'e_ps', name: '私密状态角色', kind: 'character', stateVisibility: 'private', state: { location: '密室', doing: '密谈', publicGoal: '掩护', privateGoal: '窃取钥匙' } };
  const proj = projectEntitiesForWorldModule(w, [npcA, untaggedNpc, privStateNpc], { fields: ['name', 'kind', 'doing', 'location', 'publicGoal'] });
  const utRow = proj.find(r => r.name === '无标记路人');
  assert.ok(utRow, 'untagged entity should remain projected');
  assert.equal(utRow.doing, 'secret_meeting', 'normal untagged entity keeps doing for world-ledger reasoning');
  assert.equal(utRow.location, '地下暗室', 'normal untagged entity keeps location for world-ledger reasoning');
  assert.equal(utRow.publicGoal, '隐藏目标', 'normal untagged entity keeps publicGoal for world-ledger reasoning');
  const psRow = proj.find(r => r.name === '私密状态角色');
  assert.ok(psRow, 'entity with stateVisibility:private retains identity');
  assert.equal(psRow.doing, undefined, 'explicit stateVisibility:private MUST withhold doing');
  assert.equal(psRow.location, undefined, 'explicit stateVisibility:private MUST withhold location');
  assert.equal(psRow.publicGoal, undefined, 'explicit stateVisibility:private MUST withhold publicGoal');
  const pubRow = proj.find(r => r.name === '林夕');
  assert.equal(pubRow.doing, '观礼', 'verified public entity should keep doing');

  // Verify playerVisibleSource: witnessed chat message passes; unbacked secret fails
  assert.equal(
    verifyPlayerVisibleSource(w, { fact: '林夕当着玩家的面交出铜钥匙' }, { recentVisibleMessages: [{ role: 'assistant', text: '林夕当着玩家的面交出铜钥匙，神色凝重。' }] }),
    true,
    'directly witnessed chat fact should be allowed into player knowledge'
  );
  assert.equal(
    verifyPlayerVisibleSource(w, { fact: '密室保险柜密码是9527' }, { recentVisibleMessages: [{ role: 'assistant', text: '今天天气晴朗，广场上很热闹。' }] }),
    false,
    'unbacked secret MUST NOT enter player knowledge'
  );
});

console.log(`\nknowledge-access.test.mjs: ${passed}/${passed} passed.`);
