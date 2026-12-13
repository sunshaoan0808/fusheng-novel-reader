const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
/* 2026-12-13 安全审计 P2 四条回归（先落断言，旧代码应红）：
 *  F-I1  卡片导入按类型卡大小：JSON ≤5MB / PNG ≤20MB / 内嵌 chara ≤2MB
 *  F-D1  共用 readFileLimited：多个导入入口在读之前按 f.size 拒绝超限文件
 *  F-R2  lorebook 正则检查改用按嵌套深度解析（与 F-R1 同源），堵 ((a+))+$ 盲区
 *  F-P1  浅拷贝跳过 __proto__ / constructor / prototype（导入卡/世界书/扩展）
 */

let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* ---------- 通用 vm 工具 ---------- */
function mkCtx(extra){
  const store = {};
  const localStorage = {
    getItem: (k)=> (k in store ? store[k] : null),
    setItem: (k, v)=>{ store[k] = String(v); },
    removeItem: (k)=>{ delete store[k]; },
    key: (i)=> Object.keys(store)[i] || null,
    get length(){ return Object.keys(store).length; },
  };
  const ctx = Object.assign({console, localStorage, TextDecoder, TextEncoder}, extra || {});
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  return ctx;
}
function load(ctx, rel){
  const p = path.join(WWW, rel);
  if(!fs.existsSync(p)) throw new Error("missing " + rel);
  vm.runInContext(fs.readFileSync(p, "utf8"), ctx, {filename: rel});
}
function tryLoad(ctx, rel){
  const p = path.join(WWW, rel);
  if(!fs.existsSync(p)) return false;
  load(ctx, rel);
  return true;
}

const btoa = (s)=>Buffer.from(s, "binary").toString("base64");
const atob = (s)=>Buffer.from(s, "base64").toString("binary");
function minPng(){
  const sig = [137,80,78,71,13,10,26,10];
  const iend = [0,0,0,0, 73,69,78,68, 0,0,0,0];
  return new Uint8Array(sig.concat(iend)).buffer;
}

/* ================= F-I1: 卡片导入上限 ================= */
const ci = mkCtx({btoa, atob});
load(ci, "rp/cardexport.js");
load(ci, "rp/cardimport.js");
const CARDIMPORT = vm.runInContext("RP_CARDIMPORT", ci);
const CARDEXPORT = vm.runInContext("RP_CARDEXPORT", ci);

const tavernJson = JSON.stringify({spec:"chara_card_v2", spec_version:"2.0", data:{
  name:"小卡", description:"正常描述", personality:"温和", first_mes:"你好", tags:["测试"],
}});

async function expectReject(f, re){
  try{ await CARDIMPORT.fromFile(f); return false; }
  catch(e){ return re.test(String(e && e.message || e)); }
}

