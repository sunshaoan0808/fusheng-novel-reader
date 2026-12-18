/* 同修 v9 回归（2026-12-11）：epub 教材导入。
 * 覆盖：测试内生成最小 zip（存储 + deflate）/ container→OPF→spine 顺序 /
 * h1·h2·toc 标题 / XHTML 剥标签（script/style 不残留）/ 坏文件与 DRM 明确报错 /
 * 4MB 与 200k 字守卫 / 与 v3 导入抽取管线衔接（quote 逐字守卫不变）/
 * 页面 accept、PDF 明示不支持、解析进度、按章导入。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert"), zlib = require("zlib");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

/* ---------- 测试内 zip 生成（与生产解析器相互独立，避免同错同对） ---------- */
const CRC_TABLE = (() => {
  const t = [];
  for(let n = 0; n < 256; n++){
    let c = n;
    for(let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b){
  let c = 0xffffffff;
  for(let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeZip(entries){
  const locals = [], cds = [];
  let offset = 0;
  entries.forEach(e => {
    const name = Buffer.from(e.name, "utf8");
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data), "utf8");
    const comp = e.store ? data : zlib.deflateRawSync(data);
    const method = e.store ? 0 : 8;
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, comp);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    cds.push(cd, name);
    offset += 30 + name.length + comp.length;
  });
  const localPart = Buffer.concat(locals);
  const cdPart = Buffer.concat(cds);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdPart.length, 12);
  eocd.writeUInt32LE(localPart.length, 16);
  return Buffer.concat([localPart, cdPart, eocd]);
}

/* chapters: {id, file, title, heading, body, nav, html, store}
 * spine 可给出 id 顺序；manifest 按 chapters 顺序（可 reverseManifest 打乱）。 */
function buildEpub(cfg){
  cfg = cfg || {};
  const opfPath = cfg.opfPath || "OEBPS/content.opf";
  const opfDir = opfPath.slice(0, opfPath.lastIndexOf("/") + 1);
  const chapters = cfg.chapters || [];
  const files = [
    { name: "mimetype", data: "application/epub+zip", store: true },
    { name: "META-INF/container.xml", store: true,
      data: `<?xml version="1.0"?><container><rootfiles><rootfile full-path="${opfPath}" media-type="application/oebps-package+xml"/></rootfiles></container>` }
  ];
  if(cfg.encryption) files.push({ name: "META-INF/encryption.xml", data: cfg.encryption });
  const manifest = [];
  chapters.forEach((c, i) => {
    const id = c.id || ("c" + (i + 1));
    const file = c.file || (opfDir + "ch" + (i + 1) + ".xhtml");
    const href = file.slice(opfDir.length);
    manifest.push(`<item id="${id}" href="${href}" media-type="application/xhtml+xml"/>`);
    const headingTag = c.heading === null ? "" : (c.heading || "h1");
    const heading = headingTag ? `<${headingTag}>${c.title || ("第" + (i + 1) + "章")}</${headingTag}>` : "";
    const html = c.html != null ? c.html
      : `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${c.title || ""}</title><style>.dead{display:none}</style></head><body>${heading}${c.body || ""}</body></html>`;
    files.push({ name: file, data: html, store: !!c.store });
  });
  let tocId = "nav";
  if(cfg.ncx){
    tocId = "ncx";
    manifest.push(`<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`);
    const points = chapters.filter(c => c.nav).map((c, i) => {
      const file = c.file || (opfDir + "ch" + (chapters.indexOf(c) + 1) + ".xhtml");
      return `<navPoint id="n${i}"><navLabel><text>${c.nav}</text></navLabel>`
        + `<content src="${file.slice(opfDir.length)}"/></navPoint>`;
    }).join("");
    files.push({ name: opfDir + "toc.ncx", data: `<?xml version="1.0"?><ncx><navMap>${points}</navMap></ncx>` });
  } else if(cfg.nav !== false){
    manifest.push(`<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`);
    const links = chapters.filter(c => c.nav).map(c => {
      const file = c.file || (opfDir + "ch" + (chapters.indexOf(c) + 1) + ".xhtml");
      return `<li><a href="${file.slice(opfDir.length)}">${c.nav}</a></li>`;
    }).join("");
    files.push({ name: opfDir + "nav.xhtml", data: `<html><body><nav epub:type="toc"><ol>${links}</ol></nav></body></html>` });
  }
  if(cfg.manifestReverse) manifest.reverse();
  const spineIds = cfg.spine || chapters.map((c, i) => c.id || ("c" + (i + 1)));
  const noLinear = new Set(cfg.linearNo || []);
  const opf = `<?xml version="1.0"?><package xmlns:dc="http://purl.org/dc/elements/1.1/">`
    + `<metadata><dc:title>${cfg.title || "测试教材"}</dc:title></metadata>`
    + `<manifest>${manifest.join("")}</manifest>`
    + `<spine toc="${tocId}">${spineIds.map(id => `<itemref idref="${id}"${noLinear.has(id) ? ' linear="no"' : ""}/>`).join("")}</spine></package>`;
  files.push({ name: opfPath, data: opf });
  return makeZip(files);
}

const SMALL_CHAPTERS = [
  { id: "c1", file: "OEBPS/ch1.xhtml", title: "第一章 变量", heading: "h1",
    html: `<?xml version="1.0"?><html><head><title>x</title><style>.dead{}</style></head><body>`
      + `<h1><span>第一章</span> 变量</h1><p>实验<em>变量</em>&nbsp;分两类。</p>`
      + `<script>alert("xss")</script><p>对照组不接受处理。</p><p>&lt;b&gt;字面文本</p></body></html>` },
  { id: "c2", file: "OEBPS/ch2.xhtml", title: "第二章 对照", heading: "h2",
    body: `<p>对照能排除其他解释。</p>` },
  { id: "c3", file: "OEBPS/ch3.xhtml", title: "第三章 结论", heading: null,
    body: `<div><p>结论要回到原文。</p></div>`, nav: "第三章 结论（目录）" }
];
function smallEpub(){
  return buildEpub({ title: "实验设计 epub", chapters: SMALL_CHAPTERS, spine: ["c2", "c1", "c3"], manifestReverse: true });
}

/* ---------- 加载 ---------- */
function webGlobals(){
  return { TextEncoder, TextDecoder, DecompressionStream, Blob, Response };
}
function loadEpub(o){
  o = o || {};
  const ctx = Object.assign({ console, JSON, Math, Date, Promise }, webGlobals());
  if(o.noDeflate) delete ctx.DecompressionStream;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/epub.js", "utf8"), ctx, { filename: "rp/epub.js" });
  return { E: vm.runInContext("ND_EPUB", ctx), ctx };
}
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function reply(content){
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
}
function mockFetch(handler){
  const calls = [];
  function f(url, opts){
    const body = JSON.parse(opts.body);
    calls.push({ url, opts, body, prompt: body.messages[0].content });
    return Promise.resolve(handler(url, opts));
  }
  f.calls = calls;
  return f;
}
const ROLE = { base: "https://llm.test/v1", key: "sk-test-secret", model: "mock-chat", provider: "MockProv" };
function loadEngine(o){
  o = o || {};
  const store = o.store || mkStore();
  const ctx = Object.assign({ console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store }, webGlobals());
  if(o.role !== false) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? (o.role || ROLE) : null) };
  if(o.fetch) ctx.fetch = o.fetch;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  for(const f of [...STUDY_FILES, "rp/epub.js", "rp/study_visual.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return { E: vm.runInContext("ND_STUDY", ctx), P: vm.runInContext("ND_EPUB", ctx),
    V: vm.runInContext("ND_STUDY_SVG", ctx), store, ctx };
}
function loadPage(E, P, V, store){
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = Object.assign({ console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_EPUB: P, ND_STUDY_SVG: V, esc,
    jq: s => String(s).replace(/'/g, "\\'"), icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { remove(){} } } }, setNav: () => {}, __backAction: null }, webGlobals());
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx, { filename: "rp/escutil.js" });
  vm.runInContext(fs.readFileSync(WWW + "/js/app_study.js", "utf8"), ctx, { filename: "js/app_study.js" });
  return ctx;
}
function fileOf(name, buf){
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return { name, size: buf.length, arrayBuffer: async () => ab };
}

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };

t("epub 解析：container→OPF、spine 顺序、h1/h2/目录标题、剥标签只留文本", async () => {
  const { E } = loadEpub();
  const progress = [];
  const r = await E.parse(smallEpub(), { onProgress: p => progress.push(p) });
  assert.equal(r.ok, true, r.error);
  const book = r.book;
  assert.equal(book.title, "实验设计 epub");
  assert.equal(book.chapterCount, 3);
  assert.deepEqual(book.chapters.map(c => c.title), ["第二章 对照", "第一章 变量", "第三章 结论（目录）"],
    "章节顺序按 spine，不按 manifest；标题 h1/h2 优先，无标题回退目录");
  assert.equal(book.chapters[0].text.includes("对照能排除其他解释。"), true);
  const ch1 = book.chapters[1].text;
  assert(ch1.includes("实验变量 分两类。"), "实体与内联标签还原为文本");
  assert(ch1.includes("对照组不接受处理。"));
  assert.equal(ch1.includes("alert"), false, "script 内容必须整体剥掉");
  assert.equal(ch1.includes("display:none"), false, "style 内容必须剥掉");
  assert.equal(ch1.includes("<script"), false);
  assert.equal(ch1.includes("<em>"), false, "HTML 标签不留在正文");
  assert.equal(progress.length, 3);
  assert.deepEqual(progress.map(p => p.done), [1, 2, 3]);
  assert(progress.every(p => p.total === 3));
  assert.equal(book.chars, book.chapters.reduce((s, c) => s + c.chars, 0));
});

t("EPUB2 NCX 标题回退；linear=no 的封面与目录 nav 不成为章节", async () => {
  const { E } = loadEpub();
  const ncx = buildEpub({
    title: "旧格式 epub", ncx: true,
    chapters: [
      { id: "c1", title: "第一章（内文无标题）", heading: null, body: "<p>甲正文</p>", nav: "目录第一章" },
      { id: "c2", title: "第二章（内文无标题）", heading: null, body: "<p>乙正文</p>" },
      { id: "c3", title: "封面", heading: null, body: "<p>封面图</p>", nav: "封面" }
    ],
    spine: ["c3", "c1", "c2"],
    linearNo: ["c3"]
  });
  const r = await E.parse(ncx);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.book.chapters.map(c => c.title), ["目录第一章", "第 2 节"],
    "NCX 标题生效；无标题按导入顺序编号；linear=no 的封面被跳过");

  const navInSpine = buildEpub({
    title: "目录在 spine 里",
    chapters: [{ id: "c1", title: "正文章", body: "<p>正文</p>" }],
    spine: ["nav", "c1"]
  });
  const r2 = await E.parse(navInSpine);
  assert.equal(r2.ok, true, r2.error);
  assert.equal(r2.book.chapters.length, 1, "properties=nav 的目录页不进正文");
  assert.equal(r2.book.chapters[0].text, "正文章\n\n正文");
});

