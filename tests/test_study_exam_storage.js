"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
const E = require("../www/rp/study_exam.js");
const exam = { lessonId: "A" };
const full = { percent: 100, passed: true };

function seed(){
  const data = new Map();
  let blocked = false;
  globalThis.localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem(key, value){
      if(blocked) throw new Error("quota");
      data.set(key, value);
    }
  };
  E.recordAttempt(exam, { percent: 30, passed: false });
  const old = E.getStats("A");
  assert.equal(old.best, 30);
  assert.equal(old.attempts, 1);
  blocked = true;
  return { old, restore(){ blocked = false; } };
}

test("拒写满分不返回新纪录，恢复后仅增加一次", ()=>{
  const { old, restore } = seed();
  const failed = E.recordAttempt(exam, full);
  assert.deepEqual(E.getStats("A"), old);
  assert.equal(E.medalFor("A"), false);
  assert.equal(failed.persisted, false);
  assert.notEqual(failed.best, 100);
  restore();
  const saved = E.recordAttempt(exam, full);
  assert.equal(saved.persisted, true);
  assert.equal(E.getStats("A").attempts, 2);
  assert.equal(E.getStats("A").best, 100);
  assert.equal(E.medalFor("A"), true);
});

test("拒写重置返回失败，恢复后可清除", ()=>{
  const { old, restore } = seed();
  const reset = E.resetStats("A");
  assert.deepEqual(E.getStats("A"), old);
  assert.equal(reset, false);
  restore();
  assert.equal(E.resetStats("A"), true);
  assert.equal(E.getStats("A"), null);
});

test("交卷显示分数和保存失败，重试成功才显示结业章", ()=>{
  const { old, restore } = seed();
  const nodes = [];
  const document = {
    body: { appendChild(){} },
    getElementById: id => nodes.find(n => n.id === id),
    createElement(tag){
      const node = { tag, style: {}, dataset: {}, appendChild(){},
        addEventListener(name, fn){ this[name] = fn; } };
      nodes.push(node);
      return node;
    }
  };
  const source = fs.readFileSync(require.resolve("../www/js/app_study.js"), "utf8");
  const open = vm.runInNewContext(source + "\nstudyExamOpen", { window: {}, document, RP_STUDY_EXAM: E });
  open({ id: "A", kps: [{ steps: [{ question: "1+1?", expect: { type: "number", values: [2] } }] }] });
  nodes.find(n => n.tag === "input").value = "2";
  const button = document.getElementById("studyExamSubmit");
  const msg = document.getElementById("studyExamMsg");
  button.click();
  assert.match(msg.textContent, /100 分/);
  assert.match(msg.textContent, /保存失败/);
  assert.doesNotMatch(msg.textContent, /🎖/);
  assert.deepEqual(E.getStats("A"), old);
  restore();
  button.click();
  assert.match(msg.textContent, /🎖.*100 分/);
  assert.doesNotMatch(msg.textContent, /保存失败/);
  assert.equal(E.getStats("A").attempts, 2);
});
