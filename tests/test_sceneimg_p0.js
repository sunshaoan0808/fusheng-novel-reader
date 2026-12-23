/* 生图 P0 回归：摘录清洗 + 状态栏场景解析 + 导入卡外貌锚点。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const ctx = { console, Date, setTimeout, Promise };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/sceneimg.js", "utf8"), ctx);
const S = vm.runInContext("RP_SCENEIMG", ctx);
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", n); } };

const raw = `【OOC 存档·替用户行动/说话】:::newspaper 2024年3月21日|星期四|15:12 / 林若澄 # 落地人的影子 # 诗句 # 慕尼黑机场到达口 ✦ 阴天，风里还留着冬天的尾巴 :::

<content>
　　到达口的自动门开开合合，凉气从外面灌进来。她站在接机的人堆里，穿了件米白针织衫。
</content>

<small>
1️⃣ 接过保温杯
</small>

<摘要> 标题 / 时间 # 人物 # 摘要是元数据，不该进画面 </摘要>`;

t("cleanExcerpt: 取 <content> 正文并剥状态栏/选项/摘要/OOC", (() => {
  const c = S.cleanExcerpt(raw);
  return c.indexOf("自动门开开合合") >= 0 && c.indexOf(":::newspaper") < 0 && c.indexOf("标题 / 时间") < 0
    && c.indexOf("接过保温杯") < 0 && c.indexOf("OOC") < 0 && c.indexOf("<content>") < 0;
})());
t("buildPrompt: 脏原文进入时画面只含正文", (() => {
  const p = S.buildPrompt({ place: "开场" }, { excerpt: raw });
  return p.indexOf("画面：") >= 0 && p.indexOf("自动门开开合合") >= 0 && p.indexOf(":::newspaper") < 0
    && p.indexOf("摘要是元数据") < 0;
})());
t("cleanExcerpt: HTML 标签剥离", S.cleanExcerpt("<p>她推开<em>门</em></p>").indexOf("<") < 0);

const np = S.parseNewspaperScene(raw);
t("parseNewspaperScene: 提取地点/时段/时间/天气/角色", !!np && np.place === "慕尼黑机场到达口"
  && np.period === "afternoon" && np.time === "15:12" && np.weatherName === "阴天，风里还留着冬天的尾巴"
  && np.person === "林若澄");
t("parseNewspaperScene: 非 newspaper 返回 null", S.parseNewspaperScene("普通正文") === null);

const card = { name: "十二年的冬夏", fields: {}, greeting: "【主页】", altGreetings: [],
  worldbook: [{ comment: "林若澄", keys: ["林若澄", "母亲"], content: `<character_information character="林若澄">
核心身份:
  名称: 林若澄
  性别: 女
  年龄: 42岁

外貌描写:
  整体印象: 温婉端庄的东方女性
  发型发色: 黑色长发，发质柔顺，常扎侧马尾
  眼睛: 杏眼，瞳色深褐
  显著特征: 左手腕内侧有一道淡淡的旧疤

穿着风格:
  外出着装: 常穿针织衫搭配及膝裙
  配饰: 左手腕常戴一只细链手表

性格:
  温婉隐忍
</character_information>` }] };
const anchor = S.characterAnchor(card, "林若澄");
t("characterAnchor: 从世界书补性别/年龄/外貌", anchor.indexOf("性别：女") >= 0 && anchor.indexOf("年龄：42岁") >= 0
  && anchor.indexOf("黑色长发") >= 0 && anchor.indexOf("针织衫") >= 0 && anchor.indexOf("温婉隐忍") < 0);
t("characterAnchor: 有结构化字段时保持老行为", S.characterAnchor({ gender: "男", appearance_feature: "红发-右肩胛骨蝴蝶纹身" }).indexOf("红发") >= 0);

console.log(`sceneimg_p0: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
