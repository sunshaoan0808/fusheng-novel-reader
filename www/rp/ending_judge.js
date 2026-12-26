/* K15：近锚点软条件裁定。纯函数边界由调用方提供 judge/confirm 与状态版本。 */
var RP_ENDING_JUDGE = (function(){
  "use strict";
  var cache = Object.create(null);
  var roundCache = Object.create(null);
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
    var anchor=null, evaluation=null;
    for(var i=0;i<ranked.length;i++){
      var c=ranked[i].conditions || {}, ev=A.evaluateAnchor(ranked[i],state);
      if(ev.hardPass && arr(c.soft).length){ anchor=ranked[i]; evaluation=ev; break; }
    }
    if(!anchor) return result("no-near-anchor", {hash:hash});
    if(cache[hash]) return result("duplicate-hash", {hash:hash});
    var roundKey=opts.roundKey == null ? "" : String(opts.roundKey);
    if(roundKey && roundCache[roundKey]) return result("duplicate-round", {hash:hash,roundKey:roundKey});
    cache[hash]=true;
    if(roundKey) roundCache[roundKey]=true;
    var soft=arr(anchor.conditions.soft), version=opts.version;
    var stateStamp;
    try{ stateStamp=JSON.stringify(state); }catch(e){ stateStamp=null; }
    function stale(){
      if(typeof opts.getVersion==="function" && opts.getVersion()!==version) return true;
      if(stateStamp!==null){ try{ return JSON.stringify(state)!==stateStamp; }catch(e){ return true; } }
      return false;
    }
    var proposal;
    try{ proposal=await opts.judge({anchor:anchor,conditions:soft,transcript:transcript}); }
    catch(e){ return result("judge-error", {hash:hash,anchorId:anchor.id}); }
    if(stale()) return result("stale-state", {hash:hash,anchorId:anchor.id});
    if(!validateFindings(proposal,soft,transcript)) return result("evidence-rejected", {hash:hash,anchorId:anchor.id});
    if(typeof opts.confirm!=="function") return result("confirmation-unavailable", {hash:hash,anchorId:anchor.id});
    var confirmation;
    try{ confirmation=await opts.confirm({anchor:anchor,proposal:proposal,transcript:transcript}); }
    catch(e){ return result("confirmation-error", {hash:hash,anchorId:anchor.id}); }
    if(stale()) return result("stale-state", {hash:hash,anchorId:anchor.id});
    if(!confirmation || confirmation.confirmed!==true || !sameFindings(proposal,confirmation,soft.length))
      return result("confirmation-disagreed", {hash:hash,anchorId:anchor.id});
    var finalEval=A.evaluateAnchor(anchor,state);
    if(!finalEval.hardPass) return result("hard-condition-changed", {hash:hash,anchorId:anchor.id});
    return {status:"qualified",reason:"confirmed",hash:hash,anchorId:anchor.id,findings:proposal.findings.slice(),evaluation:finalEval};
  }
  function clearCache(){ cache=Object.create(null); roundCache=Object.create(null); }
  return {hashText:hashText,judgeNear:judgeNear,clearCache:clearCache};
})();
if(typeof window!=="undefined") window.RP_ENDING_JUDGE=RP_ENDING_JUDGE;
if(typeof module!=="undefined" && module.exports) module.exports=RP_ENDING_JUDGE;
