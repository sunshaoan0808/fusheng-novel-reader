/* 小助手旁聊/多会话回归（先红后绿）：
 * - 旧单会话数据（nd_asst_convo_v1）自动落进默认会话，老测试兼容；
 * - listSessions / newSession / switchSession 多会话切换与新建；
 * - 各会话对话互不串、各自落盘、整页重载后恢复当前会话；
 * - clearHistory 只清当前会话；标题按首条用户消息自动生成。
 * 运行: node tests/test_assistant_sessions.js */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SRC = fs.readFileSync(WWW + "/rp/assistant.js", "utf8");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  key: i => Object.keys(store)[i] || null,
  get length() { return Object.keys(store).length; },
};

function boot() {
  const sb = {
    console, localStorage, setTimeout, clearTimeout,
    __DATA__: { runs: {} },
    Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean,
    parseInt, parseFloat, Promise, Map, Set, Error,
  };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(SRC, sb, { filename: "assistant.js" });
  return sb.ASSISTANT;
}

const CFG = { key: "sk-test", base: "https://llm.test/v1", model: "m" };
function scripted(replies) {
  let i = 0;
  return async () => replies[Math.min(i++, replies.length - 1)];
}

(async () => {
  /* 种子：旧版单会话数据 */
  store["nd_asst_convo_v1"] = JSON.stringify([
    { role: "user", content: "旧会话问题" },
    { role: "assistant", content: "旧会话答复" },
  ]);
  let A = boot();

  /* 1) 旧数据兼容：默认会话读取旧 key */
  let dh = A.displayHistory();
  t("旧会话数据仍可回放", dh.length === 2 && dh[0].text === "旧会话问题" && dh[1].text === "旧会话答复");
  t("默认会话出现在会话列表", typeof A.listSessions === "function" &&
    A.listSessions().length === 1 && A.listSessions()[0].active === true);
  const defaultId = A.currentSessionId ? A.currentSessionId() : (A.listSessions()[0] && A.listSessions()[0].id);
  t("当前会话 id 可读", !!defaultId);

  /* 2) 默认会话里继续聊，仍写回旧 key（老测试兼容） */
  let r = await A.chat("默认会话新问题", CFG, scripted(["默认会话新答复"]), { runId: "r1" }, {});
  t("默认会话聊天成功", r.text.indexOf("默认会话新答复") >= 0);
  const savedDefault = JSON.parse(localStorage.getItem("nd_asst_convo_v1") || "[]");
  t("默认会话仍落盘到旧 key", savedDefault.some(m => m.content === "默认会话新问题"));

  /* 3) 新建旁聊会话：历史清空，列表 +1，旧会话数据不动 */
  const beforeDefaultRaw = localStorage.getItem("nd_asst_convo_v1");
  const s2 = A.newSession ? A.newSession() : null;
  t("newSession 返回新会话信息", !!s2 && typeof s2.id === "string" && s2.id !== defaultId);
  t("新建后当前会话切换", A.currentSessionId && A.currentSessionId() === s2.id);
  t("新建会话历史为空", A.getHistory().length === 0 && A.displayHistory().length === 0);
  t("新建会话后列表有 2 个且新会话 active", A.listSessions().length === 2 &&
    A.listSessions().filter(s => s.active).length === 1 &&
    A.listSessions().filter(s => s.active)[0].id === s2.id);
  t("新建会话不动旧会话存储", localStorage.getItem("nd_asst_convo_v1") === beforeDefaultRaw);

  /* 4) 旁聊里聊一句：标题自动生成、只落自己的会话 */
  r = await A.chat("旁聊专属问题", CFG, scripted(["旁聊专属答复"]), { runId: "r1" }, {});
  t("旁聊聊天成功", r.text.indexOf("旁聊专属答复") >= 0);
  const list2 = A.listSessions();
  const s2meta = list2.filter(s => s.id === s2.id)[0];
  t("旁聊标题自动取首条用户消息", !!s2meta && /旁聊专属问题/.test(s2meta.title));
  t("旁聊历史只含旁聊消息", A.displayHistory().map(x => x.text).join("|").indexOf("默认会话新问题") < 0);
  t("默认会话存储未被旁聊覆盖", localStorage.getItem("nd_asst_convo_v1") === beforeDefaultRaw);

  /* 5) 切回默认会话：历史恢复，旁聊消息不串进来 */
  t("switchSession 回默认返回 true", A.switchSession(defaultId) === true);
  const histDef = A.getHistory().map(m => m.content).join("\n");
  t("切回默认会话恢复旧历史", histDef.indexOf("默认会话新问题") >= 0 && histDef.indexOf("旁聊专属问题") < 0);
  t("切回默认会话后 active 正确", A.listSessions().filter(s => s.active)[0].id === defaultId);
  t("switchSession 未知 id 返回 false", A.switchSession("no_such_session") === false);

  /* 6) 切回旁聊：历史恢复 */
  t("switchSession 回旁聊返回 true", A.switchSession(s2.id) === true);
  const hist2 = A.getHistory().map(m => m.content).join("\n");
  t("切回旁聊恢复其历史", hist2.indexOf("旁聊专属问题") >= 0 && hist2.indexOf("默认会话新问题") < 0);

  /* 7) 整页重载：当前会话与两边历史都恢复 */
  A = boot();
  t("重载后仍在旁聊会话", A.currentSessionId && A.currentSessionId() === s2.id);
  t("重载后旁聊历史恢复", A.displayHistory().map(x => x.text).join("|").indexOf("旁聊专属问题") >= 0);
  t("重载后默认会话仍在列表", A.listSessions().length === 2);
  t("重载后可切回默认会话", A.switchSession(defaultId) === true &&
    A.displayHistory().map(x => x.text).join("|").indexOf("默认会话新问题") >= 0);

  /* 8) clearHistory 只清当前会话（默认），旁聊数据保留 */
  A.clearHistory();
  t("清空默认会话后旧 key 删除", !localStorage.getItem("nd_asst_convo_v1"));
  t("清空默认会话后旁聊仍在", A.switchSession(s2.id) === true &&
    A.displayHistory().map(x => x.text).join("|").indexOf("旁聊专属问题") >= 0);

  /* 9) 新建会话标题可显式指定 */
  const s3 = A.newSession("旁聊二号");
  const meta3 = A.listSessions().filter(s => s.id === s3.id)[0];
  t("newSession 支持指定标题", !!meta3 && meta3.title === "旁聊二号");

  console.log(`assistant_sessions: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
