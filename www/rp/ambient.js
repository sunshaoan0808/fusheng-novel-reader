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

  function load() { try { var v = JSON.parse(localStorage.getItem(KEY) || "{}"); return (v && typeof v === "object") ? v : {}; } catch (e) { return {}; } }
  function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { console.warn('[fusheng]', e && e.message || e); } }
  function enabled() { try { return localStorage.getItem("nd_ambient_off") !== "1"; } catch (e) { return true; } }
  function setEnabled(on) { try { if (on) localStorage.removeItem("nd_ambient_off"); else localStorage.setItem("nd_ambient_off", "1"); } catch (e) { console.warn('[fusheng]', e && e.message || e); } }
  function dayStr(ts) { var d = new Date(ts); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
  function isQuiet(ts) { var h = new Date(ts).getHours(); return h >= 23 || h < 8; }

  /* 打开聊天时调用：返回距上次打开的缺席时长（ms），并更新打开时间 */
  function openAbsence(chatKey, now) {
    var all = load();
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
    all.chars = all.chars || {};
    var cs = all.chars[charKey] || (all.chars[charKey] = { u: 0, lastAt: 0 });
    cs.u += 1; cs.lastAt = now;
    all.lastDay = dayStr(now);
    save(all);
  }
  function markSkipped(charKey, now) {
    var all = load();
    all.chars = all.chars || {};
    var cs = all.chars[charKey] || (all.chars[charKey] = { u: 0, lastAt: 0 });
    cs.lastAt = now;
    save(all);
  }
  function markAnswered(charKey) {
    var all = load();
    all.chars = all.chars || {};
    if (all.chars[charKey]) { all.chars[charKey].u = 0; save(all); }
  }
  function digestDue(chatKey, now, absenceMs) {
    if (absenceMs < DIGEST_MS) return false;
    var all = load();
    var last = (all.digests || {})[chatKey] || 0;
    return now - last >= DIGEST_MS;
  }
  function markDigest(chatKey, now) {
    var all = load();
    all.digests = all.digests || {};
    all.digests[chatKey] = now;
    save(all);
  }

  return { MIN_FAVOR: MIN_FAVOR, ABS_MS: ABS_MS, DIGEST_MS: DIGEST_MS,
    enabled: enabled, setEnabled: setEnabled, isQuiet: isQuiet, dayStr: dayStr,
    openAbsence: openAbsence, eligibility: eligibility, markSent: markSent,
    markSkipped: markSkipped, markAnswered: markAnswered,
    digestDue: digestDue, markDigest: markDigest, _load: load };
})();

if (typeof module !== "undefined" && module.exports) { module.exports = RP_AMBIENT; }
