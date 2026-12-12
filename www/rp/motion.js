/* Shared cancellable motion lifecycle. Reading dwell timers remain independent. */
(function(global){
  const tasks = new WeakMap();
  function reduced(){
    return (document.documentElement && document.documentElement.getAttribute && document.documentElement.getAttribute("data-motion") === "still") ||
      !!(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  function cancel(el){
    const t = tasks.get(el); if(!t) return;
    if(t.frame) cancelAnimationFrame(t.frame);
    if(t.timer) clearTimeout(t.timer);
    if(t.end) el.removeEventListener("transitionend", t.end);
    tasks.delete(el);
  }
  function openAnimated(el, cls){
    if(!el) return; cls = cls || "on"; cancel(el);
    el.inert = false;
    const t = {}; tasks.set(el,t);
    const show = ()=>{ if(tasks.get(el) !== t || el.isConnected === false) return;
      el.classList.add(cls); tasks.delete(el); };
    if(reduced() || !global.requestAnimationFrame){ show(); return; }
    t.frame = requestAnimationFrame(()=>{ t.frame = requestAnimationFrame(show); });
  }
  function closeAnimated(el, cls){
    if(!el) return; cancel(el); el.classList.remove(cls || "on");
  }
  function duration(el){
    if(typeof getComputedStyle !== "function") return 0;
    const s = getComputedStyle(el);
    const ms = v=>v.trim().endsWith("ms") ? parseFloat(v) || 0 : (parseFloat(v) || 0)*1000;
    const d = s.transitionDuration.split(",").map(ms), l = s.transitionDelay.split(",").map(ms);
    return Math.max(0,...d.map((v,i)=>v+l[i%l.length]));
  }
  function mountModal(el){
    el.__motionFocus = document.activeElement;
    if(el.isConnected === false) document.body.appendChild(el);
    el.classList.add("motion-modal"); el.style.visibility = "visible";
    openAnimated(el);
  }
  function unmountModal(el, keep){
    if(!el) return; cancel(el); el.inert = true;
    el.classList.remove("on");
    const t = {}; tasks.set(el,t);
    const finish = ()=>{ if(tasks.get(el) !== t) return; cancel(el);
      if(keep) el.style.visibility = "hidden"; else el.remove();
      const f=el.__motionFocus; if(f && f.isConnected && f.focus) f.focus(); };
    const wait = reduced() ? 0 : duration(el);
    if(!wait){ finish(); return; }
    t.end = e=>{ if(e.target === el && e.propertyName === "opacity") finish(); };
    el.addEventListener("transitionend",t.end); t.timer = setTimeout(finish,wait+50);
  }
  global.openAnimated = openAnimated; global.closeAnimated = closeAnimated;
  global.mountModal = mountModal; global.unmountModal = unmountModal;
  global.motionReduced = reduced;
})(window);
