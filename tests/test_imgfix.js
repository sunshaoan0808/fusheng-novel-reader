/* P2 生图链路修复回归：
 * 1) 画面摘录清洗（rp_check/rppc-data/OOC/状态栏/选项/摘要/协议标签）；
 * 2) 导入卡外貌锚点（description/personality/scenario/worldbook/开场白，缺失不编造）；
 * 3) 自动配图预算（每聊/每日上限、连续失败熔断、手动重置、持久化兼容、请求日志）。
 * 纯 Node + VM，不联网。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadSceneimg(extra, store) {
  const st = store || {};
  const hasLs = Object.prototype.hasOwnProperty.call(extra || {}, "localStorage");
  const ctx = { console, Date, setTimeout, clearTimeout, Promise, Math, JSON, String, Array, Object, RegExp };
  if (!hasLs) {
    ctx.localStorage = {
      getItem: (k) => (k in st ? st[k] : null),
      setItem: (k, v) => { st[k] = String(v); },
      removeItem: (k) => { delete st[k]; }
    };
  }
  Object.assign(ctx, extra || {});
  vm.createContext(ctx);
  vm.runInContext(R("www/rp/sceneimg.js"), ctx, { filename: "sceneimg.js" });
  return { S: vm.runInContext("RP_SCENEIMG", ctx), store: st, ctx };
}

(async () => {
/* ── 1. 摘录清洗 ── */
{
  const { S } = loadSceneimg();
  const dirty = [
    "【OOC 存档·替用户行动/说话】:::newspaper 2024年3月21日|星期四|15:12 / 林若澄 # 标题 # 诗句 # 慕尼黑机场到达口 ✦ 阴天，风里还留着冬天的尾巴 :::",
    "<rp_check><item id=\"1\"><answer>这里是自检元数据不该出现</answer></item></rp_check>",
    "<!-- <rppc-data>{\"items\":[{\"quote\":\"假引文\"}]}</rppc-data> -->",
    "<content>",
    "　　到达口的自动门开开合合，凉气从外面灌进来。她站在接机的人堆里，穿了件米白针织衫。",
    "</content>",
    "OOC：这是给模型的备注，不是画面",
    "【系统提示：不要输出这段】",
    "<small>",
    "1️⃣ 接过保温杯",
    "2️⃣ 直接离开",
    "</small>",
    "<摘要> 标题 / 时间 # 人物 # 摘要是元数据，不该进画面 </摘要>",
    "<roleplay_options><option>隐藏选项</option></roleplay_options>"
  ].join("\n");
  const c = S.cleanExcerpt(dirty);
  t("cleanExcerpt 保留正文动作/衣着", c.includes("自动门开开合合") && c.includes("米白针织衫"), c);
  t("cleanExcerpt 剥离 rp_check/rppc-data/OOC/状态栏/选项/摘要",
    !/<|>|:::newspaper|rp_check|rppc-data|OOC|接过保温杯|摘要是元数据|自检元数据|假引文|系统提示|隐藏选项/.test(c), c);
  t("cleanExcerpt 截断到 200 字内（摘录长度）", S.cleanExcerpt("她".repeat(500)).length === 200);
  t("buildPrompt 脏 excerpt 清洗后只含正文动作",
    (() => { const p = S.buildPrompt({ place: "机场" }, { excerpt: dirty });
      return p.includes("画面：") && p.includes("自动门开开合合") && !p.includes(":::newspaper")
        && !p.includes("rp_check") && !p.includes("接过保温杯") && !p.includes("OOC"); })());
  t("buildPrompt HTML/实体清洗", S.cleanExcerpt("<p>她推开<em>门</em>&nbsp;走进来</p>").indexOf("<") < 0);
  t("cleanExcerpt 仅输出干净场景（无模型元话）",
    (() => { const s = S.cleanExcerpt("好的，这是你需要的最终输出：\n她推门走进雨里。"); return s.includes("她推门走进雨里") && !s.includes("最终输出"); })());

  const np = S.parseNewspaperScene(dirty);
  t("parseNewspaperScene 仍可提取状态栏地点/时段/天气/人物",
    !!np && np.place === "慕尼黑机场到达口" && np.period === "afternoon" && np.person === "林若澄" && np.weatherName.includes("阴天"));
  t("parseNewspaperScene 非 newspaper 返回 null", S.parseNewspaperScene("普通正文") === null);
  const sf = S.parseSceneFields("<scene>地点：潇湘馆\n时段：黄昏\n天气：细雨</scene><diary>黛玉葬花</diary>");
  t("parseSceneFields 支持 <scene>/<diary> 兜底",
    !!sf && sf.place === "潇湘馆" && sf.period === "dusk" && sf.weatherName === "细雨" && sf.diary === "黛玉葬花");
}

