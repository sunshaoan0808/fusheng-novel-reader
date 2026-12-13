/* PF-5b 归档窗口逻辑层：readArchive / pageBefore / searchArchive / mergeSearch。
 * PF-5b2 扩展：buttonHTML（聊天页入口按钮）/ searchCount（搜索栏归档命中数）。
 * 归档口径沿用 PF-5a：localStorage["nd_chatarc_<聊天键>"] = JSON 数组（旧→新）。 */
const fs = require("fs"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const arc = require("../" + WWW + "/rp/chatarc.js");

let pass = 0, fail = 0;
const T = (name, cond) => { if(cond) pass++; else { fail++; console.log("FAIL:", name); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* 存储桩：localStorage 为兜底，RP_STORE 可选（模拟 getSync 优先） */
const LS = {};
global.localStorage = {
  getItem: (k) => (k in LS ? LS[k] : null),
  setItem: (k, v) => { LS[k] = String(v); },
  removeItem: (k) => { delete LS[k]; },
};

const mk = (n) => {
  const out = [];
  for(let i = 1; i <= n; i++){
    out.push({ mid: "m" + i, role: (i % 2 ? "user" : "assistant"),
      content: "m" + i + "条" + (i === 7 ? " 黛玉葬花" : ""), ts: 1700000000000 + i });
  }
  return out;
};

const K = "nd_chat_r1_林黛玉";
const AKEY = "nd_chatarc_" + K;

/* 1. 空归档 / 缺键 / 坏 JSON / 非数组 / 数组里混入 null */
{
  T("archiveKey 口径 nd_chatarc_<chatKey>", arc.archiveKey(K) === AKEY);
  T("缺键 → 空数组", eq(arc.readArchive(K), []));
  LS[AKEY] = "";
  T("空字符串 → 空数组", eq(arc.readArchive(K), []));
  LS[AKEY] = "{不是 JSON";
  T("坏 JSON → 空数组（不抛）", eq(arc.readArchive(K), []));
  LS[AKEY] = JSON.stringify({ a: 1 });
  T("非数组 → 空数组", eq(arc.readArchive(K), []));
  LS[AKEY] = JSON.stringify([null, { content: "活着" }, "字符串", 42]);
  const r = arc.readArchive(K);
  T("只保留对象条目", r.length === 1 && r[0].content === "活着");
  delete LS[AKEY];
}

/* 2. readArchive 存储读：RP_STORE.getSync 优先，缺失时回退 localStorage */
{
  const a1 = [{ content: "LS 副本" }], a2 = [{ content: "RP_STORE 较新" }];
  LS[AKEY] = JSON.stringify(a1);
  global.RP_STORE = { getSync: (k) => (k === AKEY ? JSON.stringify(a2) : null) };
  T("RP_STORE.getSync 优先于 LS", arc.readArchive(K)[0].content === "RP_STORE 较新");
  global.RP_STORE = { getSync: () => null };
  T("RP_STORE 返回 null 时回退 LS", arc.readArchive(K)[0].content === "LS 副本");
  global.RP_STORE = { getSync: () => { throw new Error("file layer down"); } };
  const warn = console.warn; console.warn = () => {}; /* 预期内的兜底告警，不污染测试输出 */
  T("RP_STORE 抛错时回退 LS", arc.readArchive(K)[0].content === "LS 副本");
  console.warn = warn;
  delete global.RP_STORE;
  delete LS[AKEY];
}

/* 3. 1920 条 × pageSize=40：从尾向前分页，拼回来必须还是旧→新原序 */
{
  const archive = mk(1920);
  const before = JSON.stringify(archive);
  let loaded = 0, acc = [], pages = 0;
  const remainings = [], sizes = [];
  let guard = 0;
  while(guard++ < 100){
    const p = arc.pageBefore(archive, loaded, 40);
    if(!p.items.length){ remainings.push(p.remaining); break; }
    acc = p.items.concat(acc); /* UI 做法：每一页前插到已渲染列表头部 */
    loaded += p.items.length;
    remainings.push(p.remaining);
    sizes.push(p.items.length);
    pages++;
  }
  T("1920/40 共 48 页", pages === 48);
  T("每页 40 条", sizes.length === 48 && sizes.every((n) => n === 40));
  T("拼回 1920 条且顺序 = 原归档旧→新",
    acc.length === 1920 && eq(acc.map((m) => m.mid), archive.map((m) => m.mid)));
  T("首尾正确（m1 .. m1920）", acc[0].mid === "m1" && acc[1919].mid === "m1920");
  T("第一页是最新的 40 条（m1881..m1920）",
    arc.pageBefore(archive, 0, 40).items[0].mid === "m1881" &&
    arc.pageBefore(archive, 0, 40).items[39].mid === "m1920");
  T("第二页紧接其上（m1841..m1880）",
    arc.pageBefore(archive, 40, 40).items[0].mid === "m1841" &&
    arc.pageBefore(archive, 40, 40).items[39].mid === "m1880");
  T("remaining 每页递减 40：1880 → 0",
    remainings[0] === 1880 && remainings[47] === 0 &&
    remainings.slice(0, 48).every((v, i) => v === 1880 - i * 40));
  T("取满后再取返回空页 remaining=0",
    eq(arc.pageBefore(archive, 1920, 40), { items: [], remaining: 0 }));
  T("loadedCount 超过总条数被钳制，不返回负下标",
    eq(arc.pageBefore(archive, 9999, 40), { items: [], remaining: 0 }));
  T("loadedCount 负数按 0 处理",
    arc.pageBefore(archive, -5, 40).items[39].mid === "m1920");
  T("默认 pageSize=40",
    arc.pageBefore(archive, 0).items.length === 40 &&
    arc.pageBefore(archive, 0).items[0].mid === "m1881");
  T("pageSize 非法（0/负数/NaN）回落 40",
    arc.pageBefore(archive, 0, 0).items.length === 40 &&
    arc.pageBefore(archive, 0, -8).items.length === 40 &&
    arc.pageBefore(archive, 0, "abc").items.length === 40);
  T("分页不改写归档（只读切片）", JSON.stringify(archive) === before);
}

/* 4. remaining 计数：非整除 / 不足一页 / 空归档 / 非数组入参 */
{
  const a100 = mk(100);
  const p1 = arc.pageBefore(a100, 0, 40), p2 = arc.pageBefore(a100, 40, 40), p3 = arc.pageBefore(a100, 80, 40);
  T("100 条：40/40/20 三段", p1.items.length === 40 && p2.items.length === 40 && p3.items.length === 20);
  T("100 条 remaining 60/20/0", p1.remaining === 60 && p2.remaining === 20 && p3.remaining === 0);
  T("100 条最旧一页从 m1 开始", p3.items[0].mid === "m1" && p3.items[19].mid === "m20");
  const few = arc.pageBefore(mk(5), 0, 40);
  T("不足一页：items 5 条 remaining=0", few.items.length === 5 && few.remaining === 0);
  T("空归档：items=[] remaining=0", eq(arc.pageBefore([], 0, 40), { items: [], remaining: 0 }));
  T("null/undefined 归档按空处理", eq(arc.pageBefore(null, 0), { items: [], remaining: 0 }) &&
    eq(arc.pageBefore(undefined, 0), { items: [], remaining: 0 }));
}

/* 5. 搜索：大小写不敏感、命中带归档标注、下标对齐归档位置 */
{
  const archive = mk(30);
  const hit = arc.searchArchive(archive, "M7");
  T("大小写不敏感命中 m7", hit.length === 1 && hit[0].msg.mid === "m7");
  T("命中形状 {index,msg,archived:true}", hit[0].index === 6 &&
    hit[0].msg === archive[6] && hit[0].archived === true);
  const zh = arc.searchArchive(archive, "黛玉葬花");
  T("中文命中只 1 条", zh.length === 1 && zh[0].index === 6);
  const multi = arc.searchArchive([{ content: "黛玉葬花" }, { content: "宝玉挨打" }, { content: "黛玉焚稿" }], "黛玉");
  T("多条命中按归档下标升序", eq(multi.map((h) => h.index), [0, 2]));
  T("多条命中全部标 archived", multi.every((h) => h.archived === true));
  T("无命中 → []", eq(arc.searchArchive(archive, "不存在的词"), []));
  T("空查询 / null / 非字符串 → []", eq(arc.searchArchive(archive, ""), []) &&
    eq(arc.searchArchive(archive, "   "), []) && eq(arc.searchArchive(archive, null), []));
  T("空归档搜索 → []", eq(arc.searchArchive([], "黛玉"), []));
  T("坏条目（null/字符串）跳过不抛", arc.searchArchive([null, "x", { content: "黛玉" }], "黛玉").length === 1);
}

/* 6. mergeSearch：标注来源（false=当前窗口，true=归档），不改写入参 */
{
  const histHits = [{ index: 79, msg: { mid: "m79", content: "黛玉来看" } }];
  const arcHits = arc.searchArchive([{ content: "黛玉葬花" }, { content: "别的事" }], "黛玉");
  const merged = arc.mergeSearch(histHits, arcHits);
  T("合并条数 = 1 当前 + 1 归档", merged.length === 2);
  T("当前窗口命中标 archived=false", merged[0].index === 79 && merged[0].archived === false);
  T("归档命中标 archived=true", merged[1].archived === true && merged[1].index === 0);
  T("归档 msg 仍是原对象引用", merged[1].msg === arcHits[0].msg);
  T("不改写入参 histHits", !("archived" in histHits[0]) && histHits.length === 1);
  T("不改写 arcHits 标注", arcHits[0].archived === true);
  T("空数组 / 缺参不抛", eq(arc.mergeSearch([], []), []) &&
    arc.mergeSearch(undefined, undefined).length === 0);
  T("只有归档命中", arc.mergeSearch([], arcHits).every((h) => h.archived === true));
  T("只有当前命中", arc.mergeSearch(histHits, []).every((h) => h.archived === false));
}

/* 7. 接线守卫：index.html 真的引了本模块（否则 UI 阶段 404） */
{
  const html = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  T("index.html 引入 rp/chatarc.js 恰好一次", srcs.filter((s) => s === "rp/chatarc.js").length === 1);
  T("chatarc.js 在 js/app_chat_core.js 之前（rp 逻辑先于 UI 分段）",
    srcs.indexOf("rp/chatarc.js") >= 0 && srcs.indexOf("rp/chatarc.js") < srcs.indexOf("js/app_chat_core.js"));
}

/* 8. PF-5b2：聊天页归档按钮 HTML + 归档搜索计数（纯逻辑，不触 DOM） */
{
  T("无归档 → buttonHTML 空串", arc.buttonHTML("nd_chat_none_x") === "");
  LS[AKEY] = JSON.stringify(mk(3));
  const btn = arc.buttonHTML(K);
  T("有归档 → 返回按钮 HTML", typeof btn === "string" && btn.length > 0);
  T("按钮文案含加载更早 + 剩余条数 3", btn.indexOf("加载更早") >= 0 && btn.indexOf("3 条") >= 0);
  T("按钮 onclick 调 window.openChatArchive()", btn.indexOf('onclick="openChatArchive()"') >= 0);
  T("按钮不含归档正文（无注入面）", btn.indexOf("黛玉葬花") < 0);
  LS[AKEY] = JSON.stringify([{ content: '<img src=x onerror=alert(1)>' }, { content: "正常" }]);
  const btnX = arc.buttonHTML(K);
  T("归档含 HTML 时按钮 HTML 不携带正文", btnX.indexOf("onerror") < 0 && btnX.indexOf("2 条") >= 0);
  LS[AKEY] = JSON.stringify([null, "字符串", 42]);
  T("归档全是坏条目（readArchive 过滤后为空）→ 空串", arc.buttonHTML(K) === "");
  delete LS[AKEY];

  T("无归档 → searchCount 0", arc.searchCount("nd_chat_none_x", "黛玉") === 0);
  T("无归档但查询为空 → 0", arc.searchCount("nd_chat_none_x", "") === 0);
  LS[AKEY] = JSON.stringify(mk(30));
  T("searchCount 命中 1（大小写不敏感）", arc.searchCount(K, "M7") === 1);
  T("searchCount 中文命中 1", arc.searchCount(K, "黛玉葬花") === 1);
  T("searchCount 无命中 → 0", arc.searchCount(K, "不存在的词") === 0);
  T("searchCount 空查询 → 0", arc.searchCount(K, "") === 0 && arc.searchCount(K, null) === 0);
  LS[AKEY] = JSON.stringify([{ content: "黛玉" }, null, "x", { content: "黛玉又来" }, { content: "宝钗" }]);
  T("searchCount 跳过坏条目：2 命中", arc.searchCount(K, "黛玉") === 2);
  T("searchCount 键为 null 不抛", arc.searchCount(null, "黛玉") === 0);
  delete LS[AKEY];

  T("导出 API：buttonHTML/searchCount/openChatArchive/closeChatArchive",
    typeof arc.buttonHTML === "function" && typeof arc.searchCount === "function" &&
    typeof arc.openChatArchive === "function" && typeof arc.closeChatArchive === "function");
  T("node 下无 document 时 openChatArchive 静默返回 null", arc.openChatArchive(K) === null);
}

console.log(`pf5b_arcwindow: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
