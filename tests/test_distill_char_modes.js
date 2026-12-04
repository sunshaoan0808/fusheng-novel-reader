/* 分级蒸馏回归 (2026-12-03): distillNovel 的 opts.charModes 按人分流——
 * full 精蒸 / batch 粗蒸 (legacy 批量) 同轮混跑。注: 本文件沙盒不加载
 * distill_ledger.js, 测的是账本模块不在场 (回落旧全套链) 口径下的分级
 * 机制; 账本在场时 full 组默认走账本的路由断言在 test_distill_ledger.js
 * 第 7b 节。
 * 覆盖: 一精一粗同轮跑通 + 模式标记 + 分流隔离 (两组互不串调用) /
 * 串名复核覆盖 batch 产物且全员只复核一次 / 进度合成 (full 人x块 +
 * batch 任务口径, 不回退、终点对齐) / checkpoint 续跑不串组 /
 * 全 full、全 batch、不传 charModes、batchProfiles:true 四种旧口径回归 /
 * 中止时第二组不启动。
 * 只用 Node vm, 零依赖 (沙盒搭法同 test_distill_crossname_review.js)。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function sandbox(extra) {
  const mem = new Map();
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set };
  if (extra) Object.assign(sb, extra);
  const ctx = vm.createContext(sb);
  sb.window = sb; sb.globalThis = sb;
  return ctx;
}
const load = (ctx, files) => files.forEach(f => vm.runInContext(rp(f), ctx, { filename: f }));

const ALIAS_MAP = { "黛玉": "林黛玉", "宝玉": "贾宝玉", "宝钗": "薛宝钗" };
const C1 = { id: "c1", title: "一", stage: "early",
  text: "林黛玉进贾府，林黛玉见贾母，林黛玉落座。薛宝钗随后赶到，宝钗向贾母请安。" };
const C2 = { id: "c2", title: "二", stage: "mid",
  text: "林黛玉题诗，林黛玉葬花，林黛玉垂泪。薛宝钗扑蝶，宝钗含笑而立。" };

const MD_DAIYU_OK = ["## 林黛玉",
  "- core_identity: 林黛玉是贾府表小姐，寄居荣国府",
  "- life_experience: 林黛玉幼年丧母，黛玉进京投靠外祖母"].join("\n");
const MD_DAIYU_FLAG = ["## 林黛玉",
  "- core_identity: 林黛玉是贾府表小姐，寄居荣国府",
  "- life_experience: 贾宝玉衔玉而生，宝玉在大观园题额，宝玉被贾政笞挞"].join("\n");
const BATCH_BAOCHAI_OK = { core_identity: "薛宝钗是薛家小姐，宝钗端庄大方",
  life_experience: "薛宝钗随薛姨妈入京，宝钗住进蘅芜苑" };
const BATCH_BAOCHAI_FLAG = { core_identity: "薛宝钗是薛家小姐",
  life_experience: "贾宝玉大闹学堂，宝玉被贾政笞挞，宝玉卧床不起" };
const BATCH_DAIYU_OK = { core_identity: "林黛玉是贾府表小姐，黛玉寄居荣国府" };

/* 三路分发 stub: 裁判 (串名复核员) / 批量 (给定人物列表) / 全套逐人 (其余)。
 * log 记录每路调用: full=[角色名...], batch=[[本块名单]...], judge=次数。 */
function makeLLM(cfg) {
  const log = { full: [], batch: [], judge: 0 };
  const stub = { chat: async (msgs) => {
    const sys = (msgs[0] && msgs[0].content) || "";
    const user = (msgs[1] && msgs[1].content) || "";
    if (sys.indexOf("串名复核员") >= 0) {
      log.judge++;
      return { content: JSON.stringify(cfg.judge(JSON.parse(user))) };
    }
    if (sys.indexOf("给定人物列表") >= 0) {
      const req = JSON.parse(user);
      log.batch.push((req.characters || []).slice());
      const out = {};
      (req.characters || []).forEach(n => { const f = cfg.batchFields(n); if (f) out[n] = f; });
      return { content: JSON.stringify({ characters: out }) };
    }
    const req = JSON.parse(user);
    const name = (req.characters || [])[0];
    log.full.push(name);
    return { content: cfg.fullMd(name) };
  } };
  return { stub, log };
}
function benignCfg() {
  return {
    fullMd: () => MD_DAIYU_OK,
    batchFields: n => (n === "薛宝钗" ? BATCH_BAOCHAI_OK : (n === "林黛玉" ? BATCH_DAIYU_OK : null)),
    judge: () => ({})
  };
}
function boot(llm) {
  const sb = sandbox({ DISTILL_CHUNK: { MAX_CHARS: 6000 }, DISTILL_LLM: llm });
  load(sb, ["distill_prompt_full.js", "distill_crossname.js", "distill_core.js"]);
  return sb.DISTILL_CORE;
}