t("epub 存储条目（method 0）与 deflate 条目都能读；CRC/大小不符明确报错", async () => {
  const { E } = loadEpub();
  const buf = buildEpub({ chapters: [{ title: "第一章", body: "<p>存储条目正文</p>", store: true }] });
  const r = await E.parse(buf);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.book.chapters[0].text, "第一章\n\n存储条目正文");
  /* 破坏中央目录里的 CRC：解析必须报校验失败，而不是把坏数据当正文。 */
  const broken = Buffer.from(buf);
  const nameAt = broken.lastIndexOf(Buffer.from("OEBPS/ch1.xhtml"));
  const cen = nameAt - 46; /* 中央目录条目固定 46 字节头 + 文件名 */
  assert(cen > 0, "找到 ch1 的中央目录条目");
  broken[cen + 16] ^= 0xff;
  const bad = await E.parse(broken);
  assert.equal(bad.ok, false);
  assert(bad.error.includes("CRC") || bad.error.includes("校验"), bad.error);
});

t("epub 炸弹防御：单条目/累计解压上限明确报错，流式拦截谎报 usize", async () => {
  const { E } = loadEpub();
  assert(E.MAX_ENTRY_BYTES > 0 && E.MAX_TOTAL_BYTES >= E.MAX_ENTRY_BYTES);

  const zip = buildEpub({ chapters: [{ title: "第一章", body: "<p>" + "爆".repeat(400) + "</p>" }] });
  const zDecl = E.openZip(zip, { maxEntryBytes: 100 });
  let err = null;
  try{ await zDecl.read("OEBPS/ch1.xhtml"); }catch(e){ err = e; }
  assert(err && err.code === "toolarge", "声明 usize 超限应在解压前拒绝");
  assert(err.message.includes("过大"), err.message);

  /* 谎报 usize=10：解压前放行，但流式累计超过 100 字节必须中止。 */
  const lie = Buffer.from(zip);
  const nameAt = lie.lastIndexOf(Buffer.from("OEBPS/ch1.xhtml"));
  lie.writeUInt32LE(10, nameAt - 46 + 24);
  const zLie = E.openZip(lie, { maxEntryBytes: 100 });
  err = null;
  try{ await zLie.read("OEBPS/ch1.xhtml"); }catch(e){ err = e; }
  assert(err && err.code === "toolarge", "usize 谎报也要按实际解压字节拦截");

  const small = makeZip([{ name: "a.txt", data: "x".repeat(40), store: true }]);
  const zTotal = E.openZip(small, { maxTotalBytes: 60 });
  await zTotal.read("a.txt");
  err = null;
  try{ await zTotal.read("a.txt"); }catch(e){ err = e; }
  assert(err && err.code === "toolarge", "累计解压超限要拒绝");
  assert(err.message.includes("总大小"), err.message);
});

