// 三期 NPC 主动门控：关系门 / 阶梯退避 / 每日上限 / 静默时段 / 回复清零。
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const store = {};
const ctx = { localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  console };
vm.createContext(ctx);
/* 来信 plan 依赖日程/羁绊簿只读模块；先后顺序与 index.html 一致 */
vm.runInContext(fs.readFileSync(__dirname + "/../www/rp/bonds.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync(__dirname + "/../www/rp/lifesim.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync(__dirname + "/../www/rp/ambient.js", "utf8"), ctx);
const A = ctx.RP_AMBIENT;
const L = ctx.RP_LETTERS;
assert.ok(A, "RP_AMBIENT 导出");
assert.ok(L, "RP_LETTERS 导出（并入 ambient.js，不新增静态 script）");
assert.strictEqual(A.LETTERS, L, "RP_AMBIENT.LETTERS 挂载");

const H = 3600 * 1000;
const T0 = new Date("2026-06-01T10:00:00").getTime(); // 周一上午，非静默
const CK = "run|甲", K = "chat1";

// 缺席时长：首次打开 0，之后按间隔
assert.strictEqual(A.openAbsence(K, T0), 0);
assert.strictEqual(A.openAbsence(K, T0 + 7 * H), 7 * H);

// 关系不够深 -> favor 门
assert.strictEqual(A.eligibility(K, CK, T0 + 7 * H, 59, 7 * H).why, "favor");
// 关系够、缺席够（u=0 需 6h） -> ok
assert.strictEqual(A.eligibility(K, CK, T0 + 7 * H, 60, 7 * H).ok, true);
// 缺席不够 -> soon
assert.strictEqual(A.eligibility(K, CK, T0 + 7 * H, 80, 3 * H).why, "soon");

// 发出一条：当日全局上限生效
A.markSent(CK, T0 + 7 * H);
assert.strictEqual(A.eligibility(K, "run|乙", T0 + 8 * H, 90, 30 * H).why, "daily");

// 次日：u=1 需 2 天缺席
const T1 = T0 + 24 * H;
assert.strictEqual(A.eligibility(K, CK, T1, 80, 30 * H).why, "soon");
assert.strictEqual(A.eligibility(K, CK, T1 + 24 * H, 80, 49 * H).ok, true);

// 连发到 3 条未回 -> stopped；玩家回复清零
A.markSent(CK, T1 + 24 * H);
A.markSent(CK, T1 + 4 * 24 * H);
assert.strictEqual(A.eligibility(K, CK, T1 + 12 * 24 * H, 80, 8 * 24 * H).why, "stopped");
A.markAnswered(CK);
assert.strictEqual(A.eligibility(K, CK, T1 + 12 * 24 * H, 80, 8 * 24 * H).ok, true);

// 静默时段（23:30）-> quiet（先于每日上限判断，用另一天验证）
const TQ = new Date("2026-06-05T23:30:00").getTime();
assert.strictEqual(A.isQuiet(TQ), true);
assert.strictEqual(A.eligibility(K, CK, TQ, 90, 99 * H).why, "quiet");

// 总开关
A.setEnabled(false);
assert.strictEqual(A.eligibility(K, CK, T1, 90, 99 * H).why, "off");
A.setEnabled(true);

// 离线摘要到期：缺席 >= 12h 且间隔已到
assert.strictEqual(A.digestDue(K, T0, 11 * H), false);
assert.strictEqual(A.digestDue(K, T0, 13 * H), true);
A.markDigest(K, T0);
assert.strictEqual(A.digestDue(K, T0 + H, 13 * H), false);

/* ================= 来信信箱 / 离线生活（纯规则零 LLM） ================= */

/* plan：按缺席时长给 1-3 条，时辰取样自缺席窗口，日程来自 RP_LIFESIM.whereIs */
const p1 = L.plan({ name: "甲", identity: "", absenceMs: 7 * H, now: T0 });
assert.strictEqual(p1.length, 1, "缺席 7h -> 1 条");
assert.strictEqual(p1[0].read, false); assert.strictEqual(p1[0].accepted, false);
assert.ok(p1[0].text.includes(p1[0].place), "片段包含 whereIs 的地点");
assert.ok(p1[0].text.includes(p1[0].act), "片段包含 whereIs 的作息");
assert.ok(p1[0].text.includes(p1[0].daypart), "片段包含时辰");
assert.strictEqual(L.plan({ name: "甲", absenceMs: 20 * H, now: T0 }).length, 2, "缺席 20h -> 2 条");
const p3 = L.plan({ name: "甲", absenceMs: 40 * H, now: T0 });
assert.strictEqual(p3.length, 3, "缺席 40h -> 3 条（上限 3）");
const pLong = L.plan({ name: "甲", absenceMs: 30 * 24 * H, now: T0 });
assert.strictEqual(pLong.length, 3, "再久也至多 3 条");
assert.deepStrictEqual(L.plan({ name: "甲", identity: "", absenceMs: 40 * H, now: T0 }), p3, "生成确定性");
assert.ok(p3[0].ts >= T0 - 40 * H && p3[2].ts <= T0, "取样点落在缺席窗口内");
assert.notStrictEqual(p3[0].id, p3[1].id, "id 唯一");

/* 羁绊旧事：有 RP_BONDS 条目时末条带旧事文本 */
const pb = L.plan({ name: "甲", identity: "", absenceMs: 7 * H, now: T0,
  bonds: [{ kind: "救命", text: "雪夜相救" }] });
assert.strictEqual(pb.length, 1);
assert.strictEqual(pb[0].kind, "bond");
assert.ok(pb[0].text.includes("雪夜相救") && pb[0].text.includes("救命"), "便笺带羁绊旧事");
assert.ok(!L.plan({ name: "甲", absenceMs: 7 * H, now: T0 })[0].text.includes("旧事"), "无羁绊时不编旧事");

/* 话术红线：不内疚 / 不 FOMO / 不挽留 */
const allTexts = pLong.concat(pb).map(x => x.text).join("\n");
assert.ok(!/等你|回来|想你|念你|是不是忘|再不|别走|冷落|亏欠|白等|一个人/.test(allTexts),
  "便笺模板不触发话术红线: " + allTexts);

/* 门控复用 RP_AMBIENT：关系门 / 静默时段 / 缺席首档 / 阶梯退避 / 开关 */
const LK = "run|甲|" + "letters1", LCHAR = "run|乙";
assert.strictEqual(L.onOpen(LK, "run", "乙", T0, 59, 7 * H), 0, "好感不够不入信箱");
assert.strictEqual(L.list(LK).length, 0);
assert.strictEqual(L.onOpen(LK, "run", "乙", T0, 80, 3 * H), 0, "缺席不足 6h 不入信箱");
assert.strictEqual(L.onOpen(LK, "run", "乙", TQ, 90, 30 * H), 0, "静默时段不入信箱");
assert.strictEqual(L.onOpen(LK, "run", "乙", T0, 80, 7 * H), 1, "达标 -> 1 条入信箱");
assert.strictEqual(L.unread(LK), 1, "未读数=1");
assert.strictEqual(L.onOpen(LK, "run", "乙", T0 + 8 * H, 80, 7 * H), 0, "退避：1 条未回后需 2 天缺席");
/* 取样时间都挑在白天非静默（上午 10 点），避免撞 23:00-08:00 静默门 */
const T2 = T0 + 48 * H, T3 = T0 + 72 * H, T4 = T0 + 7 * 24 * H, T5 = T0 + 30 * 24 * H;
assert.strictEqual(L.onOpen(LK, "run", "乙", T2, 80, 49 * H), 3, "退避满 2 天 -> 再入 3 条");
assert.strictEqual(L.onOpen(LK, "run", "乙", T3, 80, 49 * H), 0, "2 条未回后需 7 天缺席");
assert.strictEqual(L.onOpen(LK, "run", "乙", T4, 80, 8 * 24 * H), 3, "满 7 天再入一批");
assert.strictEqual(A.lettersEligible(LK, LCHAR, T5, 80, 30 * 24 * H).why, "stopped", "连 3 批未回即停");
A.setEnabled(false);
assert.strictEqual(A.lettersEligible(LK, LCHAR, T5, 80, 30 * 24 * H).why, "off");
assert.strictEqual(L.onOpen(LK, "run", "乙", T5, 80, 30 * 24 * H), 0, "总开关关 -> 不入信箱");
A.setEnabled(true);
/* 玩家回复（markAnswered）清零来信阶梯，文案与主动消息同口径 */
A.markAnswered(LCHAR);
assert.strictEqual(A.lettersEligible(LK, LCHAR, T5, 80, 30 * 24 * H).ok, true, "回复清零后可再来信");

/* 条数上限（落盘有界）+ 未读上限 + 读/收下状态 */
const CAPK = "cap|" + "letters";
const bulk = [];
for (let i = 0; i < 40; i++) bulk.push({ id: "B" + i, ts: T0 + i * 1000, name: "乙", daypart: "上午", place: "田间", act: "忙活", kind: "life", text: "片段" + i, read: false, accepted: false });
L.add(CAPK, bulk);
assert.ok(L.list(CAPK).length <= L.MAX_PER_CHAT, "条数不超过上限 " + L.MAX_PER_CHAT);
assert.strictEqual(L.list(CAPK).length, L.MAX_PER_CHAT);
assert.ok(L.unread(CAPK) <= L.MAX_UNREAD, "未读不超过上限 " + L.MAX_UNREAD);
assert.strictEqual(L.list(CAPK)[0].id, "B39", "新信在前");
const firstId = L.list(CAPK)[0].id;
assert.strictEqual(L.markRead(CAPK, firstId), true);
assert.strictEqual(L.find(CAPK, firstId).read, true);
assert.strictEqual(L.unread(CAPK), L.MAX_UNREAD - 1, "已读不计未读");
assert.strictEqual(L.markAccepted(CAPK, firstId), true);
assert.strictEqual(L.find(CAPK, firstId).accepted, true);

/* ---- 界面接线（假 DOM，零浏览器依赖） ---- */
function fakeEl(tag) {
  const e = { tagName: String(tag || "").toUpperCase(), id: "", className: "", title: "", textContent: "", innerHTML: "",
    style: {}, children: [], attrs: {}, parentNode: null,
    classList: { _s: {}, add(c) { this._s[c] = 1; }, remove(c) { delete this._s[c]; }, contains(c) { return !!this._s[c]; } },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    addEventListener(t, fn) { (this._ev = this._ev || {})[t] = fn; },
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    insertBefore(c, ref) { const i = this.children.indexOf(ref); if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); c.parentNode = this; return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  };
  return e;
}
function findById(root, id) {
  if (!root) return null;
  if (root.id === id) return root;
  for (const c of root.children || []) { const r = findById(c, id); if (r) return r; }
  return null;
}
const viewRoot = fakeEl("div"); viewRoot.id = "view";
const headEl = fakeEl("div"); headEl.id = "chathead";
const menuBtn = fakeEl("button"); menuBtn.className = "menubtn"; menuBtn.title = "菜单";
headEl.appendChild(menuBtn);
viewRoot.appendChild(headEl);
ctx.document = {
  body: fakeEl("body"),
  getElementById(id) { return id === "view" ? viewRoot : findById(viewRoot, id); },
  createElement(t) { return fakeEl(t); }
};
ctx.document.body.appendChild(viewRoot);
const histStore = {};
ctx.chatHistKey = () => "ui|" + "letters";
ctx.CHAT = { runId: "run", name: "乙", mode: "single" };
ctx.getHist = k => (histStore[k] || []).slice();
ctx.saveHist = (k, h) => { histStore[k] = h.slice(); return { durableSaved: true }; };
ctx.renderChat = () => {};

/* 入口：单聊顶栏插入信封按钮，位于菜单钮之前，未读角标=未读数 */
L.add("ui|" + "letters", [{ id: "U1", ts: T0, name: "乙", daypart: "上午", place: "田间", act: "忙活", kind: "life", text: "午前在田间忙活。", read: false, accepted: false }]);
L.mountHead();
const btn = findById(viewRoot, "letters_btn");
assert.ok(btn, "顶栏信封入口已挂载");
assert.strictEqual(btn.className, "menubtn ltbtn");
assert.ok(btn.title.includes("来信"), "入口有可发现的标题");
assert.strictEqual(headEl.children[0], btn, "信封在菜单钮之前");
assert.strictEqual(headEl.children[1], menuBtn);
const badge = findById(viewRoot, "letters_badge");
assert.strictEqual(badge.textContent, "1", "未读角标=1");
assert.strictEqual(badge.style.display, "inline-flex");

/* 群聊/穿越不放入口 */
ctx.CHAT.mode = "group";
L.mountHead();
assert.strictEqual(findById(viewRoot, "letters_btn"), null, "群聊不挂信封入口");
ctx.CHAT.mode = "single";
L.mountHead();
assert.ok(findById(viewRoot, "letters_btn"), "切回单聊重新挂上");

/* 点开面板：复用 giftsheet，列出信件，点"收下"转为对话开场 */
btn._ev.click({ stopPropagation() {} });
const sheet = findById(viewRoot, "lettersheetsheet");
assert.ok(sheet, "点信封打开信箱面板");
assert.strictEqual(sheet.className, "giftsheet");
function collectText(n, out) { out = out || []; if (n.textContent) out.push(n.textContent); (n.children || []).forEach(c => collectText(c, out)); return out; }
assert.ok(collectText(sheet).includes("午前在田间忙活。"), "信件正文上屏");
let acceptBtn = null;
(function walk(n) { if (n.textContent === "收下") acceptBtn = n; (n.children || []).forEach(walk); })(sheet);
assert.ok(acceptBtn, "未收下信件带收下按钮");
acceptBtn.onclick();
assert.strictEqual(findById(viewRoot, "lettersheetsheet"), null, "收下后关闭面板");
const uh = histStore["ui|" + "letters"] || [];
assert.strictEqual(uh.length, 1, "收下写入一条对话消息");
assert.strictEqual(uh[0].role, "assistant");
assert.strictEqual(uh[0].content, "午前在田间忙活。");
assert.strictEqual(uh[0].letterOpening, true, "空历史时作为对话开场");
assert.strictEqual(uh[0].letter.id, "U1");
assert.strictEqual(L.find("ui|" + "letters", "U1").accepted, true);
assert.strictEqual(L.unread("ui|" + "letters"), 0);
L.updateBadge();
assert.strictEqual(findById(viewRoot, "letters_badge").style.display, "none", "无未读时角标隐藏");

/* 落盘失败不标记收下 */
L.add("ui|" + "letters", [{ id: "U2", ts: T0, name: "乙", daypart: "夜晚", place: "家中", act: "早已睡下", kind: "life", text: "夜里睡了。", read: false, accepted: false }]);
ctx.saveHist = () => ({ durableSaved: false });
assert.strictEqual(L.acceptLetter("U2"), false, "写盘失败返回 false");
assert.strictEqual(L.find("ui|" + "letters", "U2").accepted, false, "写盘失败不标记收下");

/* 接线静态断言：showChat 挂入口、ambientOnOpen 触发来信 */
const core = fs.readFileSync(__dirname + "/../www/js/app_chat_core.js", "utf8");
const plot = fs.readFileSync(__dirname + "/../www/js/app_plotline.js", "utf8");
assert.ok(core.includes("RP_LETTERS.mountHead"), "showChat 接线 mountHead");
assert.ok(plot.includes("RP_LETTERS.onOpen"), "ambientOnOpen 接线 onOpen");
assert.ok(plot.indexOf("RP_LETTERS.onOpen") < plot.indexOf("RP_HB.runCheck"), "来信生成不依赖 LLM 配置");

console.log("test_ambient ok");