(async function () {
  /* ── 1. 一精一粗同轮跑通 + 模式标记 + 分流隔离 ─────────────── */
  {
    const { stub, log } = makeLLM(benignCfg());
    const C = boot(stub);
    const fin = await C.distillNovel([C1], ["林黛玉", "薛宝钗"], {
      checkpoint: {}, concurrency: 1, aliasMap: ALIAS_MAP,
      charModes: { "薛宝钗": "batch" } });
    t("混合: 两人都在 final", !!fin["林黛玉"] && !!fin["薛宝钗"]);
    t("混合: 林黛玉字段来自精蒸", /表小姐/.test((fin["林黛玉"] || {}).fields.core_identity || ""));
    t("混合: 薛宝钗字段来自粗蒸", /薛家小姐/.test((fin["薛宝钗"] || {}).fields.core_identity || ""));
    t("混合: 模式标记正确", !!fin.distillModes && fin.distillModes["林黛玉"] === "full" &&
      fin.distillModes["薛宝钗"] === "batch");
    t("混合: distillModes 不可枚举", Object.keys(fin).indexOf("distillModes") < 0 &&
      JSON.stringify(fin).indexOf("distillModes") < 0);
    t("混合: final 键只有角色名", Object.keys(fin).sort().join(",") === "林黛玉,薛宝钗");
    t("混合: 精蒸只调林黛玉", log.full.length === 1 && log.full[0] === "林黛玉");
    t("混合: 粗蒸只调薛宝钗", log.batch.length === 1 && log.batch[0].join(",") === "薛宝钗");
    t("混合: 无串名标记零裁判", log.judge === 0);
    t("混合: parseStats 随合并保留", !!fin.parseStats && typeof fin.parseStats === "object");
    t("混合: crossname 记录已挂", Array.isArray(fin.crossnameStripped) && fin.crossnameStripped.length === 0);
  }

  /* ── 2. 复核覆盖 batch 产物, 且全员只复核一次 ─────────────── */
  {
    const cfg = {
      fullMd: () => MD_DAIYU_FLAG,
      batchFields: n => (n === "薛宝钗" ? BATCH_BAOCHAI_FLAG : null),
      judge: () => ({ life_experience: "cross" })
    };
    const { stub, log } = makeLLM(cfg);
    const C = boot(stub);
    const fin = await C.distillNovel([C1], ["林黛玉", "薛宝钗"], {
      checkpoint: {}, concurrency: 1, aliasMap: ALIAS_MAP,
      charModes: { "薛宝钗": "batch" } });
    t("复核: 裁判恰调两次 (每人一次, 无重复复核)", log.judge === 2);
    t("复核: 精蒸串名字段清空", !!fin["林黛玉"] && fin["林黛玉"].fields.life_experience === "");
    t("复核: 粗蒸串名字段清空", !!fin["薛宝钗"] && fin["薛宝钗"].fields.life_experience === "");
    t("复核: 本人字段保留", /表小姐/.test((fin["林黛玉"] || {}).fields.core_identity || "") &&
      /薛家小姐/.test((fin["薛宝钗"] || {}).fields.core_identity || ""));
    const strippedChars = (fin.crossnameStripped || []).map(s => s.character).sort().join(",");
    t("复核: stripped 记录含两人", (fin.crossnameStripped || []).length === 2 && strippedChars === "林黛玉,薛宝钗");
  }

  /* ── 3. 进度合成: total 恒为两组之和, done 单调不减、终点对齐 ── */
  {
    const { stub } = makeLLM(benignCfg());
    const C = boot(stub);
    const events = [];
    const fin = await C.distillNovel([C1, C2], ["林黛玉", "薛宝钗"], {
      checkpoint: {}, concurrency: 1, aliasMap: ALIAS_MAP,
      charModes: { "薛宝钗": "batch" },
      onProgress: (d, tt) => events.push({ d, t: tt }) });
    t("进度: 有事件", events.length > 0);
    t("进度: total 恒为 4 (full 1人x2块 + batch 2块)", events.every(e => e.t === 4));
    t("进度: done 不回退且不超 total", events.every((e, i) => e.d <= e.t && (i === 0 || e.d >= events[i - 1].d)));
    const last = events[events.length - 1] || {};
    t("进度: 终点对齐 (4/4)", last.d === 4 && last.t === 4);
    t("进度: 两人成品在", !!fin["林黛玉"] && !!fin["薛宝钗"]);
  }

  /* ── 4. checkpoint 续跑不串组 ───────────────────────────────── */
  {
    const cp = {};
    const run1 = makeLLM(benignCfg());
    const C1x = boot(run1.stub);
    const fin1 = await C1x.distillNovel([C1], ["林黛玉", "薛宝钗"], {
      checkpoint: cp, concurrency: 1, aliasMap: ALIAS_MAP,
      charModes: { "薛宝钗": "batch" } });
    t("续跑: 两组 checkpoint 键都在", !!cp["c1|林黛玉"] && !!cp["c1|薛宝钗"]);
    const snapD = fin1["林黛玉"].fields.core_identity, snapB = fin1["薛宝钗"].fields.core_identity;
    const run2 = makeLLM({
      fullMd: () => "## 林黛玉\n- core_identity: 第二轮不应出现的精蒸内容",
      batchFields: () => ({ core_identity: "第二轮不应出现的粗蒸内容" }),
      judge: () => ({})
    });
    const C2x = boot(run2.stub);
    const fin2 = await C2x.distillNovel([C1], ["林黛玉", "薛宝钗"], {
      checkpoint: cp, concurrency: 1, aliasMap: ALIAS_MAP,
      charModes: { "薛宝钗": "batch" } });
    t("续跑: 精蒸零新调用 (全 restore)", run2.log.full.length === 0);
    t("续跑: 粗蒸零新调用 (全 restore)", run2.log.batch.length === 0);
    t("续跑: 林黛玉字段与首轮一致", !!fin2["林黛玉"] && fin2["林黛玉"].fields.core_identity === snapD);
    t("续跑: 薛宝钗字段与首轮一致", !!fin2["薛宝钗"] && fin2["薛宝钗"].fields.core_identity === snapB);
    t("续跑: 模式标记仍正确", !!fin2.distillModes && fin2.distillModes["林黛玉"] === "full" &&
      fin2.distillModes["薛宝钗"] === "batch");
  }

  /* ── 5. 旧口径回归 ─────────────────────────────────────────── */
  {
    /* 5a 不传 charModes: 全套整轮路由不变, 无 distillModes */
    const { stub, log } = makeLLM(benignCfg());
    const C = boot(stub);
    const fin = await C.distillNovel([C1], ["林黛玉"], {
      checkpoint: {}, concurrency: 1, aliasMap: ALIAS_MAP });
    t("回归5a: 无 charModes 走精蒸且有成品", !!fin["林黛玉"] && log.full.length === 1 && log.batch.length === 0);
    t("回归5a: 无 distillModes", fin.distillModes === undefined);
    t("回归5a: full 自带复核记录仍挂", Array.isArray(fin.crossnameStripped));
  }
  {
    /* 5b batchProfiles:true 不传 charModes: legacy 整轮, 无 distillModes */
    const { stub, log } = makeLLM(benignCfg());
    const C = boot(stub);
    const fin = await C.distillNovel([C1], ["薛宝钗"], {
      checkpoint: {}, concurrency: 1, aliasMap: ALIAS_MAP, batchProfiles: true });
    t("回归5b: batchProfiles 走批量且有成品", !!fin["薛宝钗"] && log.batch.length === 1 && log.full.length === 0);
    t("回归5b: 无 distillModes", fin.distillModes === undefined);
  }
  {
    /* 5c charModes 全 full */
    const { stub, log } = makeLLM(benignCfg());
    const C = boot(stub);
    const fin = await C.distillNovel([C1], ["林黛玉"], {
      checkpoint: {}, concurrency: 1, aliasMap: ALIAS_MAP,
      charModes: { "林黛玉": "full" } });
    t("回归5c: 全 full 有成品且标记 full", !!fin["林黛玉"] && !!fin.distillModes &&
      fin.distillModes["林黛玉"] === "full" && log.batch.length === 0);
  }
  {
    /* 5d charModes 全 batch: 两人都走批量一锅, 标记全 batch, 且被复核覆盖 */
    const { stub, log } = makeLLM(benignCfg());
    const C = boot(stub);
    const fin = await C.distillNovel([C1], ["林黛玉", "薛宝钗"], {
      checkpoint: {}, concurrency: 1, aliasMap: ALIAS_MAP,
      charModes: { "林黛玉": "batch", "薛宝钗": "batch" } });
    t("回归5d: 全 batch 两人有成品", !!fin["林黛玉"] && !!fin["薛宝钗"] && log.full.length === 0);
    t("回归5d: 批量名单含两人", log.batch.length === 1 && log.batch[0].length === 2);
    t("回归5d: 标记全 batch", !!fin.distillModes && fin.distillModes["林黛玉"] === "batch" &&
      fin.distillModes["薛宝钗"] === "batch");
    t("回归5d: 复核记录已挂 (全 batch 也统一收尾)", Array.isArray(fin.crossnameStripped));
  }

  /* ── 6. 中止: 第二组不启动, 不复核 ─────────────────────────── */
  {
    const { stub, log } = makeLLM(benignCfg());
    const C = boot(stub);
    const fin = await C.distillNovel([C1], ["林黛玉", "薛宝钗"], {
      checkpoint: {}, concurrency: 1, aliasMap: ALIAS_MAP,
      charModes: { "薛宝钗": "batch" }, shouldAbort: () => true });
    t("中止: 精蒸未调", log.full.length === 0);
    t("中止: 粗蒸组未启动", log.batch.length === 0);
    t("中止: 未复核", log.judge === 0);
    t("中止: 无薛宝钗成品", !fin["薛宝钗"]);
  }

  console.log("distill_char_modes: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
