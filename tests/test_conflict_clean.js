/* 美观批验收（2026-12-03）：世界页核心冲突渲染层清洗 + 关系语义色 + 蒸馏步骤说明卡。
 * 清洗函数从 app_rundata.js 整段抽出真跑断言（样本取自四本真实数据形态）。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const rd = p => fs.readFileSync(WWW + p, "utf8");

/* ---- 抽出 cleanConflictText + shortAnchorChips 真跑 ---- */
const rundata = rd("/js/app_rundata.js");
const a = rundata.indexOf("function cleanConflictText");
const b = rundata.indexOf("function showWorldcard");
t("清洗函数可抽出", a >= 0 && b > a);
const fns = new Function(rundata.slice(a, b) + "; return {cleanConflictText, shortAnchorChips};")();

/* 红楼样本：标题——展开句（赌注：…） */
t("红楼清洗去赌注括注、取展开句",
  fns.cleanConflictText("马道婆魇魔法暗害宝玉凤姐——赵姨娘重金买通马道婆，用魇魔法暗害宝玉与凤姐（赌注：贾府命根宝玉与当家凤姐性命不保）")
  === "赵姨娘重金买通马道婆，用魇魔法暗害宝玉与凤姐");
/* 旧梦样本 */
t("旧梦清洗",
  fns.cleanConflictText("梦中苏清禾拒绝林远并被笑脸人杀死——苏清禾在梦中拒绝带林远去市里（赌注：林远的归属与苏清禾的安危）")
  === "苏清禾在梦中拒绝带林远去市里");
/* 水浒样本 */
t("水浒清洗",
  fns.cleanConflictText("风雪山神庙手刃仇敌——陆谦等追至沧州火烧草料场，欲置林冲于死地（赌注：林冲退无可退，不是雪夜殒命便是铤而走险）")
  === "陆谦等追至沧州火烧草料场，欲置林冲于死地");
/* 半角括注同样清掉 */
t("半角带冒号括注也删",
  fns.cleanConflictText("某事——他决定动手(注:此处略)并离开") === "他决定动手并离开");
/* 无冒号括注保留（不误删正常内容） */
t("无冒号括注保留",
  fns.cleanConflictText("他（新任教头）走进大堂") === "他（新任教头）走进大堂");
/* 只有括注残留 → 空（整卡隐藏的依据） */
t("纯赌注串清洗为空", fns.cleanConflictText("（赌注：无）") === "");
t("空输入清洗为空", fns.cleanConflictText("") === "" && fns.cleanConflictText(null) === "");
/* 超长截断带省略号且不超过上限+1 */
const long = "甲".repeat(50) + "，" + "乙".repeat(80);
const cl = fns.cleanConflictText(long);
t("超长截断", cl.endsWith("…") && cl.length <= 97);
/* anchors：≤8 字保留、长碎片丢弃、去重 */
t("anchors 短词过滤",
  JSON.stringify(fns.shortAnchorChips(["马道婆魇魔法暗害宝玉凤姐", "贾政不肖笞挞宝玉", "凤姐借剑杀人害尤二姐", "黛玉焚稿断痴情", "黛玉焚稿断痴情"]))
  === JSON.stringify(["贾政不肖笞挞宝玉", "黛玉焚稿断痴情"]));
t("anchors 空输入", JSON.stringify(fns.shortAnchorChips(null)) === "[]");

/* ---- 接线静态断言 ---- */
t("世界页渲染走清洗", rundata.includes("cleanConflictText(dd.coreConflict)") && rundata.includes("shortAnchorChips(dd.anchors)"));
const shelf = rd("/js/app_shelf.js");
t("关系三色接线", shelf.includes('bar("信任",m.trust_level,"#5b9bb5")')
  && shelf.includes('bar("好感",m.affection_level,"var(--gold)")')
  && shelf.includes('bar("冲突",m.conflict_potential,"#c4573b")'));
const dui = rd("/rp/distill_ui.js");
t("蒸馏步骤说明卡接线", dui.includes("function stepHint()") && dui.includes("html += stepHint();") && dui.includes("接下来会发生什么"));
t("蒸馏步骤条放大内联", dui.includes("width:34px;height:34px"));

console.log("conflict_clean: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
