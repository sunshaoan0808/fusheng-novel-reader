/* 聊天设置模块打磨回归 (2026-12-16)
 * 覆盖：坏 JSON/异常 localStorage 容错、群聊 per-chat key 一致性、
 * saveChat* 缺失元素防崩、asstInjectNote 写失败不吞。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES } = require("./lib_appsrc.js");

function mkClassList(){
  const s = new Set();
  return {
    add(c){ s.add(c); }, remove(c){ s.delete(c); },
    toggle(c, on){ if(on === undefined){ s.has(c) ? s.delete(c) : s.add(c); } else if(on) s.add(c); else s.delete(c); },
    contains(c){ return s.has(c); }
  };
}
function mkEl(id){
  const listeners = {};
  const el = {
    id: id || "", innerHTML: "", textContent: "", value: "", checked: false,
    style: {}, dataset: {}, disabled: false, children: [],
    classList: mkClassList(),
    addEventListener(t, fn){ (listeners[t] = listeners[t] || []).push(fn); },
    removeEventListener(){}, appendChild(c){ this.children.push(c); return c; },
    remove(){}, setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
    getBoundingClientRect(){ return {top:0,height:0}; }, insertBefore(c){ return c; }
  };
  return el;
}
const els = {};
const doc = {
  body: mkEl(), head: mkEl(), documentElement: mkEl(),
  addEventListener(){},
  getElementById: id => els[id] || null,   /* 真实 DOM 口径：不存在返回 null */
  querySelector: sel => {
    const m = String(sel).match(/^#([\w-]+)$/);
    if(m) return els[m[1]] || (els[m[1]] = mkEl(m[1]));
    return mkEl("qs");
  },
  querySelectorAll: () => [],
  createElement: () => mkEl()
};
const store = {};
const ls = {
  getItem(k){ return (k in store) ? store[k] : null; },
  setItem(k, v){ store[k] = String(v); },
  removeItem(k){ delete store[k]; },
  key(i){ return Object.keys(store)[i] || null; },
  get length(){ return Object.keys(store).length; }
};
const ctx = {
  localStorage: ls, document: doc, console,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0, fetch: () => Promise.reject(new Error("no net")),
  navigator: { userAgent: "node" }, addEventListener(){}, scrollTo(){},
  alert(){}, confirm(){ return true; }, prompt(){ return null; },
  Image: function(){ return mkEl(); }
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
const pre = ["data.js", "icons.js", "rp/escutil.js", "rp/prompt.js", "rp/persona.js", "rp/memory.js",
  "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js", "rp/group.js", "rp/cardexport.js",
  "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js", "rp/heartbeat.js", "rp/soul_config.js"];
for(const f of pre.concat(APP_FILES(WWW))){
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
}
const run = code => vm.runInContext(code, ctx);
const resetStore = () => { for(const k of Object.keys(store)) delete store[k]; for(const k of Object.keys(els)) delete els[k]; };

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; }
  catch (e) { fail++; console.log("FAIL:", name, "—", e.message); }
};

