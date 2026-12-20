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

console.log('distill_crossname_false_positive: ' + passed + ' pass, 0 fail (deterministic)');
