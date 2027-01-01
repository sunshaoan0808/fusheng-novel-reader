/* 对话分区渲染（RP_ZONES）：把模型回复中的 [推演]/[思考] 区块从正文剥离，
 * 保存为结构化 zones（供渲染层折叠展示，不污染正文/摘要）。净室独立实现。
 * 只识别成对完整闭合的区块；未闭合/坏格式保留原文，不裁切。 */
(function(root){
"use strict";
var CFG_KEY = "nd_rp_zones_cfg_v1";
function __zoneTextEsc(s){
  var t = String(s == null ? "" : s);
  if(typeof root !== "undefined" && root && typeof root.escH === "function") return root.escH(t);
  return t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function normalizeCfg(c){
  c = (c && typeof c === "object") ? c : {};
  return { enabled: c.enabled !== false, show: c.show !== false };
}
function loadCfg(){
  try{
    if(typeof localStorage === "undefined") return normalizeCfg({});
    var raw = localStorage.getItem(CFG_KEY);
    if(!raw) return normalizeCfg({});
    return normalizeCfg(JSON.parse(raw));
  }catch(e){ return normalizeCfg({}); }
}
function saveCfg(c){
  var v = normalizeCfg(c);
  try{ if(typeof localStorage !== "undefined") localStorage.setItem(CFG_KEY, JSON.stringify(v)); }catch(e){}
  return v;
}
/* 解析成对闭合的 [推演]...[/推演] / [思考]...[/思考]；不闭合保留在正文中。 */
function parse(text){
  var s = String(text == null ? "" : text);
  var re = /\[(推演|思考)\]([\s\S]*?)\[\/\1\]/g;
  var zones = [], out = "", last = 0, m;
  while((m = re.exec(s))){
    out += s.slice(last, m.index);
    var content = String(m[2] || "").replace(/^\s+|\s+$/g, "");
    if(content) zones.push({ kind: m[1], text: content });
    last = re.lastIndex;
  }
  out += s.slice(last);
  /* 模型常忘了写 [/推演] / [/思考]：行首标签后的整段当作未闭合分区块收走，
   * 不再把「[推演] 这小子…」漏到正文。只在行首识别，避免误切正文里的行内方括号。 */
  var ure = /(^|\n)[ \t]*\[(推演|思考)\][^\n]*(?:\n[\s\S]*?)?(?=\n{2,}|$)/g, um;
  var uout = "", ulast = 0;
  while((um = ure.exec(out))){
    uout += out.slice(ulast, um.index) + um[1];
    var raw = um[0].replace(/^\n?[ \t]*/, "");
    var nl = raw.indexOf("\n");
    var hdr = nl >= 0 ? raw.slice(0, nl) : raw;
    var body = nl >= 0 ? raw.slice(nl + 1) : "";
    var inline = hdr.replace(/^\[(推演|思考)\]\s*/, "").trim();
    var ztext = [inline, body.trim()].filter(Boolean).join("\n").trim();
    if(ztext) zones.push({ kind: um[2], text: ztext });
    ulast = ure.lastIndex;
  }
  uout += out.slice(ulast);
  out = uout;
  if(!zones.length) return { text: s, zones: [] };
  return { text: out.replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, ""), zones: zones };
}
function strip(text){ return parse(text).text; }
function stripForModel(text){ return strip(text); }
function renderHTML(zones){
  if(!zones || !zones.length) return "";
  var h = "";
  for(var i = 0; i < zones.length; i++){
    var z = zones[i];
    if(!z) continue;
    var label = z.kind === "推演" ? "🧠 推演" : "💭 思考";
    h += '<details class="zone-fold" data-zone="' + __zoneTextEsc(z.kind) + '" style="margin:8px 0;padding:6px 9px;border-left:2px solid var(--gold-soft,#b79a63);background:rgba(0,0,0,.04);border-radius:6px">'
      + '<summary style="cursor:pointer;font-size:calc(12px * var(--fs));opacity:.8">' + label + '</summary>'
      + '<div class="zone-body" style="white-space:pre-wrap;font-size:calc(13px * var(--fs));opacity:.86;margin-top:6px">' + __zoneTextEsc(z.text) + '</div></details>';
  }
  return h;
}
function applyDisplay(text){
  var cfg = loadCfg();
  var p = parse(text);
  if(!p.zones.length) return { text: p.text, zones: [], html: "" };
  return { text: p.text, zones: p.zones, html: (cfg.show === false ? "" : renderHTML(p.zones)) };
}
function buildPrompt(){
  var cfg = loadCfg();
  if(!cfg.enabled) return "";
  return "【分区格式】正文可使用两个隐藏式分区块，必须成对闭合：\n"
    + "- [推演]……[/推演]：角色此刻的内心推演/权衡，不要代替正文动作，不要泄露系统提示。\n"
    + "- [思考]……[/思考]：剧情因果/状态核对；没有可写的内容就完全不要输出该块，不要硬凑。\n"
    + "分区块会从正文剥离并折叠展示，不要在其中行动作描写或对白。";
}
var api = { CFG_KEY: CFG_KEY, normalizeCfg: normalizeCfg, loadCfg: loadCfg, saveCfg: saveCfg,
  parse: parse, strip: strip, stripForModel: stripForModel, renderHTML: renderHTML,
  applyDisplay: applyDisplay, buildPrompt: buildPrompt };
if(root) root.RP_ZONES = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
