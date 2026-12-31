'use strict';

var fs = require('fs');
var path = require('path');
var assert = require('assert');
var api = require('../www/rp/blobstore.js');

var pass = 0;
var fail = 0;

function ok(cond, msg) {
  if (cond) {
    pass++;
  } else {
    fail++;
    console.error('FAIL: ' + msg);
  }
}

function eq(actual, expected, msg) {
  try {
    assert.deepStrictEqual(actual, expected);
    pass++;
  } catch (e) {
    fail++;
    console.error('FAIL: ' + msg);
    console.error('  expected: ' + JSON.stringify(expected));
    console.error('  actual:   ' + JSON.stringify(actual));
  }
}

function makeAdapter(options) {
  var map = new Map();
  var adapter = {
    getItem: function (k) { return map.has(k) ? map.get(k) : null; },
    setItem: function (k, v) { map.set(k, String(v)); },
    removeItem: function (k) { map.delete(k); }
  };
  if (!options || !options.noListKeys) {
    adapter.listKeys = function () { return Array.from(map.keys()); };
    adapter._map = map;
  }
  return adapter;
}

// --- export surface / key helpers ---
eq(api.makeKey('ns', 'id'), 'nd_rp_blob_v1::ns::id', 'makeKey exact format');
ok(globalThis.RP_BLOBSTORE === api, 'globalThis.RP_BLOBSTORE export');
ok(api.validId('aZ0_.-'), 'validId accepts allowed chars');
ok(!api.validId('') && !api.validId('a/b') && !api.validId('a:b') && !api.validId(null), 'validId rejects bad ids');

// --- basic put/get/remove/has ---
var adapter = makeAdapter();
var store = api.createStore('default', adapter);
eq(store.put('bad/id', 'x').error, 'invalid-id', 'put rejects invalid id');
eq(store.get('bad/id'), null, 'get invalid id returns null');
eq(store.remove('bad/id').error, 'invalid-id', 'remove rejects invalid id');

var putRes = store.put('one', 'hello', { kind: 'text', name: 'One', tags: ['a', 'b'], preview: 'hello' });
eq(putRes.ok, true, 'put string ok');
eq(store.get('one').data, 'hello', 'get string data');
eq(store.get('one').meta.kind, 'text', 'get meta kind');
ok(store.has('one') && !store.has('missing'), 'has works');

var objData = { a: 1, b: 'x' };
var objPut = store.put('obj', objData, { kind: 'json', name: 'Object' });
eq(objPut.meta.bytes, Buffer.byteLength(JSON.stringify(objData), 'utf8'), 'object data utf8 bytes');
eq(JSON.parse(store.get('obj').data).a, 1, 'object data round trip');

// whitelist, preview truncation, no data in index
var longPreview = new Array(205).join('x');
var whitelistRes = store.put('meta', 'payload', {
  kind: 'image', name: 'Meta', mime: 'image/png', tags: ['t'],
  preview: longPreview, sourceKey: 'src', data: 'SECRET', unknown: 'nope', maxBytes: 100
});
eq(whitelistRes.ok, true, 'put with extra meta ok');
eq(whitelistRes.meta.preview.length, 200, 'preview truncated to 200');
ok(!('data' in whitelistRes.meta) && !('unknown' in whitelistRes.meta), 'meta whitelist');
var rawIndex = JSON.parse(adapter.getItem('nd_rp_blob_index_v1::default'));
ok(rawIndex.items.every(function (m) { return !('data' in m); }), 'index never stores data');
ok(JSON.stringify(rawIndex).indexOf('SECRET') === -1, 'index has no data content');

// --- list filters / sorting / stats ---
var sortAdapter = makeAdapter();
var sortStore = api.createStore('sort', sortAdapter);
sortStore.put('old', '1', { kind: 'image', name: 'Sunset', tags: ['nature'], preview: 'beach' });
sortStore.put('mid', '22', { kind: 'text', name: 'Note', tags: ['work'], preview: 'meeting' });
sortStore.put('new', '333', { kind: 'image', name: 'Moon', tags: ['nature', 'night'], preview: 'sky' });
var sorted = sortStore.list();
eq(sorted.map(function (m) { return m.id; }), ['new', 'mid', 'old'], 'list sorted updatedAt desc');
eq(sortStore.list({ kind: 'image' }).map(function (m) { return m.id; }), ['new', 'old'], 'list filter kind');
eq(sortStore.list({ tag: 'nature' }).map(function (m) { return m.id; }), ['new', 'old'], 'list filter tag');
eq(sortStore.list({ keyword: 'moon' }).map(function (m) { return m.id; }), ['new'], 'list keyword name');
eq(sortStore.list({ keyword: 'meeting' }).map(function (m) { return m.id; }), ['mid'], 'list keyword preview');
eq(sortStore.list({ keyword: 'night' }).map(function (m) { return m.id; }), ['new'], 'list keyword tag');
var stats = sortStore.stats();
eq(stats.count, 3, 'stats count');
eq(stats.totalBytes, 1 + 2 + 3, 'stats totalBytes');
eq(stats.byKind, { image: 2, text: 1 }, 'stats byKind');

