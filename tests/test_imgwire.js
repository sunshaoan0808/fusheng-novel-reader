/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* RP_IMGLOOK 场景生图接线回归：index 加载顺序/脚本数、sceneimg prompt 约束门控与
 * 身高/排除、app_rundata 浮层 chips/自定义 prompt 保留/自动配图 exclusions、
 * XSS 基线不增长与既有 scene 测试仍过。纯 Node + VM，不联网。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};

/* ---------- 1. index 加载顺序与脚本数门禁 ---------- */
const html = R("www/index.html");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const scriptTagCount = [...html.matchAll(/<script\b[^>]*\bsrc=/g)].length;
t("index 加载 rp/imglook.js", scripts.includes("rp/imglook.js"));
t("rp/imglook.js 紧跟 rp/darklines.js",
  scripts.includes("rp/darklines.js")
  && scripts.indexOf("rp/imglook.js") === scripts.indexOf("rp/darklines.js") + 1);
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 静态脚本数 <= 236（+rp/points.js / +rp/theater_light.js / +rp/worldtick.js）", scriptTagCount <= 236, "当前 " + scriptTagCount);
t("index 静态脚本数恰为 236（本单新增 imglook）", scriptTagCount === 236, "当前 " + scriptTagCount);

const p1Src = R("tests/test_p1_media.js");
const pf6Src = R("tests/test_pf6_lazy_groups.js");
const calSrc = R("tests/test_calendar_wire.js");
t("脚本数门禁同步 236 且注明 +rp/imglook.js / +rp/bgm_auto.js / +rp/points.js / +rp/theater_light.js",
  p1Src.includes("<= 236") && p1Src.includes("+rp/imglook.js")
  && pf6Src.includes("<= 236") && pf6Src.includes("+rp/imglook.js")
  && calSrc.includes("<= 236") && calSrc.includes("+rp/imglook.js"));

/* ---------- 2. sceneimg.js：buildPrompt 特征门控 / 排除 / 身高 ---------- */
function loadSceneimg(withLook, extra) {
  const ctx = Object.assign({
    console, Date, setTimeout, clearTimeout, Promise, Math, JSON, String, Array, Object, RegExp
  }, extra || {});
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  if (withLook) {
    vm.runInContext(R("www/rp/imglook.js"), ctx, { filename: "imglook.js" });
  }
  vm.runInContext(R("www/rp/sceneimg.js"), ctx, { filename: "sceneimg.js" });
  return { S: vm.runInContext("RP_SCENEIMG", ctx), ctx };
}

const { S } = loadSceneimg(true);
const { S: SOLDLESS } = loadSceneimg(false);

t("sceneimg 源码有 RP_IMGLOOK 存在性守卫与 promptConstraint",
  R("www/rp/sceneimg.js").includes('typeof RP_IMGLOOK !== "undefined"')
  && R("www/rp/sceneimg.js").includes("RP_IMGLOOK.promptConstraint")
  && R("www/rp/sceneimg.js").includes("opts.exclusions"));
t("sceneimg autoSceneImage/autoCgImage 传 exclusions: args.exclusions",
  (R("www/rp/sceneimg.js").match(/exclusions:\s*args\.exclusions/g) || []).length >= 2);

t("buildPrompt 空场景与旧骨架一致（无人物场景明确声明不画人）",
  S.buildPrompt({}, {}) === "场景插画。画面中不要出现任何人物，只画场景。细腻叙事插画，工笔重彩，设色明丽通透，暖金朱砂点缀，中景平视，前景花枝虚掩，柔和自然光，画面中不要出现文字"
  && S.buildPrompt(null, {}) === SOLDLESS.buildPrompt(null, {}));

{
  const scene = { place: "潇湘馆", period: "dusk", weather: "rain", present: ["林黛玉", "贾宝玉"], diary: "黛玉葬花" };
  const opts = { appearance: { "林黛玉": "身着月白长裙，眉眼含愁" } };
  t("无可识别特征时不改变旧 prompt 输出（与未加载一致）",
    S.buildPrompt(scene, opts) === SOLDLESS.buildPrompt(scene, opts));
}

