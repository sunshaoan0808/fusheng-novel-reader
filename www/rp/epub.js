/* 浮生 · 同修 v9：epub 教材解析（2026-12-11）。
 * 只做三件事：读 zip（中央目录 + 存储/deflate 条目）、按 OPF spine 顺序取章节、
 * XHTML 剥标签取纯文本。产出交给 rp/study.js 的 v3 parseMaterial/抽取管线，
 * 本文件不生成课程、不判分、不碰 DOM。
 * 运行时零依赖：deflate 用浏览器原生 DecompressionStream('deflate-raw')；
 * 环境不支持时明确报错，不假装解析成功。
 * 安全：所有章节文本只保留纯文本；HTML 标签、script/style/svg 内容一律剥离。 */
"use strict";

var ND_EPUB = (function(){
  var MAX_BYTES = 4 * 1024 * 1024;          /* 与 v3 文件选择守卫同口径（4 MB） */
  var MAX_ENTRY_BYTES = 8 * 1024 * 1024;   /* 单条目解压后上限：防 zip 炸弹把标签页撑爆 */
  var MAX_TOTAL_BYTES = 32 * 1024 * 1024;  /* 整本累计解压上限（含重复读取） */
  var SIG_EOCD = 0x06054b50;
  var SIG_CEN = 0x02014b50;
  var SIG_LOC = 0x04034b50;

  var CRC_TABLE = (function(){
    var table = [];
    for(var n = 0; n < 256; n++){
      var c = n;
      for(var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function fail(msg, code){
    var e = new Error(msg);
    e.code = code || "epub";
    return e;
  }
  function limitLabel(n){
    n = Math.max(0, parseInt(n, 10) || 0);
    return n >= 1024 * 1024 ? Math.round(n / 1024 / 1024) + " MB" : n + " 字节";
  }
  function u16(b, o){ return (b[o] | (b[o + 1] << 8)) >>> 0; }
  function u32(b, o){ return ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0); }
  function bytesOf(input){
    if(input == null) return null;
    if(typeof input === "string") return new TextEncoder().encode(input);
    if(typeof ArrayBuffer !== "undefined" && Object.prototype.toString.call(input) === "[object ArrayBuffer]")
      return new Uint8Array(input);
    if(input && typeof input.byteLength === "number" && input.buffer)
      return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    return null;
  }
  function crc32(b){
    var c = 0xffffffff;
    for(var i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function decodeText(bytes){
    if(typeof TextDecoder === "undefined")
      throw fail("当前环境不支持 TextDecoder，无法读取 epub 文本。", "notdecoder");
    try{ return new TextDecoder("utf-8").decode(bytes); }
    catch(e){ throw fail("epub 文本不是有效的 UTF-8。", "badencoding"); }
  }
  function normPath(p){
    var s = String(p == null ? "" : p).replace(/\\/g, "/").replace(/^\/+/, "");
    var out = [];
    s.split("/").forEach(function(part){
      if(!part || part === ".") return;
      if(part === ".."){ if(out.length) out.pop(); return; }
      out.push(part);
    });
    return out.join("/");
  }
  function resolvePath(baseFile, href){
    var h = String(href == null ? "" : href).split("#")[0].split("?")[0];
    try{ h = decodeURIComponent(h); }catch(e){ /* 保留原文，交给精确查找失败时报错 */ }
    if(/^[a-z][a-z0-9+.-]*:/i.test(h)) return "";
    if(h.charAt(0) === "/") return normPath(h);
    var base = String(baseFile || "");
    var cut = base.lastIndexOf("/");
    return normPath((cut >= 0 ? base.slice(0, cut + 1) : "") + h);
  }

  /* ---------- 最小 zip 读取：只解析中央目录，条目按需解压 ---------- */
  function findEocd(b){
    var min = Math.max(0, b.length - 22 - 65535);
    for(var i = b.length - 22; i >= min; i--){
      if(u32(b, i) === SIG_EOCD && i + 22 + u16(b, i + 20) <= b.length) return i;
    }
    return -1;
  }
  function openZip(input, opts){
    opts = opts || {};
    var maxEntry = parseInt(opts.maxEntryBytes, 10) > 0 ? parseInt(opts.maxEntryBytes, 10) : MAX_ENTRY_BYTES;
    var maxTotal = parseInt(opts.maxTotalBytes, 10) > 0 ? parseInt(opts.maxTotalBytes, 10) : MAX_TOTAL_BYTES;
    var decodedTotal = 0;
    var b = bytesOf(input);
    if(!b || b.length < 22) throw fail("不是有效的 epub：zip 结构不完整。", "badzip");
    var eocd = findEocd(b);
    if(eocd < 0) throw fail("不是有效的 zip/epub 文件（找不到中央目录）。", "badzip");
    var total = u16(b, eocd + 10);
    var cdSize = u32(b, eocd + 12);
    var cdOff = u32(b, eocd + 16);
    if(total === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff)
      throw fail("暂不支持 ZIP64 格式的 epub。", "zip64");
    var entries = {};
    var byLower = {};
    var off = cdOff;
    for(var i = 0; i < total; i++){
      if(off + 46 > b.length || u32(b, off) !== SIG_CEN)
        throw fail("epub 的 zip 中央目录损坏。", "badzip");
      var flags = u16(b, off + 8);
      var method = u16(b, off + 10);
      var crc = u32(b, off + 16);
      var csize = u32(b, off + 20);
      var usize = u32(b, off + 24);
      var nlen = u16(b, off + 28);
      var elen = u16(b, off + 30);
      var clen = u16(b, off + 32);
      var loff = u32(b, off + 42);
      if(off + 46 + nlen > b.length) throw fail("epub 的 zip 文件名损坏。", "badzip");
      var name = normPath(decodeText(b.subarray(off + 46, off + 46 + nlen)));
      var rec = { name: name, flags: flags, method: method, crc: crc, csize: csize, usize: usize, offset: loff };
      if(name && name.charAt(name.length - 1) !== "/"){
        entries[name] = rec;
        byLower[name.toLowerCase()] = name;
      }
      off += 46 + nlen + elen + clen;
    }
    function find(name){
      var n = normPath(name);
      if(entries[n]) return n;
      return byLower[n.toLowerCase()] || "";
    }
    function read(name){
      var found = find(name);
      if(!found) return Promise.reject(fail("epub 缺少文件：" + name, "missing"));
      var rec = entries[found];
      if(rec.flags & 0x1) return Promise.reject(fail("这本 epub 的压缩包带加密，暂不支持。", "drm"));
      if(rec.offset + 30 > b.length || u32(b, rec.offset) !== SIG_LOC)
        return Promise.reject(fail("epub 条目偏移损坏：" + found, "badzip"));
      var nlen = u16(b, rec.offset + 26);
      var elen = u16(b, rec.offset + 28);
      var start = rec.offset + 30 + nlen + elen;
      if(start + rec.csize > b.length)
        return Promise.reject(fail("epub 条目数据被截断：" + found, "badzip"));
      var raw = b.subarray(start, start + rec.csize);
      /* 中央目录的 usize 也可能被伪造；先按声明值拦一次，仍对实际解压字节做流式上限。 */
      if(rec.usize > maxEntry)
        return Promise.reject(fail("epub 单个条目解压后过大（超过 " + limitLabel(maxEntry) + "）：" + found, "toolarge"));
      if(rec.method === 0) return Promise.resolve(verify(raw, rec));
      if(rec.method !== 8)
        return Promise.reject(fail("epub 使用了不支持的压缩方式（method " + rec.method + "）：" + found, "method"));
      if(typeof DecompressionStream === "undefined")
        return Promise.reject(fail("当前环境不支持 DecompressionStream('deflate-raw')，无法解压这本 epub。请换用支持该 API 的浏览器。", "nodeflate"));
      return inflate(raw, rec).then(function(buf){ return verify(buf, rec); })
        .catch(function(e){
          if(e && e.code) throw e;
          throw fail("epub 解压失败（文件可能损坏）：" + found, "badzip");
        });
    }
    /* 流式解压并在超过单条目上限时立刻取消，避免一次性 arrayBuffer 把内存撑爆。 */
    function inflate(raw, rec){
      var ds;
      try{ ds = new DecompressionStream("deflate-raw"); }
      catch(e){ return Promise.reject(fail("当前环境无法创建 deflate 解压流：" + (e && e.message || e), "nodeflate")); }
      var reader = new Blob([raw]).stream().pipeThrough(ds).getReader();
      var chunks = [], total = 0;
      function next(){
        return reader.read().then(function(step){
          if(step.done){
            var out = new Uint8Array(total), off = 0;
            chunks.forEach(function(c){ out.set(c, off); off += c.length; });
            return out;
          }
          total += step.value.length;
          if(total > maxEntry){
            try{ reader.cancel(); }catch(e){ /* ignore */ }
            throw fail("epub 单个条目解压后过大（超过 " + limitLabel(maxEntry) + "）：" + rec.name, "toolarge");
          }
          chunks.push(step.value);
          return next();
        });
      }
      return next();
    }
    function verify(buf, rec){
      /* 0 值不能短路：usize=0 但实际有数据、CRC=0 但实际 CRC 非 0 都要判坏件。
       * 合法空文件 usize=0 / crc32(空)=0，用严格相等天然放行。 */
      if(buf.length !== rec.usize)
        throw fail("epub 解压后大小不符（声明 " + rec.usize + "，实际 " + buf.length + "）：" + rec.name, "badzip");
      if(crc32(buf) !== rec.crc)
        throw fail("epub 文件校验失败（CRC 不符）：" + rec.name, "badzip");
      if(buf.length > maxEntry)
        throw fail("epub 单个条目解压后过大（超过 " + limitLabel(maxEntry) + "）：" + rec.name, "toolarge");
      decodedTotal += buf.length;
      if(decodedTotal > maxTotal)
        throw fail("epub 解压后总大小超过 " + limitLabel(maxTotal) + "，已拒绝以避免内存耗尽。", "toolarge");
      return buf;
    }
    function readText(name){ return read(name).then(decodeText); }
    return { find: find, has: function(name){ return !!find(name); }, read: read, readText: readText };
  }

  /* ---------- XHTML / XML 纯文本化 ---------- */
  var ENTITIES = {
    amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
    mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’",
    ldquo: "“", rdquo: "”", middot: "·", bull: "•", times: "×", divide: "÷",
    copy: "©", reg: "®", trade: "™", euro: "€", pound: "£", yen: "¥",
    deg: "°", plusmn: "±", sup2: "²", frac12: "½", laquo: "«", raquo: "»",
    ensp: " ", emsp: " ", thinsp: " ", shy: "", zwnj: "", zwj: ""
  };
  function decodeEntities(s){
    return String(s == null ? "" : s).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, function(m, body){
      if(body.charAt(0) === "#"){
        var code = body.charAt(1) === "x" || body.charAt(1) === "X"
          ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        if(!isFinite(code) || code <= 0 || code > 0x10ffff) return m;
        try{ return String.fromCodePoint(code); }catch(e){ return m; }
      }
      var hit = ENTITIES[body.toLowerCase()];
      return hit == null ? m : hit;
    });
  }
  function stripHTML(html){
    var s = String(html == null ? "" : html);
    s = s.replace(/<\?[\s\S]*?\?>/g, "").replace(/<!--[\s\S]*?-->/g, "");
    s = s.replace(/<(script|style|head|svg|math|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
    s = s.replace(/<(script|style|head|svg|math|template)\b[^>]*\/?>/gi, "");
    s = s.replace(/<br\s*\/?>/gi, "\n");
    s = s.replace(/<\/(p|div|section|article|main|aside|header|footer|nav|li|ul|ol|dl|dt|dd|h[1-6]|tr|table|thead|tbody|blockquote|pre|figure|figcaption)\s*>/gi, "\n");
    s = s.replace(/<(p|div|section|article|main|aside|header|footer|nav|li|ul|ol|dl|dt|dd|h[1-6]|tr|table|thead|tbody|blockquote|pre|figure|figcaption)\b[^>]*>/gi, "\n");
    s = s.replace(/<\/?[A-Za-z][^<>]*>/g, "");
    s = decodeEntities(s).replace(/\u00a0/g, " ");
    s = s.replace(/[ \t\f\v]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n");
    return s.trim();
  }
  function oneLine(s){
    return stripHTML(s).replace(/\s+/g, " ").trim();
  }
  function xmlAttrs(text){
    var out = {};
    var re = /([A-Za-z_][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    var m;
    while((m = re.exec(String(text || "")))){
      out[m[1].toLowerCase()] = decodeEntities(m[3] != null ? m[3] : m[4]);
    }
    return out;
  }
  function attr(tagText, name){ return xmlAttrs(tagText)[String(name).toLowerCase()] || ""; }

  /* ---------- OPF / 目录 ---------- */
  function parseNav(html, basePath, map){
    var scopes = [];
    var navRe = /<nav\b[^>]*>([\s\S]*?)<\/nav>/gi;
    var m;
    while((m = navRe.exec(html))){
      var a = xmlAttrs(m[0].slice(0, m[0].indexOf(">") + 1));
      var type = String(a["epub:type"] || a.type || "").toLowerCase();
      if(type.split(/\s+/).indexOf("toc") >= 0) scopes.push(m[1]);
    }
    if(!scopes.length) scopes = [html];
    scopes.forEach(function(scope){
      var linkRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
      var lm;
      while((lm = linkRe.exec(scope))){
        var href = attr(lm[1], "href");
        var path = resolvePath(basePath, href);
        var title = oneLine(lm[2]);
        if(path && title && !map[path]) map[path] = title;
      }
    });
  }
  function parseNcx(xml, basePath, map){
    var re = /<text\b[^>]*>([\s\S]*?)<\/text>[\s\S]*?<content\b[^>]*>/gi;
    var m;
    while((m = re.exec(xml))){
      var src = attr(m[0].slice(m[0].toLowerCase().lastIndexOf("<content")), "src");
      var path = resolvePath(basePath, src);
      var title = oneLine(m[1]);
      if(path && title && !map[path]) map[path] = title;
    }
  }
  function isDrmEncryption(xml){
    if(!/<EncryptedData\b/i.test(xml)) return false;
    var blocks = xml.match(/<EncryptedData\b[\s\S]*?<\/EncryptedData>/gi) || [];
    for(var i = 0; i < blocks.length; i++){
      var block = blocks[i];
      var uriM = block.match(/<CipherReference\b[^>]*\bURI\s*=\s*("([^"]*)"|'([^']*)')/i);
      var algM = block.match(/<EncryptionMethod\b[^>]*\bAlgorithm\s*=\s*("([^"]*)"|'([^']*)')/i);
      var uri = uriM ? (uriM[2] != null ? uriM[2] : uriM[3]) : "";
      var alg = algM ? (algM[2] != null ? algM[2] : algM[3]) : "";
      var font = /\.(otf|ttf|woff2?|eot)([?#]|$)/i.test(uri) ||
        /(idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC)/i.test(alg);
      /* 字体混淆（IDPF/Adobe）不拦截；其余加密按 DRM 处理。 */
      if(!font) return true;
    }
    return false;
  }

  /* ---------- 解析主流程 ---------- */
  function parse(input, opts){
    opts = opts || {};
    var progress = typeof opts.onProgress === "function" ? opts.onProgress : null;
    var maxBytes = parseInt(opts.maxBytes, 10) > 0 ? parseInt(opts.maxBytes, 10) : MAX_BYTES;
    var zip = null;
    return Promise.resolve().then(function(){
      var bytes = bytesOf(input);
      if(!bytes) throw fail("没有读取到 epub 文件内容。", "nofile");
      if(bytes.length > maxBytes)
        throw fail("文件过大（超过 " + Math.round(maxBytes / 1024 / 1024) + " MB），请先拆分。", "toolarge");
      zip = openZip(bytes, { maxEntryBytes: opts.maxEntryBytes, maxTotalBytes: opts.maxTotalBytes });
      if(!zip.has("META-INF/container.xml")) throw fail("不是有效的 epub：缺少 META-INF/container.xml。", "badepub");
      return zip.readText("META-INF/container.xml");
    }).then(function(containerXml){
      var tag = containerXml.match(/<rootfile\b[^>]*>/i);
      var opfPath = tag ? resolvePath("", attr(tag[0], "full-path")) : "";
      if(!opfPath) throw fail("epub 的 container.xml 没有指定 OPF 文件。", "badepub");
      if(!zip.has(opfPath)) throw fail("epub 缺少 OPF 文件：" + opfPath, "badepub");
      var encPath = zip.find("META-INF/encryption.xml");
      var encRead = encPath ? zip.readText(encPath) : Promise.resolve("");
      return encRead.then(function(enc){
        if(enc && isDrmEncryption(enc))
          throw fail("这本 epub 带 DRM/加密，暂不支持导入。", "drm");
        return zip.readText(opfPath).then(function(opfXml){
          return { opfPath: opfPath, opfXml: opfXml };
        });
      });
    }).then(function(ctx){
      var opf = ctx.opfXml;
      var titleM = opf.match(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i) || opf.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
      var bookTitle = titleM ? oneLine(titleM[1]) : "";
      if(!bookTitle) bookTitle = "epub 教材";
      var manifest = {};
      var itemRe = /<item\b[^>]*\/?>/gi;
      var im;
      while((im = itemRe.exec(opf))){
        var item = xmlAttrs(im[0]);
        if(!item.id || !item.href) continue;
        var path = resolvePath(ctx.opfPath, item.href);
        if(!path) continue;
        manifest[item.id] = {
          id: item.id, href: item.href, path: path,
          media: String(item["media-type"] || "").toLowerCase(),
          props: String(item.properties || "").toLowerCase()
        };
      }
      var spineTag = opf.match(/<spine\b[^>]*>/i);
      var spineAttrs = spineTag ? xmlAttrs(spineTag[0]) : {};
      var spine = [];
      var refRe = /<itemref\b[^>]*\/?>/gi;
      var rm;
      while((rm = refRe.exec(opf))){
        var ref = xmlAttrs(rm[0]);
        var it = ref.idref && manifest[ref.idref];
        if(!it) continue;
        var xhtml = it.media === "application/xhtml+xml" || it.media === "text/html" ||
          (!it.media && /\.x?html?$/i.test(it.path));
        if(!xhtml) continue;
        /* linear="no" 多是封面/目录页；目录 nav 也不当正文，避免把菜单导成章节。 */
        if(String(ref.linear || "").toLowerCase() === "no") continue;
        if(/\bnav\b/.test(it.props)) continue;
        spine.push(it.path);
      }
      if(!spine.length) throw fail("epub 的 spine 里没有可读的 XHTML 章节。", "nospine");

      var tocPath = "";
      var tocId = String(spineAttrs.toc || "");
      if(tocId && manifest[tocId]) tocPath = manifest[tocId].path;
      if(!tocPath){
        var ids = Object.keys(manifest);
        for(var i = 0; i < ids.length; i++){
          if(/\bnav\b/.test(manifest[ids[i]].props)){ tocPath = manifest[ids[i]].path; break; }
        }
      }
      if(!tocPath){
        var ids2 = Object.keys(manifest);
        for(var j = 0; j < ids2.length; j++){
          if(/dtbncx/.test(manifest[ids2[j]].media)){ tocPath = manifest[ids2[j]].path; break; }
        }
      }
      var tocMap = {};
      var tocRead = tocPath && zip.has(tocPath)
        ? zip.readText(tocPath).then(function(tocXml){
          if(/<navPoint\b/i.test(tocXml)) parseNcx(tocXml, tocPath, tocMap);
          else parseNav(tocXml, tocPath, tocMap);
        })
        : Promise.resolve();
      return tocRead.then(function(){
        var chapters = [];
        var chain = Promise.resolve();
        spine.forEach(function(path, idx){
          chain = chain.then(function(){
            return zip.readText(path).then(function(html){
              var text = stripHTML(html);
              if(!text) return;
              var head = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i);
              var chapTitle = head ? oneLine(head[1]) : "";
              if(!chapTitle) chapTitle = tocMap[path] || "";
              if(!chapTitle) chapTitle = "第 " + (chapters.length + 1) + " 节";
              chapters.push({ index: chapters.length, title: chapTitle.slice(0, 120), text: text, chars: text.length });
              if(progress){
                try{ progress({ done: idx + 1, total: spine.length, title: chapters[chapters.length - 1].title }); }
                catch(e){ /* 进度回调异常不影响解析 */ }
              }
            });
          });
        });
        return chain.then(function(){
          if(!chapters.length) throw fail("epub 里没有读到可导入的章节正文。", "empty");
          var chars = 0;
          chapters.forEach(function(c){ chars += c.chars; });
          return { title: bookTitle.slice(0, 120), chapters: chapters, chars: chars, chapterCount: chapters.length };
        });
      });
    }).then(function(book){
      return { ok: true, book: book };
    }).catch(function(e){
      return { ok: false, error: (e && e.message) || "epub 解析失败。", code: (e && e.code) || "epub" };
    });
  }

  /* 章节正文去掉开头重复的标题行（章节标题常来自同一个 h1）。 */
  function chapterBody(ch){
    var text = String(ch && ch.text || "").trim();
    var title = oneLine(ch && ch.title);
    if(!text || !title) return text;
    var lines = text.split("\n");
    var first = oneLine(lines[0]);
    if(first === title){
      lines.shift();
      while(lines.length && !lines[0].trim()) lines.shift();
      return lines.join("\n").trim();
    }
    return text;
  }
  function materialForChapter(book, index){
    if(!book || !Array.isArray(book.chapters)) return "";
    var i = parseInt(index, 10);
    if(!(i >= 0) || i >= book.chapters.length) return "";
    var ch = book.chapters[i];
    var title = oneLine(ch.title) || ("第 " + (i + 1) + " 节");
    var body = chapterBody(ch);
    return "# " + title + "\n\n" + body;
  }
  function materialForBook(book){
    if(!book || !Array.isArray(book.chapters)) return "";
    var out = [];
    book.chapters.forEach(function(ch, i){ out.push(materialForChapter(book, i)); });
    return out.join("\n\n");
  }

  return {
    MAX_BYTES: MAX_BYTES,
    MAX_ENTRY_BYTES: MAX_ENTRY_BYTES,
    MAX_TOTAL_BYTES: MAX_TOTAL_BYTES,
    openZip: openZip,
    parse: parse,
    stripHTML: stripHTML,
    decodeEntities: decodeEntities,
    materialForChapter: materialForChapter,
    materialForBook: materialForBook
  };
})();

if(typeof module !== "undefined" && module.exports) module.exports = ND_EPUB;
if(typeof window !== "undefined") window.ND_EPUB = ND_EPUB;