t("epub usize/crc=0 不再跳过校验：谎报 0 的非空条目/坏 CRC 都判坏件", async () => {
  const { E } = loadEpub();
  const buf = buildEpub({ chapters: [{ title: "第一章", body: "<p>正文</p>" }] });
  const nameAt = buf.lastIndexOf(Buffer.from("OEBPS/ch1.xhtml"));
  const cen = nameAt - 46;

  const zeroUsize = Buffer.from(buf);
  zeroUsize.writeUInt32LE(0, cen + 24);
  const r1 = await E.parse(zeroUsize);
  assert.equal(r1.ok, false);
  assert(r1.error.includes("大小不符"), r1.error);

  const zeroCrc = Buffer.from(buf);
  zeroCrc.writeUInt32LE(0, cen + 16);
  const r2 = await E.parse(zeroCrc);
  assert.equal(r2.ok, false);
  assert(r2.error.includes("CRC") || r2.error.includes("校验"), r2.error);
});

t("坏文件/缺件/空 spine/DRM：全部明确报错，不产出章节", async () => {
  const { E } = loadEpub();
  const notZip = await E.parse(Buffer.from("这不是 zip"));
  assert.equal(notZip.ok, false);
  assert(notZip.error.includes("zip") || notZip.error.includes("epub"), notZip.error);

  const noContainer = makeZip([{ name: "mimetype", data: "application/epub+zip", store: true }]);
  const nc = await E.parse(noContainer);
  assert.equal(nc.ok, false);
  assert(nc.error.includes("container.xml"), nc.error);

  const missingOpf = makeZip([
    { name: "mimetype", data: "application/epub+zip" },
    { name: "META-INF/container.xml", data: `<container><rootfile full-path="OEBPS/x.opf"/></container>` }
  ]);
  const mo = await E.parse(missingOpf);
  assert.equal(mo.ok, false);
  assert(mo.error.includes("OPF"), mo.error);

  const emptySpine = buildEpub({ chapters: [], nav: false });
  const es = await E.parse(emptySpine);
  assert.equal(es.ok, false);
  assert(es.error.includes("spine") || es.error.includes("章节"), es.error);

  const drm = buildEpub({
    chapters: [{ title: "第一章", body: "<p>正文</p>" }],
    encryption: `<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/>`
      + `<CipherData><CipherReference URI="OEBPS/ch1.xhtml"/></CipherData></EncryptedData></encryption>`
  });
  const drmR = await E.parse(drm);
  assert.equal(drmR.ok, false);
  assert(drmR.error.includes("DRM") || drmR.error.includes("加密"), drmR.error);

  /* 只有字体混淆不算 DRM（常见正版 epub），不能被误杀。 */
  const fontOnly = buildEpub({
    chapters: [{ title: "第一章", body: "<p>正文</p>" }],
    encryption: `<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/>`
      + `<CipherData><CipherReference URI="OEBPS/font.otf"/></CipherData></EncryptedData></encryption>`
  });
  const fo = await E.parse(fontOnly);
  assert.equal(fo.ok, true, fo.error);
});

