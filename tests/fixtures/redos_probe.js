/* ReDoS 网关子进程探针（tests/test_redos.js 用）：独立进程 + 外部 timeout 守卫，
 * 旧闸下会在这里挂死，由父进程 execFileSync 的 timeout 杀掉，避免测试进程一起卡死。
 * 输入走环境变量 REDOS_CASES（JSON），输出判定与耗时（JSON）。 */
"use strict";
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = process.argv[2] || "www";
const cases = JSON.parse(process.env.REDOS_CASES || "{}");
const evil = cases.evil || [], normal = cases.normal || [];

function extract(src, name){
  const re = new RegExp("(?:function\\s+" + name + "|(?:let|const|var)\\s+" + name + "\\s*=\\s*function)\\s*\\(");
  const m = src.match(re);
  if(!m) throw new Error("not found: " + name);
  let j = src.indexOf("{", m.index), d = 0;
  for(let k = j; k < src.length; k++){
    if(src[k] === "{") d++;
    else if(src[k] === "}"){ d--; if(!d) return src.slice(m.index, k + 1); }
  }
  throw new Error("unbalanced: " + name);
}
const ctx = {console}; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/lorebook.js", "utf8"), ctx, {filename: "lorebook.js"});
const c2 = {console}; c2.window = c2; vm.createContext(c2);
vm.runInContext(extract(fs.readFileSync(WWW + "/rp/chat.js", "utf8"), "applyRegex"), c2, {filename: "applyRegex"});

const text = "a".repeat(4000) + "!";
const out = {lore: {}, chat: {}, normLore: {}, normChat: {}, bad: []};
evil.forEach(function(p){
  let t0 = Date.now();
  const r = vm.runInContext("RP_LOREBOOK.keyMatches(" + JSON.stringify("/" + p[1] + "/") + ", " + JSON.stringify(text) + ", {})", ctx);
  out.lore[p[0]] = Date.now() - t0;
  if(r !== false) out.bad.push("lorebook 放行: " + p[0]);
  t0 = Date.now();
  const o = vm.runInContext("applyRegex(" + JSON.stringify(text) + ", [{find:" + JSON.stringify(p[1]) + ", replace:''}], 0)", c2);
  out.chat[p[0]] = Date.now() - t0;
  if(o !== text) out.bad.push("applyRegex 未拒绝: " + p[0]);
});
normal.forEach(function(p){
  const key = "/" + p[0] + "/";
  let t0 = Date.now();
  const r = vm.runInContext("RP_LOREBOOK.keyMatches(" + JSON.stringify(key) + ", " + JSON.stringify(p[1]) + ", {})", ctx);
  out.normLore[p[0]] = {ok: r === true, ms: Date.now() - t0};
  if(r !== true) out.bad.push("正常形态被误杀(lorebook): " + p[0]);
  t0 = Date.now();
  const o = vm.runInContext("applyRegex(" + JSON.stringify(p[1]) + ", [{find:" + JSON.stringify(p[0]) + ", replace:''}], 0)", c2);
  out.normChat[p[0]] = {ok: o !== p[1], ms: Date.now() - t0};
  if(o === p[1]) out.bad.push("正常形态被误杀(applyRegex): " + p[0]);
});
process.stdout.write(JSON.stringify(out));
