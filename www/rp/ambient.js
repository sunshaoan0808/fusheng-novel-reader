/* RP_AMBIENT — NPC 主动消息门控（2026-12-02 剧情一致性三期，纯逻辑）。
 * 生成交给 RP_HB 心跳（need=false 即 [SKIP] 门）；本模块只管"何时
 * 允许打扰"——猫箱式主动消息的频率从未公开，门控抄 Suzune/MateAura
 * 的公开参数并换算到本 App 的关系刻度：
 *  关系门：好感 >= 60（亲近）才有资格主动联系；
 *  阶梯退避：按未回复次数拉长间隔 6 小时 -> 2 天 -> 1 周，连发 3 条
 *    无人回即停（直到玩家回复该角色，计数清零）；
 *  全局上限：所有角色合计每天至多 1 条；
 *  静默时段：23:00-08:00 不生成；
 *  只在 App 内呈现（打开聊天时），不做系统推送（用户 2026-12-02 拍板）。
 * 话术红线（禁内疚/FOMO/挽留）写在生成 prompt 侧（RP_HB 检查事项），
 * 本模块只负责节奏与资格。 */
var RP_AMBIENT = (function () {
  "use strict";

  var KEY = "nd_ambient_v1";
  var MIN_FAVOR = 60;
  var ABS_MS = [6 * 3600 * 1000, 2 * 86400 * 1000, 7 * 86400 * 1000];
  var DIGEST_MS = 12 * 3600 * 1000;

  function load() {
    try {
      var raw = localStorage.getItem(KEY), v = raw === null ? {} : JSON.parse(raw);
      if(!v || typeof v !== "object" || Array.isArray(v)) return null;
      if(["opens", "chars", "letters", "digests"].some(function(k){ return v[k] != null && (typeof v[k] !== "object" || Array.isArray(v[k])); })) return null;
      return v;
    } catch(e){ return null; }
  }
  function save(o) { try { if(!o) return false; localStorage.setItem(KEY, JSON.stringify(o)); return true; } catch (e) { console.warn('[fusheng]', e && e.message || e); return false; } }
  function enabled() { try { return localStorage.getItem("nd_ambient_off") !== "1"; } catch (e) { return true; } }
  function setEnabled(on) { try { if (on) localStorage.removeItem("nd_ambient_off"); else localStorage.setItem("nd_ambient_off", "1"); } catch (e) { console.warn('[fusheng]', e && e.message || e); } }
  function dayStr(ts) { var d = new Date(ts); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
  function isQuiet(ts) { var h = new Date(ts).getHours(); return h >= 23 || h < 8; }

  /* 打开聊天时调用：返回距上次打开的缺席时长（ms），并更新打开时间 */
  function openAbsence(chatKey, now) {
    var all = load();
    if(!all) return 0;
    all.opens = all.opens || {};
    var prev = all.opens[chatKey];
    all.opens[chatKey] = now;
    save(all);
    return typeof prev === "number" ? Math.max(0, now - prev) : 0;
  }

  /* eligibility(chatKey, charKey, now, favor, absenceMs) -> {ok, why} */
  function eligibility(chatKey, charKey, now, favor, absenceMs) {
    if (!enabled()) return { ok: false, why: "off" };
    if (isQuiet(now)) return { ok: false, why: "quiet" };
    var all = load();
    if(!all) return {ok:false, why:"storage"};
    if (all.lastDay === dayStr(now)) return { ok: false, why: "daily" };
    if ((favor || 0) < MIN_FAVOR) return { ok: false, why: "favor" };
    var cs = (all.chars || {})[charKey] || { u: 0, lastAt: 0 };
    if (cs.u >= 3) return { ok: false, why: "stopped" };
    var need = ABS_MS[Math.min(cs.u, ABS_MS.length - 1)];
    if ((absenceMs || 0) < need) return { ok: false, why: "soon" };
    return { ok: true };
  }

  function markSent(charKey, now) {
    var all = load();
    if(!all) return false;
    all.chars = all.chars || {};
    var cs = all.chars[charKey] || (all.chars[charKey] = { u: 0, lastAt: 0 });
    cs.u += 1; cs.lastAt = now;
    all.lastDay = dayStr(now);
    save(all);
  }
  function markSkipped(charKey, now) {
    var all = load();
    if(!all) return false;
    all.chars = all.chars || {};
    var cs = all.chars[charKey] || (all.chars[charKey] = { u: 0, lastAt: 0 });
    cs.lastAt = now;
    save(all);
  }
  function markAnswered(charKey) {
    var all = load();
    if(!all) return false;
    all.chars = all.chars || {};
    var changed = false;
    if (all.chars[charKey]) { all.chars[charKey].u = 0; changed = true; }
    /* 来信与主动消息共用"玩家回复 = 阶梯清零"口径（来信收下也算回应） */
    if (all.letters && all.letters[charKey]) { all.letters[charKey].u = 0; changed = true; }
    if (changed) save(all);
  }
  function digestDue(chatKey, now, absenceMs) {
    if (absenceMs < DIGEST_MS) return false;
    var all = load();
    if(!all) return false;
    var last = (all.digests || {})[chatKey] || 0;
    return now - last >= DIGEST_MS;
  }
  function markDigest(chatKey, now) {
    var all = load();
    if(!all) return false;
    all.digests = all.digests || {};
    all.digests[chatKey] = now;
    save(all);
  }

  /* ---------- 来信（离线生活便笺）门控：同一套参数，不另起一套 ----------
   * 资格 = 总开关开 + 非静默时段 + 好感达关系门 + 缺席够首档 6h
   *        + 连续未回信退避（6h -> 2d -> 7d，3 条未回即停）。
   * 内容与条数上限在 RP_LETTERS；话术红线（禁内疚/FOMO/挽留）在便笺模板侧。 */
  var LETTER_ABS_MS = 6 * 3600 * 1000;
  function lettersEligible(chatKey, charKey, now, favor, absenceMs) {
    if (!enabled()) return { ok: false, why: "off" };
    if (isQuiet(now)) return { ok: false, why: "quiet" };
    if ((favor || 0) < MIN_FAVOR) return { ok: false, why: "favor" };
    if ((absenceMs || 0) < LETTER_ABS_MS) return { ok: false, why: "soon" };
    var all = load();
    if(!all) return {ok:false, why:"storage"};
    var ls = (all.letters || {})[charKey] || { u: 0, lastAt: 0 };
    if (ls.u >= 3) return { ok: false, why: "stopped" };
    var need = ABS_MS[Math.min(ls.u, ABS_MS.length - 1)];
    if ((absenceMs || 0) < need) return { ok: false, why: "soon" };
    return { ok: true };
  }
  function markLetterSent(charKey, now) {
    var all = load();
    if(!all) return false;
    all.letters = all.letters || {};
    var ls = all.letters[charKey] || (all.letters[charKey] = { u: 0, lastAt: 0 });
    ls.u += 1; ls.lastAt = now;
    save(all);
  }

  return { MIN_FAVOR: MIN_FAVOR, ABS_MS: ABS_MS, DIGEST_MS: DIGEST_MS, LETTER_ABS_MS: LETTER_ABS_MS,
    enabled: enabled, setEnabled: setEnabled, isQuiet: isQuiet, dayStr: dayStr,
    openAbsence: openAbsence, eligibility: eligibility, markSent: markSent,
    markSkipped: markSkipped, markAnswered: markAnswered,
    digestDue: digestDue, markDigest: markDigest,
    lettersEligible: lettersEligible, markLetterSent: markLetterSent, _load: load };
})();

/* RP_LETTERS — 离线生活 + 来信信箱（2026-12-17 施工单①，纯规则零 LLM）。
 * 玩家离开一段时间回来，信箱里躺着 1-3 条缺席片段/便笺：按缺席天数取样几个
 * 时辰，用 RP_LIFESIM.whereIs 判"那会儿多半在哪、在做什么"，有羁绊簿旧事时
 * 带一句；生成纯确定、不耗 LLM、不编造新事件。只做单聊；不做系统推送。
 * 门控一律问 RP_AMBIENT.lettersEligible（关系门/退避/静默时段/总开关），
 * 模板遵守 ambient.js 的话术红线：不内疚、不 FOMO、不挽留。 */
var RP_LETTERS = (function () {
  "use strict";

  var KEY = "nd_letters_v1";
  var MAX_PER_CHAT = 24;    /* 每个聊天键的条数上限（落盘体积有界） */
  var MAX_UNREAD = 9;       /* 未读上限：超出上限的旧未读降级为已读（不删信，只收角标） */

  function load() { try { var v = JSON.parse(localStorage.getItem(KEY) || "{}"); return (v && typeof v === "object") ? v : {}; } catch (e) { return {}; } }
  function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); return true; } catch (e) { console.warn('[fusheng]', e && e.message || e); return false; } }
  function bucket(all, chatKey) {
    all.chats = all.chats || {};
    var b = all.chats[chatKey];
    if (!b || !Array.isArray(b.list)) b = all.chats[chatKey] = { list: [] };
    return b;
  }
  function list(chatKey) { return bucket(load(), chatKey).list.slice(); }
  function unread(chatKey) {
    var n = 0;
    list(chatKey).forEach(function (x) { if (!x.read && !x.accepted) n += 1; });
    return n;
  }
  function find(chatKey, id) {
    var got = null;
    list(chatKey).forEach(function (x) { if (!got && x.id === id) got = x; });
    return got;
  }
  function markRead(chatKey, id) {
    var all = load();
    var b = bucket(all, chatKey);
    var hit = false;
    b.list.forEach(function (x) { if (x.id === id && !x.read) { x.read = true; hit = true; } });
    return hit ? save(all) : false;
  }
  function markAccepted(chatKey, id) {
    var all = load();
    var b = bucket(all, chatKey);
    var hit = false;
    b.list.forEach(function (x) { if (x.id === id) { x.read = true; x.accepted = true; hit = true; } });
    return hit ? save(all) : false;
  }
  /* 入信箱：items 按时间正序（旧->新）；显示新在前；条数/未读双上限 */
  function add(chatKey, items) {
    if (!chatKey || !items || !items.length) return 0;
    var all = load();
    var b = bucket(all, chatKey);
    b.list = items.slice().reverse().concat(b.list);
    if (b.list.length > MAX_PER_CHAT) b.list = b.list.slice(0, MAX_PER_CHAT);
    var seen = 0;
    for (var i = 0; i < b.list.length; i++) {
      var x = b.list[i];
      if (x.accepted || x.read) continue;
      seen += 1;
      if (seen > MAX_UNREAD) x.read = true;
    }
    save(all);
    return items.length;
  }

  /* ---- 时辰与日程：优先用 RP_LIFESIM，独立加载时给同边界兜底 ---- */
  function daypartAt(ts) {
    var h = new Date(ts).getHours();
    if (typeof RP_LIFESIM !== "undefined" && RP_LIFESIM.daypartOfMinutes) return RP_LIFESIM.daypartOfMinutes(h * 60);
    if (h >= 5 && h < 7) return "清晨";
    if (h >= 7 && h < 11) return "上午";
    if (h >= 11 && h < 13) return "正午";
    if (h >= 13 && h < 17) return "下午";
    if (h >= 17 && h < 19) return "黄昏";
    if (h >= 19 && h < 23) return "夜晚";
    return "深夜";
  }
  function whereAt(name, identity, daypart) {
    if (typeof RP_LIFESIM !== "undefined" && RP_LIFESIM.whereIs) return RP_LIFESIM.whereIs(name, identity, daypart);
    return { place: "家中", act: "忙着自己的事", daypart: daypart };
  }

  /* plan 纯函数（无存储副作用，测试直测）：按缺席时长决定 1-3 条，
   * 在缺席窗口里等距取时辰，每条一个生活片段；有羁绊旧事时末条带一句。
   * 模板只陈述日程与旧事，不催不怨（话术红线见模块头）。 */
  function plan(o) {
    o = o || {};
    var abs = Math.max(0, o.absenceMs || 0);
    var now = o.now || Date.now();
    var name = String(o.name || "TA");
    var bonds = o.bonds || [];
    var count = 1 + (abs >= 18 * 3600 * 1000 ? 1 : 0) + (abs >= 36 * 3600 * 1000 ? 1 : 0);
    var out = [];
    for (var i = 0; i < count; i++) {
      var ts = now - abs + Math.round(abs * (i + 1) / (count + 1));
      var dp = daypartAt(ts);
      var w = whereAt(name, o.identity || "", dp);
      var bond = (bonds.length && i === count - 1) ? bonds[bonds.length - 1 - (i % bonds.length)] : null;
      var text, kind = "life";
      if (bond) {
        kind = "bond";
        var bk = bond.kind ? "「" + bond.kind + "」" : "";
        text = dp + "，在" + w.place + "看见" + name + "，" + w.act + "。记起你与" + name + "之间"
          + bk + "的旧事：" + String(bond.text || "") + "。";
      } else if (i % 2 === 0) {
        text = dp + "，" + name + "在" + w.place + "，" + w.act + "。";
      } else {
        text = name + "托人带了张便笺：这些天在" + w.place + "，" + w.act + "，一切照旧，不必挂心。";
      }
      out.push({ id: "L" + ts.toString(36) + "-" + i, ts: ts, name: name,
        daypart: dp, place: w.place, act: w.act, kind: kind, text: text,
        read: false, accepted: false });
    }
    return out;
  }

  /* 打开单聊时调用：过 RP_AMBIENT 门 -> 生成 -> 入信箱 -> 记退避 */
  function onOpen(chatKey, runId, name, now, favor, absenceMs) {
    if (!chatKey || !name) return 0;
    if (typeof RP_AMBIENT === "undefined") return 0;
    var charKey = (runId || "") + "|" + name;
    var el = RP_AMBIENT.lettersEligible(chatKey, charKey, now, favor, absenceMs);
    if (!el.ok) return 0;
    var identity = "";
    try {
      if (typeof RP !== "undefined" && RP.findCard) {
        var c = RP.findCard(runId, name);
        identity = (c && c.fields && (c.fields.core_identity || c.fields.identity)) || "";
      }
    } catch (e) { console.warn('[fusheng]', e && e.message || e); }
    var bonds = [];
    try { if (typeof RP_BONDS !== "undefined" && RP_BONDS.forChar) bonds = RP_BONDS.forChar(runId, name).slice(-3); }
    catch (e) { console.warn('[fusheng]', e && e.message || e); }
    var n = add(chatKey, plan({ name: name, identity: identity, absenceMs: absenceMs, now: now, bonds: bonds }));
    if (n) { RP_AMBIENT.markLetterSent(charKey, now); if (typeof updateBadge === "function") updateBadge(); }
    return n;
  }

  /* ---------- 界面：顶栏信封 + 未读数 / 信箱面板 / 收下转开场 ---------- */
  var ICON_MAIL = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2"></rect><path d="M3.5 7l8.5 6 8.5-6"></path></svg>';

  function chatKeyNow() {
    try { if (typeof chatHistKey === "function") return chatHistKey(); } catch (e) { console.warn('[fusheng]', e && e.message || e); }
    try { if (typeof CHAT !== "undefined" && CHAT && CHAT.runId && CHAT.name) return CHAT.runId + "|" + CHAT.name; }
    catch (e) { console.warn('[fusheng]', e && e.message || e); }
    return "";
  }
  function updateBadge() {
    if (typeof document === "undefined" || !document.getElementById) return;
    var b = document.getElementById("letters_badge");
    if (!b) return;
    var k = chatKeyNow();
    var n = k ? unread(k) : 0;
    b.textContent = n > 9 ? "9+" : String(n);
    b.style.display = n ? "inline-flex" : "none";
    var btn = document.getElementById("letters_btn");
    if (btn) { if (n) btn.classList.add("hasunread"); else btn.classList.remove("hasunread"); }
  }
  /* 进单聊后调用：迟创建按钮自己看当前模式；群聊/穿越不放入口 */
  function mountHead() {
    if (typeof document === "undefined" || !document.getElementById) return;
    try {
      var head = document.getElementById("chathead");
      if (!head) return;
      var mode = "single";
      try { if (typeof CHAT !== "undefined" && CHAT && CHAT.mode) mode = CHAT.mode; } catch (e) { console.warn('[fusheng]', e && e.message || e); }
      var btn = document.getElementById("letters_btn");
      if (mode === "group" || mode === "traverse") { if (btn && btn.parentNode) btn.parentNode.removeChild(btn); return; }
      if (!btn) {
        btn = document.createElement("button");
        btn.id = "letters_btn";
        btn.className = "menubtn ltbtn";
        btn.title = "来信信箱";
        btn.setAttribute("aria-label", "来信信箱");
        var ic = document.createElement("span");
        ic.className = "ltic";
        ic.innerHTML = ICON_MAIL;
        btn.appendChild(ic);
        var bg = document.createElement("span");
        bg.id = "letters_badge";
        bg.className = "ltbadge";
        btn.appendChild(bg);
        btn.addEventListener("click", function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); openSheet(); });
        var menu = null;
        var kids = head.children || [];
        for (var i = 0; i < kids.length; i++) {
          if (kids[i] && kids[i].className && String(kids[i].className).indexOf("menubtn") >= 0 && kids[i].title === "菜单") { menu = kids[i]; break; }
        }
        if (menu && head.insertBefore) head.insertBefore(btn, menu); else head.appendChild(btn);
      }
      updateBadge();
    } catch (e) { console.warn('[fusheng]', e && e.message || e); }
  }
  function closeSheet() {
    try { var d = document.getElementById("lettersheetsheet"); if (d && d.remove) d.remove(); }
    catch (e) { console.warn('[fusheng]', e && e.message || e); }
  }
  function fmtTime(ts) {
    try {
      var d = new Date(ts);
      return (d.getMonth() + 1) + "-" + d.getDate() + " " + (d.getHours() < 10 ? "0" : "") + d.getHours() + ":" + (d.getMinutes() < 10 ? "0" : "") + d.getMinutes();
    } catch (e) { return ""; }
  }
  /* 信箱面板：复用送礼单 .giftsheet 样式；所有文本走 textContent，不拼 HTML。 */
  function openSheet() {
    if (typeof document === "undefined" || !document.createElement) return false;
    var k = chatKeyNow();
    if (!k) return false;
    closeSheet();
    var d = document.createElement("div");
    d.id = "lettersheetsheet"; d.className = "giftsheet";
    d.onclick = function (ev) { if (ev.target === d) closeSheet(); };
    var p = document.createElement("div");
    p.className = "gs-panel";
    var t = document.createElement("div");
    t.className = "gs-title";
    var items = list(k);
    t.textContent = items.length ? ("✉ 来信（" + unread(k) + " 封未读 / 共 " + items.length + " 封）") : "✉ 来信";
    p.appendChild(t);
    if (!items.length) {
      var e0 = document.createElement("div");
      e0.className = "meta"; e0.textContent = "信箱还是空的。离开一段时间再回来，会有生活的片段留在这里。";
      p.appendChild(e0);
    }
    items.forEach(function (it) {
      var row = document.createElement("div");
      row.className = "gs-item ltitem" + (!it.read && !it.accepted ? " unread" : "");
      var body = document.createElement("div");
      body.className = "ltbody";
      var head = document.createElement("div");
      head.className = "lthead";
      head.textContent = (it.accepted ? "已收下 · " : (!it.read ? "未读 · " : "")) + (it.kind === "bond" ? "旧事便笺" : "生活片段") + " · " + it.daypart;
      var txt = document.createElement("div");
      txt.className = "lttext"; txt.textContent = String(it.text || "");
      var foot = document.createElement("div");
      foot.className = "ltfoot";
      var when = document.createElement("span");
      when.className = "meta"; when.textContent = fmtTime(it.ts);
      foot.appendChild(when);
      if (!it.accepted) {
        var b1 = document.createElement("button");
        b1.type = "button"; b1.className = "btn ghost sm"; b1.textContent = "收下";
        b1.onclick = function () { acceptLetter(it.id); };
        foot.appendChild(b1);
      }
      body.appendChild(head); body.appendChild(txt); body.appendChild(foot);
      row.appendChild(body);
      p.appendChild(row);
      markRead(k, it.id);
    });
    var x = document.createElement("button");
    x.type = "button"; x.className = "gs-cancel"; x.textContent = "收起来";
    x.onclick = closeSheet;
    p.appendChild(x);
    d.appendChild(p);
    var host = document.getElementById("view") || document.body;
    host.appendChild(d);
    updateBadge();
    return true;
  }
  /* 收下：把这封便笺转成当前对话的开场（历史为空时就是开场白）。 */
  function acceptLetter(id) {
    var k = chatKeyNow();
    if (!k) return false;
    var it = find(k, id);
    if (!it) return false;
    if(it.accepted) return true;
    var h = null;
    try { h = (typeof getHist === "function") ? getHist(k) : null; }
    catch (e) { return false; }   /* 读失败宁可不动历史，也不覆盖 */
    if (!h) return false;
    var msg = { role: "assistant", content: String(it.text || ""), ts: Date.now(),
      letter: { id: it.id, kind: it.kind, daypart: it.daypart, place: it.place } };
    try { if (typeof nextMsgId === "function") msg.mid = nextMsgId(); } catch (e) { console.warn('[fusheng]', e && e.message || e); }
    if (!h.length) msg.letterOpening = true;
    var exists = h.some(function(m){ return m && m.letter && m.letter.id === it.id; });
    if(!exists){
      h = h.slice(); h.push(msg);
      var saved = null;
      try { saved = (typeof saveHist === "function") ? saveHist(k, h) : null; }
      catch (e) { console.warn('[fusheng]', e && e.message || e); return false; }
      if (!saved || saved.durableSaved !== true) return false;
    }
    if(!markAccepted(k, it.id)){
      try{ if(typeof rpToast === 'function') rpToast('来信已放入聊天，但收下标记保存失败，请重试'); }catch(e){}
      return false;
    }
    try { if (typeof CHAT !== "undefined" && CHAT && CHAT.runId && CHAT.name && typeof RP_AMBIENT !== "undefined")
      RP_AMBIENT.markAnswered(CHAT.runId + "|" + CHAT.name); }
    catch (e) { console.warn('[fusheng]', e && e.message || e); }
    closeSheet();
    updateBadge();
    try { if (typeof renderChat === "function") renderChat(true); }
    catch (e) { console.warn('[fusheng]', e && e.message || e); }
    return true;
  }

  return { KEY: KEY, MAX_PER_CHAT: MAX_PER_CHAT, MAX_UNREAD: MAX_UNREAD,
    list: list, unread: unread, add: add, plan: plan, onOpen: onOpen,
    markRead: markRead, markAccepted: markAccepted, find: find,
    mountHead: mountHead, updateBadge: updateBadge,
    openSheet: openSheet, closeSheet: closeSheet, acceptLetter: acceptLetter, _load: load };
})();
if (typeof RP_AMBIENT !== "undefined") RP_AMBIENT.LETTERS = RP_LETTERS;

if (typeof module !== "undefined" && module.exports) { module.exports = RP_AMBIENT; }
