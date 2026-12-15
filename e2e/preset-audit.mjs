/* ST 预设全 LLM 路径审计 e2e（2026-12-15）：
 * 真实浏览器 + 真实 App 脚本 + 拦截 LLM 请求，验证各入口都注入绑定的 ST 预设：
 *   A. 单聊真实发送链路 sendChatText -> RP.send
 *   B. 群聊真实发送链路 sendChatText -> RP.sendGroup
 *   C. RP.send / RP.sendGroup / RP.sendGroupHost / RP.greeting 未传 budget 时回退 resolveStPreset()
 *   D. RP_TRAVERSE.genOpening 未传 budget 时回退并走 buildMessages 预设组装（尾部条目在开场指令后）
 * 用法：E2E_BASE=... node e2e/preset-audit.mjs（不设则自起本地静态服务）。
 */
import { chromium, devices } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "www");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf",
  ".mp3": "audio/mpeg", ".ico": "image/x-icon" };

let srv = null;
let BASE = process.env.E2E_BASE;
if (!BASE) {
  srv = http.createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
      if (p === "/") p = "/index.html";
      const fp = path.join(ROOT, p);
      if (!fp.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
      const data = await fs.promises.readFile(fp);
      res.writeHead(200, { "Content-Type": MIME[path.extname(fp).toLowerCase()] || "application/octet-stream" });
      res.end(data);
    } catch (e) { res.writeHead(404); res.end("not found"); }
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  BASE = `http://127.0.0.1:${srv.address().port}/index.html`;
}

const MARK_A = "【E2E审计预设头】";
const MARK_B = "【E2E审计尾】";
const REPLY = "阿茶抬眼看了看你，把茶盏推过来。";
const OPENING = "夜雨敲窗，茶馆里灯火微晃。\n<ws>{\"date\":\"某日\",\"loc\":\"茶馆\",\"progress\":\"初入\"}</ws>";
const PRESET = {
  id: "st_e2e_audit", name: "E2E审计预设", at: 1, params: {},
  prompts: [
    { name: "头部", role: "system", content: MARK_A, marker: false, identifier: "",
      enabled: true, group: "", injection_position: "", injection_depth: null, pos: 0 },
    { name: "角色", role: "system", content: "", marker: true, identifier: "charDescription",
      enabled: true, group: "定位标记", injection_position: "", injection_depth: null, pos: 1 },
    { name: "历史", role: "system", content: "", marker: true, identifier: "chatHistory",
      enabled: true, group: "定位标记", injection_position: "", injection_depth: null, pos: 2 },
    { name: "尾部", role: "system", content: MARK_B, marker: false, identifier: "",
      enabled: true, group: "", injection_position: "", injection_depth: null, pos: 3 },
  ],
};

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log((cond ? "  ok: " : "  FAIL: ") + name + (cond || extra === undefined ? "" : " " + JSON.stringify(extra).slice(0, 400)));
};

