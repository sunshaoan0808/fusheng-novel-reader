/* 预设基础组 16+14+16+12，加手选扩展组 1+3+1+3；provider 矩阵与取消兼容。 */
const fs = require("fs"), path = require("path"), vm = require("vm");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "www", "rp", "sceneimg.js"), "utf8"), ctx);
const S = vm.runInContext("RP_SCENEIMG", ctx);

const counts = {
  "scene:classic": S.styleList("scene", true).length,
  "scene:modern": S.styleList("scene", false).length,
  "portrait:classic": S.styleList("portrait", true).length,
  "portrait:modern": S.styleList("portrait", false).length
};
t("预设保留基础组及手选扩展组", counts["scene:classic"] === 17 && counts["scene:modern"] === 17 &&
  counts["portrait:classic"] === 17 && counts["portrait:modern"] === 15);
t("每组预设 id 唯一且样例完整", (() => {
  for(const k of ["scene", "portrait"]) for(const cl of [true, false]){
    const cat = S.styleCatalog(k, cl);
    const ids = new Set(cat.map(x => x.id));
    if(ids.size !== cat.length) return false;
    if(cat.some(x => !x.id || !x.name || !x.prompt || x.prompt.length < 20)) return false;
    if(k === "scene" && cat.some(x => x.prompt.indexOf("不要出现文字") < 0 && x.prompt.indexOf("画面中不要出现文字") < 0)) return false;
    if(k === "portrait" && cat.some(x => x.prompt.indexOf("高质量") < 0)) return false;
  }
  return true;
})());
t("每个预设可显式选中且带基底词", (() => {
  const sc = S.styleCatalog("scene", true);
  return sc.every(x => S.styleFor("scene", true, "任意", x.id) === x.prompt) &&
    sc.every(x => x.prompt.indexOf("细腻叙事插画，") === 0) &&
    S.styleCatalog("portrait", true).every(x => x.prompt.indexOf("工笔国风插画风格，") === 0) &&
    S.styleCatalog("portrait", false).every(x => x.prompt.indexOf("现代写实人物立绘") >= 0 || x.id === "skytransparent");
})());
t("auto 按 key 哈希稳定且不同角色可分散到多套", (() => {
  const a = S.styleFor("scene", true, "林黛玉"), b = S.styleFor("scene", true, "林黛玉");
  const uniq = new Set(["林黛玉","王熙凤","晴雯","薛宝钗","袭人","苏清婉","贾宝玉","史湘云"].map(n => S.styleFor("portrait", true, n)));
  return a === b && uniq.size >= 3;
})());

/* provider 决策 */
t("默认 pollinations", (() => {
  const d = S.providerDecision({}, {});
  return d.provider === "pollinations" && d.reason.indexOf("pollinations") >= 0;
})());
t("api 齐备 → api 优先", (() => {
  const d = S.providerDecision({ imgSrc: "api", imgBase: "https://img/v1", imgKey: "k", imgModel: "gpt-image-2" }, {});
  return d.provider === "api" && d.configured && d.model === "gpt-image-2";
})());
t("api 缺配置 → null 并给出原因/可兜底", (() => {
  const d = S.providerDecision({ imgSrc: "api", imgBase: "https://img/v1", imgKey: "k" }, {});
  return d.provider === null && !d.configured && /缺少/.test(d.reason) && d.fallback === "pollinations";
})());
t("auto：api 已配 → api；未配 → pollinations", (() => {
  const a = S.providerDecision({ imgSrc: "auto", base: "b", key: "k", imgModel: "m" }, {});
  const b = S.providerDecision({ imgSrc: "auto" }, {});
  return a.provider === "api" && b.provider === "pollinations";
})());
t("显式 pollinations 不因 api 配置被抢占", (() => {
  const d = S.providerDecision({ imgSrc: "pollinations", imgBase: "b", imgKey: "k", imgModel: "m" }, {});
  return d.provider === "pollinations";
})());
t("allowPollinations=false 时不兜底", (() => {
  const d = S.providerDecision({ imgSrc: "auto" }, {}, { allowPollinations: false });
  return d.provider === null;
})());
t("generate 使用 providerDecision（api 未配抛错；api 齐走 generateImage）", (() => {
  const src = fs.readFileSync(path.join(__dirname, "..", "www", "rp", "sceneimg.js"), "utf8");
  return src.indexOf("providerDecision(cfg, rpCfg, opts || {})") >= 0 &&
    src.indexOf("RP_NET.generateImage(cfg, prompt, dec.model || cfg.imgModel, signal ? {signal: signal} : undefined)") >= 0;
})());

console.log(`test_img_presets_provider: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
