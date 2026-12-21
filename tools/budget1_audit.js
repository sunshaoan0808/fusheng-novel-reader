/* budget1: 用仓库内真实蒸馏卡、世界书、ST 预设和剧情导演素材测量最终 prompt。 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const WWW = path.join(ROOT, "www");
const OUT = path.join(ROOT, "reports", "budget1-data.json");
const cardFile = path.join(WWW, "data", "rp_cards_honglou_full.json");
const presetFile = path.join(ROOT, "tests", "fixtures", "mom-2.4.json");

function loadContext() {
  const store = Object.create(null);
  const localStorage = {
    getItem: key => Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: key => { delete store[key]; },
  };
  const ctx = {
    console,
    localStorage,
    window: {},
    document: { body: {}, createElement: () => ({}) },
    setTimeout,
    clearTimeout,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const file of [
    "data.js",
    "data/run_honglou_full.js",
    "data/worldcard_honglou_full.js",
    "rp/lorebook.js",
    "rp/preset.js",
    "rp/prompt.js",
    "rp/plotrun.js",
  ]) {
    vm.runInContext(fs.readFileSync(path.join(WWW, file), "utf8"), ctx, { filename: file });
  }
  vm.runInContext("globalThis.__RP_PROMPT = RP_PROMPT; globalThis.__RP_PRESET = RP_PRESET;", ctx);
  return ctx;
}

function est(ctx, text) {
  return ctx.__RP_PROMPT.estTokens(String(text || ""));
}

function directorFixture(ctx) {
  const world = ctx.__WORLDCARD_honglou_full;
  const definition = world.directorDefinitions[0];
  const stage = definition.stages[0];
  return {
    id: "budget1-audit",
    runId: "honglou_full",
    stageId: stage.id,
    currentNodeId: stage.nodeIds[0],
    completedNodeIds: [],
    waitRounds: {},
  };
}

function historyFixture() {
  const out = [];
  for (let i = 0; i < 16; i++) {
    out.push({
      role: "user",
      content: `历史用户第${i}轮：我们在大观园谈论潇湘馆、宝玉和黛玉，记住情节细节${"甲乙丙丁".repeat(60)}`,
    });
    out.push({
      role: "assistant",
      content: `历史助手第${i}轮：回应${"春夏秋冬".repeat(60)}`,
    });
  }
  return out;
}

function segmentTokens(assembly, kinds) {
  const set = new Set(kinds);
  return (assembly.segments || [])
    .filter(segment => segment.included && set.has(segment.kind))
    .reduce((sum, segment) => sum + (segment.tokens || 0), 0);
}

function segmentDetails(assembly, kinds) {
  const set = new Set(kinds);
  return (assembly.segments || [])
    .filter(segment => set.has(segment.kind))
    .map(segment => ({
      kind: segment.kind,
      sourcePath: segment.sourcePath,
      tokens: segment.tokens,
      included: !!segment.included,
      reason: segment.reason || null,
      clipped: String(segment.text || "").indexOf("预算裁剪") >= 0,
    }));
}

function share(tokens, denominator) {
  return denominator ? Number((tokens / denominator * 100).toFixed(2)) : 0;
}

function runScenario(ctx, card, run, preset, director, history, maxContext) {
  let captured = null;
  const presetApi = ctx.__RP_PRESET;
  const originalAssemble = presetApi.assemble;
  presetApi.assemble = function wrappedAssemble(presetValue, parts) {
    captured = { preset: presetValue, parts: JSON.parse(JSON.stringify(parts)) };
    return originalAssemble.call(this, presetValue, parts);
  };
  const built = ctx.__RP_PROMPT.buildMessages(card, {
    novel: "红楼梦",
    worldbook: run.worldbook,
    relations: run.relations,
    history,
    persona: "玩家是旁观者",
    arc: "弧光：黛玉与宝玉情深而终成悲剧。",
    stage: "【人生阶段】大观园时期",
    keyEventsStage: "early",
    keyEventsCut: 10,
  }, { maxContext, response: 512, priming: 200, stPreset: preset });

  /* 单聊调用点在 buildMessages 返回后追加导演/世界线素材；按同一消息链追加，
   * 这样 directorTokens 是最终请求的真实额外消耗，而不是预算内的假设值。 */
  const finalMessages = built.messages.map(message => ({ role: message.role, content: message.content }));
  finalMessages.push({ role: "system", content: director });
  const finalMessageTokens = finalMessages.reduce((sum, message) => sum + est(ctx, message.content), 0);
  const assembly = built.lastAssembly;
  if (!captured) throw new Error("未捕获 RP_PRESET.assemble 的最终 parts");
  const parts = captured.parts;
  const markerKeys = new Set(["persona", "charDesc", "charPers", "scenario", "examples", "loreBefore", "lore", "history"]);
  const markerTokens = captured.preset.prompts
    .filter(prompt => prompt && prompt.marker && prompt.enabled !== false)
    .reduce((sum, prompt) => {
      const id = String(prompt.identifier || "");
      const key = id === "personaDescription" ? "persona"
        : id === "charDescription" ? "charDesc"
        : id === "charPersonality" ? "charPers"
        : id === "scenario" ? "scenario"
        : id === "dialogueExamples" ? "examples"
        : id === "worldInfoBefore" ? "loreBefore"
        : id === "worldInfoAfter" ? "lore"
        : id === "chatHistory" ? "history" : "";
      return sum + (key && key !== "history" ? est(ctx, parts[key]) : 0);
    }, 0);
  const presetSystemTokens = ctx.__RP_PRESET.sysTokens(captured.preset, parts);
  const profileTokens = ["charDesc", "charPers", "scenario"].reduce((sum, key) => sum + est(ctx, parts[key]), 0);
  const presetTokens = Math.max(0, presetSystemTokens - markerTokens);
  const worldbookTokens = est(ctx, parts.loreBefore) + est(ctx, parts.lore);
  const historyTokens = (parts.history || []).reduce((sum, message) => sum + est(ctx, message.content) + 6, 0);
  const directorTokens = est(ctx, director);
  const tracked = profileTokens + presetTokens + worldbookTokens + historyTokens + directorTokens;
  const otherTokens = Math.max(0, finalMessageTokens - tracked);
  const denominator = finalMessageTokens;
  const profileText = finalMessages.map(message => message.content).join("\n");
  const fields = card.fields || {};
  const profileSignals = ["core_identity", "appearance_feature", "speech_style", "life_timeline", "ooc_redline"].map(field => {
    const rendered = ctx.__RP_PROMPT.renderFields(card, [field], "early", 10);
    const sample = rendered.slice(0, 32);
    return { field, sample, present: !!rendered && profileText.indexOf(rendered.slice(0, 24)) >= 0 };
  });
  const profileKinds = new Set(["identity", "core", "arc", "stage", "speech", "timeline", "examples", "appearance", "background", "relations"]);
  const ignoredDistillKinds = (built.stats.stDropped || []).filter(name => profileKinds.has(name));

  return {
    maxContext,
    available: built.stats.avail,
    assembly: {
      coreMessageTokens: assembly.totals.messagesTokens,
      finalMessageTokens,
      sysTokens: built.stats.sysTokens,
      historyTokens: built.stats.histTokens,
      historyKept: built.stats.histKept,
      historyDropped: built.stats.histDropped,
      droppedSegments: built.stats.droppedSegs,
      stDropped: built.stats.stDropped,
    },
    sources: {
      distillProfile: { tokens: profileTokens, share: share(profileTokens, denominator) },
      preset: { tokens: presetTokens, share: share(presetTokens, denominator) },
      worldbook: { tokens: worldbookTokens, share: share(worldbookTokens, denominator), hits: built.stats.loreHits },
      history: { tokens: historyTokens, share: share(historyTokens, denominator) },
      director: { tokens: directorTokens, share: share(directorTokens, denominator) },
      other: { tokens: otherTokens, share: share(otherTokens, denominator) },
    },
    profileSignals,
    profileClipped: ["charDesc", "charPers", "scenario"].some(key => String(parts[key] || "").indexOf("预算裁剪") >= 0),
    capturedParts: {
      profile: {
        charDescTokens: est(ctx, parts.charDesc),
        charPersTokens: est(ctx, parts.charPers),
        scenarioTokens: est(ctx, parts.scenario),
      },
      worldbook: {
        loreBeforeTokens: est(ctx, parts.loreBefore),
        loreAfterTokens: est(ctx, parts.lore),
      },
    },
    segmentDetails: segmentDetails(assembly, [
      "charDesc", "charPers", "scenario", "lore", "loreBefore", "stPreset", "history", "post",
    ]),
    ignoredDistillKinds,
    finalMessageCount: finalMessages.length,
  };
}

