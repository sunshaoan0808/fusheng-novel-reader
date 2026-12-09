// 彻底删除 + 整本重新蒸馏回归（2026-12-06 用户实报）：
// 蒸了一点点删掉后，再导入同一本书还有残余 —— 残余来自包外状态：单人重蒸/
// 粗蒸升级的断点从没登记、删除只清整本断点一把；向导准备/选角按书指纹存、
// 与包脱钩，删除不清。修：断点登记册 + 删除/重蒸共用 wipePkgRuntimeState
// （登记册+指纹推导双路清断点、按会话/落盘准备反查文件名清 prep/pick）。
// 另新增整本「重新蒸馏」：清产物保名单，重选文件后向导跳过发现直接重跑。
const fs = require('fs');
const vm = require('vm');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; } else { fail++; console.log('FAIL:', m); } }

function fp(fileName, chars, depth) {  // 与 distill_ui.ckptFingerprint 同口径（持久化格式契约）
  var s = String(fileName || '') + '|' + chars.slice().sort().join(',') + '|' + (depth || '');
  var h = 5381;
  for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + '_' + s.length.toString(36);
}
function pickHash(fileName) {
  var h = 5381;
  var s = String(fileName || '');
  for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function mkWorld() {
  const ls = new Map(), idb = new Map();
  const localStorage = {
    getItem: (k) => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => ls.set(k, String(v)),
    removeItem: (k) => ls.delete(k),
    key: (i) => Array.from(ls.keys())[i] || null,
    get length() { return ls.size; },
  };
  const RP_STORE = {
    getSync: (k) => (idb.has(k) ? idb.get(k) : (ls.has(k) ? ls.get(k) : null)),
    cacheSet: () => {},
    syncBig: (k, v) => idb.set(k, String(v)),
    removeItemAsync: (k) => { idb.delete(k); ls.delete(k); },
    hasIdbMark: (k) => idb.has(k),
  };
  function mkEl() {
    return { innerHTML: '', textContent: '', style: {}, disabled: false, dataset: {},
      firstElementChild: { style: {} }, addEventListener: function () {},
      classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: () => false },
      querySelectorAll: () => [], querySelector: () => null, closest: () => null };
  }
  const view = mkEl();
  const sb = {
    console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
    localStorage, RP_STORE,
    document: { getElementById: (id) => (id === 'view' ? view : mkEl()),
      querySelectorAll: () => [], querySelector: () => null,
      addEventListener: function () {}, createElement: () => mkEl() },
    confirm: () => true, alert: () => {}, uiConfirm: async () => true, /* 删除/重蒸确认已走 uiConfirm */
    esc: (s) => String(s == null ? '' : s), icon: () => '',
  };
  sb.window = sb; sb.globalThis = sb;
  const ctx = vm.createContext(sb);
  vm.runInContext(fs.readFileSync('www/rp/distill_package.js', 'utf8'), ctx);
  vm.runInContext(fs.readFileSync('www/rp/distill_ui.js', 'utf8'), ctx);
  return { sb, ls, idb, ctx };
}

function seedRun(sb, ls, idb, pkg, fileName) {
  const P = sb.DISTILL_PACKAGE;
  P.saveCharacterCard(pkg.id, '甲', { name: '甲', desc: '卡' });
  P.saveData(pkg.id, 'relations', [{ a: '甲', b: '乙' }]);
  P.saveData(pkg.id, 'ledger', { facts: [1, 2] });
  const mainKey = 'nd_distill_ckpt_' + fp(fileName, ['甲', '乙'], 'full');
  const redoKeyA = 'nd_distill_ckpt_' + fp(pkg.novel, ['甲'], 'full');
  const redoKeyB = 'nd_distill_ckpt_' + fp(pkg.novel, ['乙'], 'full');
  [mainKey, redoKeyA, redoKeyB].forEach((k) => { ls.set(k, '{"x":1}'); idb.set(k, '{"x":1}'); });
  ls.set('nd_distill_ckpt_idx', JSON.stringify({ [pkg.id]: mainKey }));
  ls.set('nd_distill_sessions', JSON.stringify({ [pkg.id]: { pkgId: pkg.id, fileName, depth: 'full', charModes: { '甲': 'full', '乙': 'batch' }, done: [] } }));
  ls.set('nd_distill_prep_' + pickHash(fileName), JSON.stringify({ fileName, pkgId: pkg.id, discovered: [{ name: '甲' }], textLen: 3 }));
  ls.set('nd_distill_pick_' + pickHash(fileName), JSON.stringify({ '甲': true }));
  return { mainKey, redoKeyA, redoKeyB };
}

