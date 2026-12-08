/* 书架「继续上次」卡（wb-fix-05）
 * 1) 有最近聊天：卡渲染且字段齐全（头像 / 角色名 / 书名 / 相对时间 / 摘要 / 续聊按钮）
 * 2) 点击：卡上的 onclick 真的调 resumeLastChat → startChat(runId, name)，参数正确
 * 3) 无历史：不渲染卡，保留原有空态文案
 * 4) 相对时间格式（固定时钟，不依赖真实当前时间）
 *
 * 写法同 test_plotline_card.js：从 www/js/app_ui.js 抽「3. 书架」整段源码，
 * 注入假依赖后在 new Function 里跑，不加载整个 app。
 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const src = fs.readFileSync(WWW + "/js/app_ui.js", "utf8");
const A = "/* ---------- 3. 书架", B = "/* ---------- 4. 底栏四栏";
const ia = src.indexOf(A), ib = src.indexOf(B, ia);
if(ia < 0 || ib < 0) throw new Error("app_ui.js 书架段落标记未找到（" + A + " / " + B + "）");
const BLOCK = src.slice(ia, ib);

let pass = 0, fail = 0;
function ok(name, cond){
  if(cond){ pass++; }
  else { fail++; console.log("FAIL:", name); }
}
function escH(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function jqS(s){ return String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/'/g, "\\'"); }

/* 假环境：localStorage 用 Map；聊天历史/统计由参数注入；startChat 记调用 */
function makeEnv(o){
  o = o || {};
  const store = new Map(Object.entries(o.store || {}));
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
  };
  const calls = { startChat: [] };
  const win = {};
  const deps = {
    window: win,
    localStorage: localStorage,
    INDEX: o.index || [{ run_id: "r1", novel: "红楼梦", characters: ["林黛玉"] }],
    getHistSafe: k => ((o.hist && o.hist[k]) || []),
    chatKey: (r, n) => "nd_chat_" + r + "_" + n,
    charPortrait: () => null,
    chatAvatarHTML: (r, n, cls) => `<span class="mav ${cls || ""}" aria-hidden="true">${escH(String(n || "?")[0])}</span>`,
    esc: escH,
    icon: n => "[" + n + "]",
    jq: jqS,
    startChat: (r, n) => { calls.startChat.push([r, n]); },
    showRuns: () => {},
  };
  const names = Object.keys(deps);
  const fn = new Function(...names, BLOCK + `
    return {
      shelfTopHTML: shelfTopHTML,
      shelfLastChat: shelfLastChat,
      shelfRelTime: shelfRelTime,
      resumeLastChat: window.resumeLastChat
    };`);
  const api = fn(...names.map(n => deps[n]));
  return { html: api.shelfTopHTML(), api: api, calls: calls, store: store };
}

const NOW = Date.now();
const H = 3600 * 1000;

/* ---------- 1. 有最近聊天：卡渲染 + 字段齐全 ---------- */
{
  const env = makeEnv({
    store: { "nd_chat_last": "r1|林黛玉" },
    hist: {
      "nd_chat_r1_林黛玉": [
        { role: "user", content: "姑娘今日可好？", ts: NOW - 3 * H },
        { role: "assistant", content: "**宝玉**又来胡闹，我懒得理他。", ts: NOW - 3 * H },
      ],
    },
  });
  const h = env.html;
  ok("有记录时渲染续玩卡", /<button class="resume"/.test(h));
  ok("卡上有角色头像（.mav.lg）", /class="mav lg"/.test(h));
  ok("卡上有角色名", h.indexOf("林黛玉") >= 0);
  ok("卡上有书名", h.indexOf("《红楼梦》") >= 0);
  ok("卡上有相对时间（3 小时前）", h.indexOf("3 小时前") >= 0);
  ok("卡上有最后一句摘要（markdown 星号已清）",
     h.indexOf("宝玉又来胡闹") >= 0 && h.indexOf("**宝玉**") < 0);
  ok("卡上有续聊按钮", /class="resume-go"/.test(h) && h.indexOf("续聊") >= 0);
  ok("整卡可点（onclick=resumeLastChat）", /<button class="resume" onclick="resumeLastChat\(\)"/.test(h));

  /* ---------- 2. 点击：onclick 真能调起进聊函数且参数对 ---------- */
  const m = h.match(/<button class="resume"[^>]*onclick="([^"]+)"/);
  ok("卡上取得到 onclick 属性", !!m);
  if(m){
    new Function("resumeLastChat", m[1])(env.api.resumeLastChat);
    ok("点击调 startChat 一次", env.calls.startChat.length === 1);
    ok("进聊参数 runId 正确", env.calls.startChat[0] && env.calls.startChat[0][0] === "r1");
    ok("进聊参数 name 正确", env.calls.startChat[0] && env.calls.startChat[0][1] === "林黛玉");
  }
}

