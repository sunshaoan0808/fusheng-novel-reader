/* 2026-12-13 安全审计 P2 第二批四条回归（先落断言，旧代码应红）：
 *  F-I2  剧本包导入 schema 校验 / 角色名规整（限长、过滤控制字符与 / \ ..、
 *        拒 _char_ 与 __proto__、拼键 encodeURIComponent、限角色数）
 *  F-S1  Soul 包导入结构校验（白名单拷贝，逐字段 typeof / 长度）
 *  F-P2  导入角色名作对象键（null 原型字典，__proto__ 只是普通键）
 *  F-L3  诊断包导入数据卫生（analyses 校验截断、ts 钳 now、srcIds map(String)、
 *        按 ingest 返回值计数、importObj 唯一）
 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function mkCtx(extra){
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] || null,
    get length(){ return Object.keys(store).length; },
  };
  const ctx = Object.assign({console, localStorage, Date, Math, JSON, RegExp, Object,
    Array, String, Number, Boolean, parseInt, parseFloat, isFinite, setTimeout,
    clearTimeout, Promise, Map, Set, encodeURIComponent, decodeURIComponent,
    TextDecoder, TextEncoder}, extra || {});
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  return {ctx, store};
}
function load(C, rel){
  const p = path.join(WWW, rel);
  if(!fs.existsSync(p)) throw new Error("missing " + rel);
  vm.runInContext(fs.readFileSync(p, "utf8"), C.ctx, {filename: rel});
}

/* ================= F-I2: 剧本包导入 schema / 角色名规整 ================= */
{
  const C = mkCtx();
  load(C, "rp/distill_package.js");
  const P = vm.runInContext("DISTILL_PACKAGE", C.ctx);

  t("F-I2 导出 safeCharName", typeof P.safeCharName === "function");
  if(typeof P.safeCharName === "function"){
    const sn = P.safeCharName;
    t("F-I2 正常中文名保留", sn("林黛玉") === "林黛玉");
    t("F-I2 名字限长 64（64 过 / 65 拒）", sn("x".repeat(64)) === "x".repeat(64) && sn("x".repeat(65)) === "");
    t("F-I2 过滤控制字符", sn("a\u0000b\u001fc\u007f") === "abc");
    t("F-I2 拒绝斜杠/反斜杠/点点", sn("a/b") === "" && sn("a\\b") === "" && sn("a..b") === "");
    t("F-I2 拒绝 _char_ 混淆键", sn("x_char_y") === "");
    t("F-I2 拒绝 __proto__/constructor/prototype", sn("__proto__") === "" && sn("constructor") === "" && sn("prototype") === "");
    t("F-I2 空名/非字符串拒绝", sn("") === "" && sn("   ") === "" && sn(null) === "" && sn({}) === "");
  }

  t("F-I2 导出 charKeyName", typeof P.charKeyName === "function");
  if(typeof P.charKeyName === "function"){
    t("F-I2 常规中文名拼键不变（老包兼容）", P.charKeyName("林黛玉") === "林黛玉");
    t("F-I2 特殊字符名 encodeURIComponent", P.charKeyName('甲"乙') === encodeURIComponent('甲"乙'));
  }

  /* 非法名不落盘；合法特殊名落盘时键已编码、能读回 */
  const c1 = {description: "正常"};
  t("F-I2 保留名/路径名 saveCharacterCard 返回 false", P.saveCharacterCard("p1", "__proto__", c1) === false &&
    P.saveCharacterCard("p1", "a/b", c1) === false);
  t("F-I2 非法名一个键都没写", Object.keys(C.store).length === 0);
  t("F-I2 特殊字符名键已编码", P.saveCharacterCard("p1", '甲"乙', c1) === true &&
    Object.keys(C.store).some(k => k.indexOf(encodeURIComponent('甲"乙')) >= 0));
  t("F-I2 特殊字符名能读回", (P.getCharacterCard("p1", '甲"乙') || {}).description === "正常");

  /* 入库白名单 + 限角色数 */
  t("F-I2 导出 sanitizeImportCharacters", typeof P.sanitizeImportCharacters === "function");
  if(typeof P.sanitizeImportCharacters === "function"){
    const many = [];
    for(let i = 0; i < 250; i++) many.push({name: "角色" + i});
    const rMany = P.sanitizeImportCharacters(many);
    t("F-I2 角色数上限 200", rMany.characters.length === 200 && rMany.skipped === 50);

    const dirty = JSON.parse('{"name":"甲","aliases":["阿甲","阿甲",5,null,"b/c"],"importance":99,' +
      '"count":-3,"reason":{},"tier":"supporting","extra":"<script>x</script>","__proto__":{"polluted":1}}');
    const one = P.sanitizeImportCharacter(dirty);
    t("F-I2 白名单拷贝（丢弃未知字段）", !!one && one.extra === undefined && one.reason === undefined);
    t("F-I2 别名只留字符串并去重", Array.isArray(one.aliases) && one.aliases.join(",") === "阿甲,b/c");
    t("F-I2 importance/count 归一", one.importance === 10 && one.count === 0);
    t("F-I2 tier 只认 lead/supporting", one.tier === "supporting");
    t("F-I2 白名单对象不被 __proto__ 污染", ({polluted: undefined}).polluted === undefined &&
      Object.getPrototypeOf(one) === Object.prototype && one.polluted === undefined);

    const list = P.sanitizeImportCharacters([{name:"甲"}, {name:"甲"}, {name:"__proto__"},
      {name:"a/b"}, null, "字符串", {name:"乙"}]);
    t("F-I2 重名/非法名/怪类型全部跳过", list.characters.length === 2 &&
      list.characters[0].name === "甲" && list.characters[1].name === "乙" && list.skipped === 5);
  }

  const ui = fs.readFileSync(path.join(WWW, "rp/distill_ui.js"), "utf8");
  const importBody = (() => {
    const i = ui.indexOf("function importPkg(");
    const j = ui.indexOf("\nfunction ", i + 10);
    return i < 0 ? "" : ui.slice(i, j < 0 ? undefined : j);
  })();
  t("F-I2 importPkg 走 sanitizeImportCharacters", importBody.indexOf("sanitizeImportCharacters(") >= 0);
  t("F-I2 importPkg 不再原样 push 角色对象", !/pkg\.characters\.push\(c\)/.test(importBody));

  /* ================= F-P2: 角色名作对象键走 null 原型字典 ================= */
  const mem = new Map();
  function mkEl(){
    return {innerHTML:"", textContent:"", style:{}, disabled:false, dataset:{},
      firstElementChild:{style:{}},
      addEventListener(){}, classList:{add(){}, remove(){}, toggle(){}, contains:()=>false},
      querySelectorAll:()=>[], querySelector:()=>null, closest:()=>null};
  }
  const saved = {};
  const sb = {
    localStorage:{getItem:k => (mem.has(k) ? mem.get(k) : null),
      setItem:(k, v) => mem.set(k, String(v)), removeItem:k => mem.delete(k), key:i => Array.from(mem.keys())[i] || null,
      get length(){ return mem.size; }},
    document:{getElementById:() => mkEl(), querySelectorAll:()=>[], querySelector:()=>null,
      addEventListener(){}, createElement:() => mkEl()},
    console, Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean,
    parseInt, parseFloat, isFinite, setTimeout, clearTimeout, Promise, Map, Set,
    encodeURIComponent, decodeURIComponent,
    DISTILL_PACKAGE:{
      listPackages:() => [], listCharacterCards:() => [],
      getCharacterCard:() => ({description:"旧卡"}),
      getData:() => null,
      saveData:(pkgId, key, data) => { saved[key] = data; },
      getPackage:() => null,
    },
  };
  const SU = vm.createContext(sb);
  sb.window = sb; sb.globalThis = sb;
  vm.runInContext(ui, SU, {filename:"distill_ui.js"});
  const U = sb.DISTILL_UI;

  const poluted = [{name:"__proto__"}];
  const top = U.selectionTop(poluted, 1);
  t("F-P2 selectionTop 里 __proto__ 是普通自有键",
    Object.prototype.hasOwnProperty.call(top, "__proto__") && top["__proto__"] === true &&
    Object.getPrototypeOf(top) === null);
  const match = U.selectionMatch(poluted, ["__pro"]);
  t("F-P2 selectionMatch 里 __proto__ 是普通自有键",
    Object.prototype.hasOwnProperty.call(match, "__proto__") && Object.getPrototypeOf(match) === null);
  const restored = U.selectionRestore(poluted, JSON.parse('{"__proto__":true}'), 0);
  t("F-P2 selectionRestore 里 __proto__ 是普通自有键",
    Object.prototype.hasOwnProperty.call(restored, "__proto__") && restored["__proto__"] === true &&
    Object.getPrototypeOf(restored) === null);
  const modes = U.defaultCharModes(poluted);
  t("F-P2 defaultCharModes 里 __proto__ 是普通自有键",
    Object.prototype.hasOwnProperty.call(modes, "__proto__") && Object.getPrototypeOf(modes) === null);
  t("F-P2 全局 Object.prototype 未被点污", ({}).polluted === undefined && ({}).description === undefined);

  const bk = U.backupCharCard("p1", "__proto__");
  t("F-P2 backupCharCard 的 char_backups 是 null 原型字典",
    bk === true && !!saved.char_backups &&
    Object.getPrototypeOf(saved.char_backups) === null &&
    Object.prototype.hasOwnProperty.call(saved.char_backups, "__proto__"));

  /* ================= F-S1: Soul 包导入结构校验 ================= */
  const SC = mkCtx();
  load(SC, "rp/soul_config.js");
  const CFG = vm.runInContext("RP_SOUL_CFG", SC.ctx);
  t("F-S1 导出 sanitizeSoulImport", typeof CFG.sanitizeSoulImport === "function");
  if(typeof CFG.sanitizeSoulImport === "function"){
    const S = CFG.sanitizeSoulImport;
    t("F-S1 非对象拒绝", S(null) == null && S("x") == null && S([]) == null);

    const huge = S({soul_md: "x".repeat(50000)});
    t("F-S1 soul_md 截断到 20000", !!huge && typeof huge.soul_md === "string" && huge.soul_md.length === 20000);
    const badMd = S({soul_md: {a:1}});
    t("F-S1 soul_md 非字符串被丢", !badMd || typeof badMd.soul_md !== "object");

    const dirty = JSON.parse('{"soul_md":"hi","evil":"<script>x</script>",' +
      '"persona":{"core_traits":["冷","热",5,{"trait":"傲","intensity":"9","description":{"x":1}}],' +
      '"motivations":["护住她",null],"values":{"bad":1},"evil":"x","__proto__":{"polluted":1}},' +
      '"background":{"origin":"江南","history":123,"secrets":"秘密","evil":"y"},' +
      '"memory":{"long_term":{"facts":["旧事",{"t":"t1","text":"事实","evil":1},5],"evil":"z"}},' +
      '"__proto__":{"polluted":1}}');
    const out = S(dirty);
    t("F-S1 顶层只留白名单字段", !!out && out.evil === undefined && out.polluted === undefined);
    t("F-S1 soul_md 白名单保留", out.soul_md === "hi");
    t("F-S1 persona 未知子字段丢弃", !!out.persona && out.persona.evil === undefined);
    t("F-S1 core_traits 逐项 typeof 校验", Array.isArray(out.persona.core_traits) &&
      out.persona.core_traits.join("|") === "冷|热|傲");
    t("F-S1 motivations 只留字符串", out.persona.motivations.join("|") === "护住她");
    t("F-S1 values 非数组被丢", out.persona.values === undefined);
    t("F-S1 background 非字符串字段被丢", out.background.origin === "江南" &&
      out.background.history === undefined && out.background.secrets === "秘密");
    t("F-S1 memory 未知子字段丢弃", out.memory.evil === undefined);
    t("F-S1 facts 逐项校验（字符串/对象/怪类型）", Array.isArray(out.memory.long_term.facts) &&
      out.memory.long_term.facts.length === 2 &&
      (out.memory.long_term.facts[1] || {}).text === "事实" &&
      (out.memory.long_term.facts[1] || {}).evil === undefined);
    t("F-S1 结果对象不被原型污染", Object.getPrototypeOf(out) === Object.prototype &&
      ({polluted: undefined}).polluted === undefined);
  }
  const scSrc = fs.readFileSync(path.join(WWW, "rp/soul_config.js"), "utf8");
  const soulBody = (() => {
    const i = scSrc.indexOf("function importSoulUI(");
    const j = scSrc.indexOf("\nfunction ", i + 10);
    return i < 0 ? "" : scSrc.slice(i, j < 0 ? undefined : j);
  })();
  t("F-S1 importSoulUI 走 sanitizeSoulImport", soulBody.indexOf("sanitizeSoulImport(") >= 0);
  t("F-S1 importSoulUI 不再把整包 d 直接挂进 card", !/card\.extensions\.soul = d;/.test(soulBody));

  /* ================= F-L3: 诊断包导入数据卫生 ================= */
  const AC = mkCtx();
  load(AC, "rp/ailog.js");
  const A = vm.runInContext("RP_AILOG", AC.ctx);
  const A_SRC = fs.readFileSync(path.join(WWW, "rp/ailog.js"), "utf8");
  t("F-L3 importObj 只有一份定义", (A_SRC.match(/function importObj\s*\(/g) || []).length === 1);

  const now = Date.now();
  /* 记录：ts 未来值钳到 now；messages 怪类型不崩；reply 非字符串归一 */
  let threw = null;
  try{
    A.importObj({kind:"ai-diag-log", records:[
      {ts: now + 1e12, messages:"不是数组", reply:{a:1}, thinking:123, tag:"pipeline"},
      {ts: 1000, messages:[{role:"user", content:"旧记录"}], reply:"r"},
    ], issues:[], analyses:[]});
  }catch(e){ threw = e; }
  t("F-L3 怪类型记录不崩", !threw);
  const recs = A.summaries();
  t("F-L3 记录 ts 钳到 now", recs.length === 2 && recs.every(r => typeof r.ts === "number" && r.ts <= Date.now() + 5));
  t("F-L3 历史 ts 保持原值", recs.some(r => r.ts === 1000));

  /* 计数按 ingest 实际落盘：关闭自动记录时导入 0 条，不许虚报 */
  A.clear();
  AC.store["nd_ailog_on"] = "0";
  const off = A.importObj({kind:"ai-diag-log", records:[{messages:[], reply:"a"},{messages:[], reply:"b"}], issues:[], analyses:[]});
  t("F-L3 记录关闭时计数按实际落盘（0 条）", off.records === 0 && A.summaries().length === 0);
  AC.store["nd_ailog_on"] = "1";
  const on = A.importObj({kind:"ai-diag-log", records:[{messages:[], reply:"a"},{messages:[], reply:"b"}], issues:[], analyses:[]});
  t("F-L3 记录开启时计数按实际落盘（2 条）", on.records === 2 && A.summaries().length === 2);

  /* analyses：非数组不崩不计数；未来 ts 钳 now；非字符串 text 归一；只留 5 份 */
  A.clear();
  const rBad = A.importObj({kind:"ai-diag-log", records:[], issues:[], analyses:"不是数组"});
  t("F-L3 analyses 非数组被忽略不虚报", rBad.analyses === 0 && A.loadAnalyses().length === 0);

  const rA = A.importObj({kind:"ai-diag-log", records:[], issues:[], analyses:[
    {ts: now + 1e12, scope:{bad:1}, text:{bad:1}},
    {ts: "不是数字", text: "x".repeat(50000)},
    {ts: 2000, scope:"旧分析", text:"旧结论"},
    null, "字符串",
  ]});
  const an = A.loadAnalyses();
  t("F-L3 analyses 按校验后的条数计数", rA.analyses === 3 && an.length === 3);
  t("F-L3 analyses ts 钳到 now 且保持历史", an.every(a => typeof a.ts === "number" && a.ts <= Date.now() + 5) &&
    an.some(a => a.ts === 2000));
  t("F-L3 analyses text/scope 归一为字符串并截断", an.every(a => typeof a.text === "string" && typeof a.scope === "string") &&
    an.filter(a => a.text.length > 20000).length === 0);

  /* issues：ts 钳 now；srcIds map(String)；未知条目跳过 */
  A.clear();
  const rI = A.importObj({kind:"ai-diag-log", records:[], analyses:[], issues:[
    {title:"未来问题", ts: now + 1e12, srcIds:[123, null, {a:1}, "ok"]},
    {title:"历史问题", ts: 1000, srcIds:"不是数组"},
  ]});
  const iss = A.loadIssues();
  t("F-L3 台账按 importIssues 返回值计数", rI.issues === 2 && iss.length === 2);
  t("F-L3 台账 ts 钳到 now / 保留历史", iss.every(x => typeof x.ts === "number" && x.ts <= Date.now() + 5) &&
    iss.some(x => x.ts === 1000));
  t("F-L3 srcIds 逐项 map(String)", iss.every(x => Array.isArray(x.srcIds) &&
    x.srcIds.every(s => typeof s === "string")) &&
    iss[0].srcIds.join(",") === "123,,{\"a\":1},ok");

  console.log(`security_p2b: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