function main() {
  const ctx = loadContext();
  const data = ctx.__DATA__;
  const card = JSON.parse(fs.readFileSync(cardFile, "utf8")).find(item => item.name === "林黛玉");
  if (!card) throw new Error("找不到真实蒸馏卡：林黛玉");
  const run = data.runs.honglou_full;
  const presetResult = ctx.__RP_PRESET.parseFile(fs.readFileSync(presetFile, "utf8"));
  if (!presetResult.ok) throw new Error("真实 MoM 预设解析失败：" + presetResult.err);
  const preset = presetResult.preset;
  const director = ctx.RP_PLOTRUN.directorBlock(directorFixture(ctx));
  const history = historyFixture();
  const scenarios = [32768, 8192, 4096, 2048].map(maxContext =>
    runScenario(ctx, card, run, preset, director, history, maxContext));
  const result = {
    schema: "budget1.prompt-audit.v1",
    baseline: "8042c398189dd19e968a7e3160e880fb5b887f78",
    generatedAt: new Date().toISOString(),
    method: {
      entry: "RP_PROMPT.buildMessages",
      code: ["www/rp/prompt.js:780", "www/rp/preset.js:754", "www/rp/plotrun.js:370"],
      card: "www/data/rp_cards_honglou_full.json :: 林黛玉",
      run: "www/data/run_honglou_full.js :: honglou_full",
      worldbook: "www/data/run_honglou_full.js :: runs.honglou_full.worldbook",
      preset: "tests/fixtures/mom-2.4.json",
      director: "RP_PLOTRUN.directorBlock(real first stage/node)",
      denominator: "最终 messages 内容的 estTokens；director 按真实调用点在 buildMessages 返回后追加",
      history: "32 条 user/assistant 消息对，内容带真实书内地点/人物关键词以触发世界书",
    },
    inputSizes: {
      cardFields: Object.keys(card.fields || {}).length,
      cardFieldChars: Object.values(card.fields || {}).reduce((sum, value) => sum + String(value == null ? "" : value).length, 0),
      runWorldbookEntries: run.worldbook.length,
      runRelations: run.relations.length,
      presetEntries: preset.prompts.length,
      presetEnabledEntries: preset.prompts.filter(item => item.enabled !== false).length,
      presetMarkers: preset.prompts.filter(item => item.marker).length,
      directorChars: director.length,
      historyMessages: history.length,
    },
    scenarios,
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + "\n");
  console.log(OUT);
  for (const scenario of scenarios) {
    console.log(JSON.stringify({ maxContext: scenario.maxContext, sources: scenario.sources,
      historyKept: scenario.assembly.historyKept, profileClipped: scenario.profileClipped,
      ignoredDistillKinds: scenario.ignoredDistillKinds }, null, 2));
  }
}

main();
