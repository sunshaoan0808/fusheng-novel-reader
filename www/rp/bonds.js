/* RP_BONDS — 关系三层演化之二三层（2026-12-02 剧情一致性二期，纯逻辑）。
 * 数值层衰减已由一期裁定层守住阶段下限；本模块管：
 *  沉淀层「羁绊簿」：只增不减。来源只认系统事件（命运节点完成、标题带
 *   羁绊语义的蓝图节点完成），条目 text 是节点标题（事实），不让模型
 *   反思生成——Generative Agents 的反思会编造，产物必须可溯源。
 *  表现层「生疏」：久别重逢时给导演一条一次性指令——先客气试探、
 *   用羁绊簿里的共同经历破冰，不许一上来亲密如初。
 *  衰减执行：故事内天数推进时，缺席者 -1/天、单次封顶 -3，经事件通道
 *   落账（阶段下限由裁定层守，本模块不管阶段）。 */
var RP_BONDS = (function () {
  "use strict";

  var KEY = "nd_bonds_v1";
  function load() { try { var v = JSON.parse(localStorage.getItem(KEY) || "{}"); return (v && typeof v === "object") ? v : {}; } catch (e) { return {}; } }
  function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { console.warn('[fusheng]', e && e.message || e); } }

  function add(runId, a, b, kind, text) {
    if (!runId || !a || !b || a === b) return false;
    var all = load();
    var list = all[runId] || (all[runId] = []);
    var dup = list.some(function (e) { return e.a === a && e.b === b && e.kind === kind && e.text === text; });
    if (dup) return false;
    list.push({ a: a, b: b, kind: kind, text: String(text || "").slice(0, 60), ts: Date.now() });
    if (list.length > 200) list.splice(0, list.length - 200);
    save(all);
    return true;
  }
  function forPair(runId, a, b) {
    return (load()[runId] || []).filter(function (e) { return (e.a === a && e.b === b) || (e.a === b && e.b === a); });
  }
  function forChar(runId, name) {
    return (load()[runId] || []).filter(function (e) { return e.a === name || e.b === name; });
  }

  var BOND_KW = [
    [/救|舍命|挡刀|牺牲/, "救命"],
    [/定情|成亲|结为夫妻|私定终身/, "定情"],
    [/结拜|义结金兰/, "结义"],
    [/相认|认亲/, "相认"],
    [/立誓|发誓|誓言/, "誓言"],
    [/托付|相托/, "托付"]
  ];
  function kindForTitle(title) {
    var t = String(title || "");
    for (var i = 0; i < BOND_KW.length; i++) if (BOND_KW[i][0].test(t)) return BOND_KW[i][1];
    return null;
  }

  /* o: {key, day, names, present, apply(name, delta)}；day 为故事内日序数 */
  function decayTick(o) {
    if (!o || typeof o.day !== "number" || !isFinite(o.day) || typeof o.apply !== "function") return [];
    var all = load();
    var meta = all.__meta || (all.__meta = {});
    var last = meta[o.key];
    meta[o.key] = o.day;
    save(all);
    if (typeof last !== "number" || o.day <= last) return [];
    var amt = -Math.min(3, o.day - last);
    var present = {};
    (o.present || []).forEach(function (n) { present[n] = 1; });
    var applied = [];
    (o.names || []).forEach(function (n) {
      if (present[n]) return;
      try { o.apply(n, amt); applied.push({ name: n, delta: amt }); } catch (e) { console.warn('[fusheng]', e && e.message || e); }
    });
    return applied;
  }

  /* 走剧本久别重逢：当前节点演员距上次出场 >= gapNeed 个节点时产出指令，
   * 并把本轮出场登记进 actorSeen（一次性，不重复唠叨） */
  function reunionNote(travId, gapNeed) {
    gapNeed = gapNeed || 4;
    try {
      if (typeof RP_TRAVERSE === "undefined" || typeof RP_PLOTRUN === "undefined") return "";
      var trav = RP_TRAVERSE.get(travId);
      if (!trav || !trav.plotrunId) return "";
      var st = RP_PLOTRUN.load(trav.plotrunId);
      if (!st || !st.currentNodeId) return "";
      var actors = RP_PLOTRUN.actorsOf(st.runId, st.currentNodeId) || [];
      if (!actors.length) return "";
      var seen = st.actorSeen || {};
      var done = (st.completedNodeIds || []).length;
      var lines = [];
      actors.forEach(function (nm) {
        var lastSeen = seen[nm];
        if (typeof lastSeen !== "number" || done - lastSeen < gapNeed) return;
        var bs = forChar(st.runId, nm).slice(-3);
        if (bs.length) {
          lines.push(nm + "久别重逢（已隔了 " + (done - lastSeen) + " 桩事）：先有几分客气与试探，不要一上来亲密如初；用共同经历破冰——"
            + bs.map(function (b) { return "「" + b.text + "」（" + b.kind + "）"; }).join("、") + "。");
        } else {
          lines.push(nm + "已有多时未出场：重逢先有几分生疏客气，不要一上来亲密如初，让关系在本场里慢慢回暖。");
        }
      });
      if (!lines.length) return "";
      actors.forEach(function (nm) { seen[nm] = done; });
      st.actorSeen = seen;
      RP_PLOTRUN.save(st);
      return "【久别重逢】\n" + lines.join("\n");
    } catch (e) { return ""; }
  }

  return { add: add, forPair: forPair, forChar: forChar, kindForTitle: kindForTitle,
    decayTick: decayTick, reunionNote: reunionNote, _load: load };
})();

if (typeof module !== "undefined" && module.exports) { module.exports = RP_BONDS; }