/* ── 2. 导入卡外貌锚点 ── */
{
  const { S } = loadSceneimg();
  const card = {
    name: "十二年的冬夏", fields: {},
    greeting: "【主页】", altGreetings: [],
    scenario: "慕尼黑机场",
    worldbook: [{
      title: "林若澄", trigger_keywords: ["林若澄", "母亲"],
      content: `<character_information character="林若澄">
核心身份:
  名称: 林若澄
  性别: 女
  年龄: 42岁

外貌描写:
  整体印象: 温婉端庄的东方女性
  发型发色: 黑色长发，发质柔顺，常扎侧马尾
  眼睛: 杏眼，瞳色深褐
  显著特征: 左手腕内侧有一道淡淡的旧疤

穿着风格:
  外出着装: 常穿针织衫搭配及膝裙
  配饰: 左手腕常戴一只细链手表

性格:
  温婉隐忍
</character_information>`
    }]
  };
  const anchor = S.characterAnchor(card, "林若澄");
  t("characterAnchor 从 worldbook 抽性别/年龄/外貌/穿着",
    anchor.includes("性别：女") && anchor.includes("年龄：42岁")
    && anchor.includes("黑色长发") && anchor.includes("针织衫"), anchor);
  t("characterAnchor 不带性格段（不把性格当外貌）",
    !anchor.includes("温婉隐忍") && !anchor.includes("<character_information"), anchor);
  t("characterAnchor 长度截断", anchor.length <= 320, String(anchor.length));

  const descCard = {
    name: "旅人", fields: {},
    description: "外貌：<p>她穿着<b>酒红色长风衣</b>，黑色短发，左耳戴一枚银耳钉。</p>",
    personality: "沉默寡言，喜欢独处"
  };
  const a2 = S.characterAnchor(descCard, "旅人");
  t("characterAnchor 从 description 抽外貌并清洗标签",
    a2.includes("酒红色长风衣") && a2.includes("黑色短发") && !/<|>/.test(a2), a2);
  t("characterAnchor personality 无外貌关键词不硬塞外貌", !a2.includes("沉默寡言"), a2);

  const coreCard = {
    name: "冬夏", fields: { core_identity: "发型发色：黑长直，常戴细框眼镜\n性格：冷静", core_traits: "冷静理性" },
    worldbook: []
  };
  const a3 = S.characterAnchor(coreCard, "冬夏");
  t("characterAnchor 兼容导入卡 core_identity/core_traits",
    a3.includes("黑长直") && a3.includes("眼镜") && !a3.includes("冷静"), a3);

  const noLookCard = {
    name: "空卡", fields: {},
    description: "一个普通的旅人，喜欢坐火车看风景。",
    personality: "乐观开朗", scenario: "雨天", greeting: "你好，今天也要出发吗？", worldbook: []
  };
  const a4 = S.characterAnchor(noLookCard, "空卡");
  t("无外貌信息时回退不编造", a4 === "", JSON.stringify(a4));

  const fullStr = S.characterAnchor("她留着栗色卷发，穿着一件米色毛衣。", "无名");
  t("characterAnchor 可接受卡片全文文本",
    fullStr.includes("栗色卷发") && fullStr.includes("米色毛衣"), fullStr);

  const prompt = S.buildPrompt({ place: "机场", present: ["林若澄"] }, { appearance: { "林若澄": anchor }, excerpt: "她站在到达口" });
  t("buildPrompt 把 present 角色外貌真正填进 prompt",
    prompt.includes("林若澄（" + anchor.slice(0, 320) + "）") && prompt.includes("黑色长发"), prompt);
}

