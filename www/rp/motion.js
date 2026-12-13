/* Shared cancellable motion lifecycle. Reading dwell timers remain independent. */
(function(global){
  const tasks = new WeakMap();
  const active = new Set();
  function reduced(){
    return (document.documentElement && document.documentElement.getAttribute && document.documentElement.getAttribute("data-motion") === "still") ||
      !!(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  function cancel(el){
    const t = tasks.get(el); if(!t) return;
    if(t.frame) cancelAnimationFrame(t.frame);
    if(t.timer) clearTimeout(t.timer);
    if(t.end) el.removeEventListener("transitionend", t.end);
    tasks.delete(el); active.delete(el);
  }
  function openAnimated(el, cls){
    if(!el) return; cls = cls || "on"; cancel(el);
    el.inert = true;
    const t = {}; tasks.set(el,t); active.add(el);
    const show = ()=>{ if(tasks.get(el) !== t || el.isConnected === false) return;
      el.inert = false; el.classList.add(cls); tasks.delete(el); active.delete(el);
      if(el.__motionAfterOpen) el.__motionAfterOpen(); };
    t.show = show;
    if(reduced() || !global.requestAnimationFrame){ show(); return; }
    t.frame = requestAnimationFrame(()=>{ t.frame = requestAnimationFrame(show); });
  }
  function closeAnimated(el, cls){
    if(!el) return; cancel(el); el.inert = true; el.classList.remove(cls || "on");
  }
  function duration(el){
    if(typeof getComputedStyle !== "function") return 0;
    const s = getComputedStyle(el);
    const ms = v=>v.trim().endsWith("ms") ? parseFloat(v) || 0 : (parseFloat(v) || 0)*1000;
    const d = s.transitionDuration.split(",").map(ms), l = s.transitionDelay.split(",").map(ms);
    return Math.max(0,...d.map((v,i)=>v+l[i%l.length]));
  }
  function mountModal(el){
    if(!el.__motionFocus) el.__motionFocus = document.activeElement;
    if(el.__motionKey) document.removeEventListener("keydown",el.__motionKey,true);
    el.__motionKey = e=>{ if(el.inert || !el.classList.contains("on")) return;
      if(e.key === "Escape"){ e.preventDefault(); e.stopImmediatePropagation();
        if(el.__motionClose) el.__motionClose(); else unmountModal(el); }
      if(e.key === "Tab" && el.querySelectorAll){
        const nodes=Array.from(el.querySelectorAll("button:not(:disabled),input:not(:disabled),textarea:not(:disabled),[tabindex='0']"));
        if(!nodes.length) return;
        const first=nodes[0], last=nodes[nodes.length-1];
        if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
        else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
      }
    };
    if(document.addEventListener) document.addEventListener("keydown",el.__motionKey,true);
    if(el.isConnected === false) document.body.appendChild(el);
    el.classList.add("motion-modal"); el.style.visibility = "visible";
    el.__motionAfterOpen = ()=>{ const f=el.querySelector && el.querySelector("button,input,textarea,[tabindex]"); if(f && f.focus) f.focus(); };
    openAnimated(el);
  }
  function unmountModal(el, keep){
    if(!el) return; cancel(el); el.inert = true;
    if(el.__motionKey && document.removeEventListener) document.removeEventListener("keydown",el.__motionKey,true);
    el.classList.remove("on");
    if(!keep && el.removeAttribute){ el.removeAttribute("id");
      if(el.querySelectorAll) el.querySelectorAll("[id]").forEach(n=>n.removeAttribute("id")); }
    const t = {}; tasks.set(el,t); active.add(el);
    const finish = ()=>{ if(tasks.get(el) !== t) return; cancel(el);
      if(keep) el.style.visibility = "hidden"; else el.remove();
      const f=el.__motionFocus; if(f && f.isConnected && f.focus && !(document.querySelector && document.querySelector(".motion-modal.on"))) f.focus(); };
    t.finish = finish;
    const wait = reduced() ? 0 : duration(el);
    if(!wait){ finish(); return; }
    t.end = e=>{ if(e.target === el && e.propertyName === "opacity") finish(); };
    el.addEventListener("transitionend",t.end); t.timer = setTimeout(finish,wait+50);
  }
  global.openAnimated = openAnimated; global.closeAnimated = closeAnimated;
  global.mountModal = mountModal; global.unmountModal = unmountModal;
  global.motionReduced = reduced;
  global.motionDuration = duration; /* 大改1: 沉浸栏按实际过渡时长安排 padding 补偿 */
  try{ document.addEventListener("visibilitychange",()=>{ const root=document.documentElement;
    if(!root) return; if(document.hidden) root.setAttribute("data-motion-paused", ""); else root.removeAttribute("data-motion-paused"); }); }catch(e){}
  try{ const media = global.matchMedia("(prefers-reduced-motion: reduce)");
    const changed=()=>{ if(!reduced()) return;
      Array.from(active).forEach(el=>{ const t=tasks.get(el); if(t && t.finish) t.finish(); else if(t && t.show){ if(t.frame) cancelAnimationFrame(t.frame); t.show(); } });
      if(typeof global.twFinish === "function") global.twFinish(); };
    if(document.addEventListener) document.addEventListener("motionchange", changed);
    if(media.addEventListener) media.addEventListener("change",changed);
  }catch(e){}
})(window);
