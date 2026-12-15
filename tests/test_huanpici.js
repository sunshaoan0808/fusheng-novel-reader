const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource: __appSource } = require("./lib_appsrc.js");
const APP_SRC = __appSource(WWW);
function pick(names){
  let out = "";
  for(const n of names){
    const i = APP_SRC.indexOf("function " + n + "(");
    if(i < 0) throw new Error("not found: " + n);
    let d = APP_SRC.indexOf("{", i), lvl = 0, j = d;
    for(; j < APP_SRC.length; j++){
      if(APP_SRC[j] === "{") lvl++;
      else if(APP_SRC[j] === "}"){ lvl--; if(!lvl) break; }
    }
    out += APP_SRC.slice(i, j + 1) + "\n";
  }
  return out;
}
const CARDS = {
  "shuihu_full|鲁智深": {name:"鲁智深", fields:{faction_position:"梁山泊阵营，随宋江聚义的步军勇猛头领", story_role:"梁山泊步军头领，二龙山初归梁山", role_tags:"梁山头领；暴烈直性；步战武力；僧人本色"}},
  "shuihu_full|林冲": {name:"林冲", fields:{faction_position:"今为梁山泊马军头领", story_role:"梁山泊马军头领，掌山寨枪棒操练", role_tags:"梁山头领；正偏将佐"}},
  "shuihu_full|李逵": {name:"李逵", fields:{faction_position:"梁山泊步军头领十员之一", story_role:"宋江麾下最死忠的步军头领", role_tags:"步军头领"}},
  "shuihu_full|武松": {name:"武松", fields:{faction_position:"现为梁山泊步军头领之一", story_role:"梁山泊步军头领", role_tags:"步军头领"}},
  "shuihu_full|公孙胜": {name:"公孙胜", fields:{faction_position:"梁山掌管机密军师", story_role:"梁山军师", role_tags:"道士；军师"}},
  "shuihu_full|吴用": {name:"吴用", fields:{faction_position:"梁山泊掌管机密军师二员之一", story_role:"梁山泊军师", role_tags:"军师"}},
  "shuihu_full|晁盖": {name:"晁盖", fields:{faction_position:"梁山泊聚义之主，位次居第一", story_role:"梁山泊寨主", role_tags:"梁山泊主"}},
  "shuihu_full|宋江": {name:"宋江", fields:{faction_position:"居第二把交椅统领会众", story_role:"梁山泊第二把交椅", role_tags:"梁山泊第二把交椅"}},
  "shuihu_full|卢俊义": {name:"卢俊义", fields:{faction_position:"大名府在籍员外", story_role:"大名府员外", role_tags:"大名府员外"}},
  "imported|白月光": {name:"白月光", novel:"导入角色卡", fields:{role_tags:"校园；纯爱"}, raw:{tags:["校园"]}},
  "custom|阿强": {name:"阿强", novel:"自创", fields:{role_tags:'["主角", "梦境行者"] [ch009; ch013]'}},
  "custom|数组卡": {name:"数组卡", fields:{role_tags:["天玄宗圣女、凌安的同行伙伴", "圣女", "守护者"]}},
};
const ctx = {
  console,
  RP: { findCard: (r, n)=> CARDS[r + "|" + n] || null },
  esc: s=>String(s == null ? "" : s),
  window: {},
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8") + pick(["cardTags","isChipTag"]), ctx);
const C = (code)=>vm.runInContext(code, ctx);
let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* 分类以权威身份字段为准，纠正 role_tags 误标 */
t("鲁智深归入步军头领", JSON.stringify(C("cardTags(RP.findCard('shuihu_full','鲁智深'))")) === JSON.stringify(["步军头领"]));
t("林冲归入马军头领", JSON.stringify(C("cardTags(RP.findCard('shuihu_full','林冲'))")) === JSON.stringify(["马军头领"]));
t("李逵步军头领", C("cardTags(RP.findCard('shuihu_full','李逵'))")[0] === "步军头领");
t("武松步军头领", C("cardTags(RP.findCard('shuihu_full','武松'))")[0] === "步军头领");
t("公孙胜军师", C("cardTags(RP.findCard('shuihu_full','公孙胜'))")[0] === "军师");
t("吴用军师", C("cardTags(RP.findCard('shuihu_full','吴用'))")[0] === "军师");
t("晁盖梁山泊主", C("cardTags(RP.findCard('shuihu_full','晁盖'))")[0] === "梁山泊主");
t("宋江第二把交椅", C("cardTags(RP.findCard('shuihu_full','宋江'))")[0] === "第二把交椅");
t("卢俊义员外", C("cardTags(RP.findCard('shuihu_full','卢俊义'))")[0] === "员外");

/* role_tags 兜底解析：导入/自创卡仍按标签，兼容数组与 JSON 数组串 */
t("导入卡标签保留", C("cardTags(RP.findCard('imported','白月光'))").indexOf("校园") >= 0);
t("JSON数组串解析", C("cardTags(RP.findCard('custom','阿强'))").indexOf("主角") >= 0
  && C("cardTags(RP.findCard('custom','阿强'))").indexOf('["主角"') < 0);
t("数组型role_tags解析", C("cardTags(RP.findCard('custom','数组卡'))").indexOf("圣女") >= 0);

/* 真实水浒数据：步军头领 3 人（李逵/武松/鲁智深），马军头领 2 人（杨志/林冲） */
const realShuihu = JSON.parse(fs.readFileSync(WWW + "/data/rp_cards_shuihu_full.json", "utf8"));
vm.runInContext("var REAL_CARDS = " + JSON.stringify(realShuihu), ctx);
const tagsBy = C("REAL_CARDS.map(c=>[c.name, cardTags(c)])");
const byName = Object.fromEntries(tagsBy);
const bujun = tagsBy.filter(x=>x[1].indexOf("步军头领") >= 0).map(x=>x[0]).sort();
const majun = tagsBy.filter(x=>x[1].indexOf("马军头领") >= 0).map(x=>x[0]).sort();
t("真实数据步军头领=李逵武松鲁智深", JSON.stringify(bujun) === JSON.stringify(["李逵","武松","鲁智深"].sort()));
t("真实数据马军头领=杨志林冲", JSON.stringify(majun) === JSON.stringify(["杨志","林冲"].sort()));
t("真实数据每张卡都有分类", tagsBy.every(x=>x[1].length > 0));
t("宋江分类非空", byName["宋江"].length > 0);

/* 选角页重渲滚动保持接线 */
function fnBody(name){
  const i = APP_SRC.indexOf("function " + name + "(");
  if(i < 0) return "";
  let j = APP_SRC.indexOf("{", i), depth = 0;
  for(let k = j; k < APP_SRC.length; k++){
    if(APP_SRC[k] === "{") depth++;
    else if(APP_SRC[k] === "}"){ depth--; if(!depth) return APP_SRC.slice(i, k + 1); }
  }
  return "";
}
const body = fnBody("showChatPicker");
t("showChatPicker有滚动保持Begin", body.indexOf('__scrollKeepBegin("picker")') >= 0);
t("showChatPicker有滚动保持End", body.indexOf("__scrollKeepEnd(__kp)") >= 0);
t("showChatPicker无写死scrollTo(0,0)", !/window\.scrollTo\(0,\s*0\)/.test(body));

console.log("test_huanpici: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