/* 1. 通知配置坏 JSON / 非对象 / localStorage 读取异常：getNotifyCfg 不崩、回落默认值 */
t("getNotifyCfg 坏 JSON 不抛且回落默认值", () => {
  resetStore();
  store["nd_notify_cfg"] = "{bad json";
  const c = run("getNotifyCfg()");
  assert.equal(c.on, false);
  assert.equal(c.hours, 6);
  assert.equal(typeof c.template, "string");
});
t("getNotifyCfg 存成数组/null/标量不把默认值污染", () => {
  resetStore();
  for(const raw of ["null", "[1,2]", "\"str\"", "42"]){
    store["nd_notify_cfg"] = raw;
    const c = run("getNotifyCfg()");
    assert.equal(c.on, false, raw);
    assert.equal(c.hours, 6, raw);
    assert.equal(c.template, "{{npc_name}}：你回来了，{{username}}！", raw);
  }
});
t("getNotifyCfg localStorage 抛异常时回落默认值", () => {
  resetStore();
  const orig = ls.getItem;
  ls.getItem = () => { throw new Error("SecurityError"); };
  try{
    const c = run("getNotifyCfg()");
    assert.equal(c.on, false);
    assert.equal(c.hours, 6);
  } finally { ls.getItem = orig; }
});
t("saveNotifyUI 缺元素不抛且坏 JSON 下仍可保存", () => {
  resetStore();
  store["nd_notify_cfg"] = "{bad json";
  els["r_notify_on"] = mkEl("r_notify_on"); els["r_notify_on"].checked = true;
  els["r_notify_hours"] = mkEl("r_notify_hours"); els["r_notify_hours"].value = "8";
  els["r_notify_tpl"] = mkEl("r_notify_tpl"); els["r_notify_tpl"].value = "hi {{username}}";
  assert.doesNotThrow(() => run("saveNotifyUI()"));
  const saved = JSON.parse(store["nd_notify_cfg"]);
  assert.equal(saved.on, true);
  assert.equal(saved.hours, 8);
  assert.equal(saved.template, "hi {{username}}");
});
t("saveNotifyUI 缺 r_notify_on 不抛", () => {
  resetStore();
  els["r_notify_hours"] = mkEl("r_notify_hours"); els["r_notify_hours"].value = "12";
  assert.doesNotThrow(() => run("saveNotifyUI()"));
});

/* 2. saveChatParams / saveChatSoulProfile 面板元素不存在时不崩 */
t("saveChatParams 缺 cs_temp/cs_maxtok 不抛且不写脏键", () => {
  resetStore();
  run('CHAT.mode="single";CHAT.runId="r1";CHAT.name="甲";CHAT.members=[];');
  assert.doesNotThrow(() => run("saveChatParams()"));
  assert.equal(store["nd_temp_nd_chat_r1_甲"], undefined);
  assert.equal(store["nd_maxtok_nd_chat_r1_甲"], undefined);
});
t("saveChatSoulProfile 缺 cs_soul_profile 不抛", () => {
  resetStore();
  run('CHAT.mode="single";CHAT.runId="r1";CHAT.name="甲";CHAT.members=[];');
  assert.doesNotThrow(() => run("saveChatSoulProfile()"));
});

/* 3. 群聊 per-chat key 一致性：设置面板读取的键必须与保存写入的键一致 */
t("群聊 showChatSettings 显示已保存的温度/最大token（存读同键）", () => {
  resetStore();
  run('CHAT.mode="group";CHAT.runId="r1";CHAT.name=null;CHAT.members=["甲","乙"];');
  const gid = run("soulChatId()");
  store["nd_temp_" + gid] = "0.7";
  store["nd_maxtok_" + gid] = "1234";
  els["view"] = mkEl("view");
  run("showChatSettings()");
  const html = els["view"].innerHTML;
  assert.ok(/id="cs_temp"[^>]*value="0\.7"/.test(html), "温度未回显: " + gid);
  assert.ok(/id="cs_maxtok"[^>]*value="1234"/.test(html), "最大token未回显: " + gid);
});
t("群聊 showChatSettings 显示已保存的 Soul 模型覆盖（存读同键）", () => {
  resetStore();
  run('CHAT.mode="group";CHAT.runId="r1";CHAT.name=null;CHAT.members=["甲","乙"];');
  const gid = run("soulChatId()");
  store["nd_soul_profile_" + gid] = "我的档案";
  els["view"] = mkEl("view");
  run("showChatSettings()");
  const html = els["view"].innerHTML;
  assert.ok(new RegExp('<option value="我的档案" selected').test(html), "Soul 覆盖未回显");
});
t("群聊 showChatSettings 世界状态用 chatHistKey 同口径（HUD 状态一致）", () => {
  resetStore();
  run('CHAT.mode="group";CHAT.runId="r1";CHAT.name=null;CHAT.members=["甲","乙"];');
  const hkey = run("chatHistKey()");
  const keys = [];
  ctx.RP_WORLDSIM = {
    enabled: () => true,
    ensure: (k, hint) => { keys.push(k); return { wx: "晴", cur: "p1", places: [{ id: "p1", name: "桥头" }], present: [] }; },
    curPlace: st => st.places[0],
    fmtTime: () => "辰初",
    weatherName: () => "晴",
    adjustTime: (k) => { keys.push("adj:" + k); },
    moveTo: (k) => { keys.push("mv:" + k); }
  };
  els["view"] = mkEl("view");
  run("showChatSettings()");
  assert.deepEqual(keys, [hkey], "世界状态 key 与 chatHistKey 不一致");
});