{
  const scene = { place: "书房", present: ["A"] };
  const app = { appearance: { A: "看书时才戴眼镜" } };
  const p1 = S.buildPrompt(scene, Object.assign({ excerpt: "她坐在窗边发呆" }, app));
  t("条件眼镜：场景未提看书 → 不出现眼镜 active 规则",
    !p1.includes("本轮人物特征显现：A=眼镜"));
  t("条件眼镜：场景未提看书 → 提示不画（正文未写到）",
    p1.includes("本轮不画特征：A=眼镜（正文未写到）"));

  const p2 = S.buildPrompt(scene, Object.assign({ excerpt: "A坐在桌边看书" }, app));
  t("条件眼镜：场景含看书 → 提示眼镜显现",
    p2.includes("本轮人物特征显现：A=眼镜")
    && !p2.includes("本轮不画特征：A=眼镜（正文未写到）"));

  const p3 = S.buildPrompt({ place: "书房", present: ["A"], diary: "她合上书，想起看书时的事" }, app);
  t("条件眼镜：scene.diary 命中触发词也算场景正文", p3.includes("本轮人物特征显现：A=眼镜"));
}

{
  const scene = { place: "走廊", present: ["A"] };
  const p = S.buildPrompt(scene, {
    appearance: { A: "一直有翅膀" },
    excerpt: "两人并肩走过走廊",
    exclusions: { A: ["wings"] }
  });
  t("excluded 翅膀且场景未写 → 不画/排除提示",
    p.includes("本轮不画特征：A=翅膀（已设以后不画）"));
  t("excluded 翅膀且全排除 → 明确不要添加附加特征",
    p.includes("本轮不要给 A 添加任何附加特征"));
  t("excluded 翅膀且场景未写 → 无翅膀 active 规则",
    !p.includes("本轮人物特征显现：A=翅膀"));
}

{
  const p = S.buildPrompt({ place: "餐厅", present: ["林晚", "顾沉"] }, {
    appearance: {},
    excerpt: "林晚比顾沉高半个头，两人对峙"
  });
  t("身高关系：林晚比顾沉高半个头 → 注入身高约束",
    p.includes("双人身高关系：林晚比顾沉高半个头（保持该相对身高，勿反转或忽视）"));

  const p2 = S.buildPrompt({ place: "客厅", present: ["她", "姐姐"] }, {
    appearance: {},
    excerpt: "她比姐姐高半个头"
  });
  t("身高关系：她比姐姐高半个头（present 含她/姐姐）→ 注入身高约束",
    p2.includes("双人身高关系：她比姐姐高半个头"));

  const p3 = S.buildPrompt({ place: "街口", present: ["她", "他"] }, {
    appearance: {},
    excerpt: "她扎着高马尾，穿着高跟鞋，拿着高工资"
  });
  t("高马尾/高跟鞋/高工资不误判为身高关系",
    !p3.includes("双人身高关系"));
}

{
  const scene = { place: "书房", present: ["A"] };
  const opts = { appearance: { A: "看书时才戴眼镜" }, excerpt: "看书", exclusions: { A: ["wings"] } };
  const p = SOLDLESS.buildPrompt(scene, opts);
  t("RP_IMGLOOK 未定义时旧输出（无特征门控/无排除/无身高）",
    !p.includes("本轮人物特征显现") && !p.includes("本轮不画特征")
    && !p.includes("双人身高关系") && !p.includes("本轮不要给"));
  t("RP_IMGLOOK 未定义时与旧骨架一致",
    p.startsWith("场景插画") && p.includes("在场：A（看书时才戴眼镜）")
    && p.includes("细腻叙事插画"));
}

