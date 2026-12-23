"use strict";
/* AIRP E: 场景/CG 配图绑定到回复修订，并保留可查的取景摘要。 */
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const ctx = {console, Date, setTimeout, clearTimeout, Promise};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("www/rp/sceneimg.js", "utf8"), ctx);
const S = vm.runInContext("RP_SCENEIMG", ctx);
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("revisionIdOf: legacy message gets stable first revision", () => {
  const m = {mid: "m-1", content: "reply"};
  assert.strictEqual(S.revisionIdOf(m), "m-1:r1");
  assert.strictEqual(S.ensureRevisionId(m), "m-1:r1");
  assert.strictEqual(m.revision, 1);
});

t("framingContext/buildPrompt: records tail, neighbors and character refs", () => {
  const scene = {place: "潇湘馆", present: ["林黛玉"]};
  const view = S.framingContext(scene, {
    excerpt: "前文很长，最后一句是她回头看向窗外。",
    history: [{mid: "u1", role: "user", content: "你还好吗？"}, {mid: "m1", role: "assistant", content: "她回头看向窗外。"}],
    historyIndex: 1,
    appearance: {林黛玉: "月白长裙，长发"}
  });
  assert.ok(view.excerptTail.includes("她回头看向窗外"));
  assert.strictEqual(view.nearbyMessages[0].mid, "u1");
  assert.strictEqual(view.characterRefs[0].name, "林黛玉");
  const p = S.buildPrompt(scene, {viewContext: view});
  assert.ok(p.includes("取景参考："));
  assert.ok(p.includes("近邻消息"));
  assert.ok(p.includes("人物参考图"));
});

t("bindingFor/isBindingCurrent: image is tied to the exact reply revision", () => {
  const m = {mid: "m-2", content: "reply"};
  S.ensureRevisionId(m);
  const b = S.bindingFor(m, {excerptTail: "reply"}, "scene");
  assert.strictEqual(b.boundRevisionId, "m-2:r1");
  assert.strictEqual(S.isBindingCurrent(m, b.boundRevisionId), true);
  S.reviseMessage(m, "message-edited");
  assert.strictEqual(S.isBindingCurrent(m, b.boundRevisionId), false);
});

t("invalidateMessageImages: stale scene/CG images are removed and marked invalid", () => {
  const m = {mid: "m-3", content: "reply", scene: {img: "https://old/scene", boundRevisionId: "m-3:r1"},
    cgImg: "https://old/cg", cgBoundRevisionId: "m-3:r1"};
  S.ensureRevisionId(m);
  assert.strictEqual(S.invalidateMessageImages(m, "message-edited"), true);
  assert.strictEqual(m.scene.img, undefined);
  assert.strictEqual(m.scene.imageBinding.status, "invalid");
  assert.strictEqual(m.cgImg, undefined);
  assert.strictEqual(m.cgBinding.invalidReason, "message-edited");
});

console.log("\n" + n + " 项全过");
