import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installStMock } from './_mock-env.mjs';

installStMock({
  chat: [
    { is_user: true, name: '玩家', mes: '林夕换上了一身暗红色礼服裙，提着灯笼走进后院。' },
  ],
  characters: [
    {
      name: '林夕',
      description: '林夕平日爱穿青色长衫，性格温婉。',
      personality: '温婉聪慧',
      scenario: '王都夜宴',
      first_mes: '林夕微笑着向你走来。',
    },
  ],
});

const store = await import('../core/store.js');
const pp = await import('../core/profile-pipeline.js');
const wp = await import('../core/world-premise.js');
const ad = await import('../core/auto-director.js');
const adapter = await import('../core/adapter.js');
const nm = await import('../core/npc-momentum.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

await test('1. [v4.5.19 Fix 1] Profile re-parse overwrites stale state.attire with live current.attire (respecting manual lock)', async () => {
  const w = store.getWorld();
  const s = store.getSettings();
  s.api.baseUrl = 'http://127.0.0.1:9999/v1';
  s.api.model = 'mock-model';

  w.entities = [
    {
      id: 'e_lx',
      name: '林夕',
      kind: 'character',
      status: 'active',
      visibility: 'public',
      state: { location: '后院', attire: '青色常服长衫' },
      manualLocks: {},
      source: { type: 'card' },
      provenance: {},
    },
    {
      id: 'e_locked',
      name: '林夕锁定版',
      kind: 'character',
      status: 'active',
      visibility: 'public',
      state: { location: '后院', attire: '手动锁定白裙' },
      manualLocks: { 'state.attire': true },
      source: { type: 'card' },
      provenance: {},
    },
  ];

  globalThis.fetch = async () => {
    const body = JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            character: {
              name: '林夕',
              importance: 'core',
              identity: { storyRole: '主角', classificationConfidence: 0.9 },
              core: { attire: '青色常服长衫', occupation: '茶馆掌柜' },
              current: { attire: '暗红色礼服裙', goals: ['打探夜宴消息'] },
              completeness: { score: 80 },
            },
          }),
        },
      }],
    });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };

  await pp.parseSingleCharacter('e_lx');
  assert.equal(w.entities[0].state.attire, '暗红色礼服裙', 'unlocked state.attire MUST update from live current.attire');
  assert.equal(w.entities[0].profile?.aiParsed?.core?.attire, '青色常服长衫', 'core.attire stays default attire');
  assert.equal(w.entities[0].profile?.aiParsed?.current?.attire, '暗红色礼服裙', 'current.attire stored on aiParsed');

  await pp.parseSingleCharacter('e_locked');
  assert.equal(w.entities[1].state.attire, '手动锁定白裙', 'manually locked state.attire MUST NOT be overwritten');

  // fastMode full scan: new current.attire MUST override old current.attire instead of keeping stale value
  w.entities[0].profile.aiParsed.current.attire = '旧礼服裙';
  globalThis.fetch = async () => {
    const body = JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            cardAssessment: { isCharacterCard: true, cardMode: 'single_character', cardType: '角色卡', reason: 'ok' },
            characters: [{
              name: '林夕',
              importance: 'core',
              identity: { storyRole: '主角', classificationConfidence: 0.9 },
              core: { attire: '青色常服长衫', occupation: '茶馆掌柜' },
              current: { attire: '夜行黑衣斗篷', goals: ['潜入仓库'] },
              completeness: { score: 85 },
            }],
          }),
        },
      }],
    });
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  await pp.scanWorld({ fastMode: true });
  const lxAfterFast = store.getWorld().entities.find(e => e.id === 'e_lx');
  assert.equal(lxAfterFast.profile?.aiParsed?.current?.attire, '夜行黑衣斗篷', 'fastMode merge MUST prefer new current.attire over stale value');
  assert.equal(lxAfterFast.state?.attire, '夜行黑衣斗篷', 'fastMode scan MUST update state.attire to new live attire');
});

