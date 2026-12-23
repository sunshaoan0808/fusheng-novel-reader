/* 经典收录回归 (2026-12-06): 注册表增删/删包连带清/人设组装 + 接线静态检查。
 * 修前红: classics.js 不存在。 */
const fs = require("fs");
const vm = require("vm");
let pass = 0, fail = 0;
function ok(cond, msg){ if(cond){ pass++; } else { fail++; console.log("  ✗ " + msg); } }

/* ---- 注册表行为: 真 classics.js + LS 桩 + 假 DISTILL_PACKAGE ---- */
const store = {};
const sandbox = {
  console,
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  },
  DISTILL_PACKAGE: {
    getCharacterCard: (pkgId, name) => (pkgId === "p1" && name === "林冲") ? {
      _distill: {
        core_identity: "八十万禁军枪棒教头", core_traits: "隐忍,重义",
        speech_style: "言辞克制,怒时短促冷厉", typical_lines: "这世道,逼得好人没路走",
        ooc_redline: "绝不主动背叛结义兄弟", soul_goal: "讨还血债,安身立命",
        height: "约一米八三"  /* 非人格字段, 不该进人设 */
      }
    } : null
  }
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync("www/rp/classics.js", "utf8"), sandbox);
const C = sandbox.ND_CLASSICS;
ok(!!C, "ND_CLASSICS 已定义");
ok(C.toggle("p1", "林冲", "水浒传") === true, "收录林冲");
ok(C.isClassic("p1", "林冲"), "isClassic 命中");
ok(C.toggle("p1", "宋江", "水浒传") === true, "收录宋江");
ok(C.list().length === 2, "收录架 2 人");
ok(C.toggle("p1", "宋江", "水浒传") === false && C.list().length === 1, "再点取消收录");

const text = C.buildPersonaText("p1", "林冲");
ok(/身份: 八十万禁军枪棒教头/.test(text), "人设含身份");
ok(/说话方式:/.test(text) && /绝不可违背的红线: 绝不主动背叛/.test(text), "人设含语言与红线");
ok(!/一米八三/.test(text), "人设不含身高等非人格字段");
ok(C.buildPersonaText("p1", "不存在") === "", "无卡组不出人设");

C.setPersona({pkgId: "p1", name: "林冲", novel: "水浒传", text, ts: 1});
ok(C.persona() && C.persona().name === "林冲", "人设已存");
C.removePackage("p1");
ok(C.list().length === 0, "删包连带清收录");
ok(C.persona() === null, "删包连带清人设");
C.removePackage("pX"); // 不存在也得稳

/* ---- 接线静态检查 ---- */
const idx = fs.readFileSync("www/index.html", "utf8");
/* PF-6 后 assistant.js 改懒加载组：classics 仍首屏 eager，assistant 拉组时必在其后 */
const lazySrc = fs.readFileSync("www/rp/lazy.js", "utf8");
ok(idx.indexOf('src="rp/classics.js"') > -1 && idx.indexOf('src="rp/assistant.js"') === -1
   && /assistant:\s*\[\s*"rp\/toolreg\.js",\s*"rp\/commands\.js",\s*"rp\/tools_ext\.js",\s*"rp\/assistant\.js"\s*\]/.test(lazySrc),
   "classics.js 首屏 eager、assistant.js 在 PF-6 懒加载组（加载序仍 classics 先）");
const asst = fs.readFileSync("www/rp/assistant.js", "utf8");
ok(/ND_CLASSICS\.persona\(\)/.test(asst) && /当前人设: 经典收录角色/.test(asst), "assistant buildSystem 注入经典人设");
const ui = fs.readFileSync("www/rp/distill_ui.js", "utf8");
ok(/case "toggleClassic": toggleClassicFlow/.test(ui) && /case "setAssistant": setAssistantFlow/.test(ui), "分发器接了 toggleClassic/setAssistant");
ok(/function classicsShelfHtml/.test(ui) && /classicsShelfHtml\(\) \+ `<h2 class="sec">剧本包/.test(ui), "剧本包页有经典收录架");
ok(/ND_CLASSICS\.removePackage\(pkgId\)/.test(ui), "删包/重蒸共用的 wipe 钩了 removePackage");
ok(/data-dact="toggleClassic" data-dfrom="char"/.test(ui) && /data-dact="toggleClassic" data-dfrom="pkg"/.test(ui), "角色页与包详情都有收录按钮");
ok(/data-dact="relationArchive"/.test(ui) && /case "relationArchive"/.test(ui), "收录架有「关系档案」入口且分发器接上");
ok(/window.distillBackToPackages/.test(ui), "关系档案返回收录架");

console.log(`test_classics: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