t("大小守卫：文件超 4MB 与当前环境无 deflate 解压都明确报错", async () => {
  const { E } = loadEpub();
  const big = new Uint8Array(E.MAX_BYTES + 1);
  const r = await E.parse(big);
  assert.equal(r.ok, false);
  assert(r.error.includes("过大") && r.error.includes("4 MB"), r.error);

  const noDeflate = loadEpub({ noDeflate: true });
  const r2 = await noDeflate.E.parse(smallEpub());
  assert.equal(r2.ok, false);
  assert(r2.error.includes("DecompressionStream"), r2.error);
});

t("与 v3 管线同构：章节材料按标题分段，quote 逐字守卫不变", async () => {
  const f = mockFetch((url, opts) => {
    const p = JSON.parse(opts.body).messages[0].content;
    if(p.includes("教材知识点抽取器")) return reply(JSON.stringify([
      { title: "变量分类", quote: "实验变量 分两类。", conclusion: "变量分两类。",
        question: "变量分几类？", hints: ["看第一段。", "注意“两类”。", "原文有答案。"] },
      { title: "幻觉", quote: "原文没有这句话。", conclusion: "假", question: "假？", hints: ["a", "b", "c"] }
    ]));
    return reply("ok");
  });
  const { E, P } = loadEngine({ fetch: f });
  const parsed = await P.parse(smallEpub());
  assert.equal(parsed.ok, true, parsed.error);
  const text = P.materialForBook(parsed.book);
  assert(text.startsWith("# 第二章 对照"), "材料以章节标题开头");
  const imp = E.importCourse({ title: parsed.book.title, text, fileName: "实验.epub", sourceType: "file" });
  assert.equal(imp.ok, true, imp.error);
  assert.equal(imp.course.status, "raw");
  assert.equal(imp.course.kps.length, 0, "导入只存教材");
  assert.deepEqual(imp.course.sections.map(s => s.title), ["第二章 对照", "第一章 变量", "第三章 结论（目录）"]);
  const target = imp.course.sections.find(s => s.title === "第一章 变量");
  const ex = await E.extractKnowledge(imp.course.id, target.id);
  assert.equal(ex.ok, true, ex.error);
  assert.equal(ex.items.length, 1, "只能留下逐字引文");
  assert.equal(ex.dropped.quote, 1, "epub 正文同样走 quote 守卫");
  assert.equal(E.applyExtraction(imp.course.id, ex.items, { sectionId: target.id, model: ex.model }).ok, true);
  assert.equal(E.lessonById(imp.course.id).kps[0].quote, "实验变量 分两类。");
});