const browser = await chromium.launch({ headless: true });
try {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on("pageerror", e => pageErrors.push(String(e && e.message || e)));
  page.on("dialog", d => d.accept().catch(() => {}));
  const bodies = [];
  await page.route("https://llm.test/**", async route => {
    const req = route.request();
    if (req.method() === "POST") {
      let body = {};
      try { body = JSON.parse(req.postData() || "{}"); } catch (e) {}
      const text = (body.messages || []).map(m => typeof m.content === "string" ? m.content : JSON.stringify(m.content)).join("\n");
      bodies.push({ raw: req.postData() || "", text, stream: !!body.stream });
      if (body.stream) {
        const sse = `data: ${JSON.stringify({ choices: [{ delta: { content: REPLY }, finish_reason: null }] })}\n\n` +
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
        await route.fulfill({ status: 200, contentType: "text/event-stream", body: sse });
      } else {
        const content = text.includes("你是穿越剧的开场旁白") ? OPENING : REPLY;
        await route.fulfill({ status: 200, contentType: "application/json",
          body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
      }
    } else {
      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    }
  });
  await page.addInitScript(({ preset }) => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({
        typewriter: false, worldsim: false, director: false, sceneAuto: false,
        apex: false, leanmem: false, optCards: false, ttsAuto: false,
        maxContext: 32768, respTokens: 2000, preset: "classic", stPreset: preset.id,
      }));
      localStorage.setItem("nd_stpresets", JSON.stringify([preset]));
    } catch (e) {}
  }, { preset: PRESET });
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof RP !== "undefined" && typeof resolveStPreset === "function" &&
    typeof RP_TRAVERSE !== "undefined" && typeof RP_CARDIMPORT !== "undefined", null, { timeout: 15000 });

  const markSeen = (from) => {
    const reqs = bodies.slice(from);
    return reqs.some(r => r.text.includes(MARK_A) && r.text.includes(MARK_B));
  };
  const lastReqText = (from) => bodies.slice(from).map(r => r.text).join("\n");

  /* 种两张导入卡，供单聊/群聊/主持链路使用 */
  await page.evaluate(() => {
    RP_CARDIMPORT.add({ id: "e2e_audit_a", name: "阿茶", greeting: "", altGreetings: [],
      fields: { core_identity: "茶馆老板", core_traits: "沉稳", speech_style: "简短" }, raw: {}, scenario: "" });
    RP_CARDIMPORT.add({ id: "e2e_audit_b", name: "阿哲", greeting: "", altGreetings: [],
      fields: { core_identity: "游学书生", core_traits: "好奇" }, raw: {}, scenario: "" });
  });

  /* A. 单聊真实发送链路（sendChatText -> sendOpts.budget -> RP.send） */
  {
    const before = bodies.length;
    await page.evaluate(async () => {
      CHAT = { mode: "single", runId: "imported", name: "阿茶" };
      saveHist(chatHistKey(), []);
      setNav("chat");
    });
    await page.waitForSelector("#chatlog", { timeout: 15000 });
    await page.evaluate(async () => { await sendChatText("你好"); });
    await page.waitForTimeout(200);
    const req = lastReqText(before);
    ok("单聊真实发送注入预设头/尾", req.includes(MARK_A) && req.includes(MARK_B), { n: bodies.length - before });
  }

  /* B. 群聊真实发送链路（sendChatText -> sendOpts.budget -> RP.sendGroup） */
  {
    const before = bodies.length;
    await page.evaluate(async () => {
      CHAT = { mode: "group", runId: "imported", name: null, members: ["阿茶", "阿哲"], forcedSpeaker: "阿茶" };
      saveHist(chatHistKey(), []);
      setNav("chat");
    });
    await page.waitForSelector("#chatlog", { timeout: 15000 });
    await page.evaluate(async () => { await sendChatText("大家好"); });
    await page.waitForTimeout(200);
    const req = lastReqText(before);
    ok("群聊真实发送注入预设头/尾", req.includes(MARK_A) && req.includes(MARK_B), { n: bodies.length - before });
  }

  /* C. 各入口缺 budget 时回退 resolveStPreset() */
  {
    const before = bodies.length;
    await page.evaluate(async () => {
      CHAT = { mode: "single", runId: "imported", name: "阿茶" };
      await RP.send("imported", "阿茶", "缺预算发送", { cfg: { base: "https://llm.test/v1", key: "sk-test", model: "test-model" }, history: [], onToken: function(){} });
    });
    ok("RP.send 缺 budget 回退预设", markSeen(before), { n: bodies.length - before });
  }
  {
    const before = bodies.length;
    await page.evaluate(async () => {
      CHAT = { mode: "group", runId: "imported", name: null, members: ["阿茶", "阿哲"] };
      await RP.sendGroup("imported", ["阿茶", "阿哲"], ["阿茶"], "缺预算群聊", {
        cfg: { base: "https://llm.test/v1", key: "sk-test", model: "test-model" }, history: [], stream: false,
      });
    });
    ok("RP.sendGroup 缺 budget 回退预设", markSeen(before), { n: bodies.length - before });
  }
  {
    const before = bodies.length;
    await page.evaluate(async () => {
      CHAT = { mode: "group", runId: "imported", name: null, members: ["阿茶", "阿哲"] };
      await RP.sendGroupHost("imported", ["阿茶", "阿哲"], "阿茶", "缺预算主持", {
        cfg: { base: "https://llm.test/v1", key: "sk-test", model: "test-model" }, history: [], stream: false, eventId: "e2e-evt-1",
      });
    });
    ok("RP.sendGroupHost 缺 budget 回退预设", markSeen(before), { n: bodies.length - before });
  }
  {
    const before = bodies.length;
    await page.evaluate(async () => {
      CHAT = { mode: "group", runId: "imported", name: null, members: ["阿茶", "阿哲"] };
      RP_CARDIMPORT.add({ id: "e2e_audit_nogreet", name: "无开场客", greeting: "", altGreetings: [],
        fields: { core_identity: "过路客", core_traits: "安静" }, raw: {}, scenario: "" });
      await RP.greeting("imported", "无开场客", { base: "https://llm.test/v1", key: "sk-test", model: "test-model" }, "茶馆");
    });
    ok("RP.greeting 缺 budget 回退预设", markSeen(before), { n: bodies.length - before });
  }

  /* D. 穿越开场 genOpening 缺 budget 回退 + 尾部条目排在开场指令之后 */
  {
    const before = bodies.length;
    const res = await page.evaluate(async () => {
      const idt = RP_TRAVERSE.saveIdentity({ name: "沈墨", gender: "男", age: "二十",
        origin: "江南", traits: "内敛", talent: "读书", situation: "初入茶馆", modern: false });
      const sess = RP_TRAVERSE.newSession({ mode: "body", worldKind: "card", worldId: "e2e_audit_a",
        worldName: "《阿茶》的世界", identityId: idt.id, anchorTitle: "初入茶馆", oocRemind: true });
      const trav = RP_TRAVERSE.get(sess.id);
      return await RP_TRAVERSE.genOpening(trav, { base: "https://llm.test/v1", key: "sk-test", model: "test-model",
        maxContext: 32768, respTokens: 2000 }, (c, ms, t) => RP_NET.complete(c, ms, t));
    });
    const req = lastReqText(before);
    const iInstr = req.indexOf("写一段 150 字内的开场");
    ok("genOpening 缺 budget 注入预设头/尾", req.includes(MARK_A) && req.includes(MARK_B), { n: bodies.length - before });
    ok("genOpening 预设尾部条目在开场指令之后", iInstr >= 0 && req.indexOf(MARK_B) > iInstr, { iInstr, iTail: req.indexOf(MARK_B) });
    ok("genOpening 返回正文", typeof res === "string" && res.includes("夜雨敲窗"), res);
  }

  ok("无未捕获页面错误", pageErrors.length === 0, pageErrors.slice(0, 3));
  await ctx.close();
} finally {
  await browser.close();
  if (srv) await new Promise(r => srv.close(r));
}

console.log(`\npreset-audit e2e: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
