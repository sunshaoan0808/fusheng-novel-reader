/* RP_STAGE_STATE 回归：schema 版本/白名单/大小限制/深拷贝/解析/摘要。 */
"use strict";
const path = require("path");
let pass = 0, fail = 0;
const t = (n, ok, d) => { if(ok) pass++; else { fail++; console.log("FAIL:", n, d ? " :: " + d : ""); } };
const S = require(path.join(__dirname, "..", "www", "rp", "stage_state.js"));
const st = S.build({ runId: "honglou", name: "林黛玉", memorySlots: { relationship: "相识", goal: "", secret: "诗稿", state: "" },
  characterDesign: { aliases: ["颦儿"], outfit: "月白衫" }, components: ["bi_narration"], worldTick: { events: { e1: { status: "at_risk" } } } });
t("schema/version", st.schema === "fusheng.stageState" && st.version === 1);
t("build 校验通过", S.validate(st).ok === true);
t("保留字段", st.memorySlots.secret === "诗稿" && st.characterDesign.aliases[0] === "颦儿" && st.components[0] === "bi_narration");
const ser = S.serialize(st);
const parsed = S.parse(ser);
t("序列化往返", parsed.ok && parsed.state.runId === "honglou" && parsed.state.memorySlots.goal === "");
t("坏 JSON 拒绝", S.parse("{bad").ok === false && S.parse("{bad").error === "JSON 解析失败");
t("错 schema 拒绝", S.validate({ schema: "x", version: 1 }).ok === false);
t("错版本拒绝", S.validate({ schema: S.SCHEMA, version: 99 }).ok === false);
t("非对象拒绝", S.validate(null).ok === false && S.validate([]).ok === false);
t("原型键不复制", (()=>{ const o = S.build(JSON.parse('{"runId":"r","__proto__":{"polluted":true},"memorySlots":{"__proto__":"x","a":"b"}}')); return !Object.prototype.hasOwnProperty.call(o.memorySlots, "__proto__") && o.memorySlots.a === "b"; })());
t("摘要", (()=>{ const s = S.summary(st); return s.memoryFilled === 2 && s.components === 1 && s.events === 1; })());
t("超大状态拒绝", (()=>{ const big = S.build({runId:"r"}); big.worldTick = { x: "a".repeat(500001) }; return S.validate(big).ok === false; })());
t("数组过长截断", S.build({components: Array(100).fill("x")}).components.length === 60);
console.log(`stage_state: ${pass} pass, ${fail} fail`);
if(fail) process.exit(1);
