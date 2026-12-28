/* ASR 语音输入回归：
 *   1) SenseVoice 标签剥离 + 情绪标签存 window.__asrLastEmotion
 *   2) asr 配置路由默认值（base/model/engine）
 *   3) auto 引擎选择逻辑（原生优先 / 有 Key 走云端 / 都缺给明确提示）
 *   4) 假桥事件状态机（partial→final 填入、保留已有文本、error 提示、再点停止）
 *   5) 云端转写 multipart/HTTP 错误尾部原文
 * 假 DOM / 假桥沿用 tests/test_tts.js 与 test_settings_save.js 的 vm 写法。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

const els = {};
const store = {};
const toasts = [];
let rowReady = false;
let row = null;
let sendBtn = null;

function mkEl(tag){
  const attrs = {};
  const cls = new Set();
  const el = {
    tagName: String(tag || "div").toUpperCase(), nodeType: 1, id: "",
    innerHTML: "", textContent: "", value: "", disabled: false,
    style: {}, dataset: {}, parentNode: null, children: [], _attrs: attrs,
    classList: {
      add(c){ cls.add(c); }, remove(c){ cls.delete(c); },
      toggle(c, on){ if(on === undefined){ cls.has(c) ? cls.delete(c) : cls.add(c); } else { on ? cls.add(c) : cls.delete(c); } },
      contains(c){ return cls.has(c); }
    },
    setAttribute(k, v){ attrs[k] = String(v); },
    getAttribute(k){ return (k in attrs) ? attrs[k] : null; },
    removeAttribute(k){ delete attrs[k]; },
    addEventListener(){}, removeEventListener(){},
    appendChild(ch){ ch.parentNode = el; el.children.push(ch); return ch; },
    insertBefore(ch){ ch.parentNode = el; el.children.push(ch); return ch; },
    remove(){
      if(el.parentNode){
        const i = el.parentNode.children.indexOf(el);
        if(i >= 0) el.parentNode.children.splice(i, 1);
      }
      if(el.id && els[el.id] === el) delete els[el.id];
      el.parentNode = null;
    },
    querySelector(sel){ if(sel === ".cbsend") return sendBtn; return null; },
    querySelectorAll(){ return []; },
    closest(){ return null; }, focus(){}, click(){}, scrollTo(){},
    getBoundingClientRect(){ return {left:0, top:0, right:0, bottom:0, width:44, height:44}; }
  };
  Object.defineProperty(el, "id", {
    get(){ return el._id || ""; },
    set(v){ el._id = v; if(v) els[v] = el; }
  });
  return el;
}

const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  key: i => Object.keys(store)[i] || null,
  get length(){ return Object.keys(store).length; }
};

const document = {
  readyState: "complete",
  body: mkEl("body"),
  documentElement: mkEl("html"),
  getElementById: id => els[id] || null,
  querySelector: sel => {
    if(sel === ".chatbar .cb-inputrow") return rowReady ? row : null;
    const mm = String(sel).match(/^#([\w-]+)$/);
    return mm ? (els[mm[1]] || null) : null;
  },
  querySelectorAll: () => [],
  createElement: tag => mkEl(tag),
  addEventListener(){}, removeEventListener(){}
};

class FakeFormData {
  constructor(){ this.entries = []; }
  append(name, value, filename){ this.entries.push({ name, value, filename: filename || null }); }
  get(name){ const e = this.entries.find(x => x.name === name); return e ? e.value : null; }
}

const ctx = {
  localStorage, document, console,
  FormData: FakeFormData,
  Blob: class FakeBlob { constructor(parts, opts){ this.parts = parts; this.type = (opts && opts.type) || ""; } },
  atob: s => Buffer.from(String(s || ""), "base64").toString("binary"),
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){},
  Promise, Uint8Array, JSON, Math, Object, Array, String, Number, Date,
  rpToast: m => toasts.push(String(m)),
  alert: m => toasts.push(String(m)),
  confirm: () => true,
  getCfg: () => ({ asrEngine: "auto", asrBase: "", asrKey: "", asrModel: "" }),
  fetch: async () => { throw new Error("no net"); }
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx, { filename: "rp/escutil.js" });
vm.runInContext(fs.readFileSync(WWW + "/js/app_tts.js", "utf8"), ctx, { filename: "js/app_tts.js" });

const run = code => vm.runInContext(code, ctx);
const flush = () => new Promise(r => setTimeout(r, 0));
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* 测试用输入栏（动态注入目标） */
row = mkEl("div"); row.classList.add("cb-inputrow");
sendBtn = mkEl("button"); sendBtn.classList.add("cbsend");
row.appendChild(sendBtn);
const chatIn = mkEl("input"); chatIn.id = "chat_in"; chatIn.value = "";