/* ---------- 3. 无历史：不渲染卡，空态文案保持不变 ---------- */
{
  const env = makeEnv({ store: {} });
  ok("无 nd_chat_last 时不渲染续玩卡", !/class="resume"/.test(env.html));
  ok("无历史时保留书架空态文案", /class="shelf-empty shelf-empty-slim"/.test(env.html));
  ok("空态文案仍引导「继续上次」", env.html.indexOf("这里会留着「继续上次」") >= 0);
}
{
  /* 指针在、但该会话既无历史也没开过局 → 仍不渲染（不造空卡） */
  const env = makeEnv({ store: { "nd_chat_last": "r1|林黛玉" } });
  ok("指针残留但无记录时不渲染续玩卡", !/class="resume"/.test(env.html));
}

/* ---------- 4. 相对时间格式（固定时钟） ---------- */
{
  const env = makeEnv({ store: {} });
  const t0 = new Date(2026, 11, 8, 12, 0, 0).getTime();
  const M = 60 * 1000, D = 24 * H;
  ok("20 秒 → 刚刚", env.api.shelfRelTime(t0 - 20 * 1000, t0) === "刚刚");
  ok("5 分钟 → 5 分钟前", env.api.shelfRelTime(t0 - 5 * M, t0) === "5 分钟前");
  ok("3 小时 → 3 小时前", env.api.shelfRelTime(t0 - 3 * H, t0) === "3 小时前");
  ok("30 小时 → 昨天", env.api.shelfRelTime(t0 - 30 * H, t0) === "昨天");
  ok("3 天 → 3 天前", env.api.shelfRelTime(t0 - 3 * D, t0) === "3 天前");
  ok("超过 7 天 → 月日", env.api.shelfRelTime(new Date(2026, 10, 3, 9, 0, 0).getTime(), t0) === "11 月 3 日");
  ok("ts 缺失 → 空串（不渲染时间）", env.api.shelfRelTime(0, t0) === "");
  ok("未来时间（改时钟）→ 刚刚", env.api.shelfRelTime(t0 + 5 * M, t0) === "刚刚");
}

/* ---------- 5. 时间取最后一条消息 ts，而不是更旧的统计 last ---------- */
{
  const env = makeEnv({
    store: {
      "nd_chat_last": "r1|林黛玉",
      "nd_playstats_v1": JSON.stringify({ "r1|林黛玉": { s: 1, t: 5, last: NOW - 30 * 24 * H } }),
    },
    hist: { "nd_chat_r1_林黛玉": [{ role: "assistant", content: "在。", ts: NOW - 2 * H }] },
  });
  ok("用消息 ts 算相对时间（2 小时前）", env.html.indexOf("2 小时前") >= 0);
}

/* ---------- 6. 摘要一行截断：40 字 + 省略号 ---------- */
{
  const ink = "墨".repeat(50);
  const env = makeEnv({
    store: { "nd_chat_last": "r1|林黛玉" },
    hist: { "nd_chat_r1_林黛玉": [{ role: "assistant", content: ink, ts: NOW - H }] },
  });
  ok("摘要截到 40 字并补省略号",
     env.html.indexOf("墨".repeat(40) + "…") >= 0 && env.html.indexOf("墨".repeat(41)) < 0);
}

console.log(pass + "/" + (pass + fail) + (fail ? "  FAIL " + fail : "  OK"));
process.exit(fail ? 1 : 0);
