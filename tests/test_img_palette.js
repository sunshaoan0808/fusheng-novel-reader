/* 生图画风色卡与手选画风回归。 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "www", "rp", "sceneimg.js"), "utf8"), ctx);
const S = vm.runInContext("RP_SCENEIMG", ctx);
let pass = 0, fail = 0;
const t = (n, ok, d) => { if(ok) pass++; else { fail++; console.log("FAIL:", n, d ? " :: " + d : ""); } };
const labels = ["主色", "辅助色", "暗部色", "高光色", "肤色区", "环境反射色", "点缀色"];
const manual = {
  dongfang: ["东方古装柔雾实拍", "#C8B8A0、辅助色 #8C7558、暗部色 #2F2A24、高光色 #EAD6AA、肤色区 #C7977D、环境反射色 #B3C1B3、点缀色 #9B3E32"],
  nuanwu: ["暖雾柔光复古人像", "#C19D8E、辅助色 #A58476、暗部色 #313127、高光色 #E3BBA8、肤色区 #C19D8E、环境反射色 #514538、点缀色 #C96F69"],
  yingfen: ["樱粉蓝珠光柔焦", "#83A5D2、辅助色 #EFB6C5、暗部色 #52647F、高光色 #F8F1ED、肤色区 #E9B9A9、环境反射色 #F8D9DF、点缀色 #B98E9D"],
  skytransparent: ["高透明天空动画", "#7CB6E8、辅助色 #8AA0E3、暗部色 #1B2752、高光色 #F6D98D、肤色区 #E0A28B、环境反射色 #B3D8F2、点缀色 #F07F5A"]
};
const modes = [["scene", true], ["scene", false], ["portrait", true], ["portrait", false]];
const all = [];
for(const [kind, classic] of modes){
  const items = S.styleList(kind, classic);
  for(const item of items){
    const out = S.styleFor(kind, classic, "palette-check", item.id);
    const match = out.match(/色卡：(.+)$/);
    t(`${kind}/${classic}/${item.id} 完整色卡`, !!match && labels.every((label, i) => new RegExp(`${label} #[0-9A-F]{6}`).test(match[1])));
    if(match) all.push(match[1]);
  }
}
const scene = S.buildPrompt({place:"测试地点"}, {classic:true, style:"gongbi"});
const portrait = S.portraitPromptFor({name:"测试人物", fields:{}}, "测试人物", {classic:true, style:"gongbi"});
t("buildPrompt 含色卡", scene.includes("色卡："));
t("portraitPromptFor 含色卡", portrait.includes("色卡："));
const samples = [
  ["scene",true,"林黛玉","国潮新中式"], ["scene",true,"王熙凤","日系轻小说"],
  ["scene",false,"母亲","北欧自然光"], ["scene",false,"顾临川","3D 写实渲染"],
  ["portrait",true,"晴雯","暗黑水墨"], ["portrait",true,"薛宝钗","浮世绘木版"],
  ["portrait",false,"母亲","清新水彩手绘"], ["portrait",false,"医生","自然光影"]
];
for(const [kind, classic, key, expected] of samples){
  const got = S.styleFor(kind, classic, key);
  t(`auto 基线 ${kind}/${classic}/${key}`, S.styleList(kind, classic).some(x => x.name === expected && S.styleFor(kind, classic, key, x.id) === got), `expected=${expected}`);
}
for(const [kind, classic] of modes){
  const items = S.styleList(kind, classic);
  for(const id of Object.keys(manual)){
    const eligible = id === "dongfang" ? classic : !classic;
    const item = items.find(x => x.id === id);
    t(`${kind}/${classic} 手选列表范围 ${id}`, eligible ? !!item && item.name === manual[id][0] : !item);
    if(eligible && item){
      const out = S.styleFor(kind, classic, "manual-check", id);
      t(`${kind}/${classic} 显式选择 ${id}`, manual[id][1].split("、").every(x => out.includes(x)));
      const expectedColors = manual[id][1].split("、");
      t(`${id} 指定色卡`, expectedColors.every(x => out.includes(x)));
    }
  }
  for(let i=0;i<200;i++){
    const got = S.styleFor(kind, classic, "imgpalette-auto-key-" + i);
    t(`${kind}/${classic} auto 排除手选 ${i}`, !Object.keys(manual).some(id => {
      const item = items.find(x => x.id === id); return item && S.styleFor(kind, classic, "imgpalette-auto-key-" + i, id) === got;
    }));
  }
}
t("palette 组数不少于 25", new Set(all).size >= 25, `groups=${new Set(all).size}`);
for(const [classic, ids] of [[true,["gongbi","dongfang"]],[false,["nuanwu","yingfen","skytransparent"]]]) for(const id of ids){
  const a = S.styleFor("scene", classic, "x", id).match(/色卡：(.+)$/), b = S.styleFor("portrait", classic, "x", id).match(/色卡：(.+)$/);
  t(`场景/立绘 ${id} palette 一致`, !!a && !!b && a[1] === b[1]);
}
console.log(`img_palette: ${pass} pass, ${fail} fail`);
if(fail) process.exit(1);