// --- too-large rejection ---
var sizeAdapter = makeAdapter();
var sizeStore = api.createStore('size', sizeAdapter);
var tooLarge = sizeStore.put('big', '12345', { kind: 'text' }, { maxBytes: 4 });
eq(tooLarge.error, 'too-large', 'too-large error');
eq(tooLarge.bytes, 5, 'too-large bytes');
eq(sizeStore.list().length, 0, 'too-large does not index');
eq(sizeStore.get('big'), null, 'too-large does not write snapshot');

// --- remove ---
var removeRes = sortStore.remove('mid');
eq(removeRes.ok, true, 'remove ok');
ok(!sortStore.has('mid') && sortStore.list().length === 2, 'remove deletes snapshot and index');

// --- corrupt JSON handling ---
var corruptAdapter = makeAdapter();
var corruptStore = api.createStore('corrupt', corruptAdapter);
corruptStore.put('keep', 'still-here', { kind: 'text' });
corruptAdapter.setItem('nd_rp_blob_index_v1::corrupt', '{broken json');
eq(corruptStore.list().length, 1, 'corrupt index automatically rebuilt');
eq(corruptStore.stats().count, 1, 'corrupt index stats retain snapshots');
eq(corruptStore.get('keep').data, 'still-here', 'get still works without index');
var rebuilt = corruptStore.rebuildIndex();
eq(rebuilt.items.length, 1, 'rebuildIndex repairs index');
eq(corruptStore.list().map(function (m) { return m.id; }), ['keep'], 'list after rebuild');
corruptAdapter.setItem('nd_rp_blob_v1::corrupt::keep', 'not-json');
eq(corruptStore.get('keep'), null, 'corrupt snapshot get null');

// --- rebuild index missing ---
var rebuildAdapter = makeAdapter();
var rebuildStore = api.createStore('rebuild', rebuildAdapter);
rebuildStore.put('a', 'aaa', { kind: 'text' });
rebuildStore.put('b', 'bbb', { kind: 'text' });
rebuildAdapter.removeItem('nd_rp_blob_index_v1::rebuild');
eq(rebuildStore.list().length, 2, 'index missing automatically rebuilt');
eq(rebuildStore.get('a').data, 'aaa', 'orphan snapshot readable');
rebuildStore.rebuildIndex();
eq(rebuildStore.list().map(function (m) { return m.id; }).sort(), ['a', 'b'], 'rebuildIndex from listKeys');

// rebuild without listKeys uses ids seen by this store instance
var noListRebuildAdapter = makeAdapter({ noListKeys: true });
var noListRebuildStore = api.createStore('nolist-rebuild', noListRebuildAdapter);
noListRebuildStore.put('a', 'aaa', { kind: 'text' });
noListRebuildAdapter.removeItem('nd_rp_blob_index_v1::nolist-rebuild');
eq(noListRebuildStore.list().length, 1, 'no-listKeys known snapshots rebuilt');
eq(noListRebuildStore.get('a').data, 'aaa', 'no-listKeys orphan snapshot readable');
noListRebuildStore.rebuildIndex();
eq(noListRebuildStore.list().map(function (m) { return m.id; }), ['a'], 'rebuildIndex without listKeys');

// --- export / import ---
var exported = rebuildStore.exportIndex();
eq(exported.version, 1, 'exportIndex version');
eq(exported.items.length, 2, 'exportIndex items');
ok(exported.items.every(function (m) { return !('data' in m); }), 'exportIndex has no data');

