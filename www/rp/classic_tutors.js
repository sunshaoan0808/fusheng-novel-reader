/* P1-05 经典导师卡加载器：启动只建索引，load 首次解析/核验/冻结/缓存单卡。
 * 引文第二层过滤：load 再验三标志与出处，quote 只查本卡可用表。 */
var ND_CLASSIC_TUTORS = (function(){
  var cache = {};
  function data(){
    return (typeof window !== "undefined" && window.__CLASSIC_TUTORS__) || null;
  }
  function list(){
    var d = data();
    return d && Array.isArray(d.meta) ? d.meta.slice() : [];
  }
  function isDisplayableQuote(q){
    return !!q && q.verified === true && q.display === true &&
      q.eligible_for_retrieval === true &&
      typeof q.text === "string" && q.text.trim() !== "" &&
      !!String(q.source_id || "").trim() && !!String(q.locator || "").trim();
  }
  function load(cardId){
    var id = String(cardId || "");
    if(cache[id]) return cache[id];
    var d = data();
    if(!d || !d.cards || !Object.prototype.hasOwnProperty.call(d.cards, id)) return null;
    var card = null;
    try{ card = JSON.parse(d.cards[id]); }catch(e){ return null; }
    if(!card || card.id !== id || !card.name) return null;
    var pack = card.knowledge_pack || {};
    pack.quotes = (Array.isArray(pack.quotes) ? pack.quotes : []).filter(isDisplayableQuote);
    var usable = {};
    pack.quotes.forEach(function(q){ usable[q.id] = true; });
    (Array.isArray(pack.ledger) ? pack.ledger : []).forEach(function(e){
      e.evidence_quote_ids = (e.evidence_quote_ids || []).filter(function(i){ return usable[i]; });
      if(!e.evidence_quote_ids.length) e.evidence_note = "概念索引，不作引文证据";
    });
    card.knowledge_pack = pack;
    cache[id] = Object.freeze(card);
    return cache[id];
  }
  function quote(cardId, quoteId){
    var card = load(cardId);
    if(!card) return null;
    var hit = null;
    card.knowledge_pack.quotes.forEach(function(q){ if(q.id === quoteId) hit = q; });
    return hit;
  }
  /* 教学视图文本：只用白名单字段，明确教学模拟与年代边界，不透传原卡。 */
  function personaText(card){
    if(!card) return "";
    var lines = [
      "经典导师 · 教学模拟：你以「" + card.name + "」的教学模拟身份授课，不是本人复活；",
      "普通教学措辞是模拟，不把作品对白或后人辑录冒充本人原话。",
      card.era ? "年代：" + card.era + "。" : "",
      card.one_line || "",
      card.voice && card.voice.register ? "语体：" + card.voice.register : "",
      card.boundary && card.boundary.knowledge_cutoff != null
        ? "知识边界：不声称知道 " + card.boundary.knowledge_cutoff + " 年之后的事；未知时明说无可核引文。" : "",
      card.knowledge_pack && card.knowledge_pack.quotes.length
        ? "引用原话时只能用应用提供的 quoteId，由应用拼逐字正文与出处；不得自填引文正文。"
        : "本卡无可核引文：不得引用或编造原话，未知时明说无可核引文。",
      card.disclaimer || ""
    ];
    return lines.filter(Boolean).join("\n").slice(0, 1500);
  }
  return { list: list, load: load, quote: quote,
    isDisplayableQuote: isDisplayableQuote, personaText: personaText };
})();
if(typeof window !== "undefined") window.ND_CLASSIC_TUTORS = ND_CLASSIC_TUTORS;
