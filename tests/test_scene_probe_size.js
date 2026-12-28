const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('www/rp/sceneimg.js', 'utf8');

async function check(sizes, accepted) {
  const urls = [];
  class Image {
    set src(url) {
      if (!url) return;
      const size = sizes[urls.length];
      urls.push(url);
      [this.naturalWidth, this.naturalHeight] = size;
      this.onload();
    }
  }
  const api = vm.runInNewContext(source + '\nRP_SCENEIMG', {Image, setTimeout, clearTimeout});
  const result = await api.autoSceneImage({seed: 35, budgetReserved: true, retryDelay: 0});
  assert.equal(urls.length, sizes.length);
  assert.equal(result, accepted ? urls.at(-1) : null);
  assert.equal(api.getAutoBudgetStats().success, Number(accepted));
  assert.equal(api.getAutoBudgetStats().fail, Number(!accepted));
}

test('three placeholders exhaust retries', () => check([[1,1],[1,1],[1,1]], false));
test('only accept the second image', () => check([[1,1],[512,768]], true));
test('landscape', () => check([[1024,768]], true));
test('portrait', () => check([[768,1024]], true));
