"use strict";
const fs=require("fs"),vm=require("vm"),assert=require("assert");
const root=fs.existsSync("assets/www")?"assets/www":"www";
function iife(src, marker){const at=src.indexOf(marker);if(at<0)throw Error("missing "+marker);const end=src.lastIndexOf("})();");if(end<at)throw Error("unclosed "+marker);return src.slice(at,end+5);}
function loadChat(fetchFn){const src=fs.readFileSync(root+"/rp/chat.js","utf8"),ctx={console,URL,fetch:fetchFn};ctx.window=ctx;ctx.__apiFetch=fetchFn;ctx.__apiHdr=()=>({});vm.createContext(ctx);vm.runInContext(iife(src,"const RP_NET = (function(){").replace("const RP_NET =","globalThis.RP_NET ="),ctx);return ctx.RP_NET;}
function loadCommands(raw){const ctx={console,URL,localStorage:{getItem:()=>null,setItem:()=>{}},LLM:{config:()=>raw},saveCfg:c=>Object.assign(raw,c),RP_KEYBIND:{resolveKey:(old,base)=>String(old.base||"").replace(/\/+$/,"")===String(base||"").replace(/\/+$/,"")?(old.key|| ""):""}};ctx.window=ctx;vm.createContext(ctx);vm.runInContext(iife(fs.readFileSync(root+"/rp/commands.js","utf8"),"var RP_COMMANDS = (function(){"),ctx);return ctx.RP_COMMANDS.get("set_config");}
(async()=>{let pass=0,fail=0;const test=async(name,fn)=>{try{await fn();pass++;console.log("ok -",name)}catch(e){fail++;console.log("FAIL:",name,"-",e.message)}};
await test("跨主机且无 imgKey 时拒绝请求，主 Key 不触达 fetch",async()=>{let calls=0;const api=loadChat(async()=>{calls++;return {ok:true,json:async()=>({data:[]})}});await assert.rejects(api.generateImage({base:"https://a.example/v1",key:"K-secret",imgBase:"https://b.example/v1"},"p","m"),/单独设置生图 Key/);assert.equal(calls,0);});
await test("同址规范化后仍回退主 Key",async()=>{let opts;const api=loadChat(async(_u,o)=>(opts=o,{ok:true,json:async()=>({data:[{url:"https://img"}]})}));await api.generateImage({base:"https://a.example:443/v1/",key:"K-secret",imgBase:"https://a.example/v1"},"p","m");assert.equal(opts.headers.Authorization,"Bearer K-secret");});
await test("跨主机 imgBase 变更不把主 Key 复制到生图 Key",async()=>{const raw={base:"https://a.example/v1",key:"K-secret",imgBase:"https://a.example/v1",imgKey:"old-image-key"};const c=loadCommands(raw);await c.run({scope:"api",key:"imgBase",value:"https://b.example/v1"});assert.equal(raw.key,"K-secret");assert.equal(raw.imgKey,"");const api=loadChat(async()=>{throw Error("must not fetch")});await assert.rejects(api.generateImage(raw,"p","m"),/单独设置生图 Key/);});
await test("imgBase 仅允许 HTTPS（本机 HTTP 允许）",async()=>{const raw={base:"https://a.example/v1",key:"K-secret",imgBase:""};const c=loadCommands(raw);const msg=await c.run({scope:"api",key:"imgBase",value:"http://evil.example/v1"});assert.match(msg,/HTTPS|https/);assert.equal(raw.imgBase,"");const local=await c.run({scope:"api",key:"imgBase",value:"http://127.0.0.1:8000/v1"});assert.match(local,/已写入/);});
const sceneCtx={URL,RP_NET:loadChat(async(_url,opts)=>{
  headers.push(opts.headers.Authorization);
  return {ok:true,json:async()=>({data:[{url:"https://img"}]})};
})};
const headers=[];
vm.runInNewContext(fs.readFileSync(root+"/rp/sceneimg.js","utf8"),sceneCtx);
const scene=sceneCtx.RP_SCENEIMG;
const cfg={imgSrc:"api",imgModel:"m",base:"https://a.example:443/v1/",key:"K-secret"};
await test("sceneimg 跨主机无专用 Key 时禁用通道且不回显、不请求",async()=>{
  const other={...cfg,imgBase:"https://b.example/v1"};
  assert.strictEqual(scene.channelOf(other,{}),null);
  await assert.rejects(scene.generate(other,{},"p"),e=>/生图 Key/.test(e.message)&&!e.message.includes(cfg.key));
  assert.deepStrictEqual(headers,[]);
});
await test("sceneimg 缺省地址和规范化同址可共用主 Key",async()=>{
  headers.length=0;
  for(const imgBase of ["","https://A.example/v1///"]) await scene.generate({...cfg,imgBase},{},"p");
  assert.deepStrictEqual(headers,["Bearer K-secret","Bearer K-secret"]);
});
await test("sceneimg 跨主机仅发送专用 Key",async()=>{
  headers.length=0;
  await scene.generate({...cfg,imgBase:"https://b.example/v1",imgKey:"image-only"},{},"p");
  assert.deepStrictEqual(headers,["Bearer image-only"]);
});
console.log("\nimgkey_scope:",pass,"pass,",fail,"fail");process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