/* 4. 注入导演事件写盘失败不能吞掉 */
t("asstInjectNote saveHist 返回失败时抛错（不伪装成功）", () => {
  resetStore();
  run('CHAT.mode="single";CHAT.runId="r1";CHAT.name="甲";CHAT.members=[];');
  try{ run('if(typeof getHist==="function") getHist.__cache=null;'); }catch(e){}
  const origSet = ls.setItem;
  ls.setItem = () => { const e = new Error("quota"); e.name = "QuotaExceededError"; e.code = 22; throw e; };
  try{
    assert.throws(() => run('asstInjectNote("天降大雨")'), /保存|存储/);
  } finally { ls.setItem = origSet; }
});


function withToastCapture(fn){
  const msgs = [];
  const orig = ctx.rpToast;
  ctx.rpToast = m => msgs.push(String(m));
  try{ fn(msgs); } finally { ctx.rpToast = orig; }
  return msgs;
}
function withStorageThrow(fn){
  const origSet = ls.setItem, origRm = ls.removeItem;
  const quota = () => { const e = new Error("quota"); e.name = "QuotaExceededError"; e.code = 22; throw e; };
  ls.setItem = quota; ls.removeItem = quota;
  try{ fn(); } finally { ls.setItem = origSet; ls.removeItem = origRm; }
}

/* 5. 其余写入路径：失败不能伪装成功 */
t("asstUndoInject 写盘失败时抛错（不伪装成功）", () => {
  resetStore();
  run('CHAT.mode="single";CHAT.runId="r1";CHAT.name="甲";CHAT.members=[];');
  const hk = run("chatHistKey()");
  store[hk] = JSON.stringify([{ role: "assistant", content: "【导演】天降大雨", ts: 1 }]);
  try{ run('if(typeof getHist==="function") getHist.__cache=null;'); }catch(e){}
  withStorageThrow(() => {
    assert.throws(() => run('asstUndoInject("天降大雨")'), /保存|存储/);
  });
});

t("saveHbUI 缺 r_hb_on 不抛", () => {
  resetStore();
  assert.doesNotThrow(() => run("saveHbUI()"));
});

t("saveChatParams 写盘失败不报已保存", () => {
  resetStore();
  run('CHAT.mode="single";CHAT.runId="r1";CHAT.name="甲";CHAT.members=[];');
  els["cs_temp"] = mkEl("cs_temp"); els["cs_temp"].value = "0.8";
  const msgs = withToastCapture(() => {
    withStorageThrow(() => run("saveChatParams()"));
  });
  assert.ok(msgs.some(m => /未保存|失败/.test(m)), "缺少失败提示: " + msgs.join("|"));
  assert.ok(!msgs.some(m => m === "已保存"), "写失败却报已保存: " + msgs.join("|"));
});

t("saveChatSoulProfile 写盘失败不报已覆盖", () => {
  resetStore();
  run('CHAT.mode="single";CHAT.runId="r1";CHAT.name="甲";CHAT.members=[];');
  const cid = run("soulChatId()");
  store["nd_soul_profile_" + cid] = "旧档案";
  els["cs_soul_profile"] = mkEl("cs_soul_profile"); els["cs_soul_profile"].value = "新档案";
  const msgs = withToastCapture(() => {
    withStorageThrow(() => run("saveChatSoulProfile()"));
  });
  assert.ok(msgs.some(m => /未保存|失败/.test(m)), "缺少失败提示: " + msgs.join("|"));
  assert.ok(!msgs.some(m => /已覆盖/.test(m)), "写失败却报成功: " + msgs.join("|"));
});

