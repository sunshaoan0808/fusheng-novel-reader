'use strict';
/* 回归：小助手面板沉浸式（全屏阅读）下滑到最底恢复 chrome 时反复闪烁。
 * 真实竞态链（2026-12-15 真机实报）：
 *  1) asstImmSet(false) 在 scroll 处理器里改了 scrollTop 并同步 lastST，
 *     处理器末尾又用事件里的旧 st 覆盖 lastST；
 *  2) 补偿后的 scroll 事件 st < lastST 被当成"用户上滑"累计 upAcc；
 *  3) 恢复 chrome 后 dist 变大 → 立刻满足再次收起条件 → 1~2ms 内来回切换。
 * 用最小假 DOM 复刻布局（chrome 收起/展开改变 msgs top 与 clientHeight），
 * 驱动真实 app_chat_settings.js 的 asstImm* 函数，断言：
 *  - 滑到底恢复后停在非沉浸、贴底，不因补偿滚动重新收起；
 *  - 收起/展开时首行屏幕位置锚定不跳（top - scrollTop 不变）；
 *  - 点按恢复（非底部）也保持首行锚点。 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const SRC = process.env.ASST_SRC || path.join(__dirname, '..', 'www', 'js', 'app_chat_settings.js');

const WIN_TOP = 56, WIN_H = 776, CONTENT_H = 3000;
const HEAD_H = 60, CHIPS_H = 131, INPUT_H = 61;

function mkEl() {
  return {
    style: {}, _cls: {},
    classList: {
      add(c) { this._el._cls[c] = true; },
      remove(c) { this._el._cls[c] = false; },
      toggle(c, on) { this._el._cls[c] = !!on; this._el.toggles++; },
      contains(c) { return !!this._el._cls[c]; },
    },
    addEventListener() {}, removeEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
  };
}

const head = mkEl(), chips = mkEl(), input = mkEl();
for (const el of [head, chips, input]) { el.classList._el = el; el.toggles = 0; }
const listeners = {};
let stVal = 0, pending = false;
const msgs = mkEl();
function topChrome() { return head._cls['asst-chrome-away'] ? 0 : HEAD_H; }
function bottomChrome() {
  return (chips._cls['asst-chrome-away'] ? 0 : CHIPS_H) + (input._cls['asst-chrome-away'] ? 0 : INPUT_H);
}
function clientHeight() { return WIN_H - topChrome() - bottomChrome(); }
function maxST() { return Math.max(0, CONTENT_H - clientHeight()); }
Object.defineProperty(msgs, 'clientHeight', { get: clientHeight });
Object.defineProperty(msgs, 'scrollHeight', { get: () => CONTENT_H });
Object.defineProperty(msgs, 'offsetHeight', { get: clientHeight });
Object.defineProperty(msgs, 'scrollTop', {
  get: () => stVal,
  set: (v) => {
    v = Math.max(0, Math.min(maxST(), Number(v) || 0));
    if (v !== stVal) { stVal = v; pending = true; }
  },
});
msgs.getBoundingClientRect = () => ({ left: 0, top: WIN_TOP + topChrome(), right: 390, bottom: WIN_TOP + WIN_H, width: 390, height: clientHeight() });
msgs.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };

const win = mkEl();
win.querySelector = (sel) => sel === '.asst_head' ? head : sel === '.asst_input' ? input : null;
const document = {
  addEventListener() {}, getElementById(id) {
    if (id === 'asst_win') return win;
    if (id === 'asst_msgs') return msgs;
    if (id === 'asst_chips') return chips;
    if (id === 'asst_ctx') return null;
    return null;
  },
  querySelector() { return null; }, createElement() { return mkEl(); }, body: { appendChild() {} },
};
const ctx = {
  document, console, Math, Date, Promise, Object, Array, String, Number, JSON,
  setTimeout: () => 0, clearTimeout() {},
  localStorage: { getItem() { return null; }, setItem() {} },
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(SRC, 'utf8'), ctx, { filename: 'app_chat_settings.js' });

let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log('FAIL: ' + n + (extra !== undefined ? ' ' + JSON.stringify(extra) : ''))); };

function firePending(limit = 30) {
  let n = 0;
  while (pending && n < limit) {
    pending = false;
    (listeners.scroll || []).forEach(fn => fn());
    n++;
  }
  return n;
}
function reset() {
  stVal = 0; pending = false;
  for (const k of Object.keys(listeners)) listeners[k] = [];
  for (const el of [head, chips, input]) { el._cls = {}; el.toggles = 0; }
  ctx.asstImmAttach();
  ctx.__asstImm.armed = true;
}

/* ---------- 1) 沉浸下滑到最底：恢复 chrome 且不再反复收起 ---------- */
reset();
msgs.scrollTop = maxST(); firePending();          /* 先到底部（全显示） */
const shownMax = maxST();
t('全显示时可滚到底', shownMax > 1000, shownMax);
msgs.scrollTop = shownMax - 300; firePending();    /* 上滑进历史 >24 且离底 >140 */
t('上滑进入沉浸', ctx.__asstImm.on === true && head._cls['asst-chrome-away'] === true);
t('沉浸后 chrome 退出布局', topChrome() === 0 && bottomChrome() === 0);

msgs.scrollTop = maxST(); firePending();          /* 下滑到最底 */
const togglesAfterBottom = head.toggles;
const cycles = firePending();
t('滑到底恢复 chrome', ctx.__asstImm.on === false && !head._cls['asst-chrome-away']);
t('恢复后仍贴底', Math.abs(maxST() - msgs.scrollTop) <= 1, { st: msgs.scrollTop, max: maxST() });
t('恢复后不因补偿滚动重新收起(无闪烁)', ctx.__asstImm.on === false && head.toggles === togglesAfterBottom && cycles <= 3,
  { on: ctx.__asstImm.on, toggles: head.toggles, before: togglesAfterBottom, cycles });
for (let i = 0; i < 5; i++) firePending();
t('静置多帧后保持恢复态', ctx.__asstImm.on === false && head.toggles === togglesAfterBottom);

/* ---------- 2) 进入沉浸时首行屏幕位置锚定（top - scrollTop 不变） ---------- */
reset();
msgs.scrollTop = 900; firePending();
ctx.__asstImm.armed = false;
msgs.scrollTop = 760; firePending();              /* 先停稳在 760（不触发） */
const beforeAnchor = (WIN_TOP + topChrome()) - 760;
ctx.__asstImm.armed = true;
msgs.scrollTop = 760;                             /* 同上值不产生事件，仅确认状态 */
ctx.asstImmSet(true);                             /* 直接触发切换，锚点应为 760 处 */
firePending();
const afterAnchor = (WIN_TOP + topChrome()) - msgs.scrollTop;
t('进入沉浸触发', ctx.__asstImm.on === true);
t('收起后首行锚点不跳', Math.abs(afterAnchor - beforeAnchor) <= 1, { beforeAnchor, afterAnchor });

/* ---------- 3) 点按恢复（历史中部）首行锚点不跳 ---------- */
const midAnchorBefore = (WIN_TOP + topChrome()) - msgs.scrollTop;
ctx.asstImmSet(false);
firePending();
const midAnchorAfter = (WIN_TOP + topChrome()) - msgs.scrollTop;
t('点按恢复 chrome', ctx.__asstImm.on === false && !head._cls['asst-chrome-away']);
t('点按恢复后首行锚点不跳', Math.abs(midAnchorAfter - midAnchorBefore) <= 1, { midAnchorBefore, midAnchorAfter });

console.log('asst_flicker: ' + pass + ' pass, ' + fail + ' fail');
process.exitCode = fail ? 1 : 0;