/* autoSceneImage / autoCgImage 把 exclusions 传进 buildPrompt（运行期验证） */
(async () => {
  const captured = [];
  const extra = {
    RP_NET: {
      generateImage: async (cfg, prompt) => { captured.push(prompt); return "data:image/png;base64,AA"; }
    }
  };
  const apiCfg = { imgSrc: "api", base: "b", key: "k", imgModel: "m" };
  {
    const { S: S1 } = loadSceneimg(true, extra);
    const p = await S1.autoSceneImage({
      cfg: apiCfg, scene: { place: "走廊", present: ["A"] },
      appearance: { A: "一直有翅膀" }, excerpt: "两人并肩",
      exclusions: { A: ["wings"] }, retries: 0, retryDelay: 0
    });
    t("autoSceneImage 传 exclusions 到 prompt（排除翅膀生效）",
      !!p && captured[captured.length - 1].includes("本轮不画特征：A=翅膀（已设以后不画）")
      && !captured[captured.length - 1].includes("本轮人物特征显现：A=翅膀"));
  }
  {
    const { S: S2 } = loadSceneimg(true, extra);
    const p = await S2.autoCgImage({
      cfg: apiCfg, scene: { place: "走廊", present: ["A"] },
      appearance: { A: "一直有翅膀" }, excerpt: "两人并肩",
      exclusions: { A: ["wings"] }
    });
    t("autoCgImage 传 exclusions 到 prompt（排除翅膀生效）",
      !!p && captured[captured.length - 1].includes("本轮不画特征：A=翅膀（已设以后不画）"));
  }
  {
    const { S: S3 } = loadSceneimg(true, extra);
    await S3.autoSceneImage({
      cfg: apiCfg, scene: { place: "走廊", present: ["A"] },
      appearance: { A: "一直有翅膀" }, excerpt: "两人并肩",
      retries: 0, retryDelay: 0
    });
    t("不传 exclusions 时旧行为兼容（翅膀照常显现）",
      captured[captured.length - 1].includes("本轮人物特征显现：A=翅膀"));
  }

  /* ---------- 3. app_rundata 静态接线 ---------- */
  const ar = R("www/js/app_rundata.js");
  const hStart = ar.indexOf("function __sceneChatKey");
  const fStart = ar.indexOf("window.sceneImgForm");
  const helpers = hStart >= 0 && fStart > hStart ? ar.slice(hStart, fStart) : "";
  const autoStart = ar.indexOf("async function __runSceneAutoImg");
  const autoEnd = ar.indexOf("/* 发送/重生落盘后调用", autoStart);
  const autoBlock = autoStart >= 0 && autoEnd > autoStart ? ar.slice(autoStart, autoEnd) : "";
  const formEnd = ar.indexOf("/* ===== 场景自动配图", fStart);
  const formBlock = fStart >= 0 && formEnd > fStart ? ar.slice(fStart, formEnd) : "";

  t("app_rundata 有四个纯 UI helper",
    helpers.includes("function __sceneChatKey()")
    && helpers.includes("function __sceneExclState()")
    && helpers.includes("function __sceneExclMap(names, state)")
    && helpers.includes("function __sceneLookChipsHTML(names, appearance, state)"));
  t("__sceneChatKey 复用 chatHistKey、否则空串",
    helpers.includes("chatHistKey()") && /return\s+""/.test(helpers));
  t("__sceneExclState 走 RP_IMGLOOK.loadExcl",
    helpers.includes("RP_IMGLOOK.loadExcl"));
  t("__sceneExclMap 用 excludedFor 且仅非空入表",
    helpers.includes("RP_IMGLOOK.excludedFor")
    && helpers.includes("arr.length")
    && helpers.includes("out[nm] = arr.slice()"));
  t("chips HTML 用 parseTraits + data-name/data-trait",
    helpers.includes("RP_IMGLOOK.parseTraits")
    && helpers.includes("data-name=")
    && helpers.includes("data-trait="));
  t("chips HTML 全部文本用 esc 转义",
    helpers.includes("esc(nm)") && helpers.includes("esc(tr.id)")
    && helpers.includes("esc(tr.name || tr.id)"));
  t("chips HTML 无内联 onclick（统一事件委托）",
    !/onclick\s*=/.test(helpers) && formBlock.includes('addEventListener("change"')
    && formBlock.includes("ev.target.closest"));

  t("浮层初始 exclusions 来自 __sceneExclMap(names, 排除状态)",
    formBlock.includes("__sceneExclMap(names, exclState)"));
  t("浮层 buildPrompt 传 exclusions",
    formBlock.includes("RP_SCENEIMG.buildPrompt(promptScene, {appearance, excerpt: m.content || \"\", exclusions, styleKey: names[0]") && formBlock.includes("__sceneClassicStyle"));
  t("浮层读取已存 scene.imgPrompt 并优先使用",
    formBlock.includes("scene.imgPrompt") && formBlock.includes("savedPrompt || prompt0"));
  t("浮层有「生图特征（以后不画）」details 区域",
    formBlock.includes('<details class="scene-look"')
    && formBlock.includes("<summary>生图特征（以后不画）</summary>"));
  t("chip change 走 loadExcl/toggleExcluded/saveExcl 并持久化",
    formBlock.includes("RP_IMGLOOK.loadExcl(exKey)")
    && formBlock.includes("RP_IMGLOOK.toggleExcluded(state, nm, traitId)")
    && formBlock.includes("RP_IMGLOOK.saveExcl(exKey, state)"));
  t("chip change 后刷新 exclusions 并仅在未手改时重算 textarea",
    formBlock.includes("exclusions = __sceneExclMap(names, exclState)")
    && formBlock.includes("ta.value === lastAutoPrompt")
    && formBlock.includes("ta.value = nextPrompt"));
  t("手改过 prompt 时不覆盖，仅文本提示",
    formBlock.includes("提示词已手动修改，本次不覆盖")
    && formBlock.includes("lookHint.textContent")
    && !formBlock.includes("alert("));
  t("保存挂卡把当前 textarea 值写入 m2.scene.imgPrompt（与 img 同处）",
    /m2\.scene\.img = storedRef;\s*\n\s*m2\.scene\.imgPrompt = ta\.value;/.test(formBlock));
  t("生成按钮使用当前 textarea 值并保留原 translatePrompt 逻辑",
    formBlock.includes("RP_SCENEIMG.generate(getCfg(), getRpCfg(), ta.value, seed++)")
    && formBlock.includes("RP_SCENEIMG.translatePrompt(getCfg(), trBase)"));
  t("浮层无新增内联 onclick（仅保留原关闭按钮）",
    (formBlock.match(/\bonclick\s*=\s*["']/g) || []).length === 1
    && formBlock.includes("this.closest('.viewer').remove()"));
  t("自动配图 __runSceneAutoImg 传 exclusions",
    autoBlock.includes("__sceneExclMap(names, __sceneExclState())")
    && autoBlock.includes("exclusions: exclusions,")
    && autoBlock.includes("RP_SCENEIMG.autoSceneImage"));

  /* ---------- 4. 既有测试 + XSS 基线不增长 ---------- */
  const run = (rel) => spawnSync(process.execPath, [path.join(ROOT, rel)], {
    cwd: ROOT, encoding: "utf8", maxBuffer: 32 << 20
  });
  const xr = run("tests/test_xss_guard.js");
  const xout = (xr.stdout || "") + (xr.stderr || "");
  t("test_xss_guard 通过", xr.status === 0, xout.split("\n").slice(-3).join(" "));
  const p1m = xout.match(/裸 (\d+)，基线 (\d+)/);
  const p2m = xout.match(/未用 jq (\d+)（基线 (\d+)）/);
  t("XSS P1 裸插值不增长", !!p1m && +p1m[1] <= +p1m[2], p1m ? p1m[0] : "未解析到 P1 输出");
  t("XSS P2 未用 jq 的 onclick 插值不增长", !!p2m && +p2m[1] <= +p2m[2], p2m ? p2m[0] : "未解析到 P2 输出");
  for (const rel of ["tests/test_sceneimg.js", "tests/test_sceneimg_p0.js", "tests/test_scene_auto.js"]) {
    const r = run(rel);
    t(rel + " 仍通过", r.status === 0, (r.stdout || "").split("\n").slice(-2).join(" "));
  }

  console.log(`\nimgwire: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("FAIL:", e && e.stack || e); process.exit(1); });