t("saveChatStPreset 写盘失败不报已设置", () => {
  resetStore();
  run('CHAT.mode="single";CHAT.runId="r1";CHAT.name="甲";CHAT.members=[];');
  els["cs_stpreset"] = mkEl("cs_stpreset"); els["cs_stpreset"].value = "p1";
  els["view"] = mkEl("view");
  const msgs = withToastCapture(() => {
    withStorageThrow(() => run("saveChatStPreset()"));
  });
  assert.ok(msgs.some(m => /未保存|失败/.test(m)), "缺少失败提示: " + msgs.join("|"));
  assert.ok(!msgs.some(m => /已设为|跟随全局预设/.test(m)), "写失败却报成功: " + msgs.join("|"));
});


t("saveNotifyUI 写盘失败不报已保存", () => {
  resetStore();
  els["r_notify_on"] = mkEl("r_notify_on"); els["r_notify_on"].checked = true;
  els["r_notify_hours"] = mkEl("r_notify_hours"); els["r_notify_hours"].value = "8";
  els["r_notify_tpl"] = mkEl("r_notify_tpl"); els["r_notify_tpl"].value = "hi";
  const msgs = [];
  const origToast = ctx.rpToast, origSetToast = ctx.settingsToast, origClear = ctx.settingsClearDirty;
  ctx.rpToast = m => msgs.push(String(m));
  ctx.settingsToast = m => msgs.push(String(m));
  ctx.settingsClearDirty = () => {};
  try{
    withStorageThrow(() => run("saveNotifyUI()"));
  } finally {
    ctx.rpToast = origToast; ctx.settingsToast = origSetToast; ctx.settingsClearDirty = origClear;
  }
  assert.ok(msgs.some(m => /未保存|失败/.test(m)), "缺少失败提示: " + msgs.join("|"));
  assert.ok(!msgs.some(m => m === "已保存"), "写失败却报已保存: " + msgs.join("|"));
});

t("showChatSettings 的 Soul 调试区抛错不拖垮整个面板", () => {
  resetStore();
  run('CHAT.mode="single";CHAT.runId="r1";CHAT.name="甲";CHAT.members=[];');
  els["view"] = mkEl("view");
  const orig = ctx.RP_SOUL_CFG && ctx.RP_SOUL_CFG.debugHTML;
  try{
    ctx.RP_SOUL_CFG.debugHTML = () => { throw new Error("boom"); };
    assert.doesNotThrow(() => run("showChatSettings()"));
    assert.ok(/id="cs_temp"/.test(els["view"].innerHTML), "面板主内容未渲染");
  } finally {
    if(ctx.RP_SOUL_CFG) ctx.RP_SOUL_CFG.debugHTML = orig;
  }
});

t("asstCtx 群聊 chatId 与群史同口径，且 transcript 能读到群消息", () => {
  resetStore();
  run('NAV="chat"; CHAT.mode="group"; CHAT.runId="imported"; CHAT.name="甲"; CHAT.members=["乙","甲"];');
  doc.body.classList.add("chatmode");
  try {
    const got = run("asstCtx().chatId");
    const exp = run("chatHistKey()");
    assert.strictEqual(got, exp);
    run('saveHist(chatHistKey(), [{role:"assistant",name:"乙",content:"群史验收标记"}]);');
    vm.runInContext(fs.readFileSync(WWW + "/rp/assistant.js", "utf8"), ctx);
    assert.match(run("ASSISTANT._tools.get_chat_transcript.run({}, asstCtx())"), /乙：群史验收标记/);
    assert.match(run('ASSISTANT._tools.search_chat.run({keyword:"验收标记"}, asstCtx())'), /乙.*群史验收标记/);
  } finally { doc.body.classList.remove("chatmode"); }
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
