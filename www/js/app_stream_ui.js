/* 浮生 · app 分段 09：流式阅读层（P0-1/P0-2）
 * 只管理本轮跟随意图与流式气泡的增量 DOM。生成开始时锁定一次跟随意图；
 * 用户真实移动超过 8px 后，本轮永不自动恢复。完成段落才走 markdown，尾段
 * 保留一个纯文本节点，避免长回复每帧全文重排。
 */
(function(global){
  const STREAM_FOLLOW_BOTTOM_PX = 48;
  const STREAM_USER_DELTA_PX = 8;
  let follow = { active:false, intent:false, lastTop:0, userDistance:0, programmatic:false, programmaticTarget:null, raf:0, generation:0, log:null, removeInputGuards:null };

  function streamFollowBegin(log){
    if(!log) return;
    if(follow.active) return;
    const max = Math.max(0, (log.scrollHeight || 0) - (log.clientHeight || 0));
    const state = {
      active:true,
      intent:(max - (log.scrollTop || 0)) <= STREAM_FOLLOW_BOTTOM_PX,
      lastTop:log.scrollTop || 0,
      userDistance:0,
      programmatic:false,
      programmaticTarget:null,
      raf:0,
      generation:follow.generation + 1,
      log:log,
      removeInputGuards:null
    };
    const lockFromInput = function(){ state.intent = false; };
    let touchY = null;
    const touchStart = function(e){
      const t = e && e.touches && e.touches[0];
      touchY = t && typeof t.clientY === "number" ? t.clientY : null;
    };
    const touchMove = function(e){
      const t = e && e.touches && e.touches[0];
      if(touchY != null && t && Math.abs(t.clientY - touchY) > STREAM_USER_DELTA_PX) lockFromInput();
    };
    const wheel = function(e){
      if(e && Math.abs(e.deltaY || 0) > STREAM_USER_DELTA_PX) lockFromInput();
    };
    try{
      if(typeof log.addEventListener === "function"){
        log.addEventListener("touchstart", touchStart, {passive:true});
        log.addEventListener("touchmove", touchMove, {passive:true});
        log.addEventListener("wheel", wheel, {passive:true});
        state.removeInputGuards = function(){
          log.removeEventListener("touchstart", touchStart);
          log.removeEventListener("touchmove", touchMove);
          log.removeEventListener("wheel", wheel);
        };
      }
    }catch(e){ state.removeInputGuards = null; }
    follow = state;
  }
  function streamFollowEnd(){
    if(follow.raf) cancelAnimationFrame(follow.raf);
    if(follow.removeInputGuards) follow.removeInputGuards();
    follow = {active:false, intent:false, lastTop:0, userDistance:0, programmatic:false, programmaticTarget:null, raf:0, generation:follow.generation, log:null, removeInputGuards:null};
  }
  function streamFollowActive(){ return follow.active; }
  function streamFollowCanFollow(log){
    return !!(follow.active && follow.intent && log);
  }
  function streamFollowObserveScroll(log){
    if(!follow.active || !log) return;
    const top = log.scrollTop || 0;
    const userDelta = Math.abs(top - follow.lastTop);
    follow.lastTop = top;
    if(follow.programmatic){
      /* scrollTo 的事件可能和用户手势同一批次到达。只有事件落在本次
       * 预期目标上才吞掉；目标不同就按用户滚动处理，不能靠时间窗猜。 */
      if(follow.programmaticTarget == null || Math.abs(top - follow.programmaticTarget) <= 1){
        follow.userDistance = 0;
        follow.programmatic = false;
        follow.programmaticTarget = null;
        return;
      }
      follow.programmatic = false;
      follow.programmaticTarget = null;
    }
    follow.userDistance += userDelta;
    if(follow.userDistance > STREAM_USER_DELTA_PX) follow.intent = false;
  }
  function streamFollowMarkProgrammatic(log){
    if(!follow.active) return;
    const targetLog = log || follow.log;
    const target = targetLog ? Math.max(0, (targetLog.scrollHeight || 0) - (targetLog.clientHeight || 0)) : null;
    follow.programmatic = true;
    follow.programmaticTarget = target;
    const generation = follow.generation;
    if(follow.raf) cancelAnimationFrame(follow.raf);
    const clear = function(){
      follow.raf = 0;
      if(follow.generation === generation){
        follow.programmatic = false;
        follow.programmaticTarget = null;
      }
    };
    if(typeof requestAnimationFrame === "function") follow.raf = requestAnimationFrame(clear);
    else setTimeout(clear, 0);
  }
  function streamFollowResume(log){
    if(!log) return;
    if(!follow.active) streamFollowBegin(log);
    follow.intent = true;
    follow.lastTop = log.scrollTop || 0;
    follow.userDistance = 0;
    follow.programmatic = false;
    follow.programmaticTarget = null;
  }
  global.streamFollowBegin = streamFollowBegin;
  global.streamFollowEnd = streamFollowEnd;
  global.streamFollowActive = streamFollowActive;
  global.streamFollowCanFollow = streamFollowCanFollow;
  global.streamFollowObserveScroll = streamFollowObserveScroll;
  global.streamFollowMarkProgrammatic = streamFollowMarkProgrammatic;
  global.streamFollowResume = streamFollowResume;
  global.__streamFollowState = function(){ return Object.assign({}, follow); };

  const streamStates = new WeakMap();
  function streamFormat(raw){
    let html = raw;
    try{
      if(typeof hlSearchRaw === "function" && typeof hlRestore === "function") html = hlRestore(md(hlSearchRaw(raw)));
      else if(typeof md === "function") html = md(raw);
    }catch(e){ html = String(raw || ""); }
    try{ return typeof chatSegHTML === "function" ? chatSegHTML(html) : html; }
    catch(e){ return html; }
  }
  function streamMetric(name){
    try{
      const m = global.__streamMetrics || (global.__streamMetrics = {textWrites:0, markdownCalls:0, htmlAppends:0});
      if(name === "text") m.textWrites++;
      if(name === "markdown") m.markdownCalls++;
      if(name === "html") m.htmlAppends++;
    }catch(e){ /* metrics are diagnostic only */ }
  }
  function streamRenderIncremental(el, raw){
    if(!el) return;
    raw = String(raw || "");
    let state = streamStates.get(el);
    if(!state && typeof document.createTextNode !== "function"){ el.innerHTML = streamFormat(raw); return; }
    if(!state){
      const done = document.createElement("div");
      done.className = "stream-done";
      const tail = document.createTextNode("");
      const cursor = document.createElement("span");
      cursor.className = "twcur";
      const fragment = document.createDocumentFragment();
      fragment.appendChild(done);
      fragment.appendChild(tail);
      fragment.appendChild(cursor);
      if(typeof el.replaceChildren === "function") el.replaceChildren(fragment);
      else { el.innerHTML = ""; el.appendChild(fragment); }
      state = {raw:"", renderedAt:0, done:done, tail:tail};
      streamStates.set(el, state);
    }
    if(raw.length < state.raw.length){
      state = {raw:"", renderedAt:0, done:state.done, tail:state.tail};
      streamStates.set(el, state);
    }
    state.raw = raw;
    let boundary = -1, match;
    const re = /\n\s*\n/g;
    while((match = re.exec(raw))) boundary = match.index + match[0].length;
    if(boundary > state.renderedAt){
      const chunk = raw.slice(state.renderedAt, boundary);
      if(chunk.trim()){
        /* 已闭合段落才解析；尾段在同一帧同步推进到未闭合部分，避免闭合文案重复显示。 */
        state.done.insertAdjacentHTML("beforeend", streamFormat(chunk));
        streamMetric("html");
        streamMetric("markdown");
      }
      state.renderedAt = boundary;
      state.tail.textContent = raw.slice(boundary);
      streamMetric("text");
      return;
    }
    state.tail.textContent = raw.slice(state.renderedAt);
    streamMetric("text");
  }
  function streamRenderFinalize(el, raw, suffix){
    if(!el) return;
    raw = String(raw || "");
    let html = streamFormat(raw);
    el.innerHTML = html + (suffix || "");
    streamStates.delete(el);
    streamMetric("html");
    streamMetric("markdown");
  }
  global.streamRenderIncremental = streamRenderIncremental;
  global.streamRenderFinalize = streamRenderFinalize;
})(window);
