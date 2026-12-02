/* RP_ADJUDICATE — 状态裁定层（2026-12-02 剧情一致性一期，纯逻辑，无 DOM 依赖）。
 * 原则：模型只能提议，代码裁定落账（SillyTavern MVU 范式）。
 * - 文本通道（模型 <status> 区块）：增量封顶 ±5；写绝对值先转增量再封顶；
 *   不得跨阶段——阶段只认里程碑。被阶段门挡住的正向溢出进"待释放"账，
 *   攒够 RELEASE_AT 点后，下一次正向提议获准越一阶（慢慢来，但水到渠成）。
 * - 事件通道（系统事件：节点完成/命运骰/送礼）：增量封顶 ±15；带 milestone
 *   标记的事件可越一阶（升降均可），无标记同样受阶段门与待释放规则约束。
 * - 负向文本提议不得跌破当前阶段下限（阶段不因日常文本倒退——Persona
 *   惩罚性衰减被系列自己砍掉的教训）；降阶只认里程碑事件。
 * 阶段表与 FavorEngine（status.js）保持一致：阈值 0/20/40/60/80。 */
var RP_ADJUDICATE = (function () {
  "use strict";

  var THRESHOLDS = [0, 20, 40, 60, 80];
  var STAGES = ["疏远", "平淡", "友善", "亲近", "倾心"];
  var TEXT_CAP = 5;
  var EVENT_CAP = 15;
  var RELEASE_AT = 8;

  function clamp100(v) { return Math.max(0, Math.min(100, Math.round(v || 0))); }
  function stageIndexOf(v) {
    v = clamp100(v);
    var i = 0;
    for (var k = 0; k < THRESHOLDS.length; k++) if (v >= THRESHOLDS[k]) i = k;
    return i;
  }
  function stageOf(v) {
    var i = stageIndexOf(v);
    return { index: i, name: STAGES[i], floor: THRESHOLDS[i],
      next: i < THRESHOLDS.length - 1 ? THRESHOLDS[i + 1] : 100 };
  }
  function stageName(v) { return stageOf(v).name; }

  /* 待释放账本：name -> 被阶段门挡下的正向溢出点数 */
  function createLedger() {
    var pending = {};
    function banked(name) { return pending[name] || 0; }
    /* propose({name, current, delta, source, milestone})
       -> {delta, value, crossed, banked, usedBank} */
    function propose(o) {
      var name = o.name;
      var cur = clamp100(o.current);
      var d = Math.round(o.delta || 0);
      if (!isFinite(d)) d = 0;
      var cap = o.source === "event" ? EVENT_CAP : TEXT_CAP;
      if (d > cap) d = cap;
      if (d < -cap) d = -cap;
      var st = stageOf(cur);
      var nv = cur + d;
      var bankedNow = 0, usedBank = false;
      if (d > 0) {
        var crossUp = !!o.milestone || banked(name) >= RELEASE_AT;
        var ceil;
        if (crossUp) ceil = st.index + 2 < THRESHOLDS.length ? THRESHOLDS[st.index + 2] - 1 : 100;
        else ceil = st.index >= THRESHOLDS.length - 1 ? 100 : st.next - 1;
        if (nv > ceil) { bankedNow = nv - ceil; nv = ceil; }
        if (crossUp && !o.milestone && stageIndexOf(nv) > st.index) usedBank = true;
      } else if (d < 0) {
        var flr = o.milestone ? (st.index > 0 ? THRESHOLDS[st.index - 1] : 0) : st.floor;
        if (nv < flr) nv = flr;
      }
      if (bankedNow > 0) pending[name] = banked(name) + bankedNow;
      if (usedBank) pending[name] = Math.max(0, banked(name) - RELEASE_AT);
      return { delta: nv - cur, value: nv, crossed: stageIndexOf(nv) !== st.index,
        banked: bankedNow, usedBank: usedBank };
    }
    function snapshot() { var out = {}; for (var k in pending) out[k] = pending[k]; return out; }
    function restore(data) {
      pending = {};
      if (data && typeof data === "object") {
        for (var k in data) { var v = Math.round(Number(data[k])); if (isFinite(v) && v > 0) pending[k] = v; }
      }
    }
    return { propose: propose, banked: banked, snapshot: snapshot, restore: restore };
  }

  /* 把模型 <status> 解析出的 zone 对象裁定成安全 zone：
   * 只保留「角色名好感: "+d"/"-d"」增量键；绝对值设定转增量；
   * 同一角色多键先合并期望增量再统一裁定。favorOf(name) 读现值。 */
  var BARE = { "好感": 1, "好感度": 1 };
  var SUFFIXES = ["好感度", "好感"];
  function parseZoneKey(key) {
    if (BARE[key]) return "";
    for (var i = 0; i < SUFFIXES.length; i++) {
      var s = SUFFIXES[i];
      if (key.length > s.length && key.slice(key.length - s.length) === s) return key.slice(0, key.length - s.length);
    }
    return null;
  }
  function extractNum(v) {
    if (typeof v === "number") return isFinite(v) ? { num: v, isDelta: false } : null;
    var str = String(v == null ? "" : v).replace(/＋/g, "+").replace(/－/g, "-");
    var m = str.match(/([+-]?\d+(?:\.\d+)?)/);
    if (!m) return null;
    var t = str.trim();
    return { num: parseFloat(m[1]), isDelta: t.charAt(0) === "+" || t.charAt(0) === "-" };
  }
  function sanitizeZone(zone, opts) {
    var out = {};
    if (!zone || typeof zone !== "object") return out;
    opts = opts || {};
    var favorOf = typeof opts.favorOf === "function" ? opts.favorOf : function () { return 0; };
    var ledger = opts.ledger || null;
    var want = {}; /* name -> 期望增量合计 */
    Object.keys(zone).forEach(function (key) {
      var name = parseZoneKey(key);
      if (name === null) return;
      if (name === "") { if (!opts.defaultTarget) return; name = opts.defaultTarget; }
      var p = extractNum(zone[key]);
      if (!p) return;
      var delta = p.isDelta ? p.num : p.num - (favorOf(name) || 0);
      want[name] = (want[name] || 0) + delta;
    });
    Object.keys(want).forEach(function (name) {
      var res = ledger
        ? ledger.propose({ name: name, current: favorOf(name) || 0, delta: want[name], source: "text", milestone: false })
        : { delta: Math.max(-TEXT_CAP, Math.min(TEXT_CAP, Math.round(want[name]))) };
      if (res.delta) out[name + "好感"] = (res.delta > 0 ? "+" : "") + res.delta;
    });
    return out;
  }

  return {
    THRESHOLDS: THRESHOLDS, STAGES: STAGES,
    TEXT_CAP: TEXT_CAP, EVENT_CAP: EVENT_CAP, RELEASE_AT: RELEASE_AT,
    stageOf: stageOf, stageIndexOf: stageIndexOf, stageName: stageName,
    createLedger: createLedger, sanitizeZone: sanitizeZone
  };
})();

if (typeof module !== "undefined" && module.exports) { module.exports = RP_ADJUDICATE; }
