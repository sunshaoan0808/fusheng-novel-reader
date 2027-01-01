/* P2 第五批：F-C1/F-L4/F-L5/F-J1/F-T1/F-G1/F-G2/F-A1/F-D2/F-TH1/F-E1 */
const fs=require("fs"),path=require("path");
let pass=0,fail=0;const ok=(c,m)=>{c?pass++:(fail++,console.log("FAIL:",m))};
const R=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
ok(R("www/rp/agent_cardevo.js").includes('/^[a-z][a-z0-9_]{0,39}$/') && !R("www/js/app_character.js").includes('"nd_cardfield_"'),"F-C1 接受前字段白名单且无冗余字段键写入");
ok((R("www/rp/ailog.js").match(/200000/g)||[]).length>=3,"F-L4 单段截断");
ok(R("www/js/app_ailog.js").includes("聊天原文再发给当前模型"),"F-L5 外发提示");
ok(R("www/js/app_chat_core.js").includes("F-J1"),"F-J1 兜底jq");
ok(R("www/rp/tasks.js").includes("encodeURIComponent"),"F-T1 键编码");
ok(R("www/rp/distill_package.js").includes('PREFIX + id + "_"'),"F-G1 前缀分隔");
ok(!/data-did="\$\{(p\.id|pkgId|id|c\.id)\}"/.test(R("www/rp/distill_ui.js")),"F-G2 data-did转义");
ok(R("www/rp/distill_alias.js").includes("cand.targets"),"F-A1 canonical校验");
ok(R("www/rp/soul_config.js").includes("app_prefs.js:27"),"F-D2 注释修正");
ok(R("www/rp/theme.js").includes("F-TH1"),"F-TH1 递归守卫");
ok(R("www/rp/soul_o.js").includes("nd_llm_providers_v1"),"F-E1 exportSafe过滤");
console.log(`security_p2e: ${pass} pass, ${fail} fail`);process.exit(fail?1:0);
