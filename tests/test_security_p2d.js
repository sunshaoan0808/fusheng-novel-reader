/* P2 第四批：F-B3/F-K2/F-X9/F-W1/F-W2 */
const fs=require("fs"),path=require("path");
let pass=0,fail=0;const ok=(c,m)=>{c?pass++:(fail++,console.log("FAIL:",m))};
const R=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
// F-B3
const java=R("android/src/com/ling/novelreader/MainActivity.java");
ok(!java.includes("String.valueOf(e.getMessage())"),"F-B3 异常原文不再回灌");
ok(java.includes('"timeout"')&&java.includes('"tls_error"')&&java.includes('"network_error"'),"F-B3 固定错误码分类");
// F-K2
ok(R("www/js/app_quickcfg.js").includes("qcfg_secure_status"),"F-K2 设置页显示加密状态");
ok(R("www/js/app_quickcfg.js").includes("RP_SECURE.status"),"F-K2 读 RP_SECURE.status");
// F-X9
ok(R("www/js/app_saves.js").includes("bodyHtml 必须已转义"),"F-X9 JSDoc 约定");
let bad=[];
(function walk(d){for(const f of fs.readdirSync(d)){const p=path.join(d,f);if(fs.statSync(p).isDirectory())walk(p);else if(p.endsWith(".js")){fs.readFileSync(p,"utf8").split("\n").forEach((l,i)=>{if(/ui(Confirm|Message)\(/.test(l)&&l.includes("${")){for(const m of l.matchAll(/\$\{([^}]*)\}/g)){const e=m[1].trim();if(!/^(esc|escH|escA|Number|parseInt)\(/.test(e)&&!/^[A-Za-z_$][\w$]*$/.test(e)&&!/\.replace\(/.test(e))bad.push(p+":"+(i+1)+" "+e);}}});}}})(path.join(__dirname,"..","www"));
ok(bad.length===0,"F-X9 调用点插值已转义 "+bad.join(";"));
// F-W1/W2 theme safeWpUrl
const theme=R("www/rp/theme.js");
ok(theme.includes("safeWpUrl")&&theme.includes("sanitizeWp"),"F-W2 壁纸URL白名单存在");
const core=R("www/js/app_chat_core.js");
ok(/normWall|safeWp/.test(core),"F-W1 normWall 校验");
console.log(`security_p2d: ${pass} pass, ${fail} fail`);process.exit(fail?1:0);