const bridgeCalls = [];
let recStopReturn = "";
const fakeAndroid = {
  asrAvailable: () => JSON.stringify({ recognition: true, onDevice: true }),
  asrStart: (lang, offline) => { bridgeCalls.push(["asrStart", lang, offline]); },
  asrStop: () => { bridgeCalls.push(["asrStop"]); },
  asrCancel: () => { bridgeCalls.push(["asrCancel"]); },
  recStart: () => { bridgeCalls.push(["recStart"]); },
  recStop: () => { bridgeCalls.push(["recStop"]); return recStopReturn; }
};
ctx.Android = fakeAndroid;

function resetAsr(){
  run("ASR_STATE.mode='idle'; ASR_STATE.engine=''; ASR_STATE.baseText=''; ASR_STATE.target=null; ASR_STATE.wavHandled=false; asrClearWaitTimer();");
  bridgeCalls.length = 0;
  toasts.length = 0;
  chatIn.value = "";
}

(async () => {
  /* ---- 1. SenseVoice 标签剥离 + 情绪提取 ---- */
  const r1 = run("asrStripTags('<|zh|><|HAPPY|><|Speech|>你好世界')");
  t("剥离语言/事件/情绪标签剩正文", r1.text === "你好世界");
  t("提取情绪 HAPPY", r1.emotion === "HAPPY");
  t("情绪写入 window.__asrLastEmotion", ctx.__asrLastEmotion === "HAPPY");
  const r2 = run("asrStripTags('<|en|><|Speech|>hello there')");
  t("无情绪标签时不误取语言/事件", r2.emotion === "" && r2.text === "hello there");
  const r3 = run("asrStripTags('<|zh|><|SAD|><|Speech|><|withitn|>难过')");
  t("多标签提取 SAD", r3.emotion === "SAD" && r3.text === "难过" && ctx.__asrLastEmotion === "SAD");
  const r4 = run("asrStripTags('纯文本')");
  t("无标签纯文本原样返回", r4.text === "纯文本" && r4.emotion === "" && ctx.__asrLastEmotion === "");

  /* ---- 2. 配置路由默认值 ---- */
  const d = run("asrCfg({})");
  t("默认引擎 auto", d.engine === "auto");
  t("默认 base = 硅基流动", d.base === "https://api.siliconflow.cn/v1");
  t("默认 model = SenseVoiceSmall", d.model === "FunAudioLLM/SenseVoiceSmall");
  t("默认 Key 为空", d.key === "");
  const c2 = run("asrCfg({asrEngine:'cloud',asrBase:'https://x.test/v1/',asrKey:'sk-x',asrModel:'m2'})");
  t("自定义配置覆盖默认值", c2.engine === "cloud" && c2.base === "https://x.test/v1/" && c2.key === "sk-x" && c2.model === "m2");
  const c3 = run("asrCfg({asrEngine:'bogus'})");
  t("非法引擎回落 auto", c3.engine === "auto");
  ctx.getCfg = () => ({ asrEngine: "cloud", asrBase: "https://cfg/v1", asrKey: "sk-cfg", asrModel: "mm" });
  const c4 = run("asrCfg()");
  t("asrCfg() 无参读取 getCfg 的 asr* 字段", c4.engine === "cloud" && c4.base === "https://cfg/v1" && c4.key === "sk-cfg" && c4.model === "mm");
  ctx.getCfg = () => ({ asrEngine: "auto", asrBase: "", asrKey: "", asrModel: "" });

  /* ---- 3. auto / 显式引擎路由逻辑 ---- */
  t("auto + 原生可用 → native",
    run("asrResolveEngine({recognition:true,onDevice:true},{asrEngine:'auto'})") === "native");
  t("auto + 原生不可用 + 有 Key → cloud",
    run("asrResolveEngine({recognition:false,onDevice:false},{asrEngine:'auto',asrKey:'sk-1'})") === "cloud");
  t("auto + 原生与云端都可用 → 原生优先",
    run("asrResolveEngine({recognition:true,onDevice:false},{asrEngine:'auto',asrKey:'sk-1'})") === "native");
  t("auto + 都不可用 → none",
    run("asrResolveEngine({recognition:false,onDevice:false},{asrEngine:'auto',asrKey:''})") === "none");
  const h1 = run("asrNoEngineHint({recognition:false,onDevice:false},{asrEngine:'auto',asrKey:''})");
  t("都缺时提示里既说无原生又说缺 Key", h1.indexOf("无原生识别") >= 0 && h1.indexOf("API Key") >= 0);
  t("显式 native 但不可用 → none 且提示原生（不悄悄走云端）",
    run("asrResolveEngine({recognition:false,onDevice:false},{asrEngine:'native',asrKey:'sk-1'})") === "none"
    && run("asrNoEngineHint({recognition:false,onDevice:false},{asrEngine:'native',asrKey:'sk-1'})").indexOf("原生识别") >= 0);
  t("显式 cloud 有 Key 即使原生可用也走云端",
    run("asrResolveEngine({recognition:true,onDevice:true},{asrEngine:'cloud',asrKey:'sk-1'})") === "cloud");
  t("显式 cloud 缺 Key → none 且提示缺 Key",
    run("asrResolveEngine({recognition:false,onDevice:false},{asrEngine:'cloud',asrKey:''})") === "none"
    && run("asrNoEngineHint({recognition:false,onDevice:false},{asrEngine:'cloud',asrKey:''})").indexOf("API Key") >= 0);

  /* ---- 4. 动态注入麦克风按钮（44px、不改静态结构） ---- */
  resetAsr();
  rowReady = true;
  run("asrMountMic()");
  const mic = els["asrbtn"];
  t("麦克风按钮动态注入输入栏", !!mic && mic.parentNode === row);
  t("麦克风 44px 触控目标", mic && mic.style.width === "44px" && mic.style.height === "44px");
  t("空闲态视觉标记 data-asr-state=idle", mic && mic.getAttribute("data-asr-state") === "idle");
  t("按钮避免重复注入", (()=>{ run("asrMountMic()"); return row.children.filter(x => x.id === "asrbtn").length === 1; })());

  /* ---- 5. 假桥事件状态机：partial→final 追加进已有文本 ---- */
  resetAsr();
  chatIn.value = "已有";
  await run("asrMicClick()");
  t("点麦克风启动原生识别并进入 listening", bridgeCalls.some(x => x[0] === "asrStart" && x[1] === "zh-CN" && x[2] === true)
    && run("asrState()") === "listening");
  t("聆听态按钮有区分样式/标记", mic.getAttribute("data-asr-state") === "listening" && mic.textContent === "⏹");
  run("__asrEvent({type:'partial',text:'你好'})");
  t("partial 实时填入并保留已有文本", chatIn.value === "已有你好");
  run("__asrEvent({type:'partial',text:'你好世界'})");
  t("后续 partial 覆盖为最新草稿而非叠加", chatIn.value === "已有你好世界");
  run("__asrEvent({type:'final',text:'你好世界。'})");
  t("final 定稿填入输入框", chatIn.value === "已有你好世界。");
  t("final 后状态回 idle", run("asrState()") === "idle" && mic.getAttribute("data-asr-state") === "idle");

  /* 再点一次停止 → asrStop，随后 final 定稿 */
  resetAsr();
  chatIn.value = "前缀";
  await run("asrMicClick()");
  await run("asrMicClick()");
  t("聆听中再点一次调用 asrStop", bridgeCalls.filter(x => x[0] === "asrStop").length === 1);
  run("__asrEvent({type:'final',text:'尾巴'})");
  t("停止后 final 仍定稿", chatIn.value === "前缀尾巴" && run("asrState()") === "idle");

  /* error 提示带可读文案与错误码 */
  resetAsr();
  chatIn.value = "保留";
  await run("asrMicClick()");
  run("__asrEvent({type:'error',code:6,error:'未听到语音'})");
  t("error 后状态回 idle", run("asrState()") === "idle");
  t("error 提示含可读文案与错误码", toasts.some(x => x.indexOf("未听到语音") >= 0 && x.indexOf("6") >= 0));
  t("error 不改动已有文本", chatIn.value === "保留");

  /* permission 错误转人话提示 */
  resetAsr();
  await run("asrMicClick()");
  run("__asrEvent({type:'error',code:-1,error:'permission: 请允许麦克风权限后再次点击识别'})");
  t("permission 错误提示为麦克风权限", toasts.some(x => x.indexOf("麦克风权限") >= 0 && x.indexOf("请允许") >= 0));

  /* ---- 6. 无原生桥环境优雅降级 ---- */
  resetAsr();
  const savedAndroid = ctx.Android;
  delete ctx.Android;
  await run("asrMicClick()");
  t("桌面/无桥无 Key 点击给明确提示不抛异常",
    run("asrState()") === "idle" && toasts.some(x => x.indexOf("无原生识别") >= 0 && x.indexOf("API Key") >= 0));
  ctx.Android = savedAndroid;

  /* ---- 7. 云端模式：录音→WAV→multipart→标签剥离 ---- */
  resetAsr();
  ctx.getCfg = () => ({ asrEngine: "cloud", asrBase: "https://api.siliconflow.cn/v1", asrKey: "sk-test", asrModel: "FunAudioLLM/SenseVoiceSmall" });
  recStopReturn = Buffer.from("RIFF-fake-wav-bytes").toString("base64");
  let lastFetch = null;
  let nextResp = { ok: true, status: 200, text: JSON.stringify({ text: "<|zh|><|HAPPY|><|Speech|>云端转写结果" }) };
  ctx.fetch = async (url, opts) => {
    lastFetch = { url, opts };
    return { ok: nextResp.ok, status: nextResp.status, text: async () => nextResp.text };
  };
  chatIn.value = "前文";
  await run("asrMicClick()");
  t("云端模式启动录音并进入 listening", bridgeCalls.some(x => x[0] === "recStart") && run("asrState()") === "listening");
  await run("asrMicClick()");
  t("云端再点停止调用 recStop 并完成转写", bridgeCalls.some(x => x[0] === "recStop") && chatIn.value === "前文云端转写结果");
  t("云端转写后状态回 idle", run("asrState()") === "idle");
  t("云端请求走 /audio/transcriptions + Bearer", !!lastFetch
    && lastFetch.url === "https://api.siliconflow.cn/v1/audio/transcriptions"
    && lastFetch.opts.method === "POST"
    && lastFetch.opts.headers.Authorization === "Bearer sk-test");
  const fd = lastFetch && lastFetch.opts.body;
  const fileEntry = fd && fd.entries.find(x => x.name === "file");
  const modelEntry = fd && fd.entries.find(x => x.name === "model");
  t("multipart 含 file(asr.wav) 与 model", !!fileEntry && fileEntry.filename === "asr.wav"
    && fileEntry.value && fileEntry.value.type === "audio/wav"
    && !!modelEntry && modelEntry.value === "FunAudioLLM/SenseVoiceSmall");
  t("云端 SenseVoice 标签剥离且情绪落 __asrLastEmotion", ctx.__asrLastEmotion === "HAPPY");

  /* 云端 HTTP 错误：报状态码 + 响应尾部原文，不静默 */
  resetAsr();
  chatIn.value = "原样";
  nextResp = { ok: false, status: 401, text: '{"error":"invalid api key","tail":"TAIL-RAW-401"}' };
  recStopReturn = Buffer.from("RIFF-fake-wav-bytes").toString("base64");
  await run("asrMicClick()");
  await run("asrMicClick()");
  await flush();
  t("HTTP 错误提示含状态码与响应尾部原文",
    toasts.some(x => x.indexOf("云端转写失败") >= 0 && x.indexOf("401") >= 0 && x.indexOf("TAIL-RAW-401") >= 0));
  t("HTTP 错误不改输入框且回 idle", chatIn.value === "原样" && run("asrState()") === "idle");

  /* 录音到 60 秒自动停：原生主动派发 recorded 事件也能触发转写 */
  resetAsr();
  chatIn.value = "";
  nextResp = { ok: true, status: 200, text: JSON.stringify({ text: "<|zh|><|SAD|><|Speech|>自动停录制" }) };
  await run("asrMicClick()");
  run("__asrEvent({type:'recorded',text:'" + recStopReturn + "'})");
  await flush(); await flush();
  t("recorded 事件触发云端转写并填入", chatIn.value === "自动停录制" && ctx.__asrLastEmotion === "SAD");
  ctx.getCfg = () => ({ asrEngine: "auto", asrBase: "", asrKey: "", asrModel: "" });

  /* ---- 8. 设置区块静态结构与探针结果 ---- */
  const card = run("asrSettingsCardHTML()");
  t("设置区块含引擎/base/key/model/探针/测试按钮/保存",
    ["id=\"asr_cfg_card\"", "id=\"a_engine\"", "id=\"a_base\"", "id=\"a_key\"", "id=\"a_model\"",
     "id=\"a_probe\"", "id=\"asr_test_btn\"", "id=\"btn_save_asr\""].every(s => card.indexOf(s) >= 0));
  t("设置区块有「测试识别」入口", card.indexOf("测试识别") >= 0 && card.indexOf("onclick=\"asrTestNative()\"") >= 0);
  t("设置货架默认占位含硅基流动默认值", card.indexOf("https://api.siliconflow.cn/v1") >= 0 && card.indexOf("FunAudioLLM/SenseVoiceSmall") >= 0);
  t("设置区块不硬编码 Key", !/sk-[A-Za-z0-9_-]{16,}/.test(card));
  ["a_engine", "a_base", "a_key", "a_model", "a_probe", "a_test_result"].forEach(id => { els[id] = mkEl("div"); });
  rowReady = false;
  run("asrSettingsInit()");
  await flush();
  t("探针显示两个布尔 + 人话结论",
    els["a_probe"].textContent.indexOf("recognition=true") >= 0
    && els["a_probe"].textContent.indexOf("onDevice=true") >= 0
    && els["a_probe"].textContent.indexOf("可用") >= 0);

  /* ---- 9. Stop/processing 状态、迟到事件与重复录音回调 ---- */
  rowReady = true;
  resetAsr();
  await run("asrMicClick()");
  run("__asrEvent({type:'processing'})");
  t("原生 processing 显示转写态", run("asrState()") === "transcribing");
  run("__asrEvent({type:'final',text:'完成'})");
  t("processing 后 final 仍定稿", chatIn.value === "完成" && run("asrState()") === "idle");
  ctx.__asrLastEmotion = "HAPPY";
  run("__asrEvent({type:'final',text:'<|SAD|>迟到'})");
  t("迟到 final 不污染输入或情绪", chatIn.value === "完成" && ctx.__asrLastEmotion === "HAPPY");
  resetAsr();
  await run("asrMicClick()");
  await run("asrMicClick()");
  t("停止识别显示转写态", run("asrState()") === "transcribing");
  run("__asrEvent({type:'end'})");
  t("转写态 end 能复位", run("asrState()") === "idle");
  resetAsr();
  ctx.getCfg = () => ({asrEngine:'cloud', asrKey:'test-key'});
  let uploads = 0;
  ctx.fetch = async () => { uploads++; return {ok:true,status:200,text:async()=>'{"text":"一次"}'}; };
  await run("asrMicClick()");
  run("__asrEvent({type:'recorded',text:'" + recStopReturn + "'})");
  run("__asrEvent({type:'recorded',text:'" + recStopReturn + "'})");
  await flush();
  t("重复 recorded 只上传一次", uploads === 1 && chatIn.value === "一次");
  run("__asrEvent({type:'recorded',text:'" + recStopReturn + "'})");
  await flush();
  t("空闲 recorded 不发起新请求", uploads === 1 && run("asrState()") === "idle");
  const java = fs.readFileSync('android/src/com/ling/novelreader/MainActivity.java', 'utf8');
  const manifest = fs.readFileSync('android/AndroidManifest.xml', 'utf8');
  t("Manifest 麦克风权限及包可见性", manifest.includes('android.permission.RECORD_AUDIO') && manifest.includes('android.speech.RecognitionService'));
  t("原生录音16k PCM16与60秒上限", java.includes('CHANNEL_IN_MONO') && java.includes('ENCODING_PCM_16BIT') && java.includes('+ 60000') && java.includes('1920000'));
  t("ASR Key 接入本机加密字段", fs.readFileSync(WWW + '/rp/securekey.js','utf8').includes('"ttsKey", "asrKey"'));

  resetAsr();
  ctx.asrProbe = async () => ({recognition:true});
  ctx.asrResolveEngine = () => 'native';
  const click = () => run('asrMicClick()');
  chatIn.value = '草稿';
  await click();
  chatIn.value += '手打';
  ctx.__asrEvent({type:'partial',text:'结'});
  t('手打不被覆盖', chatIn.value === '草稿手打结');
  ctx.__asrEvent({type:'partial',text:'结果'});
  ctx.__asrEvent({type:'final',text:'结果。'});
  t('编辑后连续 partial 不重复', chatIn.value === '草稿手打结果。');
  ctx.asrResolveEngine = () => 'cloud';
  let resolveCloud;
  ctx.asrCloudTranscribe = () => new Promise(r => resolveCloud=r);
  await click();
  const cloud = ctx.asrHandleWav('AAAA');
  chatIn.value = '新稿';
  resolveCloud('云'); await cloud;
  t('云端悬挂保留修改', chatIn.value === '新稿云');

  ctx.asrResolveEngine = () => 'native';
  const timers = new Set();
  ctx.setTimeout = (fn,ms) => { const job={fn,ms}; timers.add(job); return job; };
  ctx.clearTimeout = job => timers.delete(job);
  const advance = () => { for(const job of [...timers]) if(job.ms <= 10000){ timers.delete(job); job.fn(); } };
  for(const start of [click,ctx.asrTestNative]){
    resetAsr(); await start(); await start(); advance();
    t('停止超时释放 '+start.name, run("ASR_STATE.mode==='idle' && !ASR_STATE.target"));
    ctx.__asrEvent({type:'final',text:'迟到'});
    await start();
    t('超时能重试 '+start.name, run("ASR_STATE.mode==='listening'"));
    await start();
    const old = run('ASR_STATE.waitTimer');
    ctx.__asrEvent({type:'final',text:'好'});
    t('final 撤销本轮计时', !!old && !timers.has(old));
    await start(); await start();
    if(old) old.fn();
    t('过期回调不清新轮',run("ASR_STATE.mode==='transcribing'"));
    ctx.__asrEvent({type:'end'});
  }
  console.log(`asr: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
