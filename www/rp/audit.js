"use strict";
/* rp/audit.js — 原著自洽审计的 App 侧消费（2026-12-02，四期后增补）：
 * 管线离线审出的「矛盾台账 + 裁定口径」与「称谓矩阵」在这里变成
 * 提示词里的一行行约束：走剧本时导演遵循裁定口径（书里两处说法
 * 不一时按裁定走，不临场摇摆）；称谓按矩阵来（谁管谁叫什么），
 * 这是 RP 最出戏的错误源，预防优先于事后验货。
 * 数据文件 www/data/consistency_<run>.js / appellations_<run>.js
 * 由管线产物注入，未生成时静默无行（旧书零变化）。 */
(function () {
  const _cache = {};

  function loadScript(src) {
    return new Promise((res) => {
      const s = document.createElement("script");
      s.src = src; s.onload = () => res(true); s.onerror = () => res(false);
      document.head.appendChild(s);
    });
  }

  function ensure(runId) {
    if (!runId) return Promise.resolve(false);
    if (!_cache[runId]) {
      _cache[runId] = (async () => {
        const c = await loadScript("data/consistency_" + runId + ".js");
        const a = await loadScript("data/appellations_" + runId + ".js");
        return c || a;
      })();
    }
    return _cache[runId];
  }

  function cons(runId) {
    return (typeof window !== "undefined" && window["__CONSISTENCY_" + runId]) || null;
  }
  function apps(runId) {
    return (typeof window !== "undefined" && window["__APPELLATIONS_" + runId]) || [];
  }

  /* 裁定口径行：只收录有裁定的条目；hard 是硬约束，其余为口径提示 */
  function rulingLines(runId, names, cap) {
    const doc = cons(runId);
    if (!doc || !Array.isArray(doc.contradictions)) return [];
    const want = new Set(names || []);
    const out = [];
    doc.contradictions.forEach((c) => {
      if (!c || !c.ruling) return;
      if (c.disposition === "benign" || c.disposition === "padding") return;
      if (want.size && !want.has(c.subject)) return;
      const tag = c.disposition === "hard" ? "【口径裁定】" : "【口径提示】";
      out.push(tag + c.subject + "：" + c.ruling);
    });
    return out.slice(0, cap || 2);
  }

  /* 称谓行：给定说话人集合，列他们对他人的称呼（去重、封顶） */
  function appellationLines(runId, speakers, cap) {
    const list = apps(runId);
    if (!list.length) return [];
    const want = new Set(speakers || []);
    const seen = new Set(), out = [];
    list.forEach((e) => {
      if (!e || (want.size && !want.has(e.speaker))) return;
      const k = e.speaker + ">" + e.addressee + ">" + e.term;
      if (seen.has(k)) return;
      seen.add(k);
      out.push("称谓：" + e.speaker + "称" + e.addressee + "为「" + e.term + "」");
    });
    return out.slice(0, cap || 3);
  }

  window.RP_AUDIT = { ensure, rulingLines, appellationLines, _cons: cons, _apps: apps };
})();
