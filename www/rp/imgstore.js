/* RP_IMGSTORE：场景图 / 定格图的 blobstore 封装（globalThis.RP_IMGSTORE）。
 * 只做「data:image/ 存 blobstore → 返回 blobstore://chat_imgs/<id> ref」与反向解析；
 * 不依赖 DOM、不调用网络/LLM。旧 history 里的 data:image/ 与 https 地址保持原样可读。
 * 存储落在 RP_BLOBSTORE.createStore("chat_imgs", localStorage)，ref 合法格式：
 *   blobstore://<ns>/<id>  （ns/id 均满足 isRef 正则；本模块只写 chat_imgs）
 * 失败口径：store() 任何失败都返回原 dataUrl（绝不丢图）；resolve() 取不到返回空串。 */
(function (global) {
  'use strict';

  var NS = 'chat_imgs';
  var REF_PREFIX = 'blobstore://' + NS + '/';
  var REF_RE = /^blobstore:\/\/[A-Za-z0-9_.:-]+\/[A-Za-z0-9_.-]+$/;
  var REF_PARTS_RE = /^blobstore:\/\/([A-Za-z0-9_.:-]+)\/([A-Za-z0-9_.-]+)$/;

  function getBlobstore() {
    if (global && global.RP_BLOBSTORE) return global.RP_BLOBSTORE;
    /* Node 测试/直接 require 时自动取同目录 blobstore；浏览器里 RP_BLOBSTORE 已先加载。 */
    if (typeof require === 'function') {
      try { return require('./blobstore.js'); } catch (e) { /* ignore */ }
    }
    return null;
  }

  function getStorage() {
    try {
      if (global && global.localStorage) return global.localStorage;
    } catch (e) { /* ignore */ }
    return null;
  }

  function openStore(ns) {
    var bs = getBlobstore();
    if (!bs || typeof bs.createStore !== 'function') return null;
    var adapter = getStorage();
    if (!adapter) return null;
    try {
      return bs.createStore(ns || NS, adapter);
    } catch (e) {
      return null;
    }
  }

  function hex8(n) {
    var s = (n >>> 0).toString(16);
    while (s.length < 8) s = '0' + s;
    return s;
  }

  /* FNV-1a 32 位；两路拼接成稳定 16 位十六进制 id（同图同 id，不依赖 Date/随机数）。 */
  function fnv1a(str, seed) {
    var h = (seed === undefined ? 0x811c9dc5 : seed) >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function makeId(dataUrl) {
    var a = fnv1a(dataUrl);
    var b = fnv1a(dataUrl + '\u0000' + dataUrl.length, 0x01000193);
    return 'img_' + hex8(a) + hex8(b);
  }

  function mimeOf(dataUrl) {
    var m = /^data:([^;,]+)/i.exec(dataUrl);
    return m ? m[1].trim().toLowerCase() : '';
  }

  function isRef(s) {
    return typeof s === 'string' && REF_RE.test(s);
  }

  function parseRef(s) {
    if (!isRef(s)) return null;
    var m = REF_PARTS_RE.exec(s);
    return m ? { ns: m[1], id: m[2] } : null;
  }

  /* 仅 data:image/ 才入 blobstore；非 data URL（https、普通串、已有 ref）原样返回。
   * blobstore 已存在同内容快照时直接复用 ref；hash 撞库（同 id 不同数据）时向后探测后缀。 */
  function store(dataUrl, meta) {
    if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:image/') !== 0) return dataUrl;
    var st = openStore(NS);
    if (!st) return dataUrl;
    try {
      var baseId = makeId(dataUrl);
      var id = baseId;
      var header = (meta && typeof meta === 'object' && !Array.isArray(meta)) ? meta : {};
      var putMeta = {
        kind: (typeof header.kind === 'string' && header.kind) ? header.kind : 'image',
        name: (typeof header.name === 'string') ? header.name : '',
        mime: mimeOf(dataUrl)
      };
      if (typeof header.sourceKey === 'string') putMeta.sourceKey = header.sourceKey;
      if (Array.isArray(header.tags)) {
        putMeta.tags = header.tags.filter(function (t) { return typeof t === 'string'; });
      }
      if (typeof header.preview === 'string') putMeta.preview = header.preview;
      for (var attempt = 0; attempt < 8; attempt++) {
        var existing = st.get(id);
        if (existing && existing.data === dataUrl) return REF_PREFIX + id;
        if (!existing) {
          var r = st.put(id, dataUrl, putMeta);
          return (r && r.ok) ? (REF_PREFIX + id) : dataUrl;
        }
        id = baseId + '_' + (attempt + 1);
      }
      return dataUrl;
    } catch (e) {
      return dataUrl;
    }
  }

  /* ref -> blobstore 内 data URL；取不到（损坏/已删/无存储）明确返回空串。
   * 非 ref（旧 data:image、https、其它普通 URL）原样返回。 */
  function resolve(src) {
    if (!isRef(src)) return src;
    var parts = parseRef(src);
    if (!parts) return '';
    var st = openStore(parts.ns);
    if (!st) return '';
    try {
      var rec = st.get(parts.id);
      if (!rec || typeof rec.data !== 'string' || !rec.data) return '';
      return rec.data;
    } catch (e) {
      return '';
    }
  }

  /* 删除 ref 对应 blob（capChatImgs 摘图时调用）：能取到快照 meta 才 remove；
   * 非 ref / 取不到 / 存储失败均返回 false 且不抛错，不阻断摘图。 */
  function remove(src) {
    if (!isRef(src)) return false;
    var parts = parseRef(src);
    if (!parts) return false;
    var st = openStore(parts.ns);
    if (!st) return false;
    try {
      var rec = st.get(parts.id);
      if (!rec || !rec.meta) return false;
      var r = st.remove(parts.id);
      return !!(r && r.ok);
    } catch (e) {
      return false;
    }
  }

  /* 只迁移 m.scene.img / m.cgImg 的 data:image/*；其它字段、https、已有 ref 一律不动。
   * 单张 store 失败保留原 data URL（不丢图）；返回 {changed:boolean, count:number}。 */
  function migrateHistory(history) {
    var count = 0;
    if (!Array.isArray(history)) return { changed: false, count: 0 };
    for (var i = 0; i < history.length; i++) {
      var m = history[i];
      if (!m || typeof m !== 'object') continue;
      if (m.scene && typeof m.scene === 'object' &&
          typeof m.scene.img === 'string' && m.scene.img.indexOf('data:image/') === 0) {
        var sceneName = (typeof m.scene.place === 'string' && m.scene.place) ? m.scene.place : 'scene';
        var sceneOut = store(m.scene.img, { kind: 'image', name: sceneName });
        if (sceneOut !== m.scene.img && isRef(sceneOut)) {
          m.scene.img = sceneOut;
          count++;
        }
      }
      if (typeof m.cgImg === 'string' && m.cgImg.indexOf('data:image/') === 0) {
        var cgName = m.cgId ? ('cg-' + String(m.cgId)) : 'cg';
        var cgOut = store(m.cgImg, { kind: 'image', name: cgName });
        if (cgOut !== m.cgImg && isRef(cgOut)) {
          m.cgImg = cgOut;
          count++;
        }
      }
    }
    return { changed: count > 0, count: count };
  }

  function stats() {
    var st = openStore(NS);
    if (!st) return { count: 0, totalBytes: 0, byKind: {} };
    try {
      return st.stats();
    } catch (e) {
      return { count: 0, totalBytes: 0, byKind: {} };
    }
  }

  /* 只清 chat_imgs 命名空间；其它 ns 不受影响。 */
  function clear() {
    var st = openStore(NS);
    if (!st) return { ok: false, error: 'no-storage' };
    try {
      return st.clear();
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  var api = {
    NS: NS,
    isRef: isRef,
    parseRef: parseRef,
    store: store,
    resolve: resolve,
    remove: remove,
    migrateHistory: migrateHistory,
    stats: stats,
    clear: clear
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.RP_IMGSTORE = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
