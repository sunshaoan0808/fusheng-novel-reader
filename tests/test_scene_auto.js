"use strict";
/* 场景生图自动化（2026-12-15）：RP_SCENEIMG 自动配图纯逻辑
 * （开关/频率每幕|每N轮/静默重试/地址白名单）+ 设置页与主链接线 pin。 */
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

function loadSceneimg(extra, store) {
  const st = store || {};
  const ctx = {
    console, Date, setTimeout, clearTimeout, Promise,
    localStorage: {
      getItem: k => (k in st ? st[k] : null),
      setItem: (k, v) => { st[k] = String(v); },
      removeItem: k => { delete st[k]; }
    }
  };
  Object.assign(ctx, extra || {});
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("www/rp/sceneimg.js", "utf8"), ctx);
  return vm.runInContext("RP_SCENEIMG", ctx);
}

(async () => {
t("sceneAutoCfg: 默认开/每幕/3轮；显式关；turns 模式与 N 钳制", () => {
  const S0 = loadSceneimg({ getRpCfg: () => ({}) });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(S0.sceneAutoCfg())), { on: true, mode: "scene", every: 3 });
  assert.strictEqual(S0.sceneAutoOn(), true);
  const S1 = loadSceneimg({ getRpCfg: () => ({ sceneAuto: false }) });
  assert.strictEqual(S1.sceneAutoOn(), false);
  const S2 = loadSceneimg({ getRpCfg: () => ({ sceneAuto: true, sceneAutoMode: "turns", sceneAutoEvery: 0 }) });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(S2.sceneAutoCfg())), { on: true, mode: "turns", every: 3 });
  const S3 = loadSceneimg({ getRpCfg: () => ({ sceneAutoMode: "turns", sceneAutoEvery: 99 }) });
  assert.strictEqual(S3.sceneAutoCfg().every, 50);
});

t("shouldAutoScene: 关时恒 false 且不计轮", () => {
  const store = {};
  const S = loadSceneimg({ getRpCfg: () => ({ sceneAuto: false }) }, store);
  assert.strictEqual(S.shouldAutoScene("c1", { place: "潇湘馆" }), false);
  assert.strictEqual(store[S.AUTO_STATE_KEY], undefined);
});

t("shouldAutoScene: 每幕模式有场景卡就放行、无场景卡不放行", () => {
  const store = {};
  const S = loadSceneimg({ getRpCfg: () => ({ sceneAuto: true, sceneAutoMode: "scene" }) }, store);
  assert.strictEqual(S.shouldAutoScene("c1", { place: "潇湘馆" }), true);
  assert.strictEqual(S.shouldAutoScene("c1", { place: "怡红院" }), true);
  assert.strictEqual(S.shouldAutoScene("c1", null), false);
});

t("shouldAutoScene: 每 N 轮模式按该聊轮数计数（无场景卡的轮也计数）", () => {
  const store = {};
  const S = loadSceneimg({ getRpCfg: () => ({ sceneAuto: true, sceneAutoMode: "turns", sceneAutoEvery: 2 }) }, store);
  assert.strictEqual(S.shouldAutoScene("c1", { place: "a" }), false); // 第1轮
  assert.strictEqual(S.shouldAutoScene("c1", { place: "b" }), true);  // 第2轮
  assert.strictEqual(S.shouldAutoScene("c1", { place: "c" }), false); // 第3轮
  assert.strictEqual(S.shouldAutoScene("c1", null), false);           // 第4轮但无场景 -> false
  assert.strictEqual(S.shouldAutoScene("c1", { place: "d" }), false); // 第5轮
  assert.strictEqual(S.shouldAutoScene("c1", { place: "e" }), true);  // 第6轮
  assert.strictEqual(S.shouldAutoScene("c2", { place: "x" }), false); // 另一聊独立计数
  assert.strictEqual(S.shouldAutoScene("c2", { place: "y" }), true);
  /* countTurn:false 不推进轮数 */
  assert.strictEqual(S.shouldAutoScene("c2", { place: "z" }, { countTurn: false }), true);
  assert.strictEqual(S.shouldAutoScene("c2", { place: "w" }), false);
});

await (async () => {
  let calls = 0, seen = [];
  const S = loadSceneimg({ RP_NET: {
    generateImage: async (cfg, prompt) => {
      calls++; seen.push(prompt);
      if (prompt.indexOf("砸") >= 0) throw new Error("生图接口 400");
      return "data:image/png;base64,SAFE";
    }
  } });
  const r = await S.autoSceneImage({
    cfg: { imgSrc: "api", base: "b", key: "k", imgModel: "m" },
    scene: { place: "警察局调解室", present: ["江柏"] },
    excerpt: "他在网吧抄起键盘砸了一个黄毛的头",
    retries: 2, retryDelay: 0
  });
  assert.strictEqual(calls, 2);
  assert.ok(seen[0].indexOf("砸") >= 0);
  assert.strictEqual(seen[1].indexOf("砸"), -1);
  assert.strictEqual(r, "data:image/png;base64,SAFE");
  n++; console.log("ok - autoSceneImage: 上游 400 内容防护后摘掉正文摘录降级重试");
})();

