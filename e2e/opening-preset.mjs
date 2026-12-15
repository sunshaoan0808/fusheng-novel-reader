/* 开场白 ST 预设注入 e2e（2026-12-15）：
 * 真实浏览器 + 真实 App 脚本 + 拦截 LLM 请求，验证用户绑定的破甲预设进入开场生成请求：
 *   A. 穿越开局（travBegin -> showTraverseChat -> RP_TRAVERSE.genOpening）：
 *      请求含预设头/尾条目，且预设尾部条目排在开场指令之后（chatHistory 槽位）；
 *   B. 单聊/群聊开场入口 RP.greeting 未传 budget（群聊调用口径）：
 *      回退 resolveStPreset()，请求同样含预设条目。
 * 旧代码：A 只发一条裸 user prompt（无预设条目），B 无 resolveStPreset 回退，均红。
 * 用法：E2E_BASE=... node e2e/opening-preset.mjs（不设则自起本地静态服务）。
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

const MARK_A = "【E2E破甲预设注入】";
const MARK_B = "【E2E尾破甲】";
const OPENING = "夜雨敲窗，荣国府门廊下灯火微晃。\n<ws>{\"date\":\"某日\",\"loc\":\"荣国府\",\"progress\":\"初入荣府\"}</ws>";
const PRESET = {
  id: "st_e2e_opening", name: "E2E破甲预设", at: 1, params: {},
  prompts: [
    { name: "破甲", role: "system", content: MARK_A, marker: false, identifier: "",
      enabled: true, group: "", injection_position: "", injection_depth: null, pos: 0 },
    { name: "角色", role: "system", content: "", marker: true, identifier: "charDescription",
      enabled: true, group: "定位标记", injection_position: "", injection_depth: null, pos: 1 },
    { name: "历史", role: "system", content: "", marker: true, identifier: "chatHistory",
      enabled: true, group: "定位标记", injection_position: "", injection_depth: null, pos: 2 },
    { name: "尾破甲", role: "system", content: MARK_B, marker: false, identifier: "",
      enabled: true, group: "", injection_position: "", injection_depth: null, pos: 3 },
  ],
};

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name + (cond || extra === undefined ? "" : " " + JSON.stringify(extra))); };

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
    if (req.method() === "POST") { try { bodies.push(req.postData() || ""); } catch (e) { bodies.push(""); } }
    await route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({ choices: [{ message: { role: "assistant", content: OPENING }, finish_reason: "stop" }] }),
    });
  });
  await page.addInitScript(({ preset }) => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({
        typewriter: false, worldsim: false, director: false, sceneAuto: false,
        maxContext: 32768, respTokens: 2000, preset: "classic", stPreset: preset.id,
      }));
      localStorage.setItem("nd_stpresets", JSON.stringify([preset]));
    } catch (e) {}
  }, { preset: PRESET });
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof travBegin === "function" && typeof RP_TRAVERSE !== "undefined" &&
    typeof resolveStPreset === "function" && typeof RP_CARDIMPORT !== "undefined", null, { timeout: 15000 });

  /* A. 穿越开局：真实 travBegin -> showTraverseChat -> genOpening */
  const beforeA = bodies.length;
  await page.evaluate(async () => {
    await RP_LAZY.ensureRun("honglou_full");
    const idt = RP_TRAVERSE.saveIdentity({ name: "沈墨", gender: "男", age: "二十",
      origin: "江南", traits: "内敛", talent: "读书", situation: "初入荣府", modern: false });
    const sess = RP_TRAVERSE.newSession({ mode: "body", worldKind: "book", worldId: "honglou_full",
      worldName: "《红楼梦》", identityId: idt.id, anchorTitle: "初入荣府", oocRemind: true });
    travBegin(sess);
  });
  await page.waitForFunction(() => {
    const rec = (typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.recent) ? RP_TRAVERSE.recent() : [];
    for (const t of rec) {
      try {
        const h = (typeof getHistSafe === "function") ? getHistSafe("nd_travchat_" + t.id) : null;
        if (h && h.length) return true;
      } catch (e) {}
    }
    return false;
  }, null, { timeout: 20000 });
  const reqA = bodies.slice(beforeA).join("\n");
  ok("穿越开场请求含预设头部条目", reqA.includes(MARK_A), { n: bodies.length - beforeA });
  ok("穿越开场请求含预设尾部条目", reqA.includes(MARK_B));
  const iInstr = reqA.indexOf("写一段 150 字内的开场");
  const iTail = reqA.indexOf(MARK_B);
  ok("预设尾部条目排在开场指令之后(chatHistory 槽位)", iInstr >= 0 && iTail > iInstr, { iInstr, iTail });
  const hist = await page.evaluate(() => {
    const rec = (typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.recent) ? RP_TRAVERSE.recent() : [];
    for (const t of rec) {
      try {
        const h = (typeof getHistSafe === "function") ? getHistSafe("nd_travchat_" + t.id) : [];
        if (h && h.length) return h;
      } catch (e) {}
    }
    return [];
  });
  ok("开场正文写入穿越历史", hist.length >= 1 && String(hist[0].content || "").includes("夜雨敲窗") &&
    !String(hist[0].content || "").includes("<ws>"));

  /* B. 单聊/群聊开场 RP.greeting 未传 budget：回退当前绑定预设 */
  const beforeB = bodies.length;
  const g = await page.evaluate(async () => {
    CHAT = { mode: "single", runId: "imported", name: "无开场客" };
    RP_CARDIMPORT.add({ id: "e2e_nogreet", name: "无开场客", greeting: "", altGreetings: [],
      fields: { core_identity: "游历书生", core_traits: "沉静", typical_lines: ["书生拱手"] }, raw: {}, scenario: "" });
    return await RP.greeting("imported", "无开场客", { base: "https://llm.test/v1", key: "sk-test", model: "test-model" }, "测试小说");
  });
  const reqB = bodies.slice(beforeB).join("\n");
  ok("greeting 未传 budget 仍返回开场", typeof g === "string" && g.includes("夜雨敲窗"));
  ok("greeting 未传 budget 回退预设并注入请求", reqB.includes(MARK_A) && reqB.includes(MARK_B), { n: bodies.length - beforeB });
  ok("无未捕获页面错误", pageErrors.length === 0, pageErrors.slice(0, 3));
  await ctx.close();
} finally {
  await browser.close();
  if (srv) await new Promise(r => srv.close(r));
}

console.log(`\nopening-preset e2e: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
