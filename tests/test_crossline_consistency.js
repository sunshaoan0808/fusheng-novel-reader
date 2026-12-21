/* crosslinefix 回归：穿越记忆调用和关系档案聚合必须沿用 AIRP D1 视角过滤。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function storeOf() {
  const data = {};
  return {
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: k => { delete data[k]; },
    key: i => Object.keys(data)[i] || null,
    get length() { return Object.keys(data).length; }
  };
}

function loadArchive() {
  const localStorage = storeOf();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout() {}, localStorage };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ["rp/escutil.js", "rp/memory.js", "rp/apex.js", "rp/bonds.js", "rp/relation_archive.js"]) {
    let src = fs.readFileSync(WWW + "/" + f, "utf8");
    if (f === "rp/memory.js") src += "\n;globalThis.RP_MEM = RP_MEM;";
    vm.runInContext(src, ctx, { filename: f });
  }
  return { ctx, M: vm.runInContext("RP_MEM", ctx), R: ctx.RP_RELARCHIVE };
}

function extractFn(src, name) {
  const m = src.match(new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\("));
  assert(m, "missing " + name);
  const start = src.indexOf("{", m.index);
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(m.index, i + 1);
  }
  throw new Error("unclosed " + name);
}

async function checkTraversePerspective() {
  const localStorage = storeOf();
  const ctx = { console, localStorage, Date, Promise, setTimeout: () => 0, clearTimeout() {} };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  const trav = { id: "t1", mode: "soul", worldKind: "book", worldId: "book-r1", charName: "甲", worldName: "测试书" };
  let captured = null;
  const memory = {
    maybeAnalyze: async () => {},
    renderBudgeted: (runId, name, budget, opts) => {
      captured = { runId, name, budget, opts };
      return { text: "" };
    },
    renderPrompt: () => "",
    get: () => ({})
  };
  Object.assign(ctx, {
    RP_MEM: memory,
    RP_TRAVERSE: {
      get: id => id === "t1" ? trav : null,
      travCard: () => null,
      getState: () => ({}),
      saveState: () => {},
      mergeState: s => s,
      parseWsBlock: text => ({ patch: null, clean: text }),
      buildMessages: () => ({ messages: [{ role: "system", content: "" }], preview: "", stats: {} })
    },
    RP_NET: { complete: async () => "回复", stream: async () => "回复" },
    cardTempOf: (_card, temp) => temp,
    applyRegex: text => text,
    getRegex: () => null,
    travRegexName: () => "",
    userLore: () => [],
    mapHistory: h => h,
    newMsg: (role, content) => ({ role, content }),
    tagUserMsg: m => m
  });
  vm.createContext(ctx);
  vm.runInContext(extractFn(fs.readFileSync(WWW + "/rp/chat.js", "utf8"), "sendTraverse"), ctx);
  await vm.runInContext("sendTraverse('t1', '继续', {history: [], cfg: {}, stream: false})", ctx);
  assert(captured, "sendTraverse should render memory");
  const p = captured.opts.perspective;
  assert(p && p.world === "book-r1" && p.worldId === "book-r1" &&
    Array.isArray(p.characterIds) && p.characterIds.length === 1 && p.characterIds[0] === "甲");
}

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log("FAIL:", name, "—", e.message); }
}

(async () => {
  test("档案读取共同事件", () => {
    const { M, R } = loadArchive();
    M.save("r1", "甲", { migrated3: true, profile3: [], record3: [], event3: [
      { id: 1, topic: "共同约定", state: "周末见面", kind: "关系", agreements: "周末见", knowledge: { world: "shared" } }
    ] });
    assert(R.collect("r1", "甲").promises.some(x => x.text === "周末见"));
  });

  test("档案过滤另一角色私密事件", () => {
    const { M, R } = loadArchive();
    M.save("r1", "甲", { migrated3: true, profile3: [], record3: [], event3: [
      { id: 1, topic: "私密边界", state: "甲只对乙透露", kind: "关系",
        knowledge: { world: "private", characterIds: ["乙"] } }
    ] });
    const archive = R.collect("r1", "甲");
    assert(!archive.experiences.some(x => x.text.includes("甲只对乙透露")));
  });

  try {
    await checkTraversePerspective();
    pass++;
  } catch (e) {
    fail++;
    console.log("FAIL:", "穿越记忆调用传入 world/worldId/characterIds 视角", "—", e.message);
  }

  console.log(`crossline_consistency: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