await test('2. [v4.5.19 Fix 2] Worldbook NTR mode detection, anti-false-positive on 修罗场/第三者, and truncation preservation', async () => {
  // Anti-false-positive: 修罗场 / 第三者 / 抢走 without real NTR must stay ntrMode='none'
  const romance = wp.classifyPremiseHeuristic('校园纯爱甜宠故事，虽然偶有情敌修罗场和第三者想抢走男主注意力，但男女主双向奔赴始终专一。');
  assert.equal(romance.ntrMode, 'none', 'ordinary 修罗场/第三者/抢走 MUST NOT trigger NTR');
  assert.notEqual(romance.primaryGenre, 'ntr_drama', 'primaryGenre must not be ntr_drama');

  // Explicit forbidden NTR -> ntrMode='forbidden' & excludedGenres includes ntr_drama
  const forbid = wp.classifyPremiseHeuristic('现代都市纯爱故事。排雷声明：纯爱无NTR，明确禁止任何绿帽出轨情节。');
  assert.equal(forbid.ntrMode, 'forbidden', 'explicit 无NTR must set ntrMode=forbidden');
  assert.ok(forbid.excludedGenres.includes('ntr_drama'), 'forbidden NTR must sync excludedGenres');

  // Explicit core NTR -> ntrMode='core'
  const coreNtr = wp.classifyPremiseHeuristic('黑暗向NTR剧情，黄毛步步紧逼，苦主无力阻止恶堕与寝取展开。');
  assert.equal(coreNtr.ntrMode, 'core', 'explicit core NTR must set ntrMode=core');
  assert.equal(coreNtr.primaryGenre, 'ntr_drama');

  // Worldbook assembly preserves late/short NTR排雷 entry even when earlier entries exceed 2400 chars
  const fillerEntries = Array.from({ length: 12 }, (_, i) => ({
    comment: `常规背景设定 ${i + 1}`,
    content: `这是一段关于大陆地理、商业制度、货币体系与气候变迁的详尽背景介绍，编号${i + 1}。`.repeat(12),
    constant: false,
  }));
  fillerEntries.push({
    comment: '排雷说明',
    content: '排雷：纯爱无NTR，禁止绿帽。',
    constant: false,
  });
  const collected = adapter.collectPremiseSources({
    card: { name: '长世界书测试卡', fields: { description: '宏大奇幻世界背景。' }, worldbook: { entries: fillerEntries } },
    maxTotalChars: 2400,
  });
  assert.ok(collected.text.includes('纯爱无NTR'), 'late short NTR/排雷 entry MUST be preserved above 2400-char truncation');

  // normalizeWorldPremise 3-rule convergence (no conflicting primaryGenre + ntrMode states)
  const convCore = nm.normalizeWorldPremise({ primaryGenre: 'pure_romance', ntrMode: 'core' });
  assert.equal(convCore.primaryGenre, 'ntr_drama', 'ntrMode=core MUST converge primaryGenre to ntr_drama');
  assert.ok(convCore.subGenres.includes('pure_romance'), 'old primaryGenre demoted cleanly to subGenres');
  const convElem = nm.normalizeWorldPremise({ primaryGenre: 'pure_romance', ntrMode: 'element' });
  assert.equal(convElem.primaryGenre, 'pure_romance');
  assert.ok(convElem.subGenres.includes('ntr_drama'), 'ntrMode=element MUST include ntr_drama in subGenres');
  const convSync = nm.normalizeWorldPremise({ primaryGenre: 'ntr_drama', ntrMode: 'none' });
  assert.equal(convSync.ntrMode, 'core', 'primaryGenre=ntr_drama with ntrMode=none MUST auto-sync to ntrMode=core');

  // classifyPremiseWithLlm MUST NOT hard-clamp maxTokens to 1600 by default
  let capturedPremiseOpts = null;
  await wp.classifyPremiseWithLlm('校园纯爱甜宠故事，双向奔赴。'.repeat(8), {
    callModelFn: async (_t, _m, opts) => {
      capturedPremiseOpts = opts;
      return { primaryGenre: 'pure_romance', ntrMode: 'none', subGenres: [], excludedGenres: [] };
    },
  });
  assert.equal(capturedPremiseOpts.maxTokens, undefined, 'world-premise MUST NOT hard-clamp maxTokens to 1600');
});

await test('3. [v4.5.19 Fix 4] Auto-director context preserves latest chat ending (tail-preserving) & prompt bans micro-actions', async () => {
  const w = store.getWorld();
  const longEnding = '就在此时，密室铁门轰然打开，黑衣人亮出皇家密令要求你立刻交出账本！';
  const longMsg = '前面是长达一千多字的环境铺垫与茶馆喧闹声描写。'.repeat(65) + longEnding;
  assert.ok(longMsg.length > 1400);

  const ctx = ad.buildAutoDirectorContext(w, [
    { role: 'user', name: '玩家', text: '我推开茶馆后门走进去。' },
    { role: 'assistant', name: '角色', text: longMsg },
  ]);
  assert.ok(ctx.text.includes(longEnding), 'latest message ending MUST be preserved in director context');
  assert.ok(ctx.text.includes('当前最新正文结尾，下一步必须紧接此处推进'), 'explicit latest ending anchor MUST be present');
  assert.ok(ctx.text.includes('……（中段略）……'), 'overlong message uses head+tail preserving truncation');

  // Two 1100+ char long messages: last 20 chars of latest message MUST survive pushSection without being sliced at 2200
  const msgA = '第一条超长正文铺垫与对话。'.repeat(110);
  const tail20 = '最后二十字关键转折暗门骤然开启！';
  const msgB = '第二条超长正文描写与心理活动。'.repeat(110) + tail20;
  const ctx2 = ad.buildAutoDirectorContext(w, [
    { role: 'user', name: '玩家', text: msgA },
    { role: 'assistant', name: '角色', text: msgB },
  ]);
  assert.ok(ctx2.text.includes(tail20), 'last 20 chars of latest 1100+ char message MUST NOT be truncated by pushSection');
});

