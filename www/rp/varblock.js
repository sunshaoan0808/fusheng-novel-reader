/* 变量更新块兼容（纯函数，不依赖 DOM）：
 * 识别 ST 角色卡/预设常见的 <UpdateVariable> / <updatevariable> / <update> 块
 * （大小写不敏感、允许属性、多块、跨行、流式未闭合尾块）。
 * 提供出站剥离 stripBlocks 与显示折叠 renderDisplay，不改入参。 */
(function(root, factory){
  var api = factory();
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof window !== "undefined") window.RP_VARBLOCK = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(){
  "use strict";

  /* 打开/闭合标签名：updatevariable 或 update；后面必须是空白、/ 或 >，
   * 避免把 <updated> 之类误认成 <update>。属性允许单双引号包裹。 */
  var TAG_RE = /<(\/?)\s*(updatevariable|update)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  /* 未闭合尾块遇到这些协议块/包裹标签时提前止步，避免误吞选项/摘要/正文包裹。 */
  var TAIL_STOP_RE = /<\/?\s*(?:roleplay_options|small|suot|摘要|content)\b(?=[\s/>])/i;

  function escapeText(s){
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function findBlocks(text){
    var s = String(text == null ? "" : text);
    var blocks = [];
    var cur = null;
    var m;
    TAG_RE.lastIndex = 0;
    while((m = TAG_RE.exec(s))){
      var closing = m[1] === "/";
      var name = m[2].toLowerCase();
      if(!cur){
        if(closing) continue;
        /* 自闭合标签视作空块，避免把它当成未闭合尾块吞掉后文。 */
        if(/\/\s*$/.test(m[3] || "")){
          blocks.push({start: m.index, end: TAG_RE.lastIndex,
            openStart: m.index, openEnd: TAG_RE.lastIndex,
            closeStart: null, closeEnd: null,
            closed: true, tag: name, attrs: m[3] || "", inner: ""});
          continue;
        }
        cur = {start: m.index, openStart: m.index, openEnd: TAG_RE.lastIndex,
          tag: name, attrs: m[3] || ""};
      }else if(closing && name === cur.tag){
        blocks.push({start: cur.start, end: TAG_RE.lastIndex,
          openStart: cur.openStart, openEnd: cur.openEnd,
          closeStart: m.index, closeEnd: TAG_RE.lastIndex,
          closed: true, tag: cur.tag, attrs: cur.attrs,
          inner: s.slice(cur.openEnd, m.index)});
        cur = null;
      }
    }
    if(cur){
      var tailEnd = s.length;
      var rest = s.slice(cur.openEnd);
      var stop = TAIL_STOP_RE.exec(rest);
      if(stop) tailEnd = cur.openEnd + stop.index;
      blocks.push({start: cur.start, end: tailEnd,
        openStart: cur.openStart, openEnd: cur.openEnd,
        closeStart: null, closeEnd: null,
        closed: false, tag: cur.tag, attrs: cur.attrs,
        inner: s.slice(cur.openEnd, tailEnd)});
    }
    return blocks;
  }

  function replaceBlocks(text, fn){
    var s = String(text == null ? "" : text);
    var blocks = findBlocks(s);
    if(!blocks.length) return s;
    var out = "";
    var at = 0;
    for(var i = 0; i < blocks.length; i++){
      var b = blocks[i];
      out += s.slice(at, b.start) + fn(b, i);
      at = b.end;
    }
    return out + s.slice(at);
  }

  function renderBlock(b){
    var summary = b.closed ? "变量更新" : "变量更新（更新中）";
    return '<details class="varblock"><summary>' + summary + '</summary><pre>' +
      escapeText(b.inner) + '</pre></details>';
  }

  /* 移除所有变量块（含未闭合尾块），保留其余正文与空白边界；不修改入参。 */
  function stripBlocks(text){
    return replaceBlocks(text, function(){ return ""; });
  }

  /* 把变量块替换为折叠 details（块内文本全部 HTML 转义；其余正文原样返回）。 */
  function renderDisplay(text){
    return replaceBlocks(text, renderBlock);
  }

  /* 渲染路径用：把变量块替换为占位 token，details HTML 单独返回，
   * 供 md / ST 正则处理完后再回填，避免详情 HTML 被转义或 sanitize 拆掉。
   * 注意 token 与 ST 的 @@STREGn@@ 占位互不冲突。 */
  function toDisplayTokens(text, prefix){
    var pfx = String(prefix == null ? "@@RP_VB" : prefix);
    var blocks = [];
    var out = replaceBlocks(text, function(b, i){
      blocks.push(renderBlock(b));
      return pfx + i + "@@";
    });
    return {text: out, blocks: blocks};
  }

  return {
    findBlocks: findBlocks,
    stripBlocks: stripBlocks,
    renderDisplay: renderDisplay,
    toDisplayTokens: toDisplayTokens,
    escapeHtml: escapeText
  };
});