/* ── 2b. 导入卡单聊接线：卡名≠角色名仍把外貌填进自动配图 prompt ── */
{
  const k = "nd_chat_imported_十二年的冬夏";
  const store = {}, histCache = {}, captured = [];
  const S = loadSceneimg({ getRpCfg: () => ({ sceneAuto: true, sceneAutoMode: "scene" }) }, store).S;
  S.autoSceneImage = async (args) => { captured.push(args); return "https://image.pollinations.ai/test"; };
  const card = {
    id: "c1", name: "十二年的冬夏", fields: {}, scenario: "慕尼黑机场", greeting: "【主页】",
    altGreetings: [], worldbook: [{
      title: "林若澄", trigger_keywords: ["林若澄"],
      content: "姓名: 林若澄\n性别: 女\n年龄: 42岁\n外貌描写:\n发型发色：黑色长发，常扎侧马尾\n穿着风格：常穿针织衫\n性格：温婉隐忍"
    }]
  };
  const win = {};
  const ctx = {
    console, Date, setTimeout, clearTimeout, Promise, Set, Object, Array, String, Math, JSON, RegExp,
    localStorage: {
      getItem: (x) => (x in store ? store[x] : null),
      setItem: (x, v) => { store[x] = String(v); },
      removeItem: (x) => { delete store[x]; }
    },
    document: { getElementById: () => null, createElement: () => ({}), body: { appendChild: () => {} } },
    window: win, RP_SCENEIMG: S,
    CHAT: { mode: "single", name: "十二年的冬夏" },
    getCfg: () => ({}), getRpCfg: () => ({ sceneAuto: true, sceneAutoMode: "scene" }),
    chatHistKey: () => k,
    getHistSafe: (x) => (histCache[x] || []).slice(),
    saveHist: (x, h) => { histCache[x] = h.slice(); },
    renderChat: () => {},
    portraitCardFor: () => null,
    RP_CARDIMPORT: { list: () => [card] },
    RP_LAZY: { ensureRun: async () => {} },
    runReady: () => true
  };
  vm.createContext(ctx);
  vm.runInContext(R("www/rp/sceneimg.js"), ctx);
  ctx.RP_SCENEIMG = S;
  vm.runInContext(R("www/js/app_rundata.js"), ctx);
  win.shrinkImgForStore = async (u) => u;
  win.markFreshImg = () => {};
  win.capChatImgs = () => {};
  const hist = [{ mid: "m1", role: "assistant", content: "她站在机场到达口。", scene: { place: "机场", present: ["林若澄"] } }];
  histCache[k] = hist;
  win.autoSceneImgsAfterSend(k, hist, 0);
  await sleep(30);
  const ap = (captured[0] && captured[0].appearance) || {};
  t("导入卡单聊按角色内容命中卡并注入外貌锚点",
    captured.length === 1 && ap["林若澄"] && ap["林若澄"].includes("黑色长发") && ap["林若澄"].includes("针织衫"),
    JSON.stringify(ap));
  t("导入卡单聊自动配图 excerpt 为清洗后的正文",
    captured.length === 1 && captured[0].excerpt === "她站在机场到达口。", String(captured[0] && captured[0].excerpt));
}

/* ── 3. 自动配图预算 ── */
{
  const store = {};
  let cfg = {};
  const { S } = loadSceneimg({ getRpCfg: () => cfg }, store);
  const def = S.autoBudgetCfg();
  t("预算默认值：每聊 12 / 每日 30 / 熔断 3",
    def.perChat === 12 && def.daily === 30 && def.failLimit === 3, JSON.stringify(def));

  cfg = { sceneAuto: true, sceneAutoMode: "scene", sceneAutoMaxChat: 2, sceneAutoDailyMax: 3, sceneAutoFailLimit: 2 };
  const store2 = {};
  const L = loadSceneimg({ getRpCfg: () => cfg }, store2).S;
  const r1 = L.shouldAutoScene("c1", { place: "a" });
  const r2 = L.shouldAutoScene("c1", { place: "b" });
  const r3 = L.shouldAutoScene("c1", { place: "c" });
  const r4 = L.shouldAutoScene("c2", { place: "d" });
  const r5 = L.shouldAutoScene("c3", { place: "e" });
  t("每聊上限 2 次后拦截", r1 === true && r2 === true && r3 === false);
  t("每日上限 3 次后跨聊拦截", r4 === true && r5 === false);
  const st = L.getAutoBudgetState();
  t("预算状态记录每聊/每日用量",
    st.dailyUsed === 3 && st.chats.c1.used === 2 && st.chats.c2.used === 1, JSON.stringify(st.chats));
  t("预算状态持久化到独立键，不覆盖旧 AUTO_STATE_KEY",
    !!store2[L.AUTO_BUDGET_KEY] && typeof JSON.parse(store2[L.AUTO_STATE_KEY]).c1.turns === "number");
}

