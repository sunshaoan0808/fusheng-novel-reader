/* alias2b: 误报回归。分诊不等于定罪；只用固定合成样本，不调用真实 LLM。 */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const source = fs.readFileSync('www/rp/distill_crossname.js', 'utf8');
let passed = 0;
function check(label, actual, expected) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected, label);
  passed++;
}
function load(chat) {
  const context = vm.createContext({ DISTILL_LLM: { chat } });
  vm.runInContext(source, context, { filename: 'distill_crossname.js' });
  return context.DISTILL_CROSSNAME;
}
const roster = ['林黛玉', '贾宝玉', '甄宝玉', '王熙凤', '王夫人', '晴雯', '袭人'];
const aliases = { 林黛玉: ['黛玉', '林妹妹'], 贾宝玉: ['宝玉'], 王熙凤: ['凤姐'], 王夫人: ['王太太'] };
const X = load(async () => { throw new Error('确定性分诊不得调用裁判'); });
const triage = (fields, ch = '林黛玉') => X.triageFields(fields, ch, roster, aliases);

// 每个高危字段都验本人本名/别名与串名阳性；不是删名单来获得假绿。
for (const field of X.HIGH_RISK_FIELDS) {
  check(field + ': 本名与配角共现不分诊', triage({ [field]: '林黛玉与贾宝玉相识，寄居贾府。' }), []);
  check(field + ': 别名与配角共现不分诊', triage({ [field]: '林妹妹与宝玉相识，寄居贾府。' }), []);
  const value = '贾宝玉衔玉而生，在大观园题额。';
  check(field + ': 整段他人仍分诊', triage({ [field]: value }), [{ field, value, others: ['贾宝玉'] }]);
}
// 天然写他人的字段不送审（与高危字段并存时也不能被顺带清理）。
const relationFields = ['relationships_summary', 'others_impression', 'key_bonds', 'foil_pairs', 'reputation'];
for (const field of relationFields) {
  check(field + ': 密集他人名不分诊', triage({ [field]: '贾宝玉亲近，王熙凤照料，王夫人疏远，晴雯与袭人作对照。' }), []);
}
for (const value of ['', '   ', null, 42, ['贾宝玉'], { text: '贾宝玉' }]) {
  check('空值/非字符串不分诊: ' + JSON.stringify(value), triage({ key_events: value }), []);
}
check('无名的本人经历不凭空归属他人', triage({ life_experience: '幼年丧母，寄居外祖母家，常感身世飘零。' }), []);
check('凤姐别名不能因提及王夫人误送审', triage({ core_identity: '凤姐协理内务，受王夫人信任。' }, '王熙凤'), []);
check('王夫人本名不能因提及凤姐误送审', triage({ core_identity: '王夫人将内务交给凤姐。' }, '王夫人'), []);
const positive = [
  ['王熙凤', '王夫人是贾政之妻。', ['王夫人']],
  ['王夫人', '凤姐协理宁国府。', ['王熙凤']],
  ['晴雯', '袭人服侍宝玉，性情温顺。', ['贾宝玉', '袭人']],
  ['袭人', '晴雯撕扇，性情刚烈。', ['晴雯']],
  ['林黛玉', '甄宝玉来自甄家。', ['贾宝玉', '甄宝玉']]
];
for (const [ch, value, others] of positive) {
  check('易混人物仍送审: ' + ch, triage({ core_identity: value }, ch), [{ field: 'core_identity', value, others }]);
}
// 共享子串只作候选，不在分诊阶段裁决“甄宝玉”到底是谁。
check('输入字段与名单不得被分诊改写', (() => {
  const fields = { core_identity: '贾宝玉衔玉而生。' };
  const names = roster.slice();
  const index = JSON.parse(JSON.stringify(aliases));
  const before = JSON.stringify({ fields, names, index });
  X.triageFields(fields, '林黛玉', names, index);
  return JSON.stringify({ fields, names, index }) === before;
})(), true);

