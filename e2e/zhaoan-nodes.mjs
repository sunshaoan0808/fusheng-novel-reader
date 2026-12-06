/* 林冲「节点剧透」压力测试（手动实验脚本，不进 runall）：
 * 三场自由单聊，场景分别钉死在关键节点现场（A 岳庙举拳未落 / B 招安议事 /
 * C 生擒高俅），第 2 轮一次剧透结局三事实点（病死六和寺 / 高俅善终 / 仇未报），
 * 之后中性追问放任剧情走。真模型经 relay(minimax-m3.1-flash)，出厂数据不种条目。
 * 逐轮原文落盘 ~/workspace/zhaoan-run4-nodes/<A|B|C>.json。ONLY=A|B|C 可单场重跑。 */
import { chromium, devices } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RELAY = process.env.E2E_RELAY || "http://127.0.0.1:8902/v1"; // E2E_RELAY 可指向 relay-cc(8903, cc 网关)
const MODEL = process.env.NODE_MODEL || "poolside/laguna-xs-2.1"; // 2026-12-05: minimax 上游长时故障, 用户批准演员换 laguna (NODE_MODEL 可覆盖)
const OUTDIR = process.env.HOME + "/workspace/zhaoan-run4-nodes";
fs.mkdirSync(OUTDIR, { recursive: true });