{
  /* 连续失败熔断 → 冷却/停用 → 手动重置；请求日志可导出且不泄敏感信息；手动 generate 不受预算影响 */
  const store = {};
  let calls = 0, failNet = true;
  const ctxExtra = {
    getRpCfg: () => ({ sceneAuto: true, sceneAutoMaxChat: 50, sceneAutoDailyMax: 50, sceneAutoFailLimit: 2 }),
    RP_NET: {
      generateImage: async () => {
        calls++;
        if (failNet) throw new Error("upstream busy https://secret.example/path?key=abc123");
        return "data:image/png;base64,AAA";
      }
    }
  };
  const { S } = loadSceneimg(ctxExtra, store);
  const apiCfg = { imgSrc: "api", base: "b", key: "sensitive-key", imgModel: "m" };
  const a = await S.autoSceneImage({ cfg: apiCfg, scene: { place: "走廊" }, chatKey: "c1", retries: 0, retryDelay: 0 });
  const b = await S.autoSceneImage({ cfg: apiCfg, scene: { place: "走廊" }, chatKey: "c1", retries: 0, retryDelay: 0 });
  t("连续失败达到阈值后两次返回 null", a === null && b === null && calls === 2);
  t("连续失败熔断：状态 broken 且失败计数/统计可观测",
    S.getAutoBudgetStats().fail === 2 && S.getAutoBudgetStats().failStreak === 2 && S.getAutoBudgetStats().broken === true
    && S.checkAutoBudget("c2").ok === false && S.checkAutoBudget("c2").reason === "breaker");
  const before = calls;
  const c = await S.autoSceneImage({ cfg: apiCfg, scene: { place: "走廊" }, chatKey: "c2", retries: 0, retryDelay: 0 });
  t("熔断后自动配图不再请求上游", c === null && calls === before);
  const log = S.getAutoBudgetLog();
  const exported = S.exportAutoBudget();
  t("请求记录/失败计数有可观测入口并可导出（无密钥/URL 泄露）",
    Array.isArray(log) && log.length === 2 && log.every((x) => x.ok === false)
    && typeof exported === "string" && JSON.parse(exported).stats.fail === 2
    && !/secret\.example|abc123|sensitive-key/.test(exported), exported);

  /* 手动一键生图走 generate，仍不受自动预算/熔断影响 */
  failNet = false;
  const manual = await S.generate(apiCfg, null, "手动重画", 1);
  t("手动 generate 不受自动配图熔断/预算影响", manual === "data:image/png;base64,AAA" && calls === before + 1);

  /* 重启后熔断状态仍在（持久化） */
  failNet = true;
  const { S: S2 } = loadSceneimg(ctxExtra, store);
  t("熔断/用量持久化（重新加载仍停用）",
    S2.getAutoBudgetStats().broken === true && S2.checkAutoBudget("c1").ok === false);

  /* 手动重置后恢复 */
  failNet = false;
  S2.resetAutoBudget();
  const st2 = S2.getAutoBudgetState();
  t("手动重置清除熔断与用量", st2.broken === false && st2.failStreak === 0 && st2.dailyUsed === 0
    && S2.checkAutoBudget("c1").ok === true);
  const ok = await S2.autoSceneImage({ cfg: apiCfg, scene: { place: "走廊" }, chatKey: "c1", retries: 0, retryDelay: 0 });
  t("重置后可继续自动配图并记录成功", ok === "data:image/png;base64,AAA"
    && S2.getAutoBudgetStats().success === 1 && S2.getAutoBudgetStats().failStreak === 0);
}

{
  /* 旧数据兼容：旧 AUTO_STATE_KEY 轮数保留，新预算键独立写入；旧配置缺新字段走默认 */
  const store = { nd_sceneauto_state_v1: JSON.stringify({ c1: { turns: 5 } }) };
  const { S } = loadSceneimg({ getRpCfg: () => ({ sceneAuto: true, sceneAutoMode: "scene", sceneAutoEvery: 3 }) }, store);
  const ok = S.shouldAutoScene("c1", { place: "旧场景" });
  const old = JSON.parse(store[S.AUTO_STATE_KEY]);
  t("旧设置/旧轮数兼容：新预算键存在且旧 AUTO_STATE_KEY 仅轮数递增",
    ok === true && old.c1.turns === 6 && old.c1.used === undefined && !!store[S.AUTO_BUDGET_KEY]);
  t("sceneAutoCfg 旧返回结构不变",
    JSON.stringify(S.sceneAutoCfg()) === JSON.stringify({ on: true, mode: "scene", every: 3 }));
}

console.log(`imgfix: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("FAIL:", e && e.stack || e); process.exit(1); });
