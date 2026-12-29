// Fault injection against the real appearance, theme and Settings scripts.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = file => fs.readFileSync(path.join(__dirname, '../www', file), 'utf8');
const theme = source('rp/theme.js');
const prefs = source('js/app_prefs.js');
const appearance = source('rp/appearance.js');
const LEGACY = 'nd_appear_v1', MIG = 'nd_appear_mig_v1';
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
      setItem(key, value){ io('set', key); if(!faults.delete(`drop:${key}`)) disk[key] = String(value); },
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

test('保存 API 首读列表抛异常：不能把现有主题替换成单条新主题', () => {
  const h = boot();
  h.faults.add(`get:${LIST}`);
  assert.equal(h.run("RP_THEME.saveCustom('new', {base:'moye'})"), null);
  assert.deepEqual(JSON.parse(h.disk[LIST]), [keep]);
});

const legacyRaw = JSON.stringify({wallpaper: 'zitan', font: 'kai'});
const legacySeed = () => ({...seed(), [LEGACY]: legacyRaw, nd_novel_style: 'gufeng'});
const migrate = h => { h.run('RP_THEME.init()'); h.run(appearance); };
const assertMigrated = (h, expectedId) => {
  const entries = JSON.parse(h.disk[LIST]);
  assert.deepEqual(entries.map(c => c.name), ['旧壁纸 · 紫檀', 'keep']);
  assert.equal(entries[0].base, 'xuanzhi');
  if(expectedId) assert.equal(entries[0].id, expectedId);
  assert.equal(h.disk[ACTIVE], entries[0].id);
  assert.equal(h.run('RP_THEME.get()'), entries[0].id);
  assert.equal(h.run('RP_THEME.effectiveWp().id'), 'zitan');
  assert.equal(h.disk[FONT], 'wenkai');
  assert.match(h.css['--sans'], /LXGW WenKai/);
  assert.equal(h.attrs['data-theme'], 'xuanzhi');
  assert.equal(h.disk[LEGACY], undefined);
  assert.ok(h.disk[MIG]);
  assert.equal(h.disk.nd_novel_style, 'gufeng');
};

test('迁移对照：同盘两次启动只保留一个快照', () => {
  const disk = legacySeed();
  const first = boot(disk);
  migrate(first);
  assertMigrated(first);
  const second = boot(disk);
  migrate(second);
  assertMigrated(second, disk[ACTIVE]);
});

for(const fault of [`set:${LIST}`, `set:${ACTIVE}`, `set:${FONT}`, `set:${MIG}`, `get:${LEGACY}`, `get:${MIG}`]){
  test(`迁移 ${fault}：保留源且不打完成标记，无故障重启只保留一个快照`, () => {
    const disk = legacySeed();
    const first = boot(disk);
    first.faults.add(fault);
    migrate(first);
    assert.equal(disk[LEGACY], legacyRaw);
    assert.equal(disk[MIG], undefined);
    const pending = JSON.parse(disk[LIST]).find(c => c.name === '旧壁纸 · 紫檀');
    const second = boot(disk);
    migrate(second);
    assertMigrated(second, pending?.id);
    const third = boot(disk);
    migrate(third);
    assertMigrated(third, disk[ACTIVE]);
  });
}

test('迁移清源拒绝：标记已持久化，下一次仅清源，不覆盖后续用户选择', () => {
  const disk = legacySeed();
  const first = boot(disk);
  first.faults.add(`remove:${LEGACY}`);
  migrate(first);
  assert.equal(disk[LEGACY], legacyRaw);
  assert.ok(disk[MIG]);
  const list = disk[LIST];
  first.run("RP_THEME.apply('nixiao'); RP_THEME.applyFont('songti')");
  const second = boot(disk);
  migrate(second);
  assert.equal(disk[LEGACY], undefined);
  assert.equal(disk[LIST], list);
  assert.equal(disk[ACTIVE], 'nixiao');
  assert.equal(disk[FONT], 'songti');
});

test('迁移源缺失或损坏：不得伪造完成标记或覆盖有效设置', () => {
  for(const raw of [undefined, '{bad', 'null', '[]', '{"font":"unknown"}']){
    const disk = {...seed(), [FONT]: 'songti'};
    if(raw !== undefined) disk[LEGACY] = raw;
    migrate(boot(disk));
    assert.equal(disk[LEGACY], raw);
    assert.equal(disk[MIG], undefined);
    assert.deepEqual(JSON.parse(disk[LIST]), [keep]);
    assert.equal(disk[ACTIVE], keep.id);
    assert.equal(disk[FONT], 'songti');
  }
});

test('旧版标记为 1 但源仍在：不能跳过可恢复的迁移', () => {
  const h = boot({...legacySeed(), [MIG]: '1'});
  migrate(h);
  assertMigrated(h);
});

test('只迁移旧字体：拒写留源，重试不改变主题列表和选项', () => {
  const disk = {...seed(), [LEGACY]: JSON.stringify({wallpaper: 'none', font: 'song'})};
  const first = boot(disk);
  first.faults.add(`set:${FONT}`);
  migrate(first);
  assert.ok(disk[LEGACY]);
  assert.equal(disk[MIG], undefined);
  migrate(boot(disk));
  assert.equal(disk[LEGACY], undefined);
  assert.equal(disk[FONT], 'songti');
  assert.equal(disk[ACTIVE], keep.id);
  assert.deepEqual(JSON.parse(disk[LIST]), [keep]);
});

test('迁移写入未抛错但读回不匹配：不标记或清源，重试复用快照', () => {
  for(const key of [LIST, ACTIVE, FONT, MIG]){
    const disk = legacySeed();
    const first = boot(disk);
    first.faults.add(`drop:${key}`);
    migrate(first);
    assert.equal(disk[LEGACY], legacyRaw);
    assert.equal(disk[MIG], undefined);
    const pending = JSON.parse(disk[LIST]).find(c => c.name === '旧壁纸 · 紫檀');
    const second = boot(disk);
    migrate(second);
    assertMigrated(second, pending?.id);
  }
});

test('已选同款自定义壁纸：只迁移字体，不改写现有主题条目', () => {
  const entry = {...keep, wp:{kind:'gradient', id:'zitan'}};
  const disk = {...legacySeed(), [LIST]: JSON.stringify([entry])};
  migrate(boot(disk));
  assert.deepEqual(JSON.parse(disk[LIST]), [entry]);
  assert.equal(disk[ACTIVE], keep.id);
  assert.equal(disk[FONT], 'wenkai');
  assert.equal(disk[LEGACY], undefined);
  assert.ok(disk[MIG]);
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
