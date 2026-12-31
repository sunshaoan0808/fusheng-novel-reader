/* RP_WIRING：Tier 1 模块接线层（浮生自有集成代码）。
 * 把 beats/zonestore/status/action/onturn/art/cg/check/diary/scene/system 十一个纯逻辑模块
 * 接进单聊主路径：一轮回复落地后由 onturn 编排结算——zonestore 解析结构化状态区块，
 * status 结算好感、scene 更新场景、cg 解锁图鉴、diary 记大事、art 按剧本行驱动立绘状态，
 * system 通知中心汇集本轮系统消息。任何一步失败都被编排器隔离，不影响正文。
 * 无区块的回复原样透传，行为与接线前一致。
 */
var RP_WIRING = (function () {
  "use strict";

  function gf(name) {
    return typeof globalThis !== "undefined" && typeof globalThis[name] === "function"
      ? globalThis[name] : null;
  }
  function loadJSON(key, fallback) {
    try {
      if (typeof localStorage === "undefined") return fallback;
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function saveJSON(key, val) {
    try {
      if (typeof localStorage === "undefined") return false;
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (e) { console.warn('[fusheng]', e && e.message || e); return false; }
  }
  function loadStrict(key) {
    var raw = localStorage.getItem(key);
    if(raw == null) return {};
    var all = JSON.parse(raw);
    if(!all || typeof all !== "object" || Array.isArray(all)) throw new Error("invalid snapshot");
    return all;
  }
  var lastStageFocus = null;
  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function isEnabled() {
    try {
      if (typeof localStorage === "undefined") return true;
      return localStorage.getItem("rp_wiring_enabled") !== "0";
    } catch (e) { return true; }
  }
  function setEnabled(on) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("rp_wiring_enabled", on ? "1" : "0");
      }
    } catch (e) { console.warn('[fusheng]', e && e.message || e); }
  }

  /* ---------- 实例 ---------- */
  var createZoneStore = gf("createZoneStore");
  var createFavorEngine = gf("createFavorEngine");
  var createTurnOrchestrator = gf("createTurnOrchestrator");
  var createActionManager = gf("createActionManager");
  var createArtStage = gf("createArtStage");
  var createCgGallery = gf("createCgGallery");
  var createCheck = gf("createCheck");
  var createDiary = gf("createDiary");
  var createSceneManager = gf("createSceneManager");
  var createNotificationCenter = gf("createNotificationCenter");
  var BEATS = (typeof globalThis !== "undefined" && globalThis.RP_BEATS) ||
    (typeof RP_BEATS !== "undefined" ? RP_BEATS : null);

  var ZONE_NAMES = ["status", "scene", "cg", "diary", "actions", "check"];
  var store = null;
  if (createZoneStore) {
    store = createZoneStore();
    store.declare("status", { kind: "data" });
    store.declare("scene", { kind: "data" });
    store.declare("cg", { kind: "text" });
    store.declare("diary", { kind: "text" });
    store.declare("actions", { kind: "list" });
    store.declare("check", { kind: "data" });
  }

  var RP_ADJ = (typeof globalThis !== "undefined" && globalThis.RP_ADJUDICATE) ||
    (typeof RP_ADJUDICATE !== "undefined" ? RP_ADJUDICATE : null);
  var favorEngines = new Map();
  var FAVOR_STORAGE_KEY = "rp_wire_favor_v1";
  var ADJ_STORAGE_KEY = "rp_adjudicate_v1";
  var ledgers = new Map();
  function ledgerFor(key) {
    if (!RP_ADJ) return null;
    if (!ledgers.has(key)) {
      var led = RP_ADJ.createLedger();
      var all = loadJSON(ADJ_STORAGE_KEY, {});
      var favor = loadJSON(FAVOR_STORAGE_KEY, {});
      var saved = favor[key] && favor[key].__ledger || all[key];
      if (saved) { try { led.restore(saved); } catch (e) { console.warn('[fusheng]', e && e.message || e); } }
      ledgers.set(key, led);
    }
    return ledgers.get(key);
  }
  function persistLedger(key) {
    var led = ledgers.get(key);
    if (!led) return;
    var all = loadJSON(ADJ_STORAGE_KEY, {});
    all[key] = led.snapshot();
    saveJSON(ADJ_STORAGE_KEY, all);
    if(favorEngines.has(key)) persistFavor(key);
  }
  function favorEngineFor(key) {
    if (!favorEngines.has(key)) {
      var engine = createFavorEngine();
      var all = loadJSON(FAVOR_STORAGE_KEY, {});
      if (all && all[key]) {
        try { engine.restore(all[key]); } catch (e) { console.warn('[fusheng]', e && e.message || e); }
      }
      favorEngines.set(key, engine);
    }
    return favorEngines.get(key);
  }
  function persistFavor(key) {
    try {
      var all = loadStrict(FAVOR_STORAGE_KEY), old = all[key] || {};
      var snap = favorEngines.get(key).snapshot();
      if(old.__operations) snap.__operations = old.__operations;
      if(ledgers.has(key)) snap.__ledger = ledgers.get(key).snapshot();
      else if(old.__ledger) snap.__ledger = old.__ledger;
      all[key] = snap;
      localStorage.setItem(FAVOR_STORAGE_KEY, JSON.stringify(all));
      return true;
    } catch(e){ return false; }
  }

  var sceneMgr = createSceneManager ? createSceneManager() : null;
  var gallery = createCgGallery ? createCgGallery() : null;
  var CG_STORAGE_KEY = "rp_wire_cg_v1";
  if (gallery) {
    var savedCgRaw = null;
    try{ savedCgRaw = localStorage.getItem(CG_STORAGE_KEY); }catch(e){ savedCgRaw = null; }
    var savedCg = null;
    if(savedCgRaw){ try{ savedCg = JSON.parse(savedCgRaw); }catch(e){ console.warn('[fusheng] damaged CG index preserved'); } }
    if (savedCg && Array.isArray(savedCg.unlocked)) {
      savedCg.unlocked.forEach(function (id) {
        gallery.register({ id: id, title: id, art: "cg:" + id });
      });
      gallery.restore(savedCg);
    }
  }
  var diaryLog = createDiary ? createDiary() : null;
  var DIARY_STORAGE_KEY = "rp_wire_diary_v1";
  if (diaryLog) {
    var savedDiary = loadJSON(DIARY_STORAGE_KEY, null);
    if (savedDiary) {
      try { diaryLog.restore(savedDiary); } catch (e) { console.warn('[fusheng]', e && e.message || e); }
    }
  }
  var notices = createNotificationCenter ? createNotificationCenter() : null;
  var stage = createArtStage ? createArtStage() : null;
  var actionMgr = createActionManager ? createActionManager() : null;
  var checker = createCheck ? createCheck() : null;

  /* ---------- 区块抽取 ---------- */
  var ZONE_HINT = /<(status|scene|cg|diary|actions|check)[\s>]/;
  function extractZones(text) {
    var found = {};
    var clean = text;
    ZONE_NAMES.forEach(function (z) {
      var re = new RegExp("<" + z + ">([\\s\\S]*?)</" + z + ">", "g");
      var m, last = null;
      while ((m = re.exec(text)) !== null) { last = m[1]; }
      if (last !== null) found[z] = last;
      clean = clean.replace(re, "");
    });
    return { found: found, clean: clean };
  }

  /* ---------- 结算步骤（onturn 编排，失败隔离） ---------- */
  var orchestrator = createTurnOrchestrator ? createTurnOrchestrator() : null;
  if (orchestrator) {
    orchestrator.register("zones", function (ctx) {
      var ex = extractZones(ctx.rawText);
      ctx.zonesRaw = ex.found;
      ctx.zones = {};
      ctx.cleanText = Object.keys(ex.found).length
        ? ex.clean.replace(/\n{3,}/g, "\n\n").trim()
        : ctx.rawText;
      if (store) {
        store.begin();
        Object.keys(ex.found).forEach(function (z) {
          store.feed(z, "<" + z + ">" + ex.found[z] + "</" + z + ">");
          var v = store.get(z);
          if (v !== undefined) ctx.zones[z] = v;
        });
      }
      return Object.keys(ex.found);
    });

    orchestrator.register("favorRevert", function (ctx) {
      if (!createFavorEngine || !Array.isArray(ctx.revertFavor) || !ctx.revertFavor.length) return 0;
      var key = (ctx.runId || "") + "|" + (ctx.name || "");
      var engine = favorEngineFor(key);
      var reverted = 0;
      ctx.revertFavor.forEach(function (prev) {
        if (!prev || typeof prev.name !== "string") return;
        var before = (typeof prev.total === "number" ? prev.total : 0) - (typeof prev.delta === "number" ? prev.delta : 0);
        var patch = {};
        patch[prev.name + "好感"] = String(before);
        var res = engine.applyStatus(patch, {});
        if (res.changes && res.changes.length) reverted++;
      });
      if (reverted) persistFavor(key);
      return reverted;
    });

    orchestrator.register("favor", function (ctx) {
      ctx.favorChanges = [];
      if (ctx.skipFavor) return 0;
      if (!createFavorEngine || !ctx.zones.status) return 0;
      var key = (ctx.runId || "") + "|" + (ctx.name || "");
      var engine = favorEngineFor(key);
      var zoneStatus = ctx.zones.status;
      if (RP_ADJ) {
        var led = ledgerFor(key);
        zoneStatus = RP_ADJ.sanitizeZone(zoneStatus, {
          defaultTarget: ctx.name || undefined,
          favorOf: function (n) { return engine.favorOf(n); },
          ledger: led,
          auditScope: key,
          transcript: [ctx.userText || "", ctx.cleanText || ""].filter(Boolean).join("\n"),
          requireEvidence: !!ctx.requireEvidence
        });
        persistLedger(key);
      }
      var res = engine.applyStatus(zoneStatus, { defaultTarget: ctx.name || undefined });
      ctx.favorChanges = res.changes || [];
      ctx.favorChanges.forEach(function (ch) {
        if (notices) {
          notices.post({
            kind: "favor",
            text: ch.name + " 好感 " + (ch.delta > 0 ? "+" + ch.delta : String(ch.delta)) + "（" + (RP_ADJ ? RP_ADJ.stageName(ch.total) : "当前 " + ch.total) + "）",
            priority: 1
          });
        }
      });
      if (ctx.favorChanges.length) persistFavor(key);
      /* ⑦ 好感大幅变动（|Δ|≥5）同步成坊间传闻（只记最近 3 条，文案优先） */
      var _rep = (typeof globalThis !== "undefined" && globalThis.RP_REPUTATION) || null;
      if (_rep && typeof _rep.syncFavorRumor === "function" && ctx.favorChanges.length) {
        var _repKey = _rep.chatKeyOf(ctx.runId || "", ctx.name || "");
        ctx.favorChanges.forEach(function (ch) {
          try { _rep.syncFavorRumor(_repKey, ch.name, ch.delta, ch.total); }
          catch (e) { console.warn('[fusheng]', e && e.message || e); }
        });
      }
      return ctx.favorChanges.length;
    });

    var WS_WEATHER = { 0: "clear", 1: "cloudy", 2: "cloudy", 3: "rain", 4: "snow", 5: "fog", 6: "storm" };
    orchestrator.register("scene", function (ctx) {
      if (!sceneMgr) return null;
      var s = ctx.zones.scene || {};
      var loc = s["地点"];
      var period = s["时段"];
      var weather = s["天气"];
      /* 双轨合流：worldsim 的 ⟦地点=…⟧/⟦天气=…⟧ 标记作为缺省来源，区块优先 */
      var WS = typeof globalThis !== "undefined" ? globalThis.RP_WORLDSIM : null;
      if (WS && typeof WS.parseMarkers === "function") {
        var mk = WS.parseMarkers(ctx.rawText);
        if (mk) {
          if ((typeof loc !== "string" || !loc.trim()) && typeof mk.place === "string" && mk.place) loc = mk.place;
          if (typeof weather !== "string" && mk.weather != null && WS_WEATHER[mk.weather]) weather = WS_WEATHER[mk.weather];
        }
      }
      var touched = false;
      if (typeof loc === "string" && loc.trim()) {
        var zid = "zone:" + loc.trim();
        sceneMgr.defineLocation(zid, { name: loc.trim(), backgrounds: { default: "zonebg:" + loc.trim() } });
        sceneMgr.enter(zid);
        touched = true;
      }
      if (typeof period === "string" && sceneMgr.setTime(period.trim())) touched = true;
      if (typeof weather === "string" && sceneMgr.setWeather(weather.trim())) touched = true;
      if (touched) ctx.sceneState = sceneMgr.state();
      return touched ? ctx.sceneState : null;
    });

    orchestrator.register("check", function (ctx) {
      ctx.checkResult = null;
      if (!checker || !ctx.zones.check) return null;
      var z = ctx.zones.check;
      var attr = typeof z["属性"] === "number" ? z["属性"] : parseFloat(z["属性"]);
      if (!isFinite(attr)) return null;
      var diff = typeof z["难度"] === "number" ? z["难度"] : parseFloat(z["难度"]);
      var mod = typeof z["修正"] === "number" ? z["修正"] : parseFloat(z["修正"]);
      var res = checker.check({
        attribute: attr,
        difficulty: isFinite(diff) ? diff : undefined,
        modifier: isFinite(mod) ? mod : undefined
      });
      if (!res) return null;
      ctx.checkResult = res;
      if (notices) {
        var tierText = { critical: "大成功", success: "成功", failure: "失败", fumble: "大失败" }[res.tier] || res.tier;
        notices.post({
          kind: "check",
          text: "判定（属性 " + res.target + "）：掷出 " + res.roll + "，" + tierText,
          priority: 1
        });
      }
      return res;
    });

    orchestrator.register("cg", function (ctx) {
      if (!gallery || typeof ctx.zones.cg !== "string") return false;
      var id = ctx.zones.cg.trim();
      if (!id) return false;
      gallery.register({ id: id, title: id, art: "cg:" + id });
      var beforeCg = gallery.snapshot();
      var first = gallery.unlock(id);
      if (first) {
        if (notices) notices.post({ kind: "cg", text: "解锁新图鉴：" + id, priority: 2 });
        if(!saveJSON(CG_STORAGE_KEY, gallery.snapshot())){
          gallery.restore(beforeCg);
          return false;
        }
      }
      return first;
    });

    orchestrator.register("actions", function (ctx) {
      ctx.pendingActions = null;
      if (!actionMgr || !Array.isArray(ctx.zones.actions) || !ctx.zones.actions.length) return 0;
      ctx.pendingActions = actionMgr.present(ctx.zones.actions);
      return ctx.pendingActions ? ctx.pendingActions.options.length : 0;
    });

    orchestrator.register("diary", function (ctx) {
      if (!diaryLog || typeof ctx.zones.diary !== "string") return 0;
      var body = ctx.zones.diary.trim();
      if (!body) return 0;
      var entry = diaryLog.add({ body: body, category: "story", round: ctx.round });
      if (entry) saveJSON(DIARY_STORAGE_KEY, diaryLog.snapshot());
      return entry ? 1 : 0;
    });

    orchestrator.register("art", function (ctx) {
      ctx.stageChanges = [];
      if (!BEATS || !stage || !ctx.cleanText) return 0;
      var rows = BEATS.parseNarrativeRows(ctx.cleanText);
      var cues = [];
      (rows || []).forEach(function (r) {
        if (r && r["谁"] && r["表情"]) cues.push({ speaker: r["谁"], expression: r["表情"] });
      });
      if (cues.length) {
        /* 未注册的说话人自动建档（占位图 letter），让舞台先有状态；
           之后 defineArt 喂真图会覆盖这份定义 */
        var bySpeaker = {};
        cues.forEach(function (c) { (bySpeaker[c.speaker] = bySpeaker[c.speaker] || []).push(c.expression); });
        Object.keys(bySpeaker).forEach(function (sp) {
          if (stage.resolve(sp) == null) {
            var exprs = { "平静": "letter" };
            bySpeaker[sp].forEach(function (e) { exprs[e] = "letter"; });
            stage.defineCharacter(sp, { expressions: exprs, defaultExpression: "平静" });
          }
        });
        ctx.stageChanges = stage.applyCues(cues);
        if (ctx.stageChanges.length) lastStageFocus = ctx.stageChanges[ctx.stageChanges.length - 1];
      }
      ctx.stageSnapshot = stage.stage();
      return ctx.stageChanges.length;
    });

    orchestrator.register("notices", function (ctx) {
      ctx.notices = notices ? notices.drain() : [];
      return ctx.notices.length;
    });
  }

  /* ---------- 对外 ---------- */
  function passthrough(rawText) {
    return { cleanText: rawText, report: null, favorChanges: [], notices: [], pendingActions: null, sceneState: null, checkResult: null, stageSnapshot: null, sceneCard: null };
  }

  /* 场景模板卡数据（2026-11-23 用户拍板：固定漂亮模板、AI 只填字）：
     从本轮原始回复抽 世界标记/场景区块/大事记，渲染层据此出固定版式卡。 */
  function markersCard(text) {
    var WS = typeof globalThis !== "undefined" ? globalThis.RP_WORLDSIM : null;
    if (!WS || typeof WS.parseMarkers !== "function" || typeof text !== "string") return null;
    var mk = null;
    try { mk = WS.parseMarkers(text); } catch (e) { console.warn('[fusheng]', e && e.message || e); }
    if (!mk) return null;
    var card = null;
    if (mk.timeAdd) { card = card || {}; card.timeAdd = mk.timeAdd; }
    if (mk.place) { card = card || {}; card.place = mk.place; }
    if (mk.weatherName) { card = card || {}; card.weatherName = mk.weatherName; }
    if (mk.present && mk.present.length) { card = card || {}; card.present = mk.present; }
    return card;
  }

  function sceneCardFrom(ctx) {
    var card = markersCard(ctx.rawText) || {};
    var s = ctx.zones && ctx.zones.scene;
    if (s && typeof s === "object") {
      if (typeof s["地点"] === "string" && s["地点"].trim()) card.place = s["地点"].trim();
      if (typeof s["时段"] === "string" && s["时段"].trim()) card.period = s["时段"].trim();
      if (typeof s["天气"] === "string" && s["天气"].trim()) { card.weather = s["天气"].trim(); delete card.weatherName; }
    }
    var dy = ctx.zones && ctx.zones.diary;
    if (typeof dy === "string" && dy.trim()) card.diary = dy.trim();
    return Object.keys(card).length ? card : null;
  }

  function _rules() {
    try { return (typeof RP_RULES !== "undefined") ? RP_RULES : null; } catch (e) { return null; }
  }
  function _emitStateCommit(opts, payload) {
    var R = _rules();
    if (!R || typeof R.emit !== "function") return;
    try { R.emit("state_commit", payload, (opts && (opts.chatId || opts.runId)) || "wiring"); }
    catch (e) { console.warn('[fusheng]', e && e.message || e); }
  }

  /* ---------- RP_SELFCHECK 写作前自检（默认关闭） ----------
   * inline 模式：从最终回复剥离完整闭合的 <rp_check> 块并记录最近解析到
   * nd_rp_selfcheck_last_v1；未闭合/格式错误/无标签一律保留正文原样，只记失败状态。
   * separate 模式走发送入口独立调用，主回复不含 <rp_check>，这里明确不剥离
   * （selfcheckModeInline 仅认 mode==="inline"）。
   * off/缺失/配置损坏时不调用解析、不写 last，行为与接入前完全一致。 */
  function selfcheckModeInline() {
    try {
      if (typeof RP_PROMPT !== "undefined" && RP_PROMPT &&
          typeof RP_PROMPT.loadSelfcheckCfg === "function") {
        var c = RP_PROMPT.loadSelfcheckCfg();
        return !!(c && c.mode === "inline");
      }
    } catch (e) { console.warn("[fusheng]", e && e.message || e); }
    try {
      if (typeof localStorage === "undefined") return false;
      var raw = localStorage.getItem("nd_rp_selfcheck_cfg_v1");
      if (!raw) return false;
      var cfg = JSON.parse(raw);
      return !!(cfg && typeof cfg === "object" && !Array.isArray(cfg) &&
        cfg.mode === "inline" && cfg.preset && typeof cfg.preset === "object" &&
        !Array.isArray(cfg.preset) && Array.isArray(cfg.preset.questions));
    } catch (e) { return false; }
  }
  function cleanSelfcheckReply(rawText) {
    if (typeof rawText !== "string" || !selfcheckModeInline())
      return { text: rawText, changed: false };
    var SC = null;
    try {
      SC = (typeof globalThis !== "undefined" && globalThis.RP_SELFCHECK) ||
        (typeof RP_SELFCHECK !== "undefined" ? RP_SELFCHECK : null);
    } catch (e) { SC = null; }
    if (!SC || typeof SC.parseCheckBlock !== "function" ||
        typeof SC.stripCheckBlock !== "function")
      return { text: rawText, changed: false };
    var at = Date.now();
    var last = null;
    var out = rawText;
    try {
      var stripped = SC.stripCheckBlock(rawText);
      var parsed = SC.parseCheckBlock(rawText);
      var perrs = (parsed && Array.isArray(parsed.errors)) ? parsed.errors : [];
      var ok = !!(stripped && stripped.error === "" && stripped.removed > 0 &&
        parsed && perrs.length === 0);
      if (ok) {
        out = stripped.text;
        last = { ok: true, items: Array.isArray(parsed.items) ? parsed.items : [], at: at };
      } else {
        var err = (stripped && stripped.error) ||
          (perrs.length ? perrs.join(";") : (parsed ? "parse-failed" : "missing-rp-check"));
        last = { ok: false, error: String(err), items: [], at: at };
      }
    } catch (e) {
      last = { ok: false, error: String((e && e.message) || "selfcheck-error"), items: [], at: at };
    }
    try {
      if (typeof localStorage !== "undefined")
        localStorage.setItem("nd_rp_selfcheck_last_v1", JSON.stringify(last));
    } catch (e) { console.warn("[fusheng]", e && e.message || e); }
    return { text: out, changed: out !== rawText, last: last };
  }

  function settleReply(rawText, opts) {
    opts = opts || {};
    /* 可选写作前自检：只在 inline 模式剥离；关闭模式零变化。剥离后正文继续走
     * 原有区块/标签/变量/OOC 等逻辑，返回值 cleanText 与落盘历史都不含 <rp_check>。 */
    try {
      var __scRes = cleanSelfcheckReply(rawText);
      if (__scRes && __scRes.changed) rawText = __scRes.text;
    } catch (e) { console.warn("[fusheng]", e && e.message || e); }
    /* 背景音乐自适应选曲隐藏块：只剥离完整闭合的 <fsbgm-data>…</fsbgm-data>，
     * 不写聊天正文、不把块落历史；选曲作为返回值 bgmChoice 交给 chat.js 派发事件。
     * 模块/函数缺失或回复里没有块时零变化。 */
    var __bgmChanged = false;
    var __bgmChoice = null;
    try {
      var __BA = null;
      try {
        __BA = (typeof globalThis !== "undefined" && globalThis.RP_BGM_AUTO) ||
          (typeof RP_BGM_AUTO !== "undefined" ? RP_BGM_AUTO : null);
      } catch (_ba) { __BA = null; }
      if (__BA && typeof __BA.stripBlock === "function" && typeof rawText === "string") {
        var __bgmRaw = rawText;
        var __bgmStripped = __BA.stripBlock(__bgmRaw);
        if (__bgmStripped && __bgmStripped.changed) {
          __bgmChanged = true;
          rawText = __bgmStripped.text;
          if (typeof __BA.parseBlock === "function") {
            var __bgmParsed = __BA.parseBlock(__bgmRaw);
            var __bgmSel = __bgmParsed && __bgmParsed.selection;
            if (__bgmSel && __bgmSel.title) {
              __bgmChoice = {
                title: String(__bgmSel.title),
                artist: String(__bgmSel.artist || "")
              };
              var __bgmScope = "";
              try {
                var __ck = (typeof chatKey === "function") ? chatKey : null;
                if (__ck) __bgmScope = String(__ck(opts.runId || "", opts.name || "") || "");
                else __bgmScope = String(opts.runId || "") + "|" + String(opts.name || "");
              } catch (_bs) {
                __bgmScope = String(opts.runId || "") + "|" + String(opts.name || "");
              }
              if (__bgmScope) {
                saveJSON("nd_rp_bgm_choice_v1::" + __bgmScope, {
                  title: __bgmChoice.title,
                  artist: __bgmChoice.artist,
                  at: Date.now()
                });
              }
            }
          }
        }
      }
    } catch (e) { console.warn("[fusheng]", e && e.message || e); }
    /* 2026-12-17 酒馆卡变量: <UpdateVariable><JSONPatch> 落盘（独立于结构化状态开关，
       失败静默不打断回复；不含 UpdateVariable 时开销只是一次 regex 未命中）。 */
    var __varNotice = null;
    var __card = null;
    try {
      if (typeof RP !== "undefined" && RP && typeof RP.findCard === "function") __card = RP.findCard(opts.runId || "", opts.name || "");
    } catch (_ec) {}
    var __varSchema = (__card && __card.tavernStructure && __card.tavernStructure.varSchema) || null;
    var __varScope = opts.varScope || "";
    try {
      if (!__varScope && typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.scopeFor === "function") {
        __varScope = RP_VARS.scopeFor(__card, {runId: opts.runId || "", name: opts.name || "",
          chatMode: opts.chatMode || "", members: opts.members, travId: opts.travId || ""});
      }
    } catch (_es) {}
    var __varRejected = [];
    try {
      if (typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.applyReply === "function" && typeof rawText === "string") {
        var __vTranscript = [opts.userText || "", rawText.replace(/<(?:updatevariable|update|status|scene|cg|diary|actions|check)\b[^>]*>[\s\S]*?<\/(?:updatevariable|update|status|scene|cg|diary|actions|check)>/gi, "")].filter(Boolean).join("\n");
        var __ar = RP_VARS.applyReply(rawText, {
          runId: opts.runId || "", name: opts.name || "", scope: __varScope, schema: __varSchema,
          permissions: opts.permissions || (__varSchema && __varSchema.permissions),
          enforcePermissions: opts.enforcePermissions,
          transcript: __vTranscript
        });
        if (__ar && __ar.scope) __varScope = __ar.scope;
        if (__ar && Array.isArray(__ar.rejected) && __ar.rejected.length) __varRejected = __ar.rejected;
        if (__ar && __ar.changed && typeof RP_VARS.routeNotice === "function") {
          var __wb = (__card && __card.worldbook) || null;
          if (__wb) __varNotice = RP_VARS.routeNotice(__ar.vars, __wb, __varScope, opts.runId || "", __varSchema);
        }
      }
    } catch (e) { console.warn("[fusheng]", e && e.message || e); }
    function __withVar(p) {
      if (p) {
        if (__varNotice) { p.notices = (p.notices || []).concat([__varNotice]); }
        if (__varRejected.length) { p.varRejected = __varRejected; }
      }
      return p;
    }
    function __withBgm(p) {
      if (p) {
        p.bgmChanged = !!__bgmChanged;
        p.bgmChoice = __bgmChoice;
      }
      return p;
    }
    if (!isEnabled() || !orchestrator || typeof rawText !== "string" || !ZONE_HINT.test(rawText)) {
      var p0 = passthrough(rawText);
      p0.sceneCard = markersCard(rawText);
      _emitStateCommit(opts, { runId: opts.runId || "", committed: false, favorChanges: 0, notices: 0 });
      return Promise.resolve(__withBgm(__withVar(p0)));
    }
    var ctx = {
      runId: opts.runId || "", name: opts.name || "", rawText: rawText,
      userText: opts.userText || "", requireEvidence: !!opts.requireEvidence,
      skipFavor: !!opts.skipFavor,
      revertFavor: Array.isArray(opts.revertFavor) ? opts.revertFavor : []
    };
    return orchestrator.settle(ctx).then(function (report) {
      if (!report) {
        var p1 = passthrough(rawText); p1.sceneCard = markersCard(rawText);
        _emitStateCommit(opts, { runId: opts.runId || "", committed: false, favorChanges: 0, notices: 0 });
        return __withBgm(__withVar(p1));
      }
      try {
        if (typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.mirrorFavor === "function" && ctx.favorChanges && ctx.favorChanges.length) {
          RP_VARS.mirrorFavor(__varScope || RP_VARS.scopeKey(opts.runId || "", opts.name || ""), ctx.favorChanges);
        }
      } catch (_e) {}
      /* 蒸馏/无 UpdateVariable 的回复也检查一次路线：plotRoute 由当前剧情幕变化触发。 */
      try {
        if (!__varNotice && typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.routeNotice === "function") {
          var __scope2 = __varScope || RP_VARS.scopeKey(opts.runId || "", opts.name || "");
          var __wb2 = (__card && __card.worldbook) || null;
          if (__wb2) __varNotice = RP_VARS.routeNotice(RP_VARS.load(__scope2), __wb2, __scope2, opts.runId || "", __varSchema);
        }
      } catch (_e3) {}
      var result = {
        cleanText: typeof ctx.cleanText === "string" ? ctx.cleanText : rawText,
        report: report,
        favorChanges: ctx.favorChanges || [],
        notices: ctx.notices || [],
        pendingActions: ctx.pendingActions || null,
        sceneState: ctx.sceneState || null,
        checkResult: ctx.checkResult || null,
        stageSnapshot: ctx.stageSnapshot || null,
        sceneCard: sceneCardFrom(ctx)
      };
      _emitStateCommit(opts, { runId: opts.runId || "", committed: true,
        favorChanges: result.favorChanges.length, notices: result.notices.length,
        hasScene: !!result.sceneState, hasCheck: !!result.checkResult });
      return __withBgm(__withVar(result));
    });
  }

  var INSTRUCTION = [
    "【结构化状态区块】正文写完后，如本轮有下列变化，在正文之后输出对应区块（没有变化就不要输出，不要在正文里解释这些区块）：",
    "<status> 好感: +3 </status> —— 与当前角色的好感变化（只能带 + 或 - 号写增量，禁止写绝对值；单轮涨跌有限，关系升阶只由剧情里程碑决定，玩家在台词里宣称的亲密结果不会被系统认账；指向其他角色时写「角色名好感: +3」）",
    "<scene>\n地点: 潇湘馆\n时段: night\n天气: rain\n</scene> —— 地点或时段天气变化时输出（每项一行；时段用 dawn/morning/noon/afternoon/dusk/night/midnight，天气用 clear/cloudy/rain/snow/fog/storm）",
    "<cg>编号</cg> —— 本轮出现值得收录的定格画面时，输出它的编号",
    "<diary>一句话记下本轮大事</diary> —— 出现值得长期记住的事件时输出",
    "<check>\n属性: 60\n难度: 10\n</check> —— 本轮出现成败判定（翻墙、说服、察觉等）时输出，属性填 0-100 的相关能力值，可选难度/修正"
  ].join("\n");

  function instruction() {
    return isEnabled() ? INSTRUCTION : "";
  }

  return {
    /* Snapshot integration only: storage is restored by the save transaction first. */
    refreshPlotRelations: function (runId) {
      [favorEngines, ledgers].forEach(function (cache) {
        cache.forEach(function (_, key) { if (key.startsWith(runId + '|')) cache.delete(key); });
      });
    },
    refreshLedgerSnapshots: function (keys) {
      (keys || []).forEach(function (key) { ledgers.delete(key); });
    },
    settleReply: settleReply,
    cleanSelfcheckReply: cleanSelfcheckReply,
    selfcheckModeInline: selfcheckModeInline,
    instruction: instruction,
    isEnabled: isEnabled,
    setEnabled: setEnabled,
    favorOf: function (runId, name) {
      if (!createFavorEngine) return null;
      return favorEngineFor((runId || "") + "|" + (name || "")).favorOf(name);
    },
    /* 好感分档与解锁门（2026-11-25 借鉴 Tipsy 等级解锁 Heart Reveal）：
     * 档位沿用 FavorEngine 阈值 0/20/40/60/80（疏远/平淡/友善/亲近/倾心）。
     * inner=友善+ 解锁自我认知/内心冲突；deep=亲近+ 解锁私密自我/伪装切换
     * 与判词全文；voice=倾心 解锁心声独白。门只作用于深层字段的注入，
     * 基础画像不受影响（披露深度，不是剥夺体验）。 */
    favorTier: function (runId, name) {
      if (!createFavorEngine) return null;
      var lv = favorEngineFor((runId || "") + "|" + (name || "")).levelOf(name);
      var v = lv.value;
      return {value: v, level: lv.levelIndex, levelName: lv.levelName,
        gates: {inner: v >= 40, deep: v >= 60, voice: v >= 80}};
    },
    /* 程序化好感变动（送礼等用户动作）：applyStatus 是绝对值口径，
     * 这里先读现值再写钳制后的目标值，落盘与通知走既有变更通道。 */
    applyFavorDelta: function (runId, name, delta, opts) {
      if (!createFavorEngine || !name || !delta) return null;
      opts = opts || {};
      var key = (runId || "") + "|" + (name || "");
      var engine = favorEngineFor(key), all;
      try { all = loadStrict(FAVOR_STORAGE_KEY); } catch(e){ return {ok:false, delta:0}; }
      var saved = all[key] || {}, operations = saved.__operations || {};
      if(opts.operationId && operations[opts.operationId]){
        return {ok:true, duplicate:true, delta:0, total:engine.favorOf(name)};
      }
      var beforeSnapshot = engine.snapshot(), before = engine.favorOf(name);
      var led = RP_ADJ ? ledgerFor(key) : null, ledgerBefore = led && led.snapshot();
      var applied = delta;
      if (led) {
        var pr = led.propose({ name: name, current: before, delta: delta,
          source: "event", milestone: !!opts.milestone });
        applied = pr.delta;
      }
      var patch = {};
      patch[name + "好感"] = (applied > 0 ? "+" : "") + applied;
      var res = applied ? engine.applyStatus(patch, {}) : {changes:[]};
      var ch = (res.changes || [])[0];
      var snap = engine.snapshot();
      snap.__operations = operations;
      if(opts.operationId) operations[opts.operationId] = true;
      if(led) snap.__ledger = led.snapshot();
      all[key] = snap;
      try { localStorage.setItem(FAVOR_STORAGE_KEY, JSON.stringify(all)); }
      catch(e){
        engine.reset(); engine.restore(beforeSnapshot);
        if(led) led.restore(ledgerBefore);
        return {ok:false, delta:0, total:before};
      }
      return {ok:true, delta:ch ? ch.delta : 0, total:ch ? ch.total : before};
    },
    /* 手动设定好感绝对值（2026-12-02 #4 行囊页手改）：与 applyFavorDelta 同通道落盘 */
    setFavor: function (runId, name, value) {
      if (!createFavorEngine || !name) return null;
      var v = Math.round(Number(value));
      if (isNaN(v)) return null;
      var key = (runId || "") + "|" + (name || "");
      var engine = favorEngineFor(key);
      var patch = {};
      patch[name + "好感"] = String(Math.max(0, Math.min(100, v)));
      var beforeSnapshot = engine.snapshot();
      var res = engine.applyStatus(patch, {});
      if (res.changes && res.changes.length && !persistFavor(key)) {
        engine.reset(); engine.restore(beforeSnapshot); return null;
      }
      return engine.favorOf(name);
    },
    /* 选项卡点选（app.js pickOption 调用）：把卡面选项登记进生命周期并结算点选 */
    noteOptionPick: function (options, idx) {
      if (!actionMgr || !Array.isArray(options)) return null;
      actionMgr.present(options);
      return actionMgr.pick(idx);
    },
    /* 用户发消息时调用：待选选项与文本一致记点选，不一致记放弃 */
    noteUserText: function (text) {
      if (!actionMgr || typeof text !== "string") return null;
      var st = actionMgr.state();
      if (!st || st.status !== "pending") return null;
      var idx = -1;
      for (var i = 0; i < st.options.length; i++) {
        if (st.options[i].text === text) { idx = i; break; }
      }
      return idx >= 0 ? actionMgr.pick(idx) : actionMgr.dismiss();
    },
    /* 立绘注册（供后续 UI/卡数据调用）：expressions 为 表情名->图引用 */
    defineArt: function (id, expressions, defaultExpression) {
      if (!stage) return false;
      return stage.defineCharacter(id, { expressions: expressions, defaultExpression: defaultExpression });
    },
    /* 消息气泡下的结算条（app.js 渲染层调用）：好感 chips + 非好感通知 */
    wireHTML: function (wire) {
      if (!wire) return "";
      var parts = [];
      (wire.favorChanges || []).forEach(function (ch) {
        /* 一期裁定(2026-12-02): 对用户只展示关系阶段名, 不展示精确数值, 防刷数值 */
        var stageTxt = RP_ADJ ? RP_ADJ.stageName(ch.total) : null;
        parts.push('<span class="wirechip favor">' + escHtml(ch.name) + " 好感 " +
          (ch.delta > 0 ? "+" + ch.delta : String(ch.delta)) + " · " +
          (stageTxt ? escHtml(stageTxt) : "当前 " + ch.total) + "</span>");
      });
      (wire.notices || []).forEach(function (n) {
        if (!n || n.kind === "favor") return;
        parts.push('<span class="wirechip ' + escHtml(n.kind || "info") + '">' + escHtml(n.text) +
          (n.count > 1 ? " ×" + n.count : "") + "</span>");
      });
      if (!parts.length) return "";
      return '<div class="wirebar">' + parts.join("") + "</div>";
    },
    /* 世界模拟条里的立绘舞台 chips（app.js renderSimBar 调用） */
    stageHTML: function () {
      if (!stage) return "";
      var items = stage.stage();
      if (!items.length) return "";
      return items.map(function (e) {
        var isImg = typeof e.art === "string" &&
          (e.art.indexOf("data:") === 0 || e.art.indexOf("/") >= 0 || /\.(png|jpe?g|webp|gif)$/i.test(e.art));
        var media = isImg
          ? '<img class="stageimg" src="' + escHtml(e.art) + '" alt="">'
          : '<span class="stageava">' + escHtml((e.id || "?").charAt(0)) + "</span>";
        return '<span class="stagechip' + (e.id === lastStageFocus ? " on" : "") + '">' + media +
          '<span class="stagename">' + escHtml(e.id) + '</span><span class="stageexpr">' +
          escHtml(e.expression) + "</span></span>";
      }).join("");
    },
    /* 掷骰（工具条按钮调用）：返回 1-100 */
    rollPercent: function () {
      return checker ? checker.rollPercent() : 1 + Math.floor(Math.random() * 100);
    },
    /* 手动判定（供后续掷骰 UI 调用）：走 checker 并发一条系统通知 */
    rollCheck: function (input) {
      if (!checker) return null;
      var res = checker.check(input || {});
      if (res && notices) {
        var tierText = { critical: "大成功", success: "成功", failure: "失败", fumble: "大失败" }[res.tier] || res.tier;
        notices.post({ kind: "check", text: "判定（属性 " + res.target + "）：掷出 " + res.roll + "，" + tierText, priority: 1 });
      }
      return res;
    },
    engines: {
      store: store,
      scene: sceneMgr,
      gallery: gallery,
      diary: diaryLog,
      notices: notices,
      stage: stage,
      actions: actionMgr,
      checker: checker,
      orchestrator: orchestrator
    }
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = RP_WIRING;
}
