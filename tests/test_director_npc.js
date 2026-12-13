/* S6 导演 NPC 调度回归（2026-12-12）。
 * 负例先红：改动前 parseOutput 不认 npc、buildPrompt 没有可调度名单、
 * getRpCfg 没有 npcCast 开关（2026-12-13 起默认开）。
 * 覆盖：npc 名单校验（名单外丢弃/去重/最多 2 人/无名单全丢）、
 *      buildPrompt 含名单与禁令、npcCast 默认开、关闭后丢弃、开启后导演点名能取到。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const ls = (function(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; } };
})();
let nextReply = "{}";
const ctx = { localStorage: ls, console, Math, Date, JSON,
  RP_NET: { complete: async () => nextReply },
  RP_WORLDSIM: { get: () => null,
    ensure: () => ({ mode: "ancient", era: "乾隆", y: 15, m: 3, d: 12, min: 540, wx: 0, places: [{ id: "p", name: "大观园" }] }),
    fmtTime: () => "乾隆十五年三月十二日 巳时初", weatherName: () => "晴", curPlace: () => ({ name: "大观园" }) },
  getRpCfg: () => ctx.__cfg || {},
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/director.js", "utf8"), ctx);
const D = ctx.RP_DIRECTOR;
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* ---- parseOutput: npc 校验 ---- */
let d = D.parseOutput('{"pacing":"continue","beat":"x","npc":[{"name":"张三","intent":"递茶"}]}', ["张三", "李四"]);
t("名单内 NPC 保留", d && d.npc.length === 1 && d.npc[0].name === "张三" && d.npc[0].intent === "递茶");
d = D.parseOutput('{"pacing":"continue","beat":"x","npc":[{"name":"王五","intent":"闯入"}]}', ["张三"]);
t("名单外 NPC 丢弃", d && d.npc.length === 0);
d = D.parseOutput('{"pacing":"continue","beat":"x","npc":[{"name":"张三"},{"name":"张三"},{"name":"李四"},{"name":"赵六"}]}', ["张三", "李四", "赵六"]);
t("NPC 去重且最多 2 人", d.npc.length === 2 && d.npc[0].name === "张三" && d.npc[1].name === "李四");
d = D.parseOutput('{"pacing":"continue","beat":"x","npc":[{"name":"张三"}]}');
t("未传名单时 NPC 全丢", d && d.npc.length === 0);
d = D.parseOutput('{"pacing":"continue","beat":"x","npc":"坏形状"}', ["张三"]);
t("npc 非数组不炸", d && d.npc.length === 0);
d = D.parseOutput('{"pacing":"continue","beat":"x","npc":[{"name":"张三"}]}', ["张三"]);
t("npc 只有 name 也能用", d.npc.length === 1 && d.npc[0].intent === "");

/* ---- buildPrompt: 可调度名单 ---- */
const prompt = D.buildPrompt("c1", { msgCount: 0, roundsSinceEvent: 0, lastBeat: "", lastPacing: "" },
  { cfg: {}, history: [], hint: { novel: "x" }, cardBrief: "林黛玉",
    castList: [{ name: "张三", brief: "账房先生", voice: "慢条斯理" }, { name: "李四", brief: "门房" }],
    castNames: ["张三", "李四"] });
t("prompt 含可调度名单", prompt.indexOf("可调度配角名单") >= 0 && prompt.indexOf("张三") >= 0 && prompt.indexOf("李四") >= 0);
t("prompt 含名单外禁令", prompt.indexOf("名单外不许新人物登场") >= 0);
t("prompt 含 npc 字段说明", prompt.indexOf("npc=") >= 0);
t("无名单时不出现名单块", D.buildPrompt("c1", {}, { cfg: {}, history: [], hint: {} }).indexOf("可调度配角名单（只能从这里点名") < 0);

/* ---- 开关默认开 ---- */
t("gcfg 默认 npcCast=true", D.gcfg().npcCast === true);

/* ---- 端到端：默认开时保留，显式关闭后丢弃，重新开启后保留 ---- */
const O = extra => Object.assign({ cfg: { base: "b", key: "k", model: "m" }, history: [], hint: {},
  cardBrief: "群聊", castNames: ["张三"], castList: [{ name: "张三", brief: "账房先生" }] }, extra || {});

(async () => {
  ls.clear(); ctx.__cfg = { directorTier: "full" };
  nextReply = '{"pacing":"continue","beat":"风声","npc":[{"name":"张三","intent":"递茶"}]}';
  await D.onUserMessage("g0", O());
  t("未配置该键时默认开：导演点名保留", D.getNpc("g0").length === 1 && D.getNpc("g0")[0].name === "张三");

  ls.clear(); ctx.__cfg = { directorTier: "full", npcCast: false };
  nextReply = '{"pacing":"continue","beat":"风声","npc":[{"name":"张三","intent":"递茶"}]}';
  await D.onUserMessage("g1", O());
  t("显式关闭时 getNpc 为空", D.getNpc("g1").length === 0);

  ls.clear(); ctx.__cfg = { directorTier: "full", npcCast: true };
  nextReply = '{"pacing":"continue","beat":"风声","npc":[{"name":"张三","intent":"递茶"}]}';
  const txt = await D.onUserMessage("g2", O());
  t("开关开启后 getNpc 取到点名", D.getNpc("g2").length === 1 && D.getNpc("g2")[0].name === "张三");
  t("导演简报含可出场配角", txt.indexOf("可出场配角") >= 0 && txt.indexOf("张三") >= 0);

  ls.clear(); ctx.__cfg = { directorTier: "full", npcCast: true };
  nextReply = '{"pacing":"continue","beat":"风声","npc":[{"name":"王五","intent":"闯入"}]}';
  await D.onUserMessage("g3", O());
  t("名单外 NPC 不进 getNpc", D.getNpc("g3").length === 0);

  ls.clear(); ctx.__cfg = { directorTier: "full", npcCast: true };
  nextReply = '{"pacing":"continue","beat":"风声"}';
  await D.onUserMessage("g4", O());
  t("未点名时 getNpc 为空", D.getNpc("g4").length === 0);

  /* 不触发的轮次不应残留上一轮 NPC */
  ls.clear(); ctx.__cfg = { directorTier: "sentinel", npcCast: true };
  nextReply = '{"pacing":"continue","beat":"x","npc":[{"name":"张三"}]}';
  await D.onUserMessage("g5", O()); // 第 1 轮不触发
  t("未触发导演轮 getNpc 为空", D.getNpc("g5").length === 0);

  console.log(`director_npc: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
