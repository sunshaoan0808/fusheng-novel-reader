'use strict';
/* RP_IMGSTORE（www/rp/imgstore.js）纯 Node 回归：不碰 DOM、不联网。
 * 覆盖 store/resolve 往返、同图同 id、非 data URL 原样、失败保留原值、isRef、
 * migrateHistory（只换 scene.img/cgImg 并保留其它字段）、旧 data/https 直通、
 * stats/clear 只作用于 chat_imgs、损坏索引/快照容错，以及 app 接入静态守卫。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const B = require('../www/rp/blobstore.js');
const A = require('../www/rp/imgstore.js');

let pass = 0, fail = 0;
function t(name, fn) {
  try {
    fn();
    pass++;
    console.log('ok -', name);
  } catch (e) {
    fail++;
    console.log('FAIL -', name, '::', (e && e.message) || e);
  }
}

function makeLS() {
  const map = new Map();
  const ls = {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    key(i) { return Array.from(map.keys())[i] || null; }
  };
  Object.defineProperty(ls, 'length', { get() { return map.size; } });
  ls._map = map;
  return ls;
}
function freshLS() {
  const ls = makeLS();
  globalThis.localStorage = ls;
  return ls;
}

const D1 = 'data:image/png;base64,QUJDRA==';
const D2 = 'data:image/jpeg;base64,QUJD';

t('UMD/globalThis 导出 RP_IMGSTORE', () => {
  assert.strictEqual(globalThis.RP_IMGSTORE, A);
  assert.strictEqual(typeof A.store, 'function');
  assert.strictEqual(typeof A.resolve, 'function');
  assert.strictEqual(typeof A.isRef, 'function');
  assert.strictEqual(typeof A.migrateHistory, 'function');
  assert.strictEqual(typeof A.stats, 'function');
  assert.strictEqual(typeof A.clear, 'function');
  assert.strictEqual(A.NS, 'chat_imgs');
});

t('isRef 格式校验', () => {
  assert.ok(A.isRef('blobstore://chat_imgs/img_abc-1.2'));
  assert.ok(A.isRef('blobstore://ns:a_id/x.y-z_0'));
  assert.ok(!A.isRef('blobstore://chat_imgs/'));
  assert.ok(!A.isRef('blobstore://chat_imgs/a/b'));
  assert.ok(!A.isRef('https://example.com/a.png'));
  assert.ok(!A.isRef(D1));
  assert.ok(!A.isRef(null) && !A.isRef(''));
});

t('store/resolve 往返 + 元数据 + 同图同 id 复用', () => {
  const ls = freshLS();
  const ref = A.store(D1, { kind: 'image', name: '客厅' });
  assert.ok(A.isRef(ref), '返回合法 ref: ' + ref);
  assert.ok(ref.indexOf('blobstore://chat_imgs/') === 0);
  assert.strictEqual(A.resolve(ref), D1, 'resolve 还原 data URL');
  const ref2 = A.store(D1, { kind: 'image', name: '另一名字' });
  assert.strictEqual(ref2, ref, '同图稳定同 id');
  const parts = A.parseRef(ref);
  const st = B.createStore('chat_imgs', ls);
  const rec = st.get(parts.id);
  assert.strictEqual(rec.data, D1);
  assert.strictEqual(rec.meta.kind, 'image');
  assert.strictEqual(rec.meta.name, '客厅');
  assert.strictEqual(rec.meta.mime, 'image/png');
  assert.strictEqual(A.stats().count, 1, '同图只存一份');
});

t('非 data URL 原样返回，不写入 store', () => {
  freshLS();
  assert.strictEqual(A.store('https://example.com/a.png'), 'https://example.com/a.png');
  assert.strictEqual(A.store('blobstore://chat_imgs/x'), 'blobstore://chat_imgs/x');
  assert.strictEqual(A.store('data:text/plain;base64,SGk='), 'data:text/plain;base64,SGk=');
  assert.strictEqual(A.store(''), '');
  assert.strictEqual(A.stats().count, 0);
});

t('resolve 旧 data URL / https / 普通 URL 原样直通', () => {
  freshLS();
  assert.strictEqual(A.resolve(D1), D1);
  assert.strictEqual(A.resolve('https://example.com/a.png'), 'https://example.com/a.png');
  assert.strictEqual(A.resolve('bg/foo.jpg'), 'bg/foo.jpg');
  assert.strictEqual(A.resolve('blobstore://chat_imgs/missing'), '', '缺失 ref 明确返回空串');
});

t('store 失败保留原 data URL（不丢图）', () => {
  const ls = freshLS();
  ls.setItem = function () { throw new Error('QuotaExceeded'); };
  assert.strictEqual(A.store(D1, { kind: 'image', name: 'x' }), D1);
  globalThis.localStorage = null;
  assert.strictEqual(A.store(D1, { kind: 'image', name: 'x' }), D1);
});

t('损坏索引自动重建：resolve 与 stats 保留快照', () => {
  const ls = freshLS();
  const ref = A.store(D1, { kind: 'image' });
  ls.setItem('nd_rp_blob_index_v1::chat_imgs', '{broken json');
  assert.strictEqual(A.resolve(ref), D1, '索引损坏不影响快照读取');
  assert.strictEqual(A.stats().count, 1);
  assert.strictEqual(A.stats().byKind.image, 1);
  assert.strictEqual(A.store(D1, { kind: 'image' }), ref, '损坏索引下同图仍复用 ref');
  const id = A.parseRef(ref).id;
  ls.setItem('nd_rp_blob_v1::chat_imgs::' + id, 'not-json');
  assert.strictEqual(A.resolve(ref), '', '损坏快照取不到返回空串');
  assert.strictEqual(A.remove(ref), false, '损坏快照 remove 返回 false 不抛错');
});

t('remove 删除 ref 对应 blob；非 ref 返回 false', () => {
  freshLS();
  const ref = A.store(D1, { kind: 'image' });
  assert.strictEqual(A.remove('https://example.com/a.png'), false);
  assert.strictEqual(A.remove(D1), false);
  assert.strictEqual(A.remove(ref), true);
  assert.strictEqual(A.resolve(ref), '');
  assert.strictEqual(A.stats().count, 0);
});

t('migrateHistory 只换 scene.img/cgImg，保留其它字段，幂等', () => {
  freshLS();
  const https = 'https://example.com/a.png';
  const h = [
    { mid: 'm1', role: 'assistant', content: '正文一', scene: { place: '客厅', present: ['阿茶'], img: D1, diary: '大事记' }, extra: { k: 1 } },
    { mid: 'm2', role: 'assistant', content: '正文二', cgImg: D2, cgId: 'CG-1', wire: { scene: 1 } },
    { mid: 'm3', role: 'assistant', content: '正文三', scene: { img: https } },
    { mid: 'm4', role: 'user', content: '正文四', scene: { img: '' }, cgImg: null },
    { mid: 'm5', role: 'assistant', content: '正文五', scene: { img: 'blobstore://chat_imgs/fixed' } }
  ];
  const r = A.migrateHistory(h);
  assert.deepStrictEqual(r, { changed: true, count: 2 });
  assert.ok(A.isRef(h[0].scene.img));
  assert.strictEqual(A.resolve(h[0].scene.img), D1);
  assert.strictEqual(h[0].scene.place, '客厅');
  assert.deepStrictEqual(h[0].scene.present, ['阿茶']);
  assert.strictEqual(h[0].scene.diary, '大事记');
  assert.deepStrictEqual(h[0].extra, { k: 1 });
  assert.strictEqual(h[0].mid, 'm1');
  assert.strictEqual(h[0].content, '正文一');
  assert.ok(A.isRef(h[1].cgImg));
  assert.strictEqual(A.resolve(h[1].cgImg), D2);
  assert.strictEqual(h[1].cgId, 'CG-1');
  assert.deepStrictEqual(h[1].wire, { scene: 1 });
  assert.strictEqual(h[2].scene.img, https, 'https 原样');
  assert.strictEqual(h[3].scene.img, '');
  assert.strictEqual(h[3].cgImg, null);
  assert.strictEqual(h[4].scene.img, 'blobstore://chat_imgs/fixed', '已有 ref 不动');
  assert.deepStrictEqual(A.migrateHistory(h), { changed: false, count: 0 }, '二次迁移幂等');
  assert.deepStrictEqual(A.migrateHistory(null), { changed: false, count: 0 });
});

t('stats/clear 只清 chat_imgs 命名空间', () => {
  const ls = freshLS();
  const ref = A.store(D1, { kind: 'image', name: '场景' });
  const other = B.createStore('other_ns', ls);
  other.put('keep', 'other-data', { kind: 'text' });
  const st = A.stats();
  assert.strictEqual(st.count, 1);
  assert.strictEqual(st.byKind.image, 1);
  assert.ok(st.totalBytes > 0);
  const cr = A.clear();
  assert.ok(cr && cr.ok);
  assert.strictEqual(A.resolve(ref), '');
  assert.strictEqual(A.stats().count, 0);
  assert.strictEqual(other.get('keep').data, 'other-data', '其它 ns 不受 clear 影响');
  globalThis.RP_BLOBSTORE = B;
});

t('静态接入：index 加载顺序 + app 保存/展示点 + 转义', () => {
  const R = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const html = R('www/index.html');
  const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
  assert.ok(scripts.includes('rp/blobstore.js'));
  assert.ok(scripts.includes('rp/imgstore.js'));
  assert.strictEqual(scripts.indexOf('rp/blobstore.js'), scripts.indexOf('rp/lines.js') + 1);
  assert.strictEqual(scripts.indexOf('rp/imgstore.js'), scripts.indexOf('rp/blobstore.js') + 1);

  const rundata = R('www/js/app_rundata.js');
  const chat = R('www/rp/chat.js');
  const prefs = R('www/js/app_prefs.js');
  const ui = R('www/js/app_ui.js');
  const gallery = R('www/js/app_gallery.js');
  const core = R('www/js/app_chat_core.js');

  assert.ok(rundata.includes('RP_IMGSTORE.store') && rundata.includes('RP_IMGSTORE.resolve'),
    'app_rundata 保存/查看接入 store+resolve');
  assert.ok(chat.includes('RP_IMGSTORE.store') && chat.includes('RP_IMGSTORE.resolve'),
    'chat 定格图发布接入 store+resolve');
  assert.ok(prefs.includes('RP_IMGSTORE.store') && prefs.includes('RP_IMGSTORE.resolve'),
    'app_prefs 定格保存/展示接入 store+resolve');
  assert.ok(ui.includes('RP_IMGSTORE.resolve'), 'app_ui 场景卡展示 resolve');
  assert.ok(gallery.includes('RP_IMGSTORE.resolve'), 'app_gallery 图鉴展示 resolve');
  assert.ok(core.includes('RP_IMGSTORE.migrateHistory'), '聊天历史读取入口迁移一次');
  freshLS();
  const shared = A.store(D1), h = [{cgImg:A.store(D1)}, ...Array.from({length:30},()=>({scene:{img:shared}}))];
  const c = {window:{}, RP_IMGSTORE:A};
  require('vm').runInNewContext(rundata.match(/window\.capChatImgs = [\s\S]*?\n}\n}\s*catch[^\n]*\n};/)[0],c);
  c.window.capChatImgs(h);
  assert.ok(!h[0].cgImg && h[1].scene.img);
  assert.strictEqual(A.resolve(shared),D1);

  /* 图片展示输出必须经 escH，不新增裸插值 src="${...}" */
  assert.ok(ui.includes('src="${escH(safeImg)}"'));
  assert.ok(prefs.includes('src="${escH(cgSafe)}"'));
  assert.ok(rundata.includes('src="${escH(resolved)}"'));
  assert.ok(!/src="\$\{(?:resolved|resolvedImg|cgResolved|cgRaw)\}"/.test(rundata + prefs + ui));
  assert.ok(!/src="\$\{RP_IMGSTORE/.test(rundata + prefs + ui + gallery));
});

t('imgstore.js 不依赖 DOM / 网络 / LLM', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'www', 'rp', 'imgstore.js'), 'utf8');
  assert.ok(!/\bdocument\b/.test(src));
  assert.ok(!/\bwindow\b/.test(src));
  assert.ok(!/\bfetch\s*\(/.test(src));
  assert.ok(!/localStorage\s*\./.test(src.replace(/getStorage/g, '')), '存储适配经全局 localStorage 取，不直连业务键');
});

console.log(`\nimgstore: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
