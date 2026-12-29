/* K15：近锚点软条件裁定。纯函数边界由调用方提供 judge/confirm 与状态版本。 */
var RP_ENDING_JUDGE = (function(){
  "use strict";
  var inFlight = new Map(), completed = new Map();
  var cacheLimit = 48;
  function arr(v){ return Array.isArray(v) ? v : []; }
  function hashText(text){
    var s = String(text == null ? "" : text), h = 2166136261;
    for(var i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }
  function result(reason, extra){ return Object.assign({status:"candidate", reason:reason}, extra || {}); }
  function sameFindings(a,b, count){
    if(!a || !b || !Array.isArray(a.findings) || !Array.isArray(b.findings)) return false;
    for(var i=0;i<count;i++){
      var x=a.findings.find(function(f){return f && f.conditionIndex===i;});
      var y=b.findings.find(function(f){return f && f.conditionIndex===i;});
      if(!x || !y || x.supported!==true || y.supported!==true || x.evidence!==y.evidence || x.contextValid!==true || y.contextValid!==true) return false;
    }
    return true;
  }
  var calibration = typeof RP_CALIBRATION !== 'undefined' ? RP_CALIBRATION :
    (typeof module !== 'undefined' && module.exports ? require('./calibration.js') : null);
  function validateFindings(proposal, soft, transcript){
    if(!proposal || !Array.isArray(proposal.findings)) return false;
    for(var i=0;i<soft.length;i++){
      var f=proposal.findings.find(function(x){return x && x.conditionIndex===i;});
      if(!f || f.supported!==true || f.contextValid!==true || typeof f.evidence!=="string" || !f.evidence.trim() || (calibration && f.evidence.trim().length < calibration.current.anchorMinQuote) || transcript.indexOf(f.evidence) < 0) return false;
    }
    return true;
  }
  async function judgeNear(anchors, state, transcript, opts){
    opts=opts||{}; transcript=String(transcript==null?"":transcript);
    var hash=String(opts.hash || hashText(transcript));
    var A=typeof RP_ENDING_ANCHOR!=="undefined" ? RP_ENDING_ANCHOR : null;
    if(!A || typeof opts.judge!=="function") return result("unavailable", {hash:hash});
    var ranked=A.rankAnchors(arr(anchors),state);
    var anchor=null;
    for(var i=0;i<ranked.length;i++){
      var c=ranked[i].conditions || {}, ev=A.evaluateAnchor(ranked[i],state);
      if(ev.hardPass && arr(c.soft).length){ anchor=ranked[i]; break; }
    }
    if(!anchor) return result("no-near-anchor", {hash:hash});
    var soft=arr(anchor.conditions.soft), version=opts.version;
    var stateStamp=JSON.stringify(state), expired=false;
    var key=JSON.stringify([opts.roundKey || opts.hash || '', opts.cacheVersion ?? version, stateStamp, anchor, transcript]);
    function stale(){
      try{
        return expired || (typeof opts.getVersion==="function" && opts.getVersion()!==version) || JSON.stringify(state)!==stateStamp;
      }catch(e){ return true; }
    }
    function candidate(reason){ return result(reason, {hash:hash,anchorId:anchor.id}); }
    async function adjudicate(){
      var proposal;
      try{ proposal=await opts.judge({anchor:anchor,conditions:soft,transcript:transcript}); }
      catch(e){ return candidate("judge-error"); }
      if(stale()) return candidate("stale-state");
      if(!proposal || !Array.isArray(proposal.findings)) return candidate("judge-invalid");
      if(!validateFindings(proposal,soft,transcript)) return candidate("evidence-rejected");
      if(typeof opts.confirm!=="function") return candidate("confirmation-unavailable");
      var confirmation;
      try{ confirmation=await opts.confirm({anchor:anchor,proposal:proposal,transcript:transcript}); }
      catch(e){ return candidate("confirmation-error"); }
      if(stale()) return candidate("stale-state");
      if(!confirmation || typeof confirmation.confirmed!=="boolean") return candidate("confirmation-invalid");
      if(!confirmation.confirmed || !sameFindings(proposal,confirmation,soft.length))
        return candidate("confirmation-disagreed");
      var finalEval=A.evaluateAnchor(anchor,state);
      if(!finalEval.hardPass) return candidate("hard-condition-changed");
      return {status:"qualified",reason:"confirmed",hash:hash,anchorId:anchor.id,findings:proposal.findings.slice(),evaluation:finalEval};
    }
    // Distinguish the work in flight from reusable, conclusive decisions.
    var cached=completed.get(key);
    if(cached) return stale() ? candidate("stale-state") : cached;
    var pending=inFlight.get(key);
    if(!pending){
      if(inFlight.size>=cacheLimit) return candidate("busy");
      var running=inFlight, results=completed, timer;
      var work=adjudicate();
      // Don't leave a key occupied indefinitely if a provider never settles.
      if(typeof setTimeout==="function" && typeof clearTimeout==="function"){
        work=Promise.race([work,new Promise(function(resolve){
          timer=setTimeout(function(){ expired=true; resolve(candidate("timeout")); }, opts.timeoutMs || 45000);
        })]);
      }
      pending=work.then(function(out){
        if(!stale() && (out.status==="qualified" || out.reason==="evidence-rejected" || out.reason==="confirmation-disagreed")){
          if(results.size>=cacheLimit) results.delete(results.keys().next().value);
          results.set(key,out);
        }
        return out;
      }).finally(function(){ if(timer!==undefined) clearTimeout(timer); running.delete(key); });
      running.set(key,pending);
    }
    var outcome=await pending;
    return outcome.reason!=="timeout" && stale() ? candidate("stale-state") : outcome;
  }
  function clearCache(){ inFlight=new Map(); completed=new Map(); }
  return {hashText:hashText,judgeNear:judgeNear,clearCache:clearCache};
})();
if(typeof window!=="undefined") window.RP_ENDING_JUDGE=RP_ENDING_JUDGE;
if(typeof module!=="undefined" && module.exports) module.exports=RP_ENDING_JUDGE;