await test('4. [v4.5.19 Fix 3] Auto-director honors autonomous recommendedStyle & selectionReason instead of defaulting to index 0', async () => {
  const w = store.getWorld();
  const dir = ad.getAutoDirector(w);
  dir.mode = 'auto';

  const res = await ad.runAutoDirector(w, {
    visibleMsgs: [
      { role: 'user', name: '玩家', text: '我亮出信物，逼问掌柜账本下落。' },
      { role: 'assistant', name: '掌柜', text: '掌柜脸色骤变，正要开口，门外突然传来急促的马蹄声。' },
    ],
    forcePropose: true,
    callModelFn: async (_tag, messages, opts) => {
      assert.equal(opts.maxTokens, undefined, 'auto-director MUST NOT hard-clamp maxTokens to 1500 (let llm.js use user api.maxTokens)');
      const sysPrompt = messages[0]?.content || '';
      assert.ok(sysPrompt.includes('recommendedStyle'), 'prompt must require recommendedStyle');
      assert.ok(sysPrompt.includes('严禁纯微动作水剧情'), 'prompt must ban pure micro-action filler');
      return {
        decision: 'propose',
        reason: '门外马蹄声是最佳破局节点',
        recommendedStyle: 'twist_contrast',
        selectionReason: '紧接门外马蹄声，反差破局能立刻揭开来者身份并推高张力。',
        proposals: [
          {
            style: 'character_intimate',
            title: '掌柜低声托付私情',
            hook: '掌柜趁乱压低声音向你坦白自己曾受过你家族恩惠，主动递出暗格钥匙。',
            involvedNpcs: ['掌柜'],
          },
          {
            style: 'plot_momentum',
            title: '巡城卫队封锁街口',
            hook: '巡城卫队敲响茶馆大门盘查可疑商队，逼迫众人立刻藏匿账本。',
            involvedNpcs: ['掌柜'],
          },
          {
            style: 'twist_contrast',
            title: '破门而入的竟是熟人盟友',
            hook: '踢开大门的并非追兵，而是伪装成税官的老熟人，当场反客为主替你解围并抛出一桩新交易。',
            involvedNpcs: ['掌柜'],
          },
        ],
      };
    },
  });

  assert.equal(res.recommendedStyle, 'twist_contrast', 'recommendedStyle preserved');
  assert.ok(res.selectionReason.includes('反差破局'), 'selectionReason preserved');
  const twistProp = res.proposals.find(p => p.style === 'twist_contrast');
  const intimateProp = res.proposals.find(p => p.style === 'character_intimate');
  assert.equal(twistProp.rank, 'primary', 'recommendedStyle proposal MUST be promoted to rank=primary');
  assert.notEqual(intimateProp.rank, 'primary', 'index 0 proposal MUST NOT stay primary when another style is recommended');

  ad.applyAutoDirectorResult(w, res);
  const adAfter = ad.getAutoDirector(w);
  assert.equal(adAfter.recommendedStyle, 'twist_contrast');
  assert.equal(adAfter.proposals.find(p => p.style === 'twist_contrast')?.status, 'adopted', 'auto mode MUST adopt recommendedStyle (twist_contrast), not index 0');
  assert.equal(adAfter.proposals.find(p => p.style === 'character_intimate')?.status, 'ready', 'index 0 remains ready');
});

await test('5. [v4.5.19 Fix 5] Top-bar tab order & NTR mode selector in ui/panel.js', async () => {
  const panelSrc = readFileSync(new URL('../ui/panel.js', import.meta.url), 'utf8');
  const tabBlockMatch = panelSrc.match(/const tabs = \[[\s\S]*?\];/);
  assert.ok(tabBlockMatch, 'tabs array found in ui/panel.js');
  const keys = [...tabBlockMatch[0].matchAll(/\['([a-z_]+)',/g)].map(m => m[1]);
  assert.deepEqual(
    keys,
    ['overview', 'archive', 'npc_theater', 'director', 'hints', 'settings'],
    'tab order MUST be 总览 -> 世界档案 -> NPC幕后 -> 自主导演 -> 潜意识暗示 -> 设置'
  );
  assert.ok(panelSrc.includes('id="og-wp-ntr-mode"'), 'NTR mode dropdown present in world premise card');
  assert.ok(panelSrc.includes('🎯 导演自主首推'), 'director autonomous recommendation badge present');
});

console.log(`\nv4519-live-fixes.test.mjs: ${passed}/${passed} passed.`);
