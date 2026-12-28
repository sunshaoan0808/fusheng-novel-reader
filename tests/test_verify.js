/* RP_VERIFY 分级验货·硬校验验收（2026-12-02 二期） */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c, x) => { c ? pass++ : (fail++, console.log("FAIL:", n, x !== undefined ? JSON.stringify(x) : "")); };

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; } };
}
global.localStorage = mkStore();
const V = require("../" + WWW + "/rp/verify.js");

/* --- hardCheck 纯逻辑 --- */
{
  const ctx = { spoilerTerms: ["乙丙密谋夺取山寨大"], unbornNames: ["乙"], stageIndex: 1, stageName: "平淡", fateTier: "twist" };
  const sp = V.hardCheck("夜里，乙丙密谋夺取山寨大权的消息传来。", ctx);
  t("剧透命中 severe", sp.length === 1 && sp[0].severity === "severe" && sp[0].type === "剧透", sp);
  const un = V.hardCheck("门被推开，乙走进来，笑道：「好久不见。」", ctx);
  t("未登场出场命中 moderate", un.some(i => i.type === "未登场" && i.severity === "moderate"), un);
  const mention = V.hardCheck("他忽然想起，乙曾在信里提过这件事。", ctx);
  t("只是被提及不算未登场", !mention.some(i => i.type === "未登场"), mention);
  const fiat = V.hardCheck("当夜，二人拜堂成亲，从此相守。", ctx);
  t("低阶段写成亲 = 关系越阶", fiat.some(i => i.type === "关系越阶"), fiat);
  const fiatOk = V.hardCheck("当夜，二人拜堂成亲，从此相守。", { stageIndex: 4, stageName: "倾心" });
  t("倾心阶段写成亲不算越阶", !fiatOk.some(i => i.type === "关系越阶"), fiatOk);
  const fate = V.hardCheck("她终于答应了，众人欢呼。", ctx);
  t("twist 写成功 = 命运违逆", fate.some(i => i.type === "命运违逆"), fate);
  const clean = V.hardCheck("雨声渐密，她把书合上，抬眼看你。", ctx);
  t("干净正文零命中", clean.length === 0, clean);
  t("空输入安全", V.hardCheck("", ctx).length === 0 && V.hardCheck("x", null).length === 0);
}

/* --- 纠偏注一次性语义 --- */
{
  V.addNote("k1", "注一");
  t("noteFor 取走", V.noteFor("k1") === "注一");
  t("noteFor 取后即清", V.noteFor("k1") === "");
  const s = V.summarize([{ desc: "问题甲" }, { desc: "问题乙" }]);
  t("summarize 成指令", s.indexOf("验货纠偏") >= 0 && s.indexOf("问题甲") >= 0 && s.indexOf("问题乙") >= 0);
}

/* 删除回写失败：存储仍可读，旧值仍在。 */
{
  const write = localStorage.setItem;
  const notes = () => JSON.parse(localStorage.getItem("nd_verify_note_v1"));
  V.addNote("a", "旧注");
  V.addNote("b", "别注");
  V.addNote("c", "同文");
  try {
    localStorage.setItem = () => { throw new Error("模拟备注写失败"); };
    t("删除失败仍交付一次", V.noteFor("a") === "旧注");
    t("连续读不重复", V.noteFor("a") === "");
    t("另一键也可独立消费", V.noteFor("c") === "同文");
    V.addNote("a", "写不进去");
    t("新增失败不复活旧注", V.noteFor("a") === "");
    t("故障期间确有残留", notes().a === "旧注");
  } finally { localStorage.setItem = write; }
  t("恢复后只清理不交付", V.noteFor("a") === "");
  t("清理已落盘且保留其他键", !("a" in notes()) && notes().b === "别注");
  V.addNote("c", "同文");
  t("同键同文新增可再取一次", V.noteFor("c") === "同文" && V.noteFor("c") === "");
  t("其他键正常消费", V.noteFor("b") === "别注" && V.noteFor("b") === "");
}

/* --- plotContext：真 plotrun 状态组装 --- */
{
  const WC = { directorDefinitions: [{ title: "蓝图",
    stages: [
      { id: "stage-00", title: "开端", nodeIds: ["n0", "n1", "n2"] },
      { id: "stage-01", title: "高潮决战", nodeIds: ["n3"] }
    ],
    nodes: [
      { id: "n0", stageId: "stage-00", title: "甲上山", actorIds: ["a-甲"], execution: "background", dependsOn: [] },
      { id: "n1", stageId: "stage-00", title: "甲议事", actorIds: ["a-甲"], execution: "foreground", dependsOn: ["n0"] },
      { id: "n2", stageId: "stage-00", title: "乙丙密谋夺取山寨大权", actorIds: ["a-乙", "a-丙"], execution: "background", dependsOn: ["n1"] },
      { id: "n3", stageId: "stage-01", title: "决战", actorIds: ["a-丙"], execution: "foreground", dependsOn: [] }
    ],
    characters: [{ id: "a-甲", name: "甲" }, { id: "a-乙", name: "乙" }, { id: "a-丙", name: "丙" }]
  }] };
  const ctx = { console, JSON, Math, Date, localStorage: mkStore(),
    getWorldcard: id => (id === "wc" ? WC : null),
    RP_WIRING: { favorTier: () => ({ level: 1, levelName: "平淡", value: 25 }) } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/verify.js", "utf8"), ctx);
  const P = ctx.RP_PLOTRUN, VV = ctx.RP_VERIFY;
  const st = P.start("wc", "stage-00");
  P.completeNode(st, "n0");
  st.fate = { n1: { nodeId: "n1", tier: "twist", roll: 90, chance: 45 } };
  P.save(st);
  const pctx = VV.plotContext({ plotrunId: st.id });
  t("plotContext 组装成功", !!pctx, pctx);
  t("剧透词含未来节点标题与未来幕名", pctx.spoilerTerms.some(x => x.indexOf("乙丙密谋") >= 0) && pctx.spoilerTerms.indexOf("高潮决战") >= 0, pctx.spoilerTerms);
  t("未登场 = 乙、丙（甲已出场）", JSON.stringify(pctx.unbornNames.slice().sort()) === JSON.stringify(["丙", "乙"]), pctx.unbornNames);
  t("阶段与命运骰带入", pctx.stageIndex === 1 && pctx.fateTier === "twist", pctx);
  const hit = VV.hardCheck("帐外传来消息：乙丙密谋夺取山寨大权已定。", pctx);
  t("端到端：未来节点内容被 hardCheck 抓到", hit.some(i => i.type === "剧透" && i.severity === "severe"), hit);
}

console.log("verify:", pass + " pass,", fail + " fail");
process.exit(fail ? 1 : 0);
