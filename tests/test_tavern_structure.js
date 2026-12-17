/* 酒馆卡自带世界书结构化回归（纯 Node，不调模型）。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const btoa = (s) => Buffer.from(s, "binary").toString("base64");
const atob = (s) => Buffer.from(s, "base64").toString("binary");
const ctx = { console, btoa, atob, TextDecoder, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/cardexport.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/cardimport.js", "utf8"), ctx);
const X = vm.runInContext("RP_CARDIMPORT", ctx);
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", n); } };

const wb = [
  { title: "故事基调", content: "<story_tone>\n核心主题: 母子禁忌\n情绪基调: 温情暗流\n</story_tone>" },
  { title: "角色列表", content: `<character_list>
角色列表:
  林若澄:
    基本信息: 四十二岁华人移民，塞巴斯蒂安的妻子，{{user}}失散十二年的亲生母亲。黑色长发，左手腕旧疤
    当前状况: 儿子刚抵达德国
    出场: 霍夫曼家
  塞巴斯蒂安·霍夫曼:
    基本信息: 四十八岁德国人，外科主任，林若澄的现任丈夫
    当前状况: 热情欢迎继子
    出场: 医院
  艾米丽·韦伯:
    基本信息: 二十六岁德国女性，外科住院医师，塞巴斯蒂安的学生
    出场: 霍夫曼家
</character_list>` },
  { title: "霍夫曼家宅", content: "<hoffmann_house>两层半别墅，山坡上</hoffmann_house>" },
  { title: "林若澄", content: `<character_information character="林若澄">
核心身份:
  名称: 林若澄
  性别: 女
  年龄: 42岁
外貌描写:
  整体印象: 温婉端庄的东方女性
  发型发色: 黑色长发，常扎侧马尾
</character_information>` },
  { title: "变量更新规则", content: "角色状态..." },
];

const ts = X.extractTavernStructure(wb);
t("profiles 解析角色列表", ts.profiles.length === 3 && ts.profiles[0].name === "林若澄" && ts.profiles[0].basic.indexOf("四十二岁") >= 0);
t("profiles 补性别/年龄/外貌", ts.profiles[0].gender === "女" && ts.profiles[0].age === "42岁" && ts.profiles[0].appear.indexOf("黑色长发") >= 0);
t("relations 解析夫妻/母子/师生", ts.relations.indexOf("林若澄是塞巴斯蒂安·霍夫曼的妻子") >= 0
  && ts.relations.indexOf("林若澄是{{user}}的母亲") >= 0 && ts.relations.indexOf("塞巴斯蒂安·霍夫曼是林若澄的丈夫") >= 0
  && ts.relations.indexOf("艾米丽·韦伯是塞巴斯蒂安·霍夫曼的学生") >= 0);
t("tone 解析核心主题", ts.tone === "母子禁忌");
t("places 只收地点条目", ts.places.length === 1 && ts.places[0].title === "霍夫曼家宅" && ts.places[0].brief.indexOf("两层半") >= 0);

/* normalizeTavern 带出 tavernStructure 且 ensureCompat 可补老卡 */
const rawData = { name: "测试卡", first_mes: "你好", character_book: { entries: wb.map(e => ({ name: e.title, keys: [], content: e.content })) } };
const card = X.normalizeTavern(rawData);
t("normalizeTavern 生成 tavernStructure", !!card.tavernStructure && card.tavernStructure.profiles.length === 3);
const old = { id: "old1", name: "老卡", fields: {}, worldbook: wb };
const fixed = X._ensureCompat ? X._ensureCompat(old) : old;
/* 没有导出 ensureCompat 时，直接用 find 的补全路径无法测；这里只断言 normalize 路径 */

/* MVU Zod schema 提取：bounds/enums */
const th = [["scripts", [{ content: `角色状态: z.object({
  母亲: z.object({
    亲密度: z.coerce.number().transform(v => _.clamp(v, 0, 200)),
    实际关系: z.enum(['普通母子', '暧昧', '越界'])
  }),
  继父: z.object({
    好感度: z.coerce.number().transform(v => _.clamp(v, 0, 100)),
    怀疑度: z.coerce.number().transform(v => _.clamp(v, 0, 100))
  })
})` }]]];
const vs = X.extractMvuSchema(th);
t("extractMvuSchema: bounds", vs.bounds["角色状态.继父.好感度"].max === 100 && vs.bounds["角色状态.母亲.亲密度"].max === 200);
t("extractMvuSchema: enums", JSON.stringify(vs.enums["角色状态.母亲.实际关系"]) === JSON.stringify(["普通母子", "暧昧", "越界"]));

console.log(`tavern_structure: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
