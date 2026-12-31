(function (global) {
  'use strict';

  var VERSION = 1;
  var SNAPSHOT_PREFIX = 'nd_rp_blob_v1::';
  var INDEX_PREFIX = 'nd_rp_blob_index_v1::';
  var DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
  var ID_RE = /^[A-Za-z0-9_.-]+$/;
  var DATA_URL_RE = /^data:([^;,]+)((?:;[^;,]*)*),([\s\S]*)$/;
  var IMAGE_DATA_URL_RE = /data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=_-]+/gi;

  function validId(id) {
    return typeof id === 'string' && id.length > 0 && ID_RE.test(id);
  }

  function makeKey(ns, id) {
    return SNAPSHOT_PREFIX + String(ns) + '::' + String(id);
  }

  function makeIndexKey(ns) {
    return INDEX_PREFIX + String(ns);
  }

  // UTF-8 byte length is used consistently for size checks and meta.bytes.
  function utf8ByteLength(str) {
    var bytes = 0;
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code < 0x80) {
        bytes += 1;
      } else if (code < 0x800) {
        bytes += 2;
      } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
        var next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++;
        } else {
          bytes += 3;
        }
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }

  function base64ByteLength(b64) {
    if (typeof b64 !== 'string') return 0;
    var clean = b64.replace(/\s+/g, '');
    if (!clean) return 0;
    var pad = 0;
    if (clean.charAt(clean.length - 1) === '=') pad++;
    if (clean.charAt(clean.length - 2) === '=') pad++;
    if (pad > 2) pad = 2;
    if (clean.length % 4 === 0) return (clean.length / 4) * 3 - pad;
    return Math.floor((clean.length * 3) / 4) - pad;
  }

  function timestampValue(v) {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (typeof v === 'string' && v) {
      var parsed = Date.parse(v);
      if (!isNaN(parsed)) return parsed;
    }
    return 0;
  }

  function validTimestamp(v) {
    return (typeof v === 'number' && isFinite(v) && v >= 0) ||
      (typeof v === 'string' && v.length > 0 && !isNaN(Date.parse(v)));
  }

  function slicePreview(v) {
    if (typeof v !== 'string') return '';
    return v.length > 200 ? v.slice(0, 200) : v;
  }

  function stringArray(v) {
    if (!Array.isArray(v)) return [];
    var out = [];
    for (var i = 0; i < v.length; i++) {
      if (typeof v[i] === 'string') out.push(v[i]);
    }
    return out;
  }

  function copyMeta(meta) {
    return {
      id: meta.id,
      kind: meta.kind,
      name: meta.name,
      mime: meta.mime,
      bytes: meta.bytes,
      createdAt: meta.createdAt,
      updatedAt: meta.updatedAt,
      tags: meta.tags.slice(),
      preview: meta.preview,
      sourceKey: meta.sourceKey
    };
  }

  function normalizeStoredMeta(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !validId(raw.id)) {
      return null;
    }
    return {
      id: raw.id,
      kind: typeof raw.kind === 'string' ? raw.kind : '',
      name: typeof raw.name === 'string' ? raw.name : '',
      mime: typeof raw.mime === 'string' ? raw.mime : '',
      bytes: (typeof raw.bytes === 'number' && isFinite(raw.bytes) && raw.bytes >= 0) ? raw.bytes : 0,
      createdAt: validTimestamp(raw.createdAt) ? raw.createdAt : 0,
      updatedAt: validTimestamp(raw.updatedAt) ? raw.updatedAt : 0,
      tags: stringArray(raw.tags),
      preview: slicePreview(raw.preview),
      sourceKey: typeof raw.sourceKey === 'string' ? raw.sourceKey : ''
    };
  }

  function normalizeImportedMeta(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !validId(raw.id)) {
      return null;
    }
    if (raw.kind !== undefined && typeof raw.kind !== 'string') return null;
    if (raw.name !== undefined && typeof raw.name !== 'string') return null;
    if (raw.mime !== undefined && typeof raw.mime !== 'string') return null;
    if (raw.sourceKey !== undefined && typeof raw.sourceKey !== 'string') return null;
    if (raw.bytes !== undefined &&
        !(typeof raw.bytes === 'number' && isFinite(raw.bytes) && raw.bytes >= 0)) {
      return null;
    }
    if (raw.createdAt !== undefined && !validTimestamp(raw.createdAt)) return null;
    if (raw.updatedAt !== undefined && !validTimestamp(raw.updatedAt)) return null;
    if (raw.tags !== undefined &&
        !(Array.isArray(raw.tags) && raw.tags.every(function (t) { return typeof t === 'string'; }))) {
      return null;
    }
    if (raw.preview !== undefined && typeof raw.preview !== 'string') return null;
    return {
      id: raw.id,
      kind: raw.kind !== undefined ? raw.kind : '',
      name: raw.name !== undefined ? raw.name : '',
      mime: raw.mime !== undefined ? raw.mime : '',
      bytes: raw.bytes !== undefined ? raw.bytes : 0,
      createdAt: raw.createdAt !== undefined ? raw.createdAt : 0,
      updatedAt: raw.updatedAt !== undefined ? raw.updatedAt : 0,
      tags: stringArray(raw.tags),
      preview: slicePreview(raw.preview),
      sourceKey: raw.sourceKey !== undefined ? raw.sourceKey : ''
    };
  }

  function splitDataUrl(s) {
    if (typeof s !== 'string') return null;
    var m = DATA_URL_RE.exec(s);
    if (!m) return null;
    var mime = m[1].trim().toLowerCase();
    var params = m[2] || '';
    var payload = m[3];
    var isBase64 = /(?:^|;)base64(?:;|$)/i.test(params);
    var bytes = isBase64 ? base64ByteLength(payload) : utf8ByteLength(payload);
    return {
      mime: mime,
      base64: isBase64 ? payload : null,
      data: payload,
      bytes: bytes,
      isBase64: isBase64
    };
  }

  function isDataUrlImage(s) {
    var info = splitDataUrl(s);
    return !!(info && info.mime.indexOf('image/') === 0 && info.isBase64);
  }

  function extractDataUrlImages(html) {
    if (typeof html !== 'string') return [];
    var out = [];
    var seen = Object.create(null);
    var re = new RegExp(IMAGE_DATA_URL_RE.source, 'gi');
    var m;
    while ((m = re.exec(html))) {
      var src = m[0];
      if (seen[src]) continue;
      seen[src] = true;
      var info = splitDataUrl(src);
      if (info) out.push({ src: src, mime: info.mime, bytes: info.bytes });
    }
    return out;
  }

  function createStore(ns, adapter, storeOptions) {
    ns = ns === undefined ? 'default' : String(ns);
    if (!adapter) {
      try {
        if (typeof global !== 'undefined' && global.localStorage) adapter = global.localStorage;
      } catch (e) {
        adapter = null;
      }
    }
    storeOptions = storeOptions && typeof storeOptions === 'object' ? storeOptions : {};
    var idxKey = makeIndexKey(ns);
    var lastTimestamp = 0;
    var knownIds = Object.create(null);

    function nextTimestamp() {
      var t = Date.now();
      if (t <= lastTimestamp) t = lastTimestamp + 1;
      lastTimestamp = t;
      return t;
    }

    function safeGet(key) {
      try {
        if (!adapter || typeof adapter.getItem !== 'function') return null;
        var value = adapter.getItem(key);
        return typeof value === 'string' ? value : null;
      } catch (e) {
        return null;
      }
    }

    function safeSet(key, value) {
      try {
        if (!adapter || typeof adapter.setItem !== 'function') return false;
        adapter.setItem(key, value);
        return true;
      } catch (e) {
        return false;
      }
    }

    function safeRemove(key) {
      try {
        if (!adapter || typeof adapter.removeItem !== 'function') return false;
        adapter.removeItem(key);
        return true;
      } catch (e) {
        return false;
      }
    }

    function enumerateKeys() {
      try {
        if (!adapter) return null;
        if (typeof adapter.listKeys === 'function') {
          var list = adapter.listKeys();
          return list && typeof list.length === 'number' ? Array.prototype.slice.call(list) : null;
        }
        if (typeof adapter.keys === 'function') {
          var keys = adapter.keys();
          return keys && typeof keys.length === 'number' ? Array.prototype.slice.call(keys) : null;
        }
        if (typeof adapter.getAllKeys === 'function') {
          var all = adapter.getAllKeys();
          return all && typeof all.length === 'number' ? Array.prototype.slice.call(all) : null;
        }
        if (typeof adapter.length === 'number' && typeof adapter.key === 'function') {
          var out = [];
          for (var i = 0; i < adapter.length; i++) {
            var k = adapter.key(i);
            if (typeof k === 'string') out.push(k);
          }
          return out;
        }
        if (adapter._map instanceof Map) {
          return Array.from(adapter._map.keys());
        }
        var own = Object.keys(adapter);
        return own.filter(function (k) { return k.indexOf(SNAPSHOT_PREFIX) === 0; });
      } catch (e) {
        return null;
      }
    }

    function readIndex() {
      var raw;
      try { raw = adapter.getItem(idxKey); } catch(e) { throw Error('blob index read failed'); }
      if (!raw) return rebuildIndex() || { version: VERSION, items: [], error: true };
      try {
        var obj = JSON.parse(raw);
        if (!obj || typeof obj !== 'object' || obj.version !== VERSION || !Array.isArray(obj.items)) {
          return rebuildIndex() || { version: VERSION, items: [], error: true };
        }
        var items = [];
        for (var i = 0; i < obj.items.length; i++) {
          var meta = normalizeStoredMeta(obj.items[i]);
          if (meta) items.push(meta);
        }
        return { version: VERSION, items: items };
      } catch (e) {
        return rebuildIndex() || { version: VERSION, items: [], error: true };
      }
    }

    function writeIndex(items) {
      var normalized = [];
      for (var i = 0; i < items.length; i++) {
        var meta = normalizeStoredMeta(items[i]);
        if (meta) normalized.push(meta);
      }
      return safeSet(idxKey, JSON.stringify({ version: VERSION, items: normalized }));
    }

    function readSnapshot(id) {
      var raw = safeGet(makeKey(ns, id));
      if (typeof raw !== 'string') return null;
      try {
        var obj = JSON.parse(raw);
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
        var data = typeof obj.data === 'string' ? obj.data : null;
        if (data === null) return null;
        var sourceMeta = obj.meta && typeof obj.meta === 'object' ? obj.meta : {};
        sourceMeta.id = id;
        var meta = normalizeStoredMeta(sourceMeta);
        if (!meta) return null;
        if (!meta.bytes && data.length) meta.bytes = utf8ByteLength(data);
        return { meta: meta, data: data };
      } catch (e) {
        return null;
      }
    }

    function put(id, data, meta, opts) {
      if (!validId(id)) return { ok: false, error: 'invalid-id' };
      var header = meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : {};
      var options = opts && typeof opts === 'object' ? opts : {};
      var maxBytes = options.maxBytes;
      if (maxBytes === undefined && header.maxBytes !== undefined) maxBytes = header.maxBytes;
      if (maxBytes === undefined && header.opts && typeof header.opts === 'object' &&
          header.opts.maxBytes !== undefined) {
        maxBytes = header.opts.maxBytes;
      }
      if (maxBytes === undefined && storeOptions.maxBytes !== undefined) maxBytes = storeOptions.maxBytes;
      if (typeof maxBytes !== 'number' || !isFinite(maxBytes) || maxBytes < 0) {
        maxBytes = DEFAULT_MAX_BYTES;
      }
      var dataString;
      if (typeof data === 'string') {
        dataString = data;
      } else {
        try {
          dataString = JSON.stringify(data);
        } catch (e) {
          return { ok: false, error: 'invalid-data' };
        }
        if (typeof dataString !== 'string') return { ok: false, error: 'invalid-data' };
      }
      var bytes = utf8ByteLength(dataString);
      if (bytes > maxBytes) return { ok: false, error: 'too-large', bytes: bytes };

      var index;
      try { index = readIndex(); } catch(e) { return {ok:false,error:'storage-error'}; }
      if(index.error) return {ok:false,error:'storage-error'};
      var existing = null;
      for (var i = 0; i < index.items.length; i++) {
        if (index.items[i].id === id) {
          existing = index.items[i];
          break;
        }
      }
      if (!existing) {
        var oldSnapshot = readSnapshot(id);
        if (oldSnapshot) existing = oldSnapshot.meta;
      }
      var now = nextTimestamp();
      var createdAt = existing && validTimestamp(existing.createdAt) ? existing.createdAt :
        (validTimestamp(header.createdAt) ? header.createdAt : now);
      var outMeta = {
        id: id,
        kind: header.kind !== undefined ? String(header.kind) : '',
        name: header.name !== undefined ? String(header.name) : '',
        mime: header.mime !== undefined ? String(header.mime) : '',
        bytes: bytes,
        createdAt: createdAt,
        updatedAt: now,
        tags: stringArray(header.tags),
        preview: slicePreview(header.preview),
        sourceKey: header.sourceKey !== undefined ? String(header.sourceKey) : ''
      };
      var record = { version: VERSION, id: id, meta: outMeta, data: dataString };
      var previousRaw = safeGet(makeKey(ns, id));
      if (!safeSet(makeKey(ns, id), JSON.stringify(record))) {
        return { ok: false, error: 'storage-error' };
      }
      knownIds[id] = true;
      var replaced = false;
      var nextItems = [];
      for (var j = 0; j < index.items.length; j++) {
        if (index.items[j].id === id) {
          nextItems.push(outMeta);
          replaced = true;
        } else {
          nextItems.push(index.items[j]);
        }
      }
      if (!replaced) nextItems.push(outMeta);
      if (!writeIndex(nextItems)) {
        var rolledBack = previousRaw == null ? safeRemove(makeKey(ns, id)) : safeSet(makeKey(ns, id), previousRaw);
        return { ok: false, error: 'storage-error', rollbackComplete: rolledBack };
      }
      return { ok: true, meta: copyMeta(outMeta) };
    }

    function get(id) {
      if (!validId(id)) return null;
      var snapshot = readSnapshot(id);
      if (snapshot) knownIds[id] = true;
      return snapshot;
    }

    function remove(id) {
      if (!validId(id)) return { ok: false, error: 'invalid-id' };
      var index = readIndex();
      var removed = false;
      var nextItems = [];
      for (var i = 0; i < index.items.length; i++) {
        if (index.items[i].id === id) removed = true;
        else nextItems.push(index.items[i]);
      }
      var hadSnapshot = safeGet(makeKey(ns, id)) !== null;
      if(!safeRemove(makeKey(ns, id))) return {ok:false,error:'storage-error'};
      delete knownIds[id];
      if (!writeIndex(nextItems)) return { ok: false, error: 'storage-error' };
      return { ok: true, removed: removed || hadSnapshot };
    }

    function has(id) {
      return get(id) !== null;
    }

    function list(filter) {
      filter = filter && typeof filter === 'object' ? filter : {};
      var items = readIndex().items.slice();
      if (filter.kind !== undefined && filter.kind !== null) {
        var kind = String(filter.kind);
        items = items.filter(function (m) { return m.kind === kind; });
      }
      if (filter.tag !== undefined && filter.tag !== null) {
        var tag = String(filter.tag);
        items = items.filter(function (m) { return m.tags.indexOf(tag) !== -1; });
      }
      if (filter.keyword !== undefined && filter.keyword !== null && String(filter.keyword) !== '') {
        var kw = String(filter.keyword).toLowerCase();
        items = items.filter(function (m) {
          var fields = [m.id, m.kind, m.name, m.mime, m.preview, m.sourceKey].concat(m.tags);
          for (var k = 0; k < fields.length; k++) {
            if (String(fields[k]).toLowerCase().indexOf(kw) !== -1) return true;
          }
          return false;
        });
      }
      items.sort(function (a, b) {
        return timestampValue(b.updatedAt) - timestampValue(a.updatedAt);
      });
      return items.map(copyMeta);
    }

    function stats() {
      var items = readIndex().items;
      var totalBytes = 0;
      var byKind = {};
      for (var i = 0; i < items.length; i++) {
        var bytes = (typeof items[i].bytes === 'number' && isFinite(items[i].bytes)) ? items[i].bytes : 0;
        totalBytes += bytes;
        var kind = items[i].kind || 'unknown';
        byKind[kind] = (byKind[kind] || 0) + 1;
      }
      return { count: items.length, totalBytes: totalBytes, byKind: byKind };
    }

    function exportIndex() {
      return { version: VERSION, items: readIndex().items.map(copyMeta) };
    }

    function importIndex(obj) {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
      if (obj.version !== VERSION || !Array.isArray(obj.items)) return null;
      var seen = Object.create(null);
      var items = [];
      for (var i = 0; i < obj.items.length; i++) {
        var meta = normalizeImportedMeta(obj.items[i]);
        if (!meta) return null;
        if (seen[meta.id]) return null;
        seen[meta.id] = true;
        items.push(meta);
      }
      if (!writeIndex(items)) return null;
      return { version: VERSION, items: items.map(copyMeta) };
    }

    function rebuildIndex(ids) {
      var found = [];
      var keys = null;
      if (Array.isArray(ids)) {
        for (var i = 0; i < ids.length; i++) {
          if (validId(ids[i])) found.push(makeKey(ns, ids[i]));
        }
      } else {
        keys = enumerateKeys();
        if (keys) {
          var prefix = SNAPSHOT_PREFIX + ns + '::';
          for (var j = 0; j < keys.length; j++) {
            if (typeof keys[j] === 'string' && keys[j].indexOf(prefix) === 0) {
              found.push(keys[j]);
            }
          }
        }
        if (!found.length) {
          // Adapter has no usable key listing; use ids this store instance has seen.
          for (var known in knownIds) {
            if (knownIds[known]) found.push(makeKey(ns, known));
          }
        }
      }
      var items = [];
      for (var k = 0; k < found.length; k++) {
        var raw = safeGet(found[k]);
        if (typeof raw !== 'string') continue;
        try {
          var obj = JSON.parse(raw);
          if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
          var id = obj.id;
          if (!validId(id)) {
            var key = found[k];
            var at = key.lastIndexOf('::');
            id = at >= 0 ? key.slice(at + 2) : '';
          }
          if (!validId(id)) continue;
          var sourceMeta = obj.meta && typeof obj.meta === 'object' ? obj.meta : {};
          sourceMeta.id = id;
          var meta = normalizeStoredMeta(sourceMeta);
          if (!meta) continue;
          if (!meta.bytes && typeof obj.data === 'string' && obj.data.length) {
            meta.bytes = utf8ByteLength(obj.data);
          }
          items.push(meta);
        } catch (e) {
          // Ignore corrupt snapshots while rebuilding.
        }
      }
      items.sort(function (a, b) {
        return timestampValue(b.updatedAt) - timestampValue(a.updatedAt);
      });
      if (!writeIndex(items)) return null;
      return { version: VERSION, items: items.map(copyMeta) };
    }

    function clear() {
      // There is no guaranteed listKeys support. Delete snapshots referenced by
      // this namespace's index, then remove the index. If the adapter exposes a
      // key listing, also sweep any orphan snapshot keys for this namespace.
      var index = readIndex(), ok = true;
      for (var i = 0; i < index.items.length; i++) {
        if(!safeRemove(makeKey(ns, index.items[i].id))) ok = false;
      }
      if(!safeRemove(idxKey)) ok = false;
      var keys = enumerateKeys();
      if (keys) {
        var prefix = SNAPSHOT_PREFIX + ns + '::';
        for (var j = 0; j < keys.length; j++) {
          if (typeof keys[j] === 'string' && keys[j].indexOf(prefix) === 0) {
            if(!safeRemove(keys[j])) ok = false;
          }
        }
      }
      knownIds = Object.create(null);
      return ok ? { ok: true } : {ok:false,error:'storage-error'};
    }

    return {
      ns: ns,
      indexKey: idxKey,
      put: put,
      get: get,
      remove: remove,
      has: has,
      list: list,
      stats: stats,
      exportIndex: exportIndex,
      importIndex: importIndex,
      rebuildIndex: rebuildIndex,
      clear: clear
    };
  }

  var api = {
    makeKey: makeKey,
    validId: validId,
    createStore: createStore,
    splitDataUrl: splitDataUrl,
    isDataUrlImage: isDataUrlImage,
    extractDataUrlImages: extractDataUrlImages
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.RP_BLOBSTORE = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