t("大书按章：整本超 200k 字拒绝，单章材料可导入并按 v3 分块", async () => {
  const { E, P } = loadEngine({ role: false });
  const chapters = [];
  for(let i = 0; i < 60; i++) chapters.push({ id: "c" + i, title: "第 " + (i + 1) + " 章", body: "<p>" + "甲".repeat(4200) + "</p>" });
  const parsed = await P.parse(buildEpub({ title: "大部头", chapters }));
  assert.equal(parsed.ok, true, parsed.error);
  const book = parsed.book;
  assert(book.chars > E.IMPORT_MAX_CHARS);
  const whole = E.importCourse({ title: book.title, text: P.materialForBook(book) });
  assert.equal(whole.ok, false);
  assert(whole.error.includes("单次导入上限"));
  const one = P.materialForChapter(book, 0);
  assert(one.length < E.IMPORT_MAX_CHARS);
  const imp = E.importCourse({ title: book.title + " · " + book.chapters[0].title, text: one });
  assert.equal(imp.ok, true, imp.error);
  assert(imp.course.sections.length >= 2, "4200 字按 v3 CHUNK_MAX 拆块");
  assert(imp.course.sections.some(s => s.title.includes(book.chapters[0].title)));
  imp.course.sections.forEach(s => assert(s.text.length <= E.CHUNK_MAX));
});

