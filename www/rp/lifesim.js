/* RP_LIFESIM — 生活模拟裁剪版（2026-12-02 剧情一致性三期，纯逻辑）。
 * 不做全模拟（The Sims 式自主生活是无底洞）：只做星露谷式静态日程——
 * 三种作息模板（劳作/读书/市井）按角色身份分配，故事时钟走到哪个
 * 时段，就能判定每个角色多半在哪、在做什么。由此支撑：
 *  在场判定：不在当前场景的人，导演素材里注明去向，不许凭空出场；
 *  扑空留痕：玩家来找人扑空，必须写出痕迹（刚走/留话/邻人指路），
 *    痕迹落盘，等人回来时能被提起——扑空不是白跑一趟。
 * 身份判定只读卡面 core_identity/identity 关键词，无关键词按名字哈希
 * 稳定分配（同名永远同型，不随机漂移）。 */
var RP_LIFESIM = (function () {
  "use strict";

  var PARTS = ["清晨", "上午", "正午", "下午", "黄昏", "夜晚", "深夜"];
  var SCHEDULES = {
    labor: { "清晨": ["田间", "晨起下地"], "上午": ["田间", "在地里忙活"],
      "正午": ["家中", "回家吃饭歇晌"], "下午": ["田间", "还在地里忙活"],
      "黄昏": ["村口", "收工回来，在村口歇脚"], "夜晚": ["家中", "在家歇着"],
      "深夜": ["家中", "早已睡下"] },
    study: { "清晨": ["书房", "晨起读书"], "上午": ["书房", "在书房温书"],
      "正午": ["书房", "小憩片刻"], "下午": ["书房", "读书写字"],
      "黄昏": ["庭院", "在院里散步"], "夜晚": ["书房", "挑灯夜读"],
      "深夜": ["书房", "多半还醒着看书"] },
    market: { "清晨": ["市集", "出摊备货"], "上午": ["市集", "在摊上忙活"],
      "正午": ["酒楼", "在酒楼吃饭歇脚"], "下午": ["市集", "守着摊子"],
      "黄昏": ["市集", "收摊盘点"], "夜晚": ["酒楼", "在酒楼喝酒闲谈"],
      "深夜": ["家中", "已经回家"] }
  };
  var ARCH_ORDER = ["labor", "study", "market"];

  function daypartOfMinutes(min) {
    var h = Math.floor((min || 0) / 60) % 24;
    if (h >= 5 && h < 7) return "清晨";
    if (h >= 7 && h < 11) return "上午";
    if (h >= 11 && h < 13) return "正午";
    if (h >= 13 && h < 17) return "下午";
    if (h >= 17 && h < 19) return "黄昏";
    if (h >= 19 && h < 23) return "夜晚";
    return "深夜";
  }
  function daypartOfWorld(chatKey) {
    try {
      if (typeof RP_WORLDSIM !== "undefined" && RP_WORLDSIM.get) {
        var st = RP_WORLDSIM.get(chatKey);
        if (st && typeof st.min === "number") return daypartOfMinutes(st.min);
      }
    } catch (e) { console.warn('[fusheng]', e && e.message || e); }
    return "上午";
  }

  function archetypeFor(name, identityText) {
    var t = String(identityText || "");
    if (/书生|学生|秀才|读书|教书|塾师|学者|文人|翰林/.test(t)) return "study";
    if (/商|贩|掌柜|摊|买卖|生意|货郎/.test(t)) return "market";
    if (/农|樵|渔|猎|种地|庄稼|佃户/.test(t)) return "labor";
    var h = 0;
    var nm = String(name || "");
    for (var i = 0; i < nm.length; i++) h = (h * 31 + nm.charCodeAt(i)) >>> 0;
    return ARCH_ORDER[h % 3];
  }

  function whereIs(name, identityText, daypart) {
    var arch = archetypeFor(name, identityText);
    var row = (SCHEDULES[arch] || {})[daypart] || SCHEDULES[arch]["上午"];
    return { archetype: arch, place: row[0], act: row[1], daypart: daypart };
  }

  /* 在场判定行：给导演素材用。不在场的人注明去向（至多 max 行） */
  function presenceLines(names, presentNames, daypart, identityOf, max) {
    max = max || 4;
    var present = {};
    (presentNames || []).forEach(function (n) { present[n] = 1; });
    var out = [];
    (names || []).forEach(function (nm) {
      if (out.length >= max || present[nm]) return;
      var w = whereIs(nm, identityOf ? identityOf(nm) : "", daypart);
      out.push(nm + "此时不在场：这个时辰他多半在" + w.place + "（" + w.act
        + "），除非剧情已经明确他来到此处，不要让他凭空出现。");
    });
    return out;
  }

  /* ---------- 扑空留痕 ---------- */
  var KEY = "nd_lifesim_v1";
  function load() { try { var v = JSON.parse(localStorage.getItem(KEY) || "{}"); return (v && typeof v === "object") ? v : {}; } catch (e) { return {}; } }
  function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { console.warn('[fusheng]', e && e.message || e); } }
  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  var TRACES = [
    function (w) { return "他刚出门不久，往" + w.place + "方向去了，追是追不上了。"; },
    function (w) { return "邻人说他这阵子都在" + w.place + "忙活：" + w.act + "。"; },
    function (w) { return "门没锁，案上的茶还温着——人像是临时被叫去了" + w.place + "。"; },
    function (w) { return "他留了句话，说晚些才回来，让你不必等。"; }
  ];
  function traceFor(name, w) {
    var h = 0, s = String(name || "") + w.daypart;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return TRACES[h % TRACES.length](w);
  }

  function prepareSeek(chatKey, userText, o){
    var before;
    try{ before = localStorage.getItem(KEY); var parsed = before === null ? {} : JSON.parse(before); if(!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid traces'); }
    catch(e){ return {note:'', commit:function(){ return false; }}; }
    var draft = null, opts = Object.assign({}, o, {_stage:function(all){ draft = all; }});
    var note;
    try{ note = seekNote(chatKey, userText, opts); }catch(e){ return {note:'', commit:function(){ return false; }}; }
    return {note:note, commit:function(){
      if(!draft) return true;
      try{
        if(localStorage.getItem(KEY) !== before) return false;
        localStorage.setItem(KEY, JSON.stringify(draft)); draft = null; return true;
      }catch(e){ return false; }
    }};
  }

  /* seekNote(chatKey, userText, {names, present, daypart, identityOf})
   * 返回本轮要注入的一条指令（扑空指令或旧痕回收），无事返回 ""。 */
  function seekNote(chatKey, userText, o) {
    if (!chatKey || !userText || !o) return "";
    var all = load();
    var box = all[chatKey] || (all[chatKey] = { traces: {} });
    var present = {};
    (o.present || []).forEach(function (n) { present[n] = 1; });
    /* 旧痕回收：此前扑过空的人现在在场，提起这茬儿 */
    var payoff = "";
    Object.keys(box.traces).forEach(function (nm) {
      if (payoff || !present[nm]) return;
      payoff = "【旧痕】玩家此前来找过" + nm + "，扑了个空（" + box.traces[nm].text
        + "）。此刻" + nm + "在场，可以自然提起这茬儿，或由" + nm + "主动解释那时的去向。";
      delete box.traces[nm];
    });
    if (payoff) { if(o._stage) o._stage(all); else save(all); return payoff; }
    /* 扑空检测 */
    var text = String(userText);
    var hit = null;
    (o.names || []).forEach(function (nm) {
      if (hit || !nm || present[nm]) return;
      var e = escRe(nm);
      var re = new RegExp("(找|寻|找寻|去见|见见|拜访|探望)[^。！？\\n]{0,10}" + e
        + "|" + e + "[^。！？\\n]{0,6}(在哪|在哪里|在哪儿|在吗|去哪|人呢)"
        + "|(去|到)[^。！？\\n]{0,8}" + e + "(家|那儿|那里|处)");
      if (re.test(text)) hit = nm;
    });
    if (!hit) return "";
    var w = whereIs(hit, o.identityOf ? o.identityOf(hit) : "", o.daypart || "上午");
    var tr = traceFor(hit, w);
    box.traces[hit] = { text: tr, daypart: w.daypart, ts: Date.now() };
    if(o._stage) o._stage(all); else save(all);
    return "【扑空】玩家来找" + hit + "，但" + hit + "此时不在此处（这个时辰他多半在"
      + w.place + "：" + w.act + "）。请如实写出扑空的一幕并留下痕迹：" + tr
      + "不要让" + hit + "凭空出现，也不要让他立刻赶回来。";
  }

  return { PARTS: PARTS, SCHEDULES: SCHEDULES, daypartOfMinutes: daypartOfMinutes,
    daypartOfWorld: daypartOfWorld, archetypeFor: archetypeFor, whereIs: whereIs,
    presenceLines: presenceLines, seekNote: seekNote, prepareSeek: prepareSeek, traceFor: traceFor };
})();

if (typeof module !== "undefined" && module.exports) { module.exports = RP_LIFESIM; }
