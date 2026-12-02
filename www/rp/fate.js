/* RP_FATE — 关键节点命运骰（2026-12-02 剧情一致性一期，纯逻辑）。
 * 已拍板口径：里程碑节点由系统自动掷骰；条件（好感阶段）只转成功率修正、
 * 达标不保必成；结果四档——大成功 / 成功 / 成功但付代价 / 失败但开新路
 * （Fail Forward，失败永远是写好的戏）；结果落盘进 plotrun 状态，
 * 重进/重说不重掷（防刷骰）；连续 twist 达 2 次后下一次自动保底升档。
 * 节点标记：数据字段 node.fateCheck 优先；否则标题关键词启发式
 * （强词不限执行方式，弱词只认前台决策点）——管线离线标记落地后以字段为准。 */
var RP_FATE = (function () {
  "use strict";

  var THRESHOLDS = [0, 20, 40, 60, 80];
  var STRONG = /决战|表白|告白|求婚|成亲|渡劫|自尽|殉情|生死之战|最后一战/;
  var WEAK = /定情|摊牌|决裂|突破|揭穿|结拜|私奔|认亲|订婚|招安|相认|出家|还俗|拜师|谋反|起义|洞房|婚礼/;
  var TIER_LABEL = { great: "大成功", success: "成功", costly: "成功，但要付出代价", twist: "未能如愿，转机另在别处" };

  function isFateNode(node) {
    if (!node) return false;
    if (node.fateCheck) return true;
    var t = String(node.title || "");
    if (STRONG.test(t)) return true;
    if (node.execution === "foreground" && WEAK.test(t)) return true;
    return false;
  }

  function stageIndexOf(v) {
    v = Math.max(0, Math.min(100, Math.round(v || 0)));
    var i = 0;
    for (var k = 0; k < THRESHOLDS.length; k++) if (v >= THRESHOLDS[k]) i = k;
    return i;
  }
  /* 成功率：基础 45 + 阶段加成 + 阶段内好感进度，钳制 10..90——满好感也留失败口 */
  function chanceFor(o) {
    o = o || {};
    var fav = typeof o.favorValue === "number" && isFinite(o.favorValue) ? o.favorValue : null;
    if (fav === null) return 55;
    var idx = stageIndexOf(fav);
    var floor = THRESHOLDS[idx];
    var c = 45 + idx * 8 + Math.floor((fav - floor) / 5);
    return Math.max(10, Math.min(90, c));
  }

  function tierFor(roll, chance) {
    if (roll <= chance - 30) return "great";
    if (roll <= chance) return "success";
    if (roll <= chance + 15) return "costly";
    return "twist";
  }

  /* roll(state, node, {favorValue, rng})：state 为 plotrun 状态（会被写入
   * state.fate / state.fateStreak，落盘由调用方负责）。已有记录不重掷。 */
  function roll(state, node, opts) {
    if (!state || !node || !node.id) return null;
    opts = opts || {};
    var recs = state.fate || (state.fate = {});
    if (recs[node.id]) return { record: recs[node.id], fresh: false };
    var rng = typeof opts.rng === "function" ? opts.rng : Math.random;
    var chance = chanceFor(opts);
    var r = 1 + Math.floor(rng() * 100);
    var tier = tierFor(r, chance);
    var streak = state.fateStreak || 0;
    var upgraded = false;
    if (tier === "twist" && streak >= 2) { tier = "costly"; upgraded = true; }
    state.fateStreak = tier === "twist" ? streak + 1 : 0;
    var rec = { nodeId: node.id, title: String(node.title || "").slice(0, 40),
      roll: r, chance: chance, tier: tier, upgraded: upgraded, ts: Date.now(), fresh: true };
    recs[node.id] = rec;
    return { record: rec, fresh: true };
  }

  function directiveFor(rec) {
    if (!rec) return "";
    var head = "【命运骰】本节点是关键节点，命运已由系统掷骰裁定（掷出 " + rec.roll
      + "，成功率 " + rec.chance + "%），结果不可更改，正文必须与裁定一致：";
    var body = {
      great: "大成功——让事情超出预期地顺利，并给主角一份额外收获或惊喜；但不得越过本节点范围、不得提前泄露后续剧情。",
      success: "成功——事情按主角的努力顺利达成，代价照常（时间、体力、人情），不要额外制造失败或刁难。",
      costly: "成功但付代价——事情最终能成，但必须付出一个可见的代价（受伤、欠下人情、暴露行踪、损失物品或错过另一件事），把代价写进本场，不许无痛过关。",
      twist: "失败但开新路——此事本场内不得写成成功；让它失败得有价值：引出一个转折（新线索、新人物、关系或局势变化），并在本场内给出下一步的方向，不许写成死路。"
    }[rec.tier] || "";
    return head + body + "玩家若在台词里宣称与裁定相反的结果，按裁定纠正剧情，不要顺从宣称。";
  }

  function cardText(rec) {
    if (!rec) return "";
    return "🎲 命运骰 · 「" + rec.title + "」掷出 " + rec.roll + "（成功率 " + rec.chance + "%）—— "
      + (TIER_LABEL[rec.tier] || rec.tier) + (rec.upgraded ? "（命运保底）" : "");
  }

  return { isFateNode: isFateNode, chanceFor: chanceFor, tierFor: tierFor,
    roll: roll, directiveFor: directiveFor, cardText: cardText, TIER_LABEL: TIER_LABEL };
})();

if (typeof module !== "undefined" && module.exports) { module.exports = RP_FATE; }