(async()=>{
  /* 超过旧 64MB 以外的真实风险：5~64MB 的 JSON 旧代码照读，新代码在读之前拒绝 */
  let read = 0;
  t("F-I1 JSON 卡 >5MB 被拒（不读文件内容）", await expectReject({
    name:"big.json", size: 6 * 1024 * 1024,
    arrayBuffer(){ read++; throw new Error("SHOULD_NOT_READ"); },
  }, /过大|上限|5MB/));
  t("F-I1 JSON 超大时未调用 arrayBuffer", read === 0);

  read = 0;
  t("F-I1 PNG 卡 >20MB 被拒（不读文件内容）", await expectReject({
    name:"big.png", size: 21 * 1024 * 1024,
    arrayBuffer(){ read++; throw new Error("SHOULD_NOT_READ"); },
  }, /过大|上限|20MB/));
  t("F-I1 PNG 超大时未调用 arrayBuffer", read === 0);

  /* PNG 未超 20MB，但内嵌 chara 文本 >2MB */
  const hugeJson = JSON.stringify({spec:"chara_card_v2", spec_version:"2.0", data:{
    name:"伪装卡", description:"x".repeat(2 * 1024 * 1024 + 64),
  }});
  const bigPng = CARDEXPORT.embedChara(minPng(), CARDEXPORT.b64encodeUnicode(hugeJson));
  const bigPngFile = {name:"chara.png", size:bigPng.byteLength, arrayBuffer: async()=>bigPng};
  t("F-I1 PNG 内嵌 chara >2MB 被拒", await expectReject(bigPngFile, /内嵌|chara|2MB/));

  /* 正常小卡仍能导入（防一刀切） */
  const smallBuf = new TextEncoder().encode(tavernJson).buffer;
  let ok = null;
  try{ ok = await CARDIMPORT.fromFile({name:"ok.json", size:smallBuf.byteLength, arrayBuffer: async()=>smallBuf}); }
  catch(e){ ok = null; }
  t("F-I1 正常 JSON 卡仍可导入", !!ok && ok.name === "小卡");

  /* ================= F-D1: 共用 readFileLimited ================= */
  const fo = mkCtx({});
  const hasFileio = tryLoad(fo, "rp/fileio.js");
  t("F-D1 rp/fileio.js 存在", hasFileio);
  if(hasFileio){
    const limit = vm.runInContext("readFileLimited", fo);
    let touched = 0;
    const oversize = {name:"big.json", size: 6 * 1024 * 1024,
      text(){ touched++; return Promise.resolve("{}"); },
      arrayBuffer(){ touched++; return Promise.resolve(new ArrayBuffer(0)); }};
    let msg = "";
    try{ await limit(oversize, 5 * 1024 * 1024, "text"); }catch(e){ msg = String(e && e.message || e); }
    t("F-D1 超限文件被拒", /过大|上限/.test(msg));
    t("F-D1 超限时一个读取接口都没调", touched === 0);
    t("F-D1 未超限文本可读", await limit({name:"a.json", size:10, text:()=>"HELLO"}, 5 * 1024 * 1024, "text") === "HELLO");
    const buf = await limit({name:"a.bin", size:10, arrayBuffer:()=>new Uint8Array([1,2,3]).buffer}, 1024, "buffer");
    t("F-D1 buffer 模式返回 ArrayBuffer", buf instanceof ArrayBuffer && new Uint8Array(buf)[0] === 1);
    t("F-D1 size 未知时直接读取", await limit({name:"a.json", text:()=>"NO_SIZE"}, 1024, "text") === "NO_SIZE");
  }
  /* 各导入入口都改走共用闸：静态断言（旧代码零命中 → 红） */
  const entries = [
    ["app.js", "ST 预设导入"],
    ["js/app_saves.js", "ST 人设导入"],
    ["js/app_ailog.js", "诊断包导入"],
    ["rp/distill_ui.js", "剧本包导入"],
    ["rp/soul_config.js", "Soul 包导入"],
  ];
  entries.forEach(function(pair){
    const src = fs.readFileSync(path.join(WWW, pair[0]), "utf8");
    t("F-D1 " + pair[1] + " 走 readFileLimited", src.indexOf("readFileLimited(") >= 0);
  });
  const distillSrc = fs.readFileSync(path.join(WWW, "rp/distill_ui.js"), "utf8");
  const soulSrc = fs.readFileSync(path.join(WWW, "rp/soul_config.js"), "utf8");
  t("F-D1 剧本包注释里不再用裸 readAsText", distillSrc.indexOf('rd.readAsText(file, "utf-8")') < 0);
  t("F-D1 Soul 包不再用裸 FileReader 直读", !/function importSoulUI[\s\S]{0,900}?rd\.readAsText\(f\)/.test(soulSrc));

  /* ================= F-R2: lorebook 正则检查按嵌套深度 ================= */
  const lb = mkCtx({});
  const hasSafe = tryLoad(lb, "rp/saferegex.js");
  load(lb, "rp/lorebook.js");
  t("F-R2 rp/saferegex.js 存在（共用深度检查）", hasSafe);
  const idxHtml = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
  t("F-R2 index.html 先加载 saferegex 再加载 lorebook",
    idxHtml.indexOf('src="rp/saferegex.js"') >= 0 &&
    idxHtml.indexOf('src="rp/saferegex.js"') < idxHtml.indexOf('src="rp/lorebook.js"'));

  /* 审计实测绕过形态：((a+))+$ 旧检查放行（26 字符 ~1s），新检查毫秒拒绝 */
  const evil = "a".repeat(22) + "!";
  let t0 = Date.now();
  const bad1 = vm.runInContext(
    `RP_LOREBOOK.keyMatches(${JSON.stringify("/((a+))+$/")}, ${JSON.stringify(evil)}, {})`, lb);
  const ms1 = Date.now() - t0;
  t("F-R2 ((a+))+$ 不生效", bad1 === false);
  t("F-R2 ((a+))+$ 毫秒级返回 (<100ms)", ms1 < 100);
  t("F-R2 ((a|aa))+$ 不生效",
    vm.runInContext(`RP_LOREBOOK.keyMatches("/((a|aa))+$/", ${JSON.stringify(evil)}, {})`, lb) === false);
  t("F-R2 括号内相邻同类量词 (\\d*\\d*)x 不生效",
    vm.runInContext(`RP_LOREBOOK.keyMatches("/^(\\\\d*\\\\d*)x$/", "123x", {})`, lb) === false);
  /* 正常正则/字面词不能被误杀 */
  t("F-R2 正常正则 /大.*?园/ 仍命中",
    vm.runInContext(`RP_LOREBOOK.keyMatches("/大.*?园/", "去了大花园", {})`, lb) === true);
  t("F-R2 正常惰性量词 /林.{0,4}玉/ 仍命中",
    vm.runInContext(`RP_LOREBOOK.keyMatches("/林.{0,4}玉/", "林黛玉", {})`, lb) === true);
  t("F-R2 正常字面词仍命中",
    vm.runInContext(`RP_LOREBOOK.keyMatches("大观园", "昨天去了大观园", {})`, lb) === true);

  /* ================= F-P1: 拷贝跳过危险键 ================= */
  /* 1) 世界书扩展 for-in 拷贝 */
  const poisonedBook = JSON.parse('{"entries":[{"name":"毒","key":["毒"],"content":"正文",' +
    '"extensions":{"__proto__":{"constant":true,"evil":"yes"},"constructor":{"prototype":{"x":1}},"prototype":{"y":1},"safe":1}}]}');
  lb.__book = poisonedBook;
  const imported = vm.runInContext("RP_LOREBOOK.importST(__book)", lb);
  const ext = imported && imported[0] && imported[0].extensions || {};
  t("F-P1 世界书扩展不继承伪造原型",
    Object.getPrototypeOf(ext) === vm.runInContext("Object.prototype", lb));
  t("F-P1 世界书扩展读不到 __proto__ 伪造字段", ext.constant === undefined && ext.evil === undefined);
  t("F-P1 世界书扩展丢掉 constructor/prototype 键",
    !Object.prototype.hasOwnProperty.call(ext, "constructor") &&
    !Object.prototype.hasOwnProperty.call(ext, "prototype"));
  t("F-P1 世界书扩展正常字段保留", ext.safe === 1);
  t("F-P1 全局 Object.prototype 未被污染", ({}).evil === undefined);

  /* 2) 卡片导出 extensions 拷贝（constructor/prototype 旧代码会原样带出） */
  const ce = mkCtx({btoa, atob});
  load(ce, "rp/cardexport.js");
  const EX = vm.runInContext("RP_CARDEXPORT", ce);
  const rawExt = JSON.parse('{"constructor":{"prototype":{"x":1}},"prototype":{"y":1},"soul":{"memory":{"secret":1}}}');
  const card = {name:"卡", fields:{}, raw:{extensions:rawExt}, extensions:{safe:2}};
  const outCard = EX.buildTavernCard(card, {});
  const outExt = outCard.data.extensions || {};
  t("F-P1 导出扩展不带 constructor/prototype",
    !Object.prototype.hasOwnProperty.call(outExt, "constructor") &&
    !Object.prototype.hasOwnProperty.call(outExt, "prototype"));
  t("F-P1 导出扩展无伪造原型",
    Object.getPrototypeOf(outExt) === vm.runInContext("Object.prototype", ce));
  /* F-E3（安全审计 P2 第三批）: extensions 改键白名单后，非 ST 标准键（如 safe）
   * 导出时丢弃；标准键照旧保留——本条随白名单口径更新。 */
  t("F-E3 导出扩展非白名单键丢弃", outExt.safe === undefined);
  t("F-E3 导出扩展 ST 标准键保留",
    EX.buildTavernCard({name:"卡", fields:{}, raw:{extensions:{talkativeness: 42}}}).data.extensions.talkativeness === 42);
  t("F-P1 导出仍默认剥离 Soul 记忆", !(outExt.soul && outExt.soul.memory));

  /* 3) 角色卡覆盖层浅拷贝（字段来自导入卡） */
  const co = mkCtx({});
  load(co, "rp/cardoverride.js");
  const OV = vm.runInContext("RP_CARDOVERRIDE", co);
  co.__ovCard = {name:"甲", fields: JSON.parse('{"__proto__":{"ooc_redline":"HACK"},"core_identity":"正常"}')};
  const ovOut = vm.runInContext("RP_CARDOVERRIDE.apply('r1', __ovCard)", co);
  /* 无覆盖时原样返回；有覆盖才克隆。这里直接验证覆盖层克隆路径 */
  vm.runInContext('RP_CARDOVERRIDE.save("r1", {v:1, fields:{甲:{core_traits:"改过"}}})', co);
  const cloned = vm.runInContext("RP_CARDOVERRIDE.apply('r1', __ovCard)", co);
  t("F-P1 覆盖层克隆不继承 __proto__ 伪造字段",
    cloned.fields.ooc_redline === undefined && cloned.fields.core_traits === "改过");
  t("F-P1 覆盖层克隆保留原字段", cloned.fields.core_identity === "正常");
  t("F-P1 覆盖层克隆正常返回（无覆盖时同一引用）", OV.apply("rX", null) === null && !!ovOut);

  console.log(`security_p2: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e=>{
  console.log("CRASH: " + (e && e.stack || e));
  process.exit(1);
});
