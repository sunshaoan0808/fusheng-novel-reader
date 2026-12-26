/* 剧本包蒸馏卡的早/中/后三期必须转成 RP_STAGE 可消费的 stages，
 * 不能把三套字段并排塞进 base fields。 */
const fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log('FAIL:', n)); };
const sections = Array.from({length: 8}, (_, i) => ({ title: '第' + (i + 1) + '幕', summary: '第' + (i + 1) + '幕情节。' }));
const card = {
  name: '甲',
  _distill: {
    early: { core_identity: '童年', trauma_scar: '早期创伤' },
    mid: { core_identity: '青年', trauma_scar: '中期创伤' },
    late: { core_identity: '成年', trauma_scar: '后期创伤' },
    core_identity: '扁平值'
  }
};
const pkg = { id: 'pkg_test', novel: '测试书', characters: [{ name: '甲' }] };
const window = { __DATA__: {} };
const ctx = { window, console, Date, JSON, Math, String, Number, Object, Array, RegExp, isFinite, parseInt, parseFloat, localStorage: { getItem: () => '{}', setItem: () => {} } };
ctx.globalThis = ctx; ctx.window.localStorage = ctx.localStorage;
ctx.DISTILL_PACKAGE = {
  getData: (id, k) => k === 'plot' ? { sections } : (k === 'worldbook' ? { items: [{ name: '早', desc: '早期条目', first_chunk: 'ch001' }, { name: '晚', desc: '后期条目', first_chunk: 'ch098' }] } : null),
  listCharacterCards: () => [card],
  getCharacterCard: () => card,
  listPackages: () => [{ id: pkg.id }],
  getPackage: () => pkg
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('www/rp/persona_resolve.js', 'utf8'), ctx, { filename: 'persona_resolve.js' });
vm.runInContext(fs.readFileSync('www/rp/distill_builtin.js', 'utf8'), ctx, { filename: 'distill_builtin.js' });
window.RP_DISTILL_BUILTIN.ensureBooks();
const rp = window.__DATA__.rp_cards['distill_pkg_test'][0];
const S = vm.runInContext('RP_STAGE', ctx);
t('卡生成 stages(早/中/后)', rp && Array.isArray(rp.stages) && rp.stages.length === 3);
t('base fields 不含三层 early/mid/late', rp && rp.fields.early === undefined && rp.fields.mid === undefined && rp.fields.late === undefined);
t('third 映射: ch1-3 early / ch4-6 mid / ch7-8 late',
  S.stageForSection(rp, { chunk_range: ['ch1'] }) === 'early' &&
  S.stageForSection(rp, { chunk_range: ['ch5'] }) === 'mid' &&
  S.stageForSection(rp, { chunk_range: ['ch8'] }) === 'late');
t('resolveCard 只拿当前阶段字段', S.resolveCard(rp, 'late').fields.core_identity === '成年' && S.resolveCard(rp, 'early').fields.core_identity === '童年');
t('run.sections 保留 chunk_range 供自动切段', window.__DATA__.runs['distill_pkg_test'].sections[7].chunk_range[0] === 'ch8');
t('worldbook first_chunk 保留', window.__DATA__.runs['distill_pkg_test'].worldbook[0].first_chunk === 'ch001');
console.log(`test_distill_stage_timeline: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
