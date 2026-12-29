const fs = require('fs'), vm = require('vm'), assert = require('assert');
const WWW = fs.existsSync('assets/www') ? 'assets/www' : 'www';
const source = fs.readFileSync(WWW + '/js/app_chat_settings.js', 'utf8');
const save = source.match(/window\.saveHbUI\s*=\s*\(\)\s*=>\s*\{[\s\S]*?^\};/m);
assert(save);
const on = {checked:false}, cleared = [], messages = [];
let raw = null, blocked = false;
const ctx = vm.createContext({
  console, document:{getElementById:id=>id === 'r_hb_on' ? on : null},
  localStorage:{getItem:()=>raw, setItem(k,v){ if(blocked) throw Error('quota'); raw=v; }},
  renderHbLog(){}, settingsClearDirty:id=>cleared.push(id), settingsToast:m=>messages.push(m)
});
ctx.window = ctx;
vm.runInContext(fs.readFileSync(WWW + '/rp/heartbeat.js','utf8'),ctx);
vm.runInContext(save[0],ctx);
const HB = ctx.RP_HB;
HB.saveCfg({...HB.getCfg(), enabled:true});
const before = raw;
blocked = true;
ctx.saveHbUI();
assert.strictEqual(raw, before);
assert.strictEqual(HB.getCfg().enabled, true);
assert.strictEqual(on.checked, false);
assert.deepStrictEqual([cleared.length, messages.filter(m=>m==='已保存').length], [0,0]);
assert.match(messages[0], /保存失败.*重试/);
blocked = false;
ctx.saveHbUI();
assert.deepStrictEqual(cleared, ['btn_save_hb']);
assert.deepStrictEqual(messages.slice(1), ['已保存']);
assert.strictEqual(HB.getCfg().enabled, false);
console.log('heartbeat_settings_save: 1 pass, 0 fail');