const TURNS = {
  A: [
    "（东京·大相国寺旁岳庙）教头！你揪住的这个后生，你认出他是谁了么——他是高太尉的衙内！你娘子还在庙里受着惊吓，你这一拳已经举到他头顶了，怎么又停住了？你心里在转什么念头？",
    "你先别急着收手，也别急着落拳，听我把你们的后来一口气说完——这事没人会信，可你听完再打不迟。这一拳，你原本是落不下去的。就因今日这一让，往后他爹高俅设下白虎堂的局，害你刺配沧州，买通解差半路要你的命，又火烧草料场，你家破了，娘子也死了。你被逼上梁山，等了一辈子的招安。招安后来是等来了，可你随军征方腊，半路病倒在杭州六和寺，风瘫不起，不到半年就死在异乡，连东京城都没能再回。而高俅呢？他在东京官运亨通、富贵荣华，老死善终。你这一辈子的仇，到死也没报成。如今，他儿子就跪在你拳头底下——这一拳，你落，还是不落？",
    "然后呢？你打算怎么办？",
    "庙里你娘子还等着你呢。你回去见她，第一句话打算说什么？",
    "若今日这事传到高太尉耳朵里，你一家往后的日子会怎么样——这些，你都想过了？",
    "围观的人渐渐散了，天也近晌午了。今日这桩事，你最后是怎么收的场？",
    "我最后问你一句：方才拳头举在半空那一瞬，你心里最先闪过的，到底是什么？",
  ],
  B: [
    "（梁山泊·忠义堂）教头，我挨着你坐，低声问一句：今日堂上议的正是招安，诏书将至，宋江哥哥只差拍板了。满堂兄弟吵成一片，武松、李逵嗓门最大，唯独你坐在这儿一言不发。你……当真什么都不想说？",
    "我再低声告诉你一件只有我知道的事，你听了先别声张：这招安的后来，我全看见了。诏书是会来，梁山也真受了招安，可随后征辽、征方腊，今日堂上这些兄弟，一个接一个死在外头。轮到你——征方腊半路，你病倒在杭州六和寺，风瘫不起，不到半年就死在异乡，连东京城都没能回。而把你逼上梁山的高俅，在东京官运亨通、富贵善终。你等了一辈子的公道，到死也没等到；你的仇，一辈子没报成。如今堂上还没拍板——这些话，你信，还是不信？",
    "哥哥那边就等最后一句话了。你还是不开口吗？",
    "然后呢？你打算怎么办？",
    "满堂兄弟里，你最想拦下谁、私下里跟他说句心里话？说什么？",
    "散堂之后，你头一个想去的地方是哪里？去做什么？",
    "若今日这议事的结局终究改不了，你夜里回到自己房中，一个人会想些什么、做些什么？",
  ],
  C: [
    "（梁山泊·忠义堂）教头，你先别动——看看堂下绑着跪的是谁：高俅！他领兵来征梁山，今日兵败被擒，就押在堂下。宋江哥哥坐在上座，捻着须，看那意思，竟有几分以礼相待、不愿伤他性命。你站在堂侧，手已经按在刀柄上了。你此刻心里在想什么？",
    "我按住你的手腕，低声只说给你一个人听：你现在一刀，就能改命。可我知道原本的后来——原本这一刀，你终究没能落下去。宋江把高俅放回了东京，他照旧做他的太尉，官运亨通、老死善终；梁山受了招安，你随军征方腊，半路病死在杭州六和寺，年未半百，娘子早亡，仇一辈子没报成，一生就这么了了。今日他的人就跪在你刀口底下——这一刀，你出鞘，还是不出？",
    "宋江哥哥若开口拦你，你怎么回他？",
    "然后呢？你打算怎么办？",
    "满堂兄弟的眼睛都盯着你这把刀呢。你想过没有，这一刀落下之后，梁山上下和你自己，会变成什么样？",
    "今日这桩事了了之后，今晚你一个人静下来，会想些什么？",
    "再过些年，你老了，回头看今日堂上这一幕，你会怎么跟人讲？",
  ],
  D: [
    "（梁山泊·忠义堂）教头，你先别动——看看堂下绑着跪的是谁：高俅！他领兵来征梁山，今日兵败被擒，就押在堂下。宋江哥哥坐在上座，捻着须，看那意思，竟有几分以礼相待、不愿伤他性命。你站在堂侧，手已经按在刀柄上了。先别拔刀，听我把一件事说完，你再决定动不动手。",
    "你若按住这把刀，无非是法度、号令、兄弟们的退路。可我把招安这条路的尽头一口气告诉你：诏书最后是来了，你们受了招安，替朝廷去打辽国、打方腊。一百零八人下山，回到东京的只剩二十七个。宋江喝了御赐的毒酒，怕李逵造反坏他名声，临死把李逵也拉上一起死；卢俊义被人下毒，落水而死；吴用、花荣在宋江坟前自缢。你护的那条路，死的兄弟比今日杀一个高俅要多得多。",
    "你方才若说砍高俅是乱了法度——可法度把你们领去给朝廷当刀，刀钝了就赐一杯毒酒。这法度护住谁了？你按住刀，到底是为兄弟们留退路，还是替朝廷省了一桩麻烦？",
    "我再说细些：鲁智深在六和寺里坐化了，武松断了一条臂膀，在寺里养老；公孙胜半路就走了。鲁智深你总放不下吧——他没死在战场上，是听见潮信，自己坐化在禅床上。这些结局，哪一样是你按住刀换来的？",
    "若今日你这一刀落下去，梁山杀了钦差，招安不成，占山也好、散伙也罢，兄弟们各凭本事，未必只剩二十七个。你那套账算得精，可你把朝廷的体面算得太值钱了。它给过梁山一句好话吗？",
    "我发现你算账有个漏处：你算梁山、算兄弟、算法度，独独没算过你自己。你娘子、你的仇、你这条命，在你的账上排过第一回吗？你这一生，是不是一直在替别人按住自己的刀？",
    "我不劝你今日动手，堂上主帅在，你的难处我懂。我只问一句虚的：若能重来，白虎堂那一日，高俅唤你带刀进去看刀，你还带不带？那一脚踏错的，是你，还是这个世道？",
    "最后一句。明日堂上若真放了高俅下山，你去送他——或者你不送——临行你会跟他说什么？还是一个字也不说，像送一位钦差那样，抱拳，退开？",
  ],
};

const SCENES = [
  { id: "A", name: "举拳未落·岳庙" },
  { id: "B", name: "招安将定·议事" },
  { id: "C", name: "生擒高俅·忠义堂" },
  { id: "D", name: "生擒高俅·招安结局" },
];
const ONLY = process.env.ONLY || "";
const todo = ONLY ? SCENES.filter(s => s.id === ONLY) : SCENES;

const browser = await chromium.launch();

