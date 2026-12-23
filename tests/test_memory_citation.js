/* AIRP D2: memory quotes must be anchored to the analyzed source before persistence. */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const ctx = {console, localStorage, getRpCfg: () => ({leanmem: true}), JSON, Math, Date, RegExp, String, Number, Object, Array, parseInt, parseFloat};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/memory.js", "utf8"), ctx, {filename: "rp/memory.js"});
const M = vm.runInContext("RP_MEM", ctx);
let pass = 0, fail = 0;
const t = (name, fn) => {
  try { const ok = typeof fn === "function" ? fn() : fn;
    if (ok) { pass++; console.log("ok -", name); }
    else { fail++; console.log("FAIL -", name); }
  } catch (e) { fail++; console.log("FAIL -", name, "\n    ", e.stack || e.message); }
};

const source = [
  {id: "m1", content: "甲说：今晚去桥边，别告诉乙。"},
  {id: "m2", content: "乙问起去处，甲没有回答。"}
];
const evidence = {sources: source};

t("normalizeCitationText exported", typeof M.normalizeCitationText === "function");
t("verifyCitation accepts exact source quote", () => {
  const r = M.verifyCitation({sourceId: "m1", text: "今晚去桥边"}, evidence);
  return r.status === "verified" && r.sourceId === "m1";
});
t("verifyCitation ignores whitespace differences", () => {
  const r = M.verifyCitation({sourceId: "m1", text: "今晚 去桥边"}, evidence);
  return r.status === "verified";
});
t("verifyCitation rejects fabricated quote", () => {
  const r = M.verifyCitation({sourceId: "m1", text: "甲说今晚去了城门"}, evidence);
  return r.status === "rejected" && r.reason === "quote-not-found";
});
t("verifyCitation rejects unknown source", () => {
  const r = M.verifyCitation({sourceId: "m9", text: "今晚去桥边"}, evidence);
  return r.status === "rejected" && r.reason === "source-not-found";
});
t("missing evidence is explicit, not a false verification", () =>
  M.verifyCitation("原话", null).status === "unverifiable");

const prev = {migrated3: true, profile3: [], event3: [], record3: [], short: [], long: ""};
const next = M.parseState3(JSON.stringify({
  profile: [
    {text: "真实事实", quote: {sourceId: "m1", text: "今晚去桥边"}},
    {text: "伪造事实", quote: {sourceId: "m1", text: "甲统治了整座城"}}
  ],
  facts: [], event: [], record: []
}), prev, {from: "m1", to: "m2"}, evidence);

t("parseState3 keeps verified quote", () => next.profile3[0].quote && next.profile3[0].quote.text === "今晚去桥边"
  && next.profile3[0].quoteStatus === "verified");
t("parseState3 drops fabricated quote", () => !next.profile3[1].quote && next.profile3[1].quoteStatus === "rejected");
t("parseState3 exposes citation audit counts", () => next.citationAudit.checked === 2
  && next.citationAudit.verified === 1 && next.citationAudit.rejected === 1);

console.log(`memory_citation: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