async function main(){
{ // 删除：包外状态一并清干净
  const { sb, ls, idb } = mkWorld();
  const P = sb.DISTILL_PACKAGE;
  const pkg = P.createPackage('测试书');
  pkg.characters = [{ name: '甲' }, { name: '乙' }];
  P.updatePackage(pkg);
  const keys = seedRun(sb, ls, idb, pkg, '测试书文件');
  await sb.DISTILL_UI.deletePackage(pkg.id);
  ok(P.getPackage(pkg.id) === null && P.listPackages().length === 0, '删后包本体与索引消失');
  ok(P.getCharacterCard(pkg.id, '甲') === null && P.getData(pkg.id, 'ledger') === null, '删后卡与分区数据消失');
  ok(!ls.has(keys.mainKey) && !idb.has(keys.mainKey), '整本断点 LS+IDB 双清');
  ok(!ls.has(keys.redoKeyA) && !idb.has(keys.redoKeyA) && !ls.has(keys.redoKeyB), '未登记的单人断点按指纹推导清掉');
  ok(!ls.has('nd_distill_sessions') || !JSON.parse(ls.get('nd_distill_sessions') || '{}')[pkg.id], '会话清除');
  ok(![...ls.keys()].some((k) => k.startsWith('nd_distill_prep_')), '向导准备清除');
  ok(![...ls.keys()].some((k) => k.startsWith('nd_distill_pick_')), '选角记忆清除');
  const ci = JSON.parse(ls.get('nd_distill_ckpt_idx') || '{}');
  ok(!ci[pkg.id], '断点索引条目清除');
}

{ // 重新蒸馏：清产物保名单，待接管记录在位
  const { sb, ls, idb } = mkWorld();
  const P = sb.DISTILL_PACKAGE;
  const pkg = P.createPackage('测试书');
  pkg.characters = [{ name: '甲' }, { name: '乙' }];
  P.updatePackage(pkg);
  const keys = seedRun(sb, ls, idb, pkg, '测试书文件');
  await sb.DISTILL_UI.redoPackage(pkg.id);
  const after = P.getPackage(pkg.id);
  ok(!!after && after.characters.length === 2, '重蒸后包与角色名单保留');
  ok(P.getCharacterCard(pkg.id, '甲') === null && P.getData(pkg.id, 'relations') === null && P.getData(pkg.id, 'ledger') === null, '重蒸清掉卡与分区产物');
  ok(!idb.has(keys.mainKey) && !idb.has(keys.redoKeyA), '重蒸清掉全部断点');
  const rec = JSON.parse(ls.get('nd_distill_redo') || 'null');
  ok(!!rec && rec.pkgId === pkg.id && rec.characters.length === 2 && rec.fileName === '测试书文件', '待重蒸记录含名单与文件名');
  ok(rec.charModes && rec.charModes['乙'] === 'batch', '待重蒸记录保留档位');
}

}
{ // 静态接线
  const ui = fs.readFileSync('www/rp/distill_ui.js', 'utf8');
  ok((ui.match(/registerCkptKey\(/g) || []).length >= 4, '三条运行路径都登记断点键（定义+3 调用）');
  ok(/if\(tryAdoptRedo\(\)\)\{ render\(\); return; \}\s*\n\s*if\(maybeRestorePrep\(\)\)/.test(ui), 'onFile 先认领重蒸再恢复准备');
  ok(/case "redoPackage": redoPackageFlow/.test(ui), '分发器接 redoPackage');
  ok(/data-dact="redoPackage"/.test(ui), '包详情有重新蒸馏按钮');
  const pkgSrc = fs.readFileSync('www/rp/distill_package.js', 'utf8');
  ok(/wipeOutputs: wipeOutputs/.test(pkgSrc), 'DISTILL_PACKAGE 导出 wipeOutputs');
}

{ // 孤儿准备守卫：包已删、落盘准备还在时，maybeRestorePrep 必须就地清掉而非还魂
  const ui = fs.readFileSync('www/rp/distill_ui.js', 'utf8');
  function fnBody(name) {
    const i = ui.indexOf('function ' + name + '(');
    const j = ui.indexOf('\nfunction ', i + 10);
    return ui.slice(i, j < 0 ? undefined : j);
  }
  const ls = new Map();
  const localStorage = {
    getItem: (k) => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => ls.set(k, String(v)),
    removeItem: (k) => ls.delete(k),
  };
  const sb2 = {
    console, JSON, Object, Array, String, Math, localStorage,
    S: { text: 'x'.repeat(10), fileName: '测试书文件', discovered: [], selected: {}, charModes: {}, plan: null, depth: 'full', pkg: null, step: 0, restoredPrep: false },
    RUNS: {},
    DISTILL_PACKAGE: {
      getPackage: () => null,
      listPackages: () => [],
      createPackage: () => { throw new Error('孤儿准备不许新建包还魂'); },
      updatePackage: () => {},
    },
    ensureCharModes: () => {},
  };
  const ctx2 = vm.createContext(sb2);
  const code = ['pickKeyFor', 'prepKeyFor', 'savePrep', 'readPrep', 'clearPrep', 'maybeRestorePrep']
    .map(fnBody).join('\n');
  vm.runInContext(code, ctx2);
  const fileName = '测试书文件';
  ls.set(sb2.prepKeyFor(fileName), JSON.stringify({ fileName, pkgId: 'pkg_gone', textLen: 10, discovered: [{ name: '甲' }], selected: { '甲': true } }));
  ls.set(sb2.pickKeyFor(fileName), JSON.stringify({ '甲': true }));
  const restored = sb2.maybeRestorePrep();
  ok(restored === false, '孤儿准备不恢复');
  ok(!ls.has(sb2.prepKeyFor(fileName)), '孤儿准备被就地清除');
  ok(!ls.has(sb2.pickKeyFor(fileName)), '孤儿选角记忆一并清除');
  ok(sb2.S.discovered.length === 0, '不按残余灌入发现结果');
}

main().then(()=>{ console.log(`distill_delete_redo: ${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0); }).catch(e=>{ console.error(e); process.exit(1); });
