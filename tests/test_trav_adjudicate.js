/* 穿越 ws favor 收编裁定层验收（一二期遗留，2026-12-02）：
 * <ws> 的 favor 绝对值不再直写落账，先过 RP_ADJUDICATE 文本通道。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c, x) => { c ? pass++ : (fail++, console.log("FAIL:", n, x !== undefined ? JSON.stringify(x) : "")); };

function mkCtx(withAdj) {
  const m = {};
  const ls = { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i] || null,
    get length() { return Object.keys(m).length; } };
  const ctx = { console, TextDecoder, localStorage: ls, window: { __DATA__: { runs: {}, rp_cards: {} } } };
  ctx.__DATA__ = ctx.window.__DATA__;
  ctx.RP = { findCard: () => null };
  ctx.RP_GROUP = { memberBrief: c => c.name };
  ctx.RP_CARDIMPORT = { findById: () => null };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx);
  if (withAdj) vm.runInContext(fs.readFileSync(WWW + "/rp/adjudicate.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/traverse.js", "utf8"), ctx);
  return { ctx, T: vm.runInContext("RP_TRAVERSE", ctx), ls };
}

{
  const { T } = mkCtx(true);
  const st = T.defaultState();
  // 一步登天被封顶 +5
  const p1 = T.adjudicateFavor("tv1", st, { favor: { "贾宝玉": 80 }, date: "某日" });
  t("绝对值 80 提议被裁定为 +5 落账", p1.favor["贾宝玉"] === 5, p1);
  t("非 favor 字段不动", p1.date === "某日");
  T.mergeState(st, p1);
  t("merge 后状态为裁定值", st.favor["贾宝玉"] === 5, st.favor);
  // 阶段门：顶到阶段上限 19 后溢出进待释放账，攒够后越阶
  let cur = T.defaultState(); cur.favor["贾宝玉"] = 18;
  let pp = T.adjudicateFavor("tv2", cur, { favor: { "贾宝玉": 100 } });
  t("顶到阶段上限 19", pp.favor["贾宝玉"] === 19, pp);
  T.mergeState(cur, pp);
  pp = T.adjudicateFavor("tv2", cur, { favor: { "贾宝玉": 100 } });
  t("继续提议仍被门挡在 19（溢出攒账）", pp.favor["贾宝玉"] === 19, pp);
  T.mergeState(cur, pp);
  pp = T.adjudicateFavor("tv2", cur, { favor: { "贾宝玉": 100 } });
  t("待释放账攒够后越一阶到 24", pp.favor["贾宝玉"] === 24, pp);
  // 负向不跌破阶段下限
  let cur2 = T.defaultState(); cur2.favor["贾宝玉"] = 24;
  const pn = T.adjudicateFavor("tv3", cur2, { favor: { "贾宝玉": 0 } });
  t("负向提议停在阶段下限 20", pn.favor["贾宝玉"] === 20, pn);
  // 无效值跳过
  const pi = T.adjudicateFavor("tv4", T.defaultState(), { favor: { "贾宝玉": "abc" } });
  t("非数字 favor 被跳过", !("贾宝玉" in (pi.favor || {})), pi);
}
{
  const { T } = mkCtx(false);
  const p = T.adjudicateFavor("tvx", T.defaultState(), { favor: { "贾宝玉": 80 } });
  t("无裁定层时原样透传（降级不炸）", p.favor["贾宝玉"] === 80, p);
}

console.log("trav adjudicate:", pass + " pass,", fail + " fail");
process.exit(fail ? 1 : 0);
