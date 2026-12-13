/* 剧情选项卡真浏览器验收（2026-12-13）
 * 用户真机反馈「还是没有剧情选项」+ 追加「换一批」：
 *   A. 老用户 nd_rp_cfg_v1 存过 optCards:false、无迁移标记 -> 启动迁移为开；
 *      单聊发送后选项卡真实出现、选项可点；设置页主动关掉后刷新不被翻回。
 *   B. 走原著线前台决策点：mock 正文故意不带选项 -> 自动补生成选项卡；
 *      换一批失败可重试；连点只发一次；连换 3 批；不新增历史、不推进剧情；
 *      最后点选项仍能作为玩家行动发送并推进一个节点。
 * LLM 全部用 page.route 拦截（确定性），但渲染/点击/存储走真实页面。
 * 用法：bash e2e/run-optcards.sh [www目录]
 */
import { chromium, devices } from 'playwright';

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:8910/index.html';
const RUN = process.env.E2E_RUN || 'jiumeng';

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ok:', name); }
  else { fail++; console.log('  FAIL:', name, extra !== undefined ? JSON.stringify(extra) : ''); }
};

const OPTION_BATCHES = {
  1: ['上前一步，问个明白', '后退半步，先观察', '干脆转身离开'],
  2: ['追问老杨头', '去镇上打听', '先回家再说'],
  3: ['翻墙进院子', '敲门问个明白', '绕到后窗看看'],
  4: ['去车站等人', '找小萌帮忙', '独自去河边走走'],
};
const cardFor = (batch) => {
  const o = OPTION_BATCHES[batch] || OPTION_BATCHES[1];
  return `<small>\n请选择你的下一步行动：\n1️⃣ ${o[0]}\n2️⃣ ${o[1]}\n3️⃣ ${o[2]}\ntips: "第${batch}批"\n</small>`;
};
const sse = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`
  + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n'
  + 'data: [DONE]\n\n';
const jsonReply = (text) => JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] });

/* 每条用例一个独立浏览器上下文，共享同一套网络拦截。 */
async function boot(browser, seed) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const net = {
    reqs: [], supplementCount: 0, shuffleCount: 0, shuffleSuccess: 0,
    failNextShuffle: false, phase: 'single',
  };
  await page.route('https://llm.test/**', async (route) => {
    const post = route.request().postData() || '';
    let body = {};
    try { body = JSON.parse(post); } catch (e) {}
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    const joined = msgs.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n');
    const isShuffle = joined.includes('【换一批】');
    const isSupplement = joined.includes('你只输出剧情选项块');
    const isStream = body.stream === true;
    net.reqs.push({ phase: net.phase, isShuffle, isSupplement, isStream, joined });
    if (isShuffle) {
      net.shuffleCount++;
      if (net.failNextShuffle) {
        net.failNextShuffle = false;
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'mock boom' } }) });
      }
      net.shuffleSuccess++;
      const batch = net.shuffleSuccess + 1;
      await new Promise((r) => setTimeout(r, 450)); /* 留出连点窗口 */
      return route.fulfill({ status: 200, contentType: 'application/json', body: jsonReply(cardFor(batch)) });
    }
    if (isSupplement) {
      net.supplementCount++;
      return route.fulfill({ status: 200, contentType: 'application/json', body: jsonReply(cardFor(1)) });
    }
    if (isStream) {
      const text = net.phase === 'single'
        ? '她抬眼看了看你，指尖在桌面轻轻一敲。\n\n' + cardFor(1)
        : '他沉默片刻，屋外风声渐紧。';
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(text) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: jsonReply('夜色沉下来，风从窗缝里钻进来。') });
  });
  await page.addInitScript((seedCfg) => {
    try {
      if (localStorage.getItem('__e2e_seeded')) return; /* reload 时保留用户在设置页保存的配置 */
      localStorage.setItem('nd_onboarded', '1');
      localStorage.setItem('nd_api_cfg_v1', JSON.stringify({ base: 'https://llm.test/v1', key: 'sk-test', model: 'test-model' }));
      localStorage.setItem('nd_rp_cfg_v1', JSON.stringify(seedCfg));
      localStorage.setItem('__e2e_seeded', '1');
    } catch (e) {}
  }, seed);
  await page.goto(BASE);
  await page.waitForFunction(() => typeof startChat === 'function' && typeof getRpCfg === 'function'
    && typeof RP_PLOTRUN !== 'undefined', null, { timeout: 20000 });
  return { ctx, page, errors, net };
}

const lastCard = (page) => page.evaluate(() => {
  const cards = [...document.querySelectorAll('.optcard')];
  const c = cards[cards.length - 1];
  if (!c) return null;
  return {
    text: c.textContent || '',
    opts: [...c.querySelectorAll('.optbtn')].map((b) => b.textContent || ''),
    shuffle: !!c.querySelector('.opt-shuffle'),
    disabled: !!(c.querySelector('.opt-shuffle') || {}).disabled,
  };
});
const waitBatch = (page, n) => page.waitForFunction((batch) => {
  const cards = [...document.querySelectorAll('.optcard')];
  const c = cards[cards.length - 1];
  return !!(c && c.textContent && c.textContent.includes('第' + batch + '批'));
}, n, { timeout: 15000 });
const snap = (page) => page.evaluate(() => {
  let st = null;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf('nd_plotrun_') === 0) st = JSON.parse(localStorage.getItem(k));
  }
  let h = [];
  try { h = getHistSafe(chatHistKey()); } catch (e) {}
  const cards = [...document.querySelectorAll('.optcard')];
  const c = cards[cards.length - 1];
  return {
    histLen: h.length,
    done: (st && st.completedNodeIds || []).length,
    node: st && st.currentNodeId,
    cardText: c ? c.textContent || '' : '',
    opts: c ? [...c.querySelectorAll('.optbtn')].map((b) => b.textContent || '') : [],
  };
});

const browser = await chromium.launch();
try {
  /* ================= A. 单聊：默认迁移 + 卡片出现可点 ================= */
  console.log('case A: single chat & migration');
  {
    const { ctx, page, errors, net } = await boot(browser, {
      typewriter: false, worldsim: false, director: false, optCards: false,
    });
    const mig = await page.evaluate(() => ({
      on: getRpCfg().optCards,
      raw: JSON.parse(localStorage.getItem('nd_rp_cfg_v1') || '{}'),
    }));
    t('老用户存过 optCards:false（无标记）启动后迁移为开', mig.on === true);
    t('迁移标记写入且落盘为 true', mig.raw.optCards === true && mig.raw._migOptCardsOn === 1);

    await page.evaluate(() => startChat('honglou_full', '林黛玉'));
    await page.waitForSelector('#chatlog', { timeout: 15000 });
    await page.waitForFunction(() => getHistSafe(chatKey('honglou_full', '林黛玉')).length === 1, null, { timeout: 20000 });

    net.phase = 'single';
    const reqMark = net.reqs.length;
    await page.fill('#chat_in', '你好');
    await page.click('.cbsend');
    await page.waitForFunction(() => !window.__isStreaming() && !!document.querySelector('.optcard'), null, { timeout: 20000 });
    const sendReq = net.reqs.slice(reqMark).find((r) => r.isStream);
    t('单聊发送请求真的注入了【剧情选项】指令', !!(sendReq && sendReq.joined.includes('【剧情选项】')));
    const c1 = await lastCard(page);
    t('单聊回复后选项卡真实出现（3 个可点选项）', !!c1 && c1.opts.length === 3 && c1.text.includes('第1批'), c1);
    t('卡片带「换一批」按钮且可点', !!c1 && c1.shuffle && !c1.disabled);

    const chosen = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.optcard')];
      const c = cards[cards.length - 1];
      const b = c && c.querySelector('.optbtn');
      if (!b) return '';
      const txt = (b.textContent || '').replace(/^\s*[壹贰叁肆伍陆]\s*/, '').trim();
      b.click();
      return txt;
    });
    await page.waitForFunction((txt) => {
      const h = getHistSafe(chatKey('honglou_full', '林黛玉'));
      return h.some((m) => m.role === 'user' && String(m.content || '').trim() === txt);
    }, chosen, { timeout: 15000 });
    t('点选项会作为玩家行动发送', chosen.length > 0);

    /* 设置页主动关掉 -> 刷新不被迁移翻回 */
    await page.evaluate(() => setNav('settings'));
    await page.waitForSelector('#r_optcards', { timeout: 15000 });
    t('设置页复选框处于开启态', await page.isChecked('#r_optcards'));
    await page.uncheck('#r_optcards');
    await page.click('#btn_save_rp_base');
    await page.waitForFunction(() => getRpCfg().optCards === false, null, { timeout: 8000 });
    const offRaw = await page.evaluate(() => JSON.parse(localStorage.getItem('nd_rp_cfg_v1') || '{}'));
    t('主动关闭保存为 false 且保留迁移标记', offRaw.optCards === false && offRaw._migOptCardsOn === 1, offRaw);
    await page.reload();
    await page.waitForFunction(() => typeof getRpCfg === 'function', null, { timeout: 20000 });
    t('刷新后主动关闭不被迁移翻回', await page.evaluate(() => getRpCfg().optCards === false));
    t('A 无浏览器异常', errors.length === 0, errors);
    await ctx.close();
  }

  /* ================= B. 剧情线决策点：补生成 + 换一批 ================= */
  console.log('case B: plotline decision point, auto supplement & shuffle');
  {
    const { ctx, page, errors, net } = await boot(browser, {
      typewriter: false, worldsim: false, director: false,
    });
    await page.evaluate((run) => loadWorldcard(run), RUN);
    const stage = await page.evaluate((run) => {
      const wc = window['__WORLDCARD_' + run];
      const dd = wc && wc.directorDefinitions && wc.directorDefinitions[0];
      const nodes = (dd && dd.nodes) || [];
      const stages = (dd && dd.stages) || [];
      let best = null;
      for (const s of stages) {
        const ns = nodes.filter((n) => n.stageId === s.id);
        if (ns.some((n) => n.execution === 'foreground')) {
          if (!best || ns.length < best.total) best = { id: s.id, title: s.title, total: ns.length };
        }
      }
      return best;
    }, RUN);
    t('剧情线：找到含前台决策点的幕', !!stage, stage);

    await page.evaluate(({ run, stageId }) => plotlineStart(run, stageId, ''), { run: RUN, stageId: stage.id });
    await page.waitForFunction(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf('nd_plotrun_') === 0) return true;
      }
      return false;
    }, null, { timeout: 15000 });
    await page.waitForFunction(() => getHistSafe(chatHistKey()).length >= 1, null, { timeout: 20000 });

    const ff = await page.evaluate(() => {
      let st = null;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf('nd_plotrun_') === 0) st = JSON.parse(localStorage.getItem(k));
      }
      let guard = 0;
      while (st && st.currentNodeId && guard++ < 400) {
        const n = RP_PLOTRUN.nodeById(st.runId, st.currentNodeId);
        if (n && n.execution === 'foreground') break;
        RP_PLOTRUN.completeNode(st, st.currentNodeId);
      }
      const n = st && st.currentNodeId ? RP_PLOTRUN.nodeById(st.runId, st.currentNodeId) : null;
      return { current: st && st.currentNodeId, exec: n && n.execution, done: (st && st.completedNodeIds || []).length };
    });
    t('剧情线：快进到前台决策点', ff.exec === 'foreground', ff);
    t('剧情线：默认 optCards 为开', await page.evaluate(() => getRpCfg().optCards === true));

    net.phase = 'plot';
    const histBefore = await page.evaluate(() => getHistSafe(chatHistKey()).length);
    const sendMark = net.reqs.length;
    await page.fill('#chat_in', '……');
    await page.click('.cbsend');
    /* 等正文落盘（开局 1 + 用户 1 + 回复 1）与自动补生成卡片 */
    await page.waitForFunction((n) => getHistSafe(chatHistKey()).length >= n, histBefore + 2, { timeout: 20000 });
    await page.waitForSelector('.optcard', { timeout: 20000 });
    const afterSend = await snap(page);
    const sendReq2 = net.reqs.slice(sendMark).find((r) => r.isStream);
    t('剧情发送请求注入了【剧情选项】指令', !!(sendReq2 && sendReq2.joined.includes('【剧情选项】')));
    t('无选项回复触发决策点自动补生成', net.reqs.slice(sendMark).some((r) => r.isSupplement));
    t('补生成后选项卡真实出现', afterSend.cardText.includes('第1批') && afterSend.opts.length === 3, afterSend);
    t('补生成不新增历史消息', afterSend.histLen === histBefore + 2, { histBefore, ...afterSend });
    const baseLen = afterSend.histLen, baseDone = afterSend.done;

    /* 失败 -> 按钮恢复 -> 重试成功 */
    net.failNextShuffle = true;
    await page.click('.optcard .opt-shuffle');
    await page.waitForFunction(() => {
      const cards = [...document.querySelectorAll('.optcard')];
      const b = cards.length && cards[cards.length - 1].querySelector('.opt-shuffle');
      return !!(b && !b.disabled);
    }, null, { timeout: 10000 });
    const afterFail = await lastCard(page);
    t('换一批失败后按钮恢复可重试', !!afterFail && !afterFail.disabled);
    t('失败不改动原选项', afterFail.text.includes('第1批'));
    t('失败确实只发了一次请求', net.shuffleCount === 1);

    await page.click('.optcard .opt-shuffle');
    await waitBatch(page, 2);
    const b2 = await lastCard(page);
    t('失败后重试成功换到第 2 批', b2.text.includes('第2批') && b2.opts.length === 3);
    let s2 = await snap(page);
    t('换一批不新增历史、不推进剧情（第1次成功）', s2.histLen === baseLen && s2.done === baseDone, s2);

    /* 连点：同步点两次，只允许一个请求 */
    const reqBefore = net.shuffleCount;
    await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.optcard')];
      const b = cards[cards.length - 1].querySelector('.opt-shuffle');
      b.click(); b.click();
    });
    await waitBatch(page, 3);
    t('生成中连点只发一次换一批请求', net.shuffleCount === reqBefore + 1, { before: reqBefore, after: net.shuffleCount });
    const b3 = await lastCard(page);
    t('连点后换到第 3 批', b3.text.includes('第3批'));
    let s3 = await snap(page);
    t('换一批不新增历史、不推进剧情（第2次成功）', s3.histLen === baseLen && s3.done === baseDone, s3);

    await page.click('.optcard .opt-shuffle');
    await waitBatch(page, 4);
    const b4 = await lastCard(page);
    t('连换 3 批（第 2/3/4 批均不同）', b4.text.includes('第4批') && b4.opts.length === 3);
    let s4 = await snap(page);
    t('换一批不新增历史、不推进剧情（第3次成功）', s4.histLen === baseLen && s4.done === baseDone, s4);
    t('三次成功换批后仍是同一批消息', s4.histLen === histBefore + 2, { histBefore, ...s4 });

    /* 换完的选项仍可点：发送玩家行动并推进一个节点 */
    const pickText = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.optcard')];
      const c = cards[cards.length - 1];
      const b = c.querySelector('.optbtn');
      const txt = (b.textContent || '').replace(/^\s*[壹贰叁肆伍陆]\s*/, '').trim();
      b.click();
      return txt;
    });
    await page.waitForFunction((txt) => {
      const h = getHistSafe(chatHistKey());
      return h.some((m) => m.role === 'user' && String(m.content || '').trim() === txt);
    }, pickText, { timeout: 20000 });
    await page.waitForFunction(() => !window.__isStreaming(), null, { timeout: 20000 });
    const afterPick = await snap(page);
    t('剧情卡片选项可点并作为玩家行动发送', pickText.length > 0);
    t('点选项推进一个剧情节点', afterPick.done === baseDone + 1, { before: baseDone, after: afterPick.done });
    t('B 无浏览器异常', errors.length === 0, errors);
    await ctx.close();
  }
} finally {
  await browser.close();
}

console.log(`\noptcards e2e: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
