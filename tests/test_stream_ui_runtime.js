/* P0 流式阅读状态机运行时回归：验证用户意图锁、程序滚动识别和单尾段增量写入。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
/* PF-6：实现并入 app_picker.js；直接执行合并文件中的同一 IIFE。 */
const src = fs.readFileSync(path.join(__dirname, "../www/js/app_picker.js"), "utf8");
let pass = 0, fail = 0;
function t(name, ok){ if(ok) pass++; else { fail++; console.log("FAIL:", name); } }

let rafId = 0;
const rafs = new Map();
class FakeNode {
  constructor(kind){ this.kind = kind; this.children = []; this.parentNode = null; this._text = ""; this.html = ""; this.className = ""; }
  appendChild(node){ this.children.push(node); node.parentNode = this; return node; }
  replaceChildren(fragment){ this.children = fragment.children.slice(); this.children.forEach(n=>n.parentNode = this); }
  insertAdjacentHTML(_where, html){ this.html += String(html); }
  set innerHTML(value){ this.html = String(value); }
  get innerHTML(){ return this.html; }
  set textContent(value){ this._text = String(value); if(this.kind === "text") this.writes = (this.writes || 0) + 1; }
  get textContent(){ return this._text; }
}
const document = {
  createElement:()=>new FakeNode("element"),
  createTextNode:()=>new FakeNode("text"),
  createDocumentFragment:()=>new FakeNode("fragment")
};
const window = {
  document,
  requestAnimationFrame(fn){ const id = ++rafId; rafs.set(id, fn); return id; },
  cancelAnimationFrame(id){ rafs.delete(id); },
  setTimeout,
  clearTimeout,
  __streamMetrics:null,
  md(text){ return "<p>" + text + "</p>"; },
  chatSegHTML(html){ return html; }
};
const context = vm.createContext(Object.assign({window, document, requestAnimationFrame:window.requestAnimationFrame, cancelAnimationFrame:window.cancelAnimationFrame, setTimeout, clearTimeout}, window));
vm.runInContext(src, context, {filename:"app_stream_ui.js"});

function makeLog(top){
  return {
    scrollHeight:1000, clientHeight:500, scrollTop:top, listeners:{},
    addEventListener(name, fn){ (this.listeners[name] ||= []).push(fn); },
    removeEventListener(name, fn){ this.listeners[name] = (this.listeners[name] || []).filter(x=>x !== fn); },
    emit(name, event){ (this.listeners[name] || []).slice().forEach(fn=>fn(event || {})); }
  };
}
const log = makeLog(500);
window.streamFollowBegin(log);
t("底部开始时锁定跟随", window.streamFollowCanFollow(log));
log.emit("touchstart", {touches:[{clientY:100}]});
log.emit("touchmove", {touches:[{clientY:91}]});
t("触摸上滑超过8px立即锁死", !window.streamFollowCanFollow(log));
window.streamFollowEnd();

const log2 = makeLog(500);
window.streamFollowBegin(log2);
window.streamFollowMarkProgrammatic(log2);
log2.scrollTop = 490;
window.streamFollowObserveScroll(log2);
t("程序滚动标记不吞掉偏离目标的用户位移", !window.streamFollowCanFollow(log2));
window.streamFollowEnd();

const log3 = makeLog(500);
window.streamFollowBegin(log3);
window.streamFollowMarkProgrammatic(log3);
window.streamFollowObserveScroll(log3);
t("匹配预期目标的程序滚动不误锁", window.streamFollowCanFollow(log3));
window.streamFollowEnd();

const bubble = new FakeNode("element");
window.streamRenderIncremental(bubble, "第一段\n\n第二段未完");
const tail = bubble.children[1];
t("闭合段落增量解析并保留单一尾文本节点", bubble.children.length === 3 && bubble.children[0].html.includes("第一段") && tail.textContent === "第二段未完");
const beforeWrites = tail.writes || 0;
window.streamRenderIncremental(bubble, "第一段\n\n第二段未完，继续");
t("每次未闭合流式刷新最多一次文本节点写入", (tail.writes || 0) - beforeWrites === 1);
t("未闭合尾段不会被重复追加到完成段落", !bubble.children[0].html.includes("第二段未完"));
window.streamRenderFinalize(bubble, "第一段\n\n第二段完整。", "");
t("完成态执行一次最终解析并清理增量状态", window.__streamMetrics.markdownCalls === 2 && bubble.html.includes("第二段完整。"));

console.log(`\nstream ui runtime: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
