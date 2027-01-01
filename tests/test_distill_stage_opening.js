/* 剧本包 plot.sections[].opening 覆盖优先：用于把原著第一章开头直接作为开场白。 */
const fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log('FAIL:', n)); };
const ex = {
  plot: { sections: [
    { title: '第一章、妈妈', summary: '第一章、妈妈\n我家在北方的一个二线城市。', plot_summary: '叙述者交代家境；父亲在政府工作，母亲在银行。', opening: '第一章、妈妈\n我家在北方的一个二线城市。' },
    { title: '第五章、初吻', summary: '一家三口吃晚饭' }
  ] },
  meta: { id: 'pkg_test', novel: 'test' },
  characters: {}
};
const pkg = { id: 'pkg_test', novel: 'test', characters: [{ name: '妈妈' }] };
const window = {};
const ctx = { window, console, Date, JSON, Math, String, Number, Object, Array, RegExp, isFinite, parseInt, parseFloat };
ctx.globalThis = ctx;
ctx.DISTILL_PACKAGE = { getData: (id, k) => ex[k] || null, listCharacterCards: () => [{ name: '妈妈', hasCard: true }], getPackage: () => pkg };
window.__DATA__ = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('www/rp/distill_builtin.js', 'utf8'), ctx, { filename: 'distill_builtin.js' });
const d = window.RP_DISTILL_BUILTIN.director('distill_pkg_test');
t('director 生成 2 幕', d && d.stages.length === 2);
t('sections[0].opening 覆盖摘要开场', d.stages[0].opening.text.indexOf('第一章、妈妈') === 0 && d.stages[0].opening.text.indexOf('叙述者交代家境') < 0);
t('sourceOpening 标记 prewritten', d.stages[0].opening.prewritten === true && d.stages[0].opening.sourceOpening === true && !d.stages[0].opening.fromSummary);
t('无 opening 的幕仍回退摘要开场', d.stages[1].opening.fromSummary === true && d.stages[1].opening.text.indexOf('第五章、初吻') >= 0);
 t('节点用 plot_summary 而不是旧版摘要开场', d.nodes.some(n => String(n.intent||'').indexOf('父亲在政府工作') >= 0 || String(n.title||'').indexOf('叙述者交代家境') >= 0));
 t('旧版兼容 summary 保持现场开场（不含【本幕背景】）', d.stages[0].opening.text.indexOf('第一章、妈妈') === 0 && d.stages[0].description.indexOf('叙述者交代家境') >= 0);
console.log(`test_distill_stage_opening: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
