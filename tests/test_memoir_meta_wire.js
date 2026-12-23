/* 自传体元数据链路：importPkg 保留 -> _buildBook 带到 run -> 选身份页默认魂穿主角 */
const fs = require('fs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log('FAIL:', n)); };
const ui = fs.readFileSync('www/rp/distill_ui.js', 'utf8');
const bi = fs.readFileSync('www/js/app_character.js', 'utf8');
const db = fs.readFileSync('www/rp/distill_builtin.js', 'utf8');
const im = ui.slice(ui.indexOf('function importPkg('), ui.indexOf('function importPkg(') + 3000);
t('importPkg 白名单保留 memoir 元数据', ['mode', 'pov', 'protagonist', 'recommendedIdentityMode', 'identityNote'].every(k => im.indexOf('"' + k + '"') >= 0));
t('importPkg 写回包前保留字段', im.indexOf('DISTILL_PACKAGE.updatePackage(pkg)') >= 0 && im.indexOf('typeof data.meta[k] === "string"') >= 0);
t('_buildBook 把包元数据带到书 run', ['mode: pkg.mode', 'pov: pkg.pov', 'protagonist: pkg.protagonist', 'recommendedIdentityMode: pkg.recommendedIdentityMode'].every(x => db.indexOf(x) >= 0));
t('选身份页读 run.mode === memoir 与 protagonist', bi.indexOf('run.mode === "memoir"') >= 0 && bi.indexOf('run.protagonist') >= 0 && bi.indexOf('window._plSoul = _plRec') >= 0);
console.log(`memoir_meta_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
