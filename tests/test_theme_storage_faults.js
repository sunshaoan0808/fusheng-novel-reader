// Fault injection against the real appearance, theme and Settings scripts.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = file => fs.readFileSync(path.join(__dirname, '../www', file), 'utf8');
const theme = source('rp/theme.js');
const prefs = source('js/app_prefs.js');
const LIST = 'nd_custom_themes_v1', ACTIVE = 'nd_theme_v1', FONT = 'nd_fontset_v1';
const keep = {id: 'ctold', name: 'keep', base: 'xuanzhi', wp: {kind: 'auto'}};
const seed = () => ({[LIST]: JSON.stringify([keep]), [ACTIVE]: keep.id});

function boot(disk = seed(), settings = false){
  const faults = new Set(), attrs = {}, css = {}, events = [], toasts = [], warnings = [];
  const io = (op, key) => {
    if(faults.delete(`${op}:${key}`)) throw Error(`${op} denied: ${key}`);
  };
  const context = {
    localStorage: {
      getItem(key){ io('get', key); return disk[key] ?? null; },
      setItem(key, value){ io('set', key); disk[key] = String(value); },
      removeItem(key){ io('remove', key); delete disk[key]; },
    },
    console: {warn: msg => warnings.push(msg)},
    document: {
      documentElement: {
        setAttribute(k, v){ attrs[k] = v; }, removeAttribute(k){ delete attrs[k]; },
        style: {setProperty(k, v){ css[k] = v; }},
      },
      head: {appendChild(){}}, createElement: () => ({}), querySelector: () => null,
      getElementById: () => null,
    },
    uiPrompt: async () => 'new', uiConfirm: async () => true,
    showSettings: () => events.push('refresh'), __chatPerfInvalidate: () => events.push('invalidate'),
  };
  context.window = context;
  vm.createContext(context);
  const run = code => vm.runInContext(code, context);
  if(settings){ run(prefs); context.rpToast = msg => toasts.push(msg); }
  run(theme);
  return {disk, faults, attrs, css, events, toasts, warnings, run, ui: context};
}

const cases = [];
const test = (name, fn) => cases.push([name, fn]);

test('保存对照：新主题排在旧主题之前', async () => {
  const h = boot(seed(), true);
  await h.ui.saveCustomThemeUI();
  assert.deepEqual(JSON.parse(h.disk[LIST]).map(t => t.name), ['new', 'keep']);
});

test('主题列表首次读失败：不覆盖旧列表，提示后可重试', async () => {
  const h = boot(seed(), true);
  h.faults.add(`get:${LIST}`);
  await h.ui.saveCustomThemeUI();
  assert.deepEqual(JSON.parse(h.disk[LIST]), [keep]);
  assert.equal(h.disk[ACTIVE], keep.id);
  assert.deepEqual(h.events, []);
  assert.match(h.toasts.at(-1), /读取/);
  await h.ui.saveCustomThemeUI();
  assert.deepEqual(JSON.parse(h.disk[LIST]).map(t => t.name), ['new', 'keep']);
  assert.deepEqual(h.events, ['refresh']);
});

test('拒写删除：旧主题仍选中，重试后切回墨夜', async () => {
  const h = boot(seed(), true);
  h.run('RP_THEME.init()');
  h.faults.add(`set:${LIST}`);
  await h.ui.delCustomThemeUI(keep.id);
  assert.equal(h.disk[ACTIVE], keep.id);
  assert.deepEqual(JSON.parse(h.disk[LIST]), [keep]);
  assert.equal(h.attrs['data-theme'], 'xuanzhi');
  assert.deepEqual(h.events, []);
  assert.match(h.toasts.at(-1), /写入/);
  await h.ui.delCustomThemeUI(keep.id);
  assert.deepEqual(JSON.parse(h.disk[LIST]), []);
  assert.equal(h.disk[ACTIVE], 'moye');
  assert.equal(h.attrs['data-theme'], 'moye');
});

test('拒写切换：DOM、活动键和读回保持原选项，重试可切换', () => {
  const h = boot(seed(), true);
  h.run('RP_THEME.init()');
  h.faults.add(`set:${ACTIVE}`);
  h.ui.setThemeUI('nixiao');
  assert.equal(h.attrs['data-theme'], 'xuanzhi');
  assert.equal(h.disk[ACTIVE], keep.id);
  assert.equal(h.run('RP_THEME.get()'), keep.id);
  assert.deepEqual(h.events, []);
  assert.match(h.toasts.at(-1), /写入/);
  h.ui.setThemeUI('nixiao');
  assert.equal(h.attrs['data-theme'], 'nixiao');
  assert.equal(h.run('RP_THEME.get()'), 'nixiao');
});

test('非法主题列表：展示可回退，保存不得覆盖原文', async () => {
  for(const raw of ['', '{bad', '{}', '[null]']){
    const h = boot({[LIST]: raw, [ACTIVE]: 'moye'}, true);
    assert.equal(h.run('RP_THEME.listCustom().length'), 0);
    await h.ui.saveCustomThemeUI();
    assert.equal(h.disk[LIST], raw);
    assert.match(h.toasts.at(-1), /读取/);
    assert.deepEqual(h.events, []);
  }
});

test('当前主题删除时活动键拒写：恢复原列表且不重绘', async () => {
  const h = boot(seed(), true);
  h.run('RP_THEME.init()');
  h.faults.add(`set:${ACTIVE}`);
  await h.ui.delCustomThemeUI(keep.id);
  assert.deepEqual(JSON.parse(h.disk[LIST]), [keep]);
  assert.equal(h.disk[ACTIVE], keep.id);
  assert.equal(h.attrs['data-theme'], 'xuanzhi');
  assert.deepEqual(h.events, []);
  assert.match(h.toasts.at(-1), /写入/);
});

(async () => {
  let failures = 0;
  for(const [name, fn] of cases){
    try{ await fn(); console.log('PASS:', name); }
    catch(e){ failures++; console.error('FAIL:', name, e.message); }
  }
  console.log(`${cases.length - failures} pass, ${failures} fail`);
  process.exitCode = failures ? 1 : 0;
})();