await (async () => {
  let calls = 0;
  const S = loadSceneimg({ RP_NET: {
    generateImage: async () => {
      calls++;
      if (calls < 3) throw new Error("busy");
      return "data:image/png;base64,AAA";
    }
  } });
  const r = await S.autoSceneImage({
    cfg: { imgSrc: "api", base: "b", key: "k", imgModel: "m" },
    scene: { place: "潇湘馆" }, retries: 2, retryDelay: 0, seed: 7
  });
  assert.strictEqual(r, "data:image/png;base64,AAA");
  assert.strictEqual(calls, 3);
  n++; console.log("ok - autoSceneImage: 前两次失败静默重试，第三次成功");
})();

await (async () => {
  let calls = 0;
  const S = loadSceneimg({ RP_NET: {
    generateImage: async () => { calls++; throw new Error("down"); }
  } });
  const r = await S.autoSceneImage({
    cfg: { imgSrc: "api", base: "b", key: "k", imgModel: "m" },
    scene: { place: "潇湘馆" }, retries: 2, retryDelay: 0
  });
  assert.strictEqual(r, null);
  assert.strictEqual(calls, 3);
  n++; console.log("ok - autoSceneImage: 重试耗尽返回 null 不抛错（静默失败）");
})();

await (async () => {
  let calls = 0;
  const S = loadSceneimg({ RP_NET: {
    generateImage: async () => { calls++; return "javascript:alert(1)"; }
  } });
  const r = await S.autoSceneImage({
    cfg: { imgSrc: "api", base: "b", key: "k", imgModel: "m" },
    scene: { place: "潇湘馆" }, retries: 1, retryDelay: 0
  });
  assert.strictEqual(r, null);
  assert.strictEqual(calls, 2);
  n++; console.log("ok - autoSceneImage: 非法图片地址拒绝并重试");
})();

await (async () => {
  let calls = 0, loads = 0;
  class FakeImage {
    set src(v) {
      loads++;
      setTimeout(() => {
        if (loads === 1) this.onerror && this.onerror();
        else this.onload && this.onload();
      }, 0);
    }
  }
  const S = loadSceneimg({
    Image: FakeImage,
    RP_NET: { generateImage: async () => { calls++; return "data:image/png;base64,BBB"; } }
  });
  const r = await S.autoSceneImage({
    cfg: { imgSrc: "api", base: "b", key: "k", imgModel: "m" },
    scene: { place: "潇湘馆" }, retries: 2, retryDelay: 0
  });
  assert.strictEqual(r, "data:image/png;base64,BBB");
  assert.strictEqual(calls, 2);
  assert.strictEqual(loads, 2);
  n++; console.log("ok - autoSceneImage: 图片预加载失败重试，成功返回");
})();

/* ---- 接线 pin ---- */
const R = (p) => fs.readFileSync(p, "utf8");
t("pin: 设置页入口可见（开关/频率/每N轮）且随 RP 基础设置保存", () => {
  const html = R("www/js/app_chat_settings.js");
  assert.ok(html.includes('id="r_sceneauto"'));
  assert.ok(html.includes('id="r_sceneautomode"'));
  assert.ok(html.includes('id="r_sceneautoevery"'));
  assert.ok(html.includes('value="scene"'));
  assert.ok(html.includes('value="turns"'));
  const s = R("www/app.js");
  assert.ok(s.includes("sceneAutoSettingsHTML()"));
  assert.ok(s.includes("rc.sceneAuto!==false"));
  assert.ok(s.includes("sceneAuto:$(\"#r_sceneauto\")"));
  assert.ok(s.includes("sceneAutoMode:$(\"#r_sceneautomode\")"));
  assert.ok(s.includes("sceneAutoEvery:"));
  assert.ok(s.includes('"r_sceneauto","r_sceneautomode","r_sceneautoevery"'));
});
t("pin: RP 配置默认值含 sceneAuto/sceneAutoMode/sceneAutoEvery", () => {
  const s = R("www/js/app_chat_core.js");
  assert.ok(s.includes("sceneAuto:true, sceneAutoMode:\"scene\", sceneAutoEvery:3"));
});
t("pin: 发送/重生落盘后触发自动配图（不 await，不阻塞）", () => {
  const s = R("www/js/app_plotline.js");
  assert.ok(s.includes("window.autoSceneImgsAfterSend(k, r.history, __preLen);"));
  assert.ok(!s.includes("await window.autoSceneImgsAfterSend"));
  assert.ok(s.includes("window.autoSceneImgsAfterSend(k, r.history, _rIdx, {countTurn: false})"));
});
t("pin: app_rundata 自动配图编排（占位标记/静默失败/压图落盘）", () => {
  const s = R("www/js/app_rundata.js");
  assert.ok(s.includes("window.autoSceneImgsAfterSend"));
  assert.ok(s.includes("RP_SCENEIMG.autoSceneImage"));
  assert.ok(s.includes("RP_SCENEIMG.shouldAutoScene"));
  assert.ok(s.includes("__autoPending"));
  assert.ok(s.includes("shrinkImgForStore"));
  assert.ok(s.includes("capChatImgs"));
});
t("pin: sceneCardHTML 渲染生成中占位 + ui42.css 占位样式", () => {
  const s = R("www/js/app_ui.js");
  assert.ok(s.includes("sct-pending"));
  assert.ok(s.includes("__autoPending"));
  assert.ok(s.includes("场景配图中"));
  const css = R("www/ui42.css");
  assert.ok(css.includes(".polaroid.sct-pending"));
  assert.ok(css.includes("@keyframes sctPendingPulse"));
});

console.log("\n" + n + " 项全过");
})().catch((e) => { console.error("FAIL:", e && e.stack || e); process.exit(1); });
