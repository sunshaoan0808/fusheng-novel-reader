"use strict";
const assert = require("node:assert/strict");
const fs = require("fs");
const vm = require("vm");

(async()=>{
  const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

  // P2-2: evidence_missing remains a guard even when the model supplied a quote.
  {
    const ctx = {console, JSON, Math, Date, localStorage:{getItem:()=>null,setItem(){}} , getRpCfg:()=>({director:true})};
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(WWW + "/rp/director.js", "utf8"), ctx);
    const D = ctx.RP_DIRECTOR;
    let call = 0;
    D._complete = async()=>++call === 1
      ? JSON.stringify({status:"deviated", conflict_type:"evidence_missing", player_action_type:"action", player_intent:"continue", target_id:"n1", evidence:"我绕开山寨"})
      : JSON.stringify({supported:true, status:"deviated", evidence:"我绕开山寨"});
    const r = await D.judgeNode({id:"n1", title:"守桥"},
      [{role:"user",content:"我走了"},{role:"assistant",content:"我绕开山寨离开。"}],
      {cfg:{base:"b",key:"k"}});
    assert.equal(r.status, "not_yet");
    assert.equal(r.reason, "evidence_missing");
    assert.equal(r.diverged, false);
  }

  // P2-3: a damaged or unreadable checkpoint store is never overwritten.
  {
    const store = new Map([["nd_plot_forks_v1", "{corrupted"]]);
    const ctx = {window:null, console, JSON, chatHistKey:()=>"chat1", localStorage:{
      getItem:key=>store.has(key) ? store.get(key) : null,
      setItem:(key,value)=>store.set(key,String(value))
    }};
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(WWW + "/js/app_saves.js", "utf8"), ctx);
    const before = store.get("nd_plot_forks_v1");
    assert.equal(ctx.storePlotCheckpoint({k:"chat1",trav:{plotrunId:"p1"}}), false);
    assert.equal(store.get("nd_plot_forks_v1"), before);
    ctx.localStorage.getItem = key=>{
      if(key === "nd_plot_forks_v1") throw Error("read denied");
      return null;
    };
    assert.equal(ctx.storePlotCheckpoint({k:"chat1",trav:{plotrunId:"p2"}}), false);
    assert.equal(store.get("nd_plot_forks_v1"), before);
  }

  // P2-4: supported aliases work, while unknown operators/types fail closed.
  {
    const A = require("../www/rp/ending_anchor.js");
    const state = {worldTick:{clock:{day:5}}, completedNodeIds:[]};
    assert.equal(A.evaluateAnchor({id:"gte",conditions:{hardAll:[{type:"value",path:"worldTick.clock.day",op:"gte",value:3}]}}, state).qualified, true);
    assert.equal(A.evaluateAnchor({id:"veto",conditions:{hardNone:[{type:"value",path:"worldTick.clock.day",op:"mystery",value:3}]}}, state).hardPass, false);
    assert.equal(A.evaluateAnchor({id:"unknown-not",conditions:{hardAll:[{type:"not",condition:{type:"unknown_type"}}]}}, state).hardPass, false);
    assert.equal(A.evaluateAnchor({id:"known-not",conditions:{hardAll:[{type:"not",condition:{type:"value",path:"worldTick.clock.day",op:"gte",value:8}}]}}, state).hardPass, true);
  }

  console.log("fix16a: 10 pass, 0 fail");
})().catch(err=>{ console.error(err.stack || err); process.exit(1); });
