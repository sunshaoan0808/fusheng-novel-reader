const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('www/rp/sceneimg.js', 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(t, probe, net = {}) {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 100000});
  const ac = new AbortController(), images = [];
  class Image {
    set src(url) {
      if (!url) return;
      images.push(this);
      probe(this, images.length);
    }
  }
  const api = vm.runInNewContext(source + '\nRP_SCENEIMG', {
    Image, Date, setTimeout, clearTimeout, AbortController, RP_NET: net
  });
  const run = opts => api.autoSceneImage({signal: ac.signal, budgetReserved: true,
    scene: {location: '深山老林中的破旧寺庙'}, retryDelay: 0, ...opts});
  return {ac, images, run, stats: api.getAutoBudgetStats};
}

test('pre-aborted: no probe or failure', async t => {
  const s = setup(t, im => im.onerror());
  s.ac.abort();
  assert.equal(await s.run(), null);
  assert.equal(s.images.length, 0);
  assert.equal(s.stats().fail, 0);
});

test('abort during backoff stops generation', async t => {
  let calls = 0;
  const s = setup(t, im => im.onerror(), {complete() { calls++; throw Error('offline'); }});
  const result = s.run({retryDelay: 10});
  await flush();
  assert.equal(s.images.length, 1);
  s.ac.abort();
  t.mock.timers.tick(10);
  await flush();
  assert.equal(s.images.length, 1);
  assert.equal(calls, 1);
  assert.equal(await result, null);
  assert.equal(s.stats().failStreak, 0);
});

test('deadline spans backoff and probe; late load cannot succeed', async t => {
  const s = setup(t, (im, n) => { if (n === 1) im.onerror(); });
  let slot = 'busy';
  s.run({retryDelay: 7, timeoutMs: 10, loadTimeout: 70}).then(v => slot = v);
  await flush();
  t.mock.timers.tick(7);
  await flush();
  const late = s.images[1].onload;
  t.mock.timers.tick(2);
  await flush();
  assert.equal(slot, 'busy');
  t.mock.timers.tick(1);
  await flush();
  assert.equal(slot, null);
  late();
  await flush();
  assert.equal(s.stats().success, 0);
  assert.equal(s.stats().fail, 1);
  assert.equal(s.images.length, 2);
});

test('abort detaches probe and ignores captured late load', async t => {
  const s = setup(t, () => {});
  const result = s.run();
  await flush();
  const late = s.images[0].onload;
  s.ac.abort();
  assert.equal(await result, null);
  assert.equal(s.images[0].onload, null);
  late();
  await flush();
  assert.equal(s.images.length, 1);
  assert.equal(s.stats().success + s.stats().fail, 0);
});

for (const stop of ['abort', 'timeout']) {
  test(stop + ' releases stalled generation without probing later', async t => {
    let finish, signal, slot = 'busy';
    const s = setup(t, im => im.onerror(), {complete(...args) {
      signal = args[4]?.signal;
      return new Promise(r => finish = r);
    }});
    s.run({timeoutMs: 10}).then(v => slot = v);
    await flush();
    assert.equal(typeof finish, 'function');
    if (stop === 'abort') s.ac.abort();
    else t.mock.timers.tick(10);
    await flush();
    assert.equal(slot, null);
    assert.equal(signal.aborted, true);
    finish('forest');
    await flush();
    assert.equal(s.images.length, 0);
    assert.equal(s.stats().fail, stop === 'abort' ? 0 : 1);
  });
}
