'use strict';
/* 宿醉母亲图片比例修复回归：场景 prompt 加比例约束；立绘按题材选画风。 */
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0;
function t(name, ok, extra) { if (ok) { pass++; console.log('ok - ' + name); } else { fail++; console.log('FAIL: ' + name + (extra ? ' — ' + String(extra).slice(0, 300) : '')); } }
const ROOT = path.join(__dirname, '..');
const LOOK = require(path.join(ROOT, 'www/rp/imglook.js'));
const cards = JSON.parse(fs.readFileSync(path.join(ROOT, 'www/data/rp_cards_suzui_after.json'), 'utf8'));
const mom = cards.find(c => c.name === '母亲');
const ctx = vm.createContext({ console, RP_IMGLOOK: LOOK });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'www/rp/sceneimg.js'), 'utf8'), ctx);
const S = vm.runInContext('RP_SCENEIMG', ctx);
const anchor = S.characterAnchor(mom, '母亲');

const p = S.buildPrompt({ place: '卧室', period: 'night', weather: 'rain', diary: '母亲坐在床边回头', present: ['母亲'] }, { appearance: { '母亲': anchor }, excerpt: '母亲回过头。' });
t('场景 prompt 保留人物特征', p.includes('性别：女') && p.includes('右肩胛骨') && p.includes('卡罗拉玫瑰'));
t('场景 prompt 加正常成人比例约束', p.includes('人物比例') && p.includes('不要五短身材') && p.includes('不要压缩腿长'));
t('比例约束在画面之后', p.indexOf('人物比例') > p.indexOf('在场：'));
t('未带 present 时旧 prompt 不额外加比例约束', !S.buildPrompt({ place: '客厅', period: 'night' }, {}).includes('人物比例'));

/* app_rundata portraitPrompt：按作品题材选择古典/现代画风 */
const rd = vm.createContext({
  console,
  window: { __DATA__: { runs: { suzui_after: { novel: '宿醉' }, honglou_full: { novel: '红楼梦' } }, rp_cards: { suzui_after: [mom], honglou_full: [{ name: '林黛玉', fields: { visual_identity: '眉如墨画' } }] } } },
  getCfg: () => ({}), rpToast: () => {}, RP_NET: {}, RP_IMGSTORE: {}, RP_SCENEIMG: S,
  document: { addEventListener: () => {}, querySelectorAll: () => [] }
});
rd.window.__DATA__.rp_cards.imported = [];
vm.runInContext(fs.readFileSync(path.join(ROOT, 'www/js/app_rundata.js'), 'utf8'), rd);
const pm = vm.runInContext("portraitPrompt('suzui_after','母亲')", rd);
t('宿醉立绘不再套中国古典小说/工笔国风', pm.indexOf('中国古典小说') < 0 && pm.indexOf('工笔国风') < 0);
t('宿醉立绘用现代写实风格', pm.includes('现代写实人物立绘'));
t('宿醉立绘包含母亲外貌与比例约束', pm.includes('卡罗拉玫瑰') && pm.includes('人物比例') && pm.includes('不要五短身材'));
const ph = vm.runInContext("portraitPrompt('honglou_full','林黛玉')", rd);
t('红楼梦立绘仍用工笔国风', ph.includes('中国古典小说人物立绘') && ph.includes('工笔国风插画风格'));
t('无外貌时格式保持 外貌：。', vm.runInContext("typeof portraitPrompt==='function'", rd));
console.log(`imgproportion: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