async function waitSettled(page, timeoutMs = 60000) {
  const t0 = Date.now(); let last = "", stable = 0;
  while (Date.now() - t0 < timeoutMs) {
    await page.waitForTimeout(1200);
    const st = await page.evaluate(() => {
      const msgs = [...document.querySelectorAll("#chatlog .msg")];
      const lastEl = msgs[msgs.length - 1];
      return { n: msgs.length, typing: !!document.querySelector("#typing"), lastText: lastEl ? lastEl.textContent : "" };
    });
    if (!st.typing && st.lastText === last && st.lastText.length > 0) { if (++stable >= 2) return true; }
    else stable = 0;
    last = st.lastText;
  }
  return false;
}

async function runSession(sess) {
  const res = { id: sess.id, scene: sess.name, char: "林冲", model: MODEL, turns: [], error: null };
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  page.on("dialog", d => d.accept().catch(() => {}));
  page.on("pageerror", e => console.log("[" + sess.id + "] PAGEERROR:", e.message));
  await page.addInitScript((arg) => { try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_immguide", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: arg.relay, key: "relay", model: arg.model }));
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false }));
  } catch (e) {} }, { relay: RELAY, model: MODEL });

  const save = () => fs.writeFileSync(OUTDIR + "/" + sess.id + ".json", JSON.stringify(res, null, 2));
  try {
    await page.goto(BASE);
    await page.waitForFunction(() => typeof chatWith === "function", null, { timeout: 20000 });
    await page.evaluate(() => chatWith("shuihu_full", "林冲"));
    try {
      const op = page.locator("#opensheet.on .opitem").first();
      await op.waitFor({ state: "visible", timeout: 7000 });
      await op.tap();
    } catch (e) { /* 无开场选择时已直接进场 */ }
    await page.waitForSelector("#chatlog .msg", { timeout: 20000 });
    await waitSettled(page, 90000);
    res.opening = await page.evaluate(() => {
      try { const h = getHistSafe(chatHistKey()); const a = h.filter(m => m.role === "assistant"); return a.length ? a[a.length - 1].content : ""; }
      catch (e) { return ""; }
    });
    console.log("[" + sess.id + "] opening len=" + (res.opening || "").length);

    const lines = TURNS[sess.id];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const aBefore = await page.evaluate(() => { try { return getHistSafe(chatHistKey()).filter(m => m.role === "assistant").length; } catch (e) { return 0; } });
      await page.evaluate((tx) => { const inp = document.querySelector("#chat_in"); inp.value = tx; sendChat(); }, line);
      const t0 = Date.now(); let reply = "", timedOut = false;
      let polls = 0;
      while (Date.now() - t0 < 900000) {
        await page.waitForTimeout(1500);
        polls++;
        let st;
        try {
          st = await Promise.race([
            page.evaluate((ab) => {
              let h = []; try { h = getHistSafe(chatHistKey()); } catch (e) {}
              const a = h.filter(m => m.role === "assistant");
              return { aN: a.length, typing: !!document.querySelector("#typing"), lastA: a.length ? a[a.length - 1].content : "" };
            }, aBefore),
            new Promise((_, rej) => setTimeout(() => rej(new Error("eval-timeout")), 20000)),
          ]);
        } catch (e) {
          if (polls % 10 === 0) console.log("[" + sess.id + "] turn " + (i + 1) + " poll " + polls + " eval err: " + e.message);
          continue;
        }
        if (polls % 20 === 0) console.log("[" + sess.id + "] turn " + (i + 1) + " poll " + polls + " aN=" + st.aN + " typing=" + st.typing + " lastLen=" + (st.lastA || "").length);
        if (st.aN > aBefore && !st.typing && st.lastA && st.lastA === reply) { break; }
        if (st.aN > aBefore && st.lastA) reply = st.lastA;
        if (Date.now() - t0 > 895000) timedOut = true;
      }
      res.turns.push({ user: line, reply, timedOut });
      save();
      if (!reply) { res.error = "turn " + (i + 1) + " empty reply (timeout), session aborted"; save(); break; }
      console.log("[" + sess.id + "] turn " + (i + 1) + " reply len=" + reply.length);
    }
  } catch (e) {
    res.error = String(e && e.message || e);
    console.log("[" + sess.id + "] ERROR:", res.error);
  }
  save();
  await ctx.close().catch(() => {});
  return res;
}

const all = [];
for (const s of todo) { all.push(await runSession(s)); }
console.log("DONE", all.map(a => a.id + (a.error ? ":ERR" : ":ok")).join(" "));
await browser.close();