var importAdapter = makeAdapter();
var importStore = api.createStore('import', importAdapter);
var imported = importStore.importIndex({
  version: 1,
  extraTop: 'ignored',
  items: [
    { id: 'imp1', kind: 'text', name: 'Imported', bytes: 3, updatedAt: 10, data: 'SHOULD_NOT_IMPORT', bogus: 1 },
    { id: 'imp2', kind: 'image', bytes: 4, updatedAt: 20, tags: ['x'], preview: 'p' }
  ]
});
ok(imported !== null, 'importIndex valid returns object');
eq(importStore.list().map(function (m) { return m.id; }), ['imp2', 'imp1'], 'importIndex items stored');
eq(importStore.list()[1].name, 'Imported', 'importIndex known field kept');
ok(!('data' in importStore.list()[0]) && !('bogus' in importStore.list()[0]), 'importIndex strips unknown/data');
eq(importStore.importIndex({ version: 2, items: [] }), null, 'importIndex rejects bad version');
eq(importStore.importIndex({ version: 1, items: 'no' }), null, 'importIndex rejects bad items');
eq(importStore.importIndex({ version: 1, items: [{ id: 'bad/id' }] }), null, 'importIndex rejects bad id');
eq(importStore.importIndex({ version: 1, items: [{ id: 'a', bytes: 'x' }] }), null, 'importIndex rejects bad bytes');

// --- clear only own namespace ---
var nsAdapter = makeAdapter();
var nsA = api.createStore('nsA', nsAdapter);
var nsB = api.createStore('nsB', nsAdapter);
nsA.put('x', 'A1', { kind: 'text' });
nsB.put('x', 'B1', { kind: 'text' });
nsA.clear();
eq(nsA.get('x'), null, 'clear removes own snapshot');
eq(nsA.list().length, 0, 'clear removes own index');
eq(nsB.get('x').data, 'B1', 'clear keeps other namespace snapshot');
eq(nsB.list().length, 1, 'clear keeps other namespace index');

// clear without listKeys relies on index items
var noListAdapter = makeAdapter({ noListKeys: true });
var noListStore = api.createStore('nolist', noListAdapter);
noListStore.put('x', 'data', { kind: 'text' });
noListStore.put('y', 'data2', { kind: 'text' });
noListStore.clear();
eq(noListStore.get('x'), null, 'clear no-listKeys removes snapshot x');
eq(noListStore.get('y'), null, 'clear no-listKeys removes snapshot y');
eq(noListStore.list().length, 0, 'clear no-listKeys removes index');

// --- data URL helpers ---
var pngUrl = 'data:image/png;base64,QUJDRA=='; // 4 bytes
var split = api.splitDataUrl(pngUrl);
eq(split.mime, 'image/png', 'splitDataUrl mime');
eq(split.base64, 'QUJDRA==', 'splitDataUrl base64');
eq(split.data, 'QUJDRA==', 'splitDataUrl data alias');
eq(split.bytes, 4, 'splitDataUrl decoded bytes');
eq(api.splitDataUrl('https://example.com/a.png'), null, 'splitDataUrl rejects normal URL');
eq(api.splitDataUrl('data:text/plain;base64,SGk=').mime, 'text/plain', 'splitDataUrl non-image');
ok(api.isDataUrlImage(pngUrl), 'isDataUrlImage true for image');
ok(!api.isDataUrlImage('data:text/plain;base64,SGk='), 'isDataUrlImage false for text');
ok(!api.isDataUrlImage('https://example.com/a.png'), 'isDataUrlImage false for normal URL');

var img2 = 'data:image/jpeg;base64,QUJD'; // 3 bytes
var html = '<p>hi</p><img src="' + pngUrl + '"><img src="' + img2 + '">' +
  '<img src="' + pngUrl + '"><a href="https://example.com/pic.png">x</a>';
var extracted = api.extractDataUrlImages(html);
eq(extracted.length, 2, 'extractDataUrlImages dedupes and ignores normal URL');
eq(extracted[0], { src: pngUrl, mime: 'image/png', bytes: 4 }, 'extract first image value');
eq(extracted[1], { src: img2, mime: 'image/jpeg', bytes: 3 }, 'extract second image value');
eq(api.extractDataUrlImages('no images here'), [], 'extract empty');

// --- static purity checks ---
var source = fs.readFileSync(path.join(__dirname, '..', 'www', 'rp', 'blobstore.js'), 'utf8');
ok(!/\bfetch\b/.test(source), 'blobstore has no fetch');
ok(!/\bdocument\b/.test(source), 'blobstore has no document');
ok(!/\bsetTimeout\b/.test(source), 'blobstore has no setTimeout');

console.log('blobstore: ' + pass + ' pass, ' + fail + ' fail');
if (fail > 0) process.exit(1);
