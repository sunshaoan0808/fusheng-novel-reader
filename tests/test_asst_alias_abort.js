/* 别名裁决阶段可中断回归：judgeAmbiguous 收到 shouldAbort/abortSignal 后，
 * 预检查立即抛 __aborted__，在飞 LLM 裁决被 signal 掐断后异常向上冒泡（不被 catch 吞）。
 * 运行: node tests/test_asst_alias_abort.js */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SRC = fs.readFileSync(WWW + "/rp/distill_alias.js", "utf8");
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n + (extra !== undefined ? " " + JSON.stringify(extra) : ""))); };

function boot(chat) {
  const sb = { console, Date, Math, JSON, RegExp, Object, Array, String, Number, Promise, Error,
    setTimeout, clearTimeout, AbortController, DISTILL_LLM: { chat } };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(SRC, sb, { filename: "distill_alias.js" });
  return sb.DISTILL_ALIAS;
}

(async () => {
  const cands = { "黛玉": { targets: ["林黛玉"], evidence: "x" } };

  /* 1) 已中止时循环前就拒绝，不发起任何 LLM 调用 */
  let calls = 0;
  let A = boot(async () => { calls++; return { content: "{}" }; });
  let err = null;
  try { await A.judgeAmbiguous(cands, [], null, { shouldAbort: () => true }); }
  catch (e) { err = e; }
  t("已中止时不发起裁决调用", calls === 0 && err && /__aborted__/.test(String(err.message)), { calls, msg: err && err.message });

  /* 2) 在飞裁决被 abortSignal 掐断：异常向上冒泡，不卡住 */
  const ac = new AbortController();
  let aborted = false;
  A = boot((msgs, opts) => new Promise((resolve, reject) => {
    if (opts && opts.signal) {
      if (opts.signal.aborted) return reject(new Error("已中止"));
      opts.signal.addEventListener("abort", () => reject(new Error("已中止")), { once: true });
    }
  }));
  const p = A.judgeAmbiguous(cands, [], null, {
    shouldAbort: () => aborted,
    abortSignal: ac.signal,
  });
  setTimeout(() => { aborted = true; ac.abort(); }, 20);
  const raced = await Promise.race([
    p.then(() => "resolved", e => "rejected:" + (e && e.message)),
    new Promise(r => setTimeout(() => r("__TIMEOUT__"), 1000)),
  ]);
  t("在飞裁决中止后立即收束并冒泡", raced !== "__TIMEOUT__" && /rejected:/.test(raced), raced);

  /* 3) 正常路径不受影响 */
  A = boot(async () => ({ content: '{"canonical":"林黛玉","conf":9}' }));
  const out = await A.judgeAmbiguous(cands, [], null, {});
  t("正常裁决结果不变", out["黛玉"] === "林黛玉", out);

  // 末项请求晚成功/拒绝：使用可控 Promise，无网络和定时竞态。
  for(const rejected of [false,true]){
    let release, reject, current='A';
    A=boot(()=>new Promise((yes,no)=>{release=yes;reject=no;}));
    const pending=A.judgeAmbiguous(cands,[],null,{shouldAbort:()=>current!=='A'});
    current='B';
    if(rejected) reject(Error('transport')); else release({content:'{"canonical":"林黛玉","conf":9}'});
    const status=await pending.then(()=> 'fulfilled',()=> 'aborted');
    t('末项取消后不返回映射 '+rejected,status==='aborted');
  }
  // 调用侧真实阶段片段：即便依赖忽略取消，旧任务也不能合并/落盘/标 done。
  const uiSource=fs.readFileSync(WWW+'/rp/distill_ui.js','utf8');
  const guardStart=uiSource.indexOf('  function abortGuard(){',uiSource.indexOf('run.saveCkpt ='));
  const guardEnd=uiSource.indexOf('\n\n  try{',guardStart);
  const aliasStart=uiSource.indexOf('    // 别名',guardEnd);
  const aliasEnd=uiSource.indexOf('    // 画像',aliasStart);
  for(const mode of ['replaced','aborted','normal']){
    let release,saved=0,done=0;
    const run={pkgId:'P',aborted:false}, checkpoint={};
    const sb={run,RUNS:{P:run},checkpoint,chars:[],waitIfPaused:async()=>{},prog(){},
      setStage(id,state){if(state==='done')done++;},saveCkpt(){saved++;},
      DISTILL_ALIAS:{booknlpCluster:()=>({direct:{},cands:{alias:{}}}),judgeAmbiguous:()=>new Promise(r=>{release=r;})}};
    vm.createContext(sb);
    vm.runInContext(uiSource.slice(guardStart,guardEnd),sb);
    const pending=vm.runInContext('(async()=>{'+uiSource.slice(aliasStart,aliasEnd)+'})()',sb);
    await new Promise(resolve=>setImmediate(resolve));
    if(mode==='replaced') sb.RUNS.P={};
    if(mode==='aborted') run.aborted=true;
    release({alias:'canonical'});
    const ok=await pending.then(()=>true,()=>false);
    t('调用侧提交守卫 '+mode,mode==='normal' ? ok && saved===1 && done===1 && checkpoint.aliasMap.alias==='canonical' : !ok && saved===0 && done===0 && !checkpoint.aliasMap);
  }

  console.log(`asst_alias_abort: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
