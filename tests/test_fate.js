/* RP_FATE 命运骰验收：标记/成功率/四档/落盘不重掷/连败保底（2026-12-02 一期） */
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const F = require("../www/rp/fate.js");

/* 节点标记：数据字段优先、强词不限执行、弱词只认前台 */
t("fateCheck 字段优先", F.isFateNode({ id: "a", title: "寻常一幕", fateCheck: true }) === true);
t("强词标题（后台也可）", F.isFateNode({ id: "b", title: "苏清婉跪下向凌安表白身份", execution: "background" }) === true);
t("弱词标题后台不算", F.isFateNode({ id: "c", title: "桃花村与李忠相认", execution: "background" }) === false);
t("弱词标题前台算", F.isFateNode({ id: "d", title: "桃花村与李忠相认", execution: "foreground" }) === true);
t("寻常节点不算", F.isFateNode({ id: "e", title: "林黛玉进贾府", execution: "foreground" }) === false);
t("空节点安全", F.isFateNode(null) === false && F.isFateNode({}) === false);

/* 成功率：无好感 55；阶段与进度加成；满好感也留失败口 */
t("无好感成功率 55", F.chanceFor({}) === 55);
t("好感 0 成功率 45", F.chanceFor({ favorValue: 0 }) === 45);
t("好感 79 成功率 72", F.chanceFor({ favorValue: 79 }) === 72);
t("好感 100 成功率 81（不保必成）", F.chanceFor({ favorValue: 100 }) === 81);

/* 四档边界（chance=55） */
t("四档划分", F.tierFor(25, 55) === "great" && F.tierFor(26, 55) === "success"
  && F.tierFor(55, 55) === "success" && F.tierFor(70, 55) === "costly" && F.tierFor(71, 55) === "twist");

/* 掷骰落盘：同节点不重掷 */
{
  const st = { fate: {}, fateStreak: 0 };
  const node = { id: "n1", title: "向黛玉表白", execution: "foreground" };
  const a = F.roll(st, node, { favorValue: 0, rng: () => 0 });
  t("首掷大成功且 fresh", a.fresh === true && a.record.roll === 1 && a.record.tier === "great");
  const b = F.roll(st, node, { favorValue: 0, rng: () => 0.99 });
  t("重进不重掷", b.fresh === false && b.record.roll === 1 && b.record.tier === "great");
}

/* 连败保底：streak>=2 时 twist 升为 costly 并清零 */
{
  const st = { fate: {}, fateStreak: 2 };
  const node = { id: "n2", title: "决战牛头山", execution: "foreground" };
  const r = F.roll(st, node, { favorValue: 0, rng: () => 0.99 });
  t("连败保底升档", r.record.tier === "costly" && r.record.upgraded === true && st.fateStreak === 0);
  const st2 = { fate: {}, fateStreak: 0 };
  const r2 = F.roll(st2, node, { favorValue: 0, rng: () => 0.99 });
  t("无连败时 twist 落账且 streak+1", r2.record.tier === "twist" && st2.fateStreak === 1);
}

/* 导演指令与卡面文案 */
{
  const d = F.directiveFor({ roll: 88, chance: 45, tier: "twist" });
  t("twist 指令禁写成、给新路", d.indexOf("不得写成成功") >= 0 && d.indexOf("转折") >= 0 && d.indexOf("不可更改") >= 0);
  const d2 = F.directiveFor({ roll: 30, chance: 45, tier: "costly" });
  t("costly 指令要代价", d2.indexOf("付出一个可见的代价") >= 0);
  const c = F.cardText({ title: "向黛玉表白", roll: 88, chance: 45, tier: "twist", upgraded: false });
  t("卡面含骰值与成功率", c.indexOf("掷出 88") >= 0 && c.indexOf("成功率 45%") >= 0 && c.indexOf("转机另在别处") >= 0);
}

console.log("fate:", pass + " pass,", fail + " fail");
process.exit(fail ? 1 : 0);