t("页面：accept/.epub、PDF 明示不支持、坏文件不建课、解析后按章选并保存", async () => {
  const store = mkStore();
  const { E, P, V } = loadEngine({ store, role: false });
  const page = loadPage(E, P, V, store);
  page.__studyUI.importing = true;
  const panel = page.studyImportPanelHTML();
  assert(panel.includes('accept=".md,.txt,.epub,text/plain,text/markdown,application/epub+zip"'), "accept 要含 .epub");
  assert(panel.includes(".epub"));
  assert(panel.includes("PDF 暂不支持"), "界面明示 PDF 不支持");
  assert(panel.includes("按章导入"), "界面说明整本过大按章导入");

  const pdf = { name: "书.pdf", size: 10 };
  await page.studyImportFile({ target: { files: [pdf] } });
  assert(page.__studyUI.importMsg.includes("PDF 暂不支持"));

  const oversized = { name: "巨大.epub", size: E.IMPORT_MAX_CHARS * 100,
    arrayBuffer: async () => new ArrayBuffer(0) };
  await page.studyImportFile({ target: { files: [oversized] } });
  assert(page.__studyUI.importMsg.includes("文件过大"));

  const before = E.lessons().length;
  await page.studyImportFile({ target: { files: [fileOf("坏.epub", Buffer.from("not a zip"))] } });
  assert.equal(page.__studyUI.importBook, null, "坏文件不留下半成品");
  assert.equal(page.__studyUI.importText, "");
  assert.equal(page.__studyUI.importMsgBad, true);
  assert(page.__studyUI.importMsg.includes("epub"));
  assert.equal(E.lessons().length, before, "坏文件不建课");

  await page.studyImportFile({ target: { files: [fileOf("实验.epub", smallEpub())] } });
  assert(page.__studyUI.importBook && page.__studyUI.importBook.chapters.length === 3);
  assert.equal(page.__studyUI.importChapter, "all");
  assert(page.__studyUI.importMsg.includes("已解析"));
  assert(page.__studyUI.importText.includes("实验变量 分两类。"));
  const parsedPanel = page.studyImportPanelHTML();
  assert(parsedPanel.includes("study-chapters") && parsedPanel.includes('data-chapter="all"'), "解析后出现共读式章节列表");
  assert(parsedPanel.includes("全文（3 章"));
  assert.equal((parsedPanel.match(/class="study-chapter[ "]/g) || []).length, 4, "全文 + 3 章");
  assert.equal(parsedPanel.includes("studyImportText"), false, "epub 用章节选择替代大文本框");

  page.studyImportSave();
  assert.equal(page.__studyUI.importing, false);
  assert.equal(E.lessons().length, before + 1, "保存成课");
  const saved = E.currentLesson();
  assert.equal(saved.title, "实验设计 epub");
  assert.equal(saved.sections.length, 3);
  assert.deepEqual(saved.sections.map(s => s.title), ["第二章 对照", "第一章 变量", "第三章 结论（目录）"]);
  /* 书名/章节标题进页面必须转义 */
  page.__studyUI.importing = true;
  page.__studyUI.importBook = { title: "<img onerror=alert(1)>", chars: 10,
    chapters: [{ index: 0, title: "<script>x</script>", text: "正文", chars: 2 }] };
  page.__studyUI.importChapter = 0;
  page.__studyUI.importTitle = "<img onerror=alert(1)>";
  const evil = page.studyImportPanelHTML();
  assert.equal(evil.includes("<img onerror"), false, "书名要转义");
  assert.equal(evil.includes("<script>x"), false, "章节标题要转义");
});

