"use strict";
/* P0-15 follow-up: a newer confirmation card removes the obsolete card from the message list. */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const src = fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8");
const start = src.indexOf("function asstConfirmCard(p){");
const end = src.indexOf("\nfunction asstRun(r){", start);
if(start < 0 || end < 0) throw new Error("asstConfirmCard definition not found");
const fnSrc = src.slice(start, end);

let pass = 0, fail = 0;
const t = (name, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", name); } };
function makeNode(){
  return {
    className: "", textContent: "", children: [], parentNode: null,
    appendChild(child){ child.parentNode = this; this.children.push(child); return child; },
    remove(){
      if(!this.parentNode) return;
      const siblings = this.parentNode.children;
      const i = siblings.indexOf(this);
      if(i >= 0) siblings.splice(i, 1);
      this.parentNode = null;
    },
    querySelectorAll(){ return []; },
    querySelector(){ return null; }
  };
}
const box = {
  children: [], scrollTop: 0, scrollHeight: 10,
  appendChild: makeNode().appendChild,
  querySelectorAll(selector){
    if(selector !== ".asst_confirm") return [];
    return this.children.filter(n => n.className.split(/\s+/).includes("asst_confirm"));
  }
};
// Bind appendChild to the message box rather than the temporary node used above.
box.appendChild = function(child){ child.parentNode = this; this.children.push(child); return child; };
const document = { getElementById: id => id === "asst_msgs" ? box : null, createElement: makeNode };
const ctx = { document, console, asstIsDanger: p => !!(p && p.confirm === "double") };
vm.createContext(ctx);
vm.runInContext(fnSrc + "\nthis.__asstConfirmCard = asstConfirmCard;", ctx);

const unrelated = makeNode(); unrelated.className = "asst_msg"; box.appendChild(unrelated);
ctx.__asstConfirmCard({ id: "A", summary: "旧改动单", diffs: [] });
const oldCard = box.children.find(n => n.className.split(/\s+/).includes("asst_confirm"));
t("first pending proposal renders one confirmation card", !!oldCard && box.querySelectorAll(".asst_confirm").length === 1);
ctx.__asstConfirmCard({ id: "B", summary: "新改动单", diffs: [] });
const cards = box.querySelectorAll(".asst_confirm");
t("new proposal removes the obsolete confirmation card", cards.length === 1 && cards[0] !== oldCard);
t("unrelated assistant messages remain", box.children.includes(unrelated));
t("new confirmation card remains interactive", cards[0] && cards[0].children.some(n => n.className === "asst_confirm_row"));

console.log(fail ? `asst_card_cleanup: ${pass} pass, ${fail} fail` : `asst_card_cleanup: ${pass} pass, 0 fail`);
process.exit(fail ? 1 : 0);