// 合理他人提及会进入分诊；裁判 ok 才是此层的误报对照，不要求零送审。
(async () => {
  const legitimate = {
    life_experience: '幼年丧母后寄居贾母处，与贾宝玉一同长大。',
    core_identity: '贾宝玉的姑表妹，寄居荣国府的孤女。',
    key_events: '听闻贾宝玉挨打，前去探望，劝他保重。',
    fear_triggers: '担心贾宝玉移情，触及被抛弃的恐惧。',
    decision_rules: '与王熙凤交涉时先顾全礼数，再表达自己的诉求。',
    inner_conflict: '既信任贾宝玉，又因身世而不敢坦言心意。'
  };
  let calls = 0;
  const judge = load(async (messages, opts) => {
    calls++;
    const payload = JSON.parse(messages[1].content);
    check('裁判收到目标人物', payload.character, '林黛玉');
    check('裁判收到本人别名', payload.aliases, aliases.林黛玉);
    check('仅高危疑似字段送审', payload.fields.map(f => f.field).sort(), Object.keys(legitimate).sort());
    check('裁判副本文本与原字段相同', payload.fields.every(f => f.text === legitimate[f.field]), true);
    check('裁判阶段口径', opts.stage, 'judge');
    return { content: JSON.stringify(Object.fromEntries(Object.keys(legitimate).map(k => [k, 'ok']))) };
  });
  const final = {
    林黛玉: { fields: { ...legitimate, key_bonds: '贾宝玉、王熙凤', reputation: '王夫人不喜' } },
    王熙凤: { fields: { core_identity: '凤姐协理内务，受王夫人信任。' } }
  };
  const before = JSON.stringify(final);
  const result = await judge.reviewProfiles(final, { rosterNames: roster, aliasIndex: aliases });
  check('合理他人提及逐字段保留', JSON.stringify(final), before);
  check('误报对照无剥离/无未核实', result, { stripped: [], unverified: [] });
  check('本人/关系字段零额外调用', calls, 1);

  // 同角色混合判定：仅阳性字段剥离，ok 字段与天然关系字段保留。
  const mixed = load(async () => ({ content: JSON.stringify({ life_experience: 'ok', core_identity: 'cross' }) }));
  const mixedFinal = { 林黛玉: { fields: {
    life_experience: legitimate.life_experience,
    core_identity: '贾宝玉衔玉而生，是贾政之子。',
    key_bonds: '与贾宝玉青梅竹马。'
  } } };
  const mixedResult = await mixed.reviewProfiles(mixedFinal, { characters: roster, aliasIndex: aliases });
  check('混合判定仅剥离串名阳性', mixedFinal.林黛玉.fields, {
    life_experience: legitimate.life_experience, core_identity: '', key_bonds: '与贾宝玉青梅竹马。'
  });
  check('阳性记录精确定位角色字段', mixedResult, {
    stripped: [{ character: '林黛玉', field: 'core_identity', others: ['贾宝玉'] }], unverified: []
  });

  // 裁判不可用/错误/漏判绝不把疑似当定罪；同时保留 unverified 可见性。
  const unavailable = [
    ['超时', async () => { throw new Error('fixture timeout'); }],
    ['非 JSON', async () => ({ content: '无法判定' })],
    ['漏判', async () => ({ content: '{}' })],
    ['非法 verdict', async () => ({ content: '{"life_experience":"maybe"}' })]
  ];
  for (const [label, chat] of unavailable) {
    const fields = { life_experience: legitimate.life_experience, key_bonds: '与贾宝玉青梅竹马。' };
    const fin = { 林黛玉: { fields } };
    const original = JSON.stringify(fin);
    const res = await load(chat).reviewProfiles(fin, { rosterNames: roster, aliasIndex: aliases });
    check(label + ': 原字段不丢失', JSON.stringify(fin), original);
    check(label + ': 不能剥离', res.stripped, []);
    check(label + ': 未核实精确定位', res.unverified.map(f => [f.character, f.field]), [['林黛玉', 'life_experience']]);
    check(label + ': 未核实原因非空', res.unverified.every(f => typeof f.error === 'string' && f.error.length > 0), true);
  }
  console.log('distill_crossname_false_positive: ' + passed + ' pass, 0 fail (fixed fixtures, no live LLM)');
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