t("页面：大 epub 自动选第一章，选章切换文本，整本选项禁用", async () => {
  const store = mkStore();
  const { E, P, V } = loadEngine({ store, role: false });
  const page = loadPage(E, P, V, store);
  page.__studyUI.importing = true;
  const chapters = [];
  for(let i = 0; i < 55; i++) chapters.push({ id: "c" + i, title: "第 " + (i + 1) + " 章", body: "<p>" + "乙".repeat(4200) + "</p>" });
  const seen = [];
  const render = page.renderStudy;
  page.renderStudy = () => { seen.push(page.__studyUI.importMsg); render(); };
  await page.studyImportFile({ target: { files: [fileOf("大部头.epub", buildEpub({ title: "大部头", chapters }))] } });
  assert(seen.some(m => /正在解析 epub：\d+\/55 章/.test(m)),
    "解析期间要显示已读/总章节数");
  assert.equal(page.__studyUI.importBook.chapters.length, 55);
  assert.equal(typeof page.__studyUI.importChapter, "number", "整本超限时默认选第一章");
  assert.equal(page.__studyUI.importChapter, 0);
  assert(page.__studyUI.importMsg.includes("按章导入"));
  assert(page.__studyUI.importText.includes("第 1 章"));
  assert(page.__studyUI.importText.length < E.IMPORT_MAX_CHARS);
  const html = page.studyImportPanelHTML();
  assert(html.includes('data-chapter="all"') && html.includes("disabled"), "全文选项禁用");
  assert.equal((html.match(/class="study-chapter[ "]/g) || []).length, 56, "全文 + 55 章列表");
  const first = page.__studyUI.importText;

  page.studyImportPickChapter("2");
  assert.equal(page.__studyUI.importChapter, 2);
  assert(page.__studyUI.importText.includes("第 3 章"));
  assert.notEqual(page.__studyUI.importText, first);
  page.studyImportPickChapter("all");
  assert.equal(page.__studyUI.importChapter, 2, "整本超限时拒绝切回全文");
  assert(page.__studyUI.importMsgBad, "拒绝切全文要明确提示");

  page.studyImportSave();
  assert.equal(E.lessons().length, 2);
  const saved = E.currentLesson();
  assert(saved.title.includes("第 3 章"), saved.title);
});

t("接线：studyui 懒加载组内 epub 先于 app_study；页面引用 ND_EPUB 有守卫", () => {
  const idx = fs.readFileSync(WWW + "/index.html", "utf8");
  const lazy9 = fs.readFileSync(WWW + "/rp/lazy.js", "utf8");
  const iEpub = lazy9.indexOf('"rp/epub.js"');
  const iPage = lazy9.indexOf('"js/app_study.js"');
  assert(idx.indexOf('src="rp/epub.js"') === -1 && iEpub > 0 && iPage > iEpub, "epub 解析器要先于同修页面加载（PF-6 组内序）");
  const src = fs.readFileSync(WWW + "/js/app_study.js", "utf8");
  ["typeof ND_EPUB", "ND_EPUB.parse", "accept=\".md,.txt,.epub", "PDF 暂不支持", "studyImportPickChapter"]
    .forEach(s => assert(src.includes(s), "页面缺：" + s));
});

(async () => {
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
