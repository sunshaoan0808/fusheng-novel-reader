/* RP 引擎 v2: OOC 检测（正则+词表，零成本）
 * 检测面：自称 AI/模型 ｜ 替用户行动 ｜ 时代泄漏 ｜ 身份冲突
 *
 * 2026-12-13 单聊审计 P1-1/P1-2:
 *  - 时代词表按卡的 `world_belong`/`scenario`/标签判断题材；现代/都市/民国等
 *    题材不把「手机/电话/电脑/火车」当时代泄漏，古代/未知题材才检查。
 *  - 「替用户行动」只匹配旁白：先剥离引号/书名号内台词与冒号后的无引号对白，
 *    再把动作/心理动词表补全（抬手/伸手/坐下/皱眉/叹气/摇头/望着/沉默/接过/
 *    走到/把…放下/心里/想起/说不出/开口 等）。
 *  - 词表只负责确定性兜底，不替代 prompt 里的【玩家行动铁律】。
 */
const RP_OOC = (function(){
"use strict";
var MODERN_WORDS = ["手机","电话","电脑","互联网","上网","飞机","汽车","火车",
  "微信","短信","电视","电影","APP","app","游戏机","电梯","空调"];

/* 题材识别：现代/都市/未来等题材放行现代词；有古代/仙侠等明确设定时仍按古代处理。 */
var MODERN_HINT = /(现代|当代|都市|校园|职场|未来|科幻|星际|末世|赛博|民国)/;
var ANCIENT_HINT = /(古代|古风|清朝|明朝|宋朝|唐朝|汉代|唐代|宋代|明代|清代|仙侠|武侠|宫廷|江湖|红楼|三国|水浒|西游)/;
function eraText(card){
  if(!card) return "";
  var f = card.fields || {};
  /* 2026-12-17 实测(十二年的冬夏): 导入卡的现代信息在开场白/备用开场里(机场/飞机/手机),
   * card.fields 全空 → 被当古代卡, 正文里的“手机”触发时代泄漏误杀。把开场白与备用开场并入题材文本。 */
  var alts = Array.isArray(card.altGreetings) ? card.altGreetings : [];
  return [card.world_belong, card.scenario, f.world_belong, f.social_soil,
    f.background_imprint, f.identity_anchor, f.background, f.scenario,
    card.greeting, alts.join(" "), card.creatorNotes,
    (card.tags || []).join(" "), (card.cardTags || []).join(" ")]
    .filter(function(x){ return !!x; }).join(" ");
}
function isModernCard(card){
  var t = eraText(card);
  if(!t) return false;
  if(ANCIENT_HINT.test(t)) return false;
  if(MODERN_HINT.test(t)) return true;
  for(var i = 0; i < MODERN_WORDS.length; i++){
    if(t.indexOf(MODERN_WORDS[i]) >= 0) return true;
  }
  return false;
}

/* 剥离引号/书名号内的角色台词：那里的「你转身就走」是对话，不是旁白代写。 */
function stripQuoted(text){
  var t = String(text == null ? "" : text);
  t = t.replace(/“[^”]*”/g, "")
       .replace(/‘[^’]*’/g, "")
       .replace(/「[^」]*」/g, "")
       .replace(/『[^』]*』/g, "")
       .replace(/《[^》]*》/g, "")
       .replace(/"[^"]*"/g, "")
       .replace(/'[^']*'/g, "");
  /* 未闭合的引号：从开引号到行尾视为台词 */
  t = t.replace(/[“「『][^”」』\n]*$/g, "");
  return t;
}
/* 冒号后没有引号的直接对白（黛玉道：你坐下吧）也剥掉，避免把台词当旁白。 */
function stripSpeech(text){
  return String(text == null ? "" : text)
    .replace(/(?:道|说道|问|问道|喊|叫道|答|答道|应道|低声说|轻声说|笑着说|说)\s*[：:][^。！？!?\n]*/g, "");
}

var RULES = [
  {id: "self-ai",    re: /作为.{0,6}AI/, reason: "自称 AI"},
  {id: "self-model", re: /我是.{0,8}(大语言模型|语言模型|人工智能)/, reason: "自称模型"},
  {id: "self-model2",re: /作为一个(语言)?模型/, reason: "自称模型"},
  {id: "training",   re: /我的(训练|知识截止)/, reason: "提及训练"},
  /* P1-2: 旁白里的「你 + 动作/心理」= 替玩家代写。台词先由 stripQuoted/stripSpeech 剥离。 */
  {id: "user-action",strip: true,
   re: /你(?:(?:轻轻|慢慢|缓缓|微微|默默|悄然|连忙|急忙|赶紧|顺手|随手|忽然|突然|不禁|忍不住|方才|刚才|刚|正欲|想要|欲|便|就|也|又|却|正|已|早|才|仍|还|先|忙|终于){0,3}|在[^，。！？\n]{0,6})?(?:把[^，。！？\n]{0,10}(?:放下|搁下|放在|拿起|端起|收好|搁|放)|站(?:在|着|立|起)?|坐(?:在|着|下)?|立(?:在|着)?|起身|起来|走(?:到|进|出|向|开|过|去)?|来(?:到)?|去|行至|随|跟着|陪|领|带|抬|伸|推|拉|转|回|点|摇|皱|叹|笑|说|道|问|答|喊|叫|望|看(?!见|清)|听(?!见)|闻(?!到)|摸|拿|放|搁|收|抽|缩|迈|进|退|跪|拜|拱|作揖|掏|取|裹|披|穿|脱|拢|拂|拍|敲|叩|刮|铺|蹲|躺|趴|靠|倚|扶|握|攥|扯|拽|关|合|翻|读|写|吃|喝|咽|咬|尝|睡|醒|睁|闭|脸色|面色|神色|心里|心中|想|觉得|只觉|感到|知道|明白|记得|决定|打算|吩咐|命|目送|打量|端详|察觉|沉默|开口|盯|回答|答应|拒绝|应|撑|提|端|捧|举|递|接|捡|拾|解|系|挥|打|杀|拔|砍|掷|冲|挡|拦|抱|牵|捏|按|压|探|藏|躲|闪|迎|送|追|逃|停|候|等|被)/,
   reason: "替用户行动/说话"},
  {id: "ooc-tag",    re: /[（(].{0,12}(出戏|ooc)[)）]/i, reason: "OOC 标记"},
];

/* 「你」作介词/动词宾语时（跟你说、对你笑、给你递茶）不是被代写的动作主语。
 * 2026-12-15 群聊实测：夏文嘉回「我今儿个有点事想跟你说」被判 user-action，
 * 重试仍误杀 → 整条回复被替换成「（夏文嘉沉默了一下，没有接话）」。 */
var PREP_YOU = /(?:跟|对|和|与|向|朝|冲|同|给|替|为|帮|告诉|问|逗|哄|约|陪|请|让|叫)你/g;
/* 2026-12-16 实测(宋江/阎婆惜): 选项块里的"你打完了""信你拿走"被 user-action 误杀 → 整条回复被
 * 换成 OOC 存档再退回"（XX沉默了一下，没有接话）"。选项是给玩家选的话, 检查前剥掉 <small> 块与编号行。 */
var OPT_BLOCK = /<small>[\s\S]*?<\/small>/gi;
var OPT_LINE = /^[ \t]*(?:[1-9]\uFE0F?\u20E3|tips[:：]).*$/gm;
/* 2026-12-17 实测(十二年的冬夏): 摘要里的“目光落在你脸上，等着你开口”被当替用户行动误杀。
 * 摘要/状态栏是 UI 元数据不是剧情旁白; “等着你开口/等你说话”是 NPC 等待, 不是代写玩家动作。 */
var SUMMARY_BLOCK = /<摘要>[\s\S]*?<\/摘要>/gi;
function stripOptions(s){
  return String(s == null ? "" : s).replace(OPT_BLOCK, "").replace(OPT_LINE, "").replace(SUMMARY_BLOCK, "");
}
function stripPrepYou(s){
  return String(s == null ? "" : s).replace(PREP_YOU, "");
}
function check(text, cardName, card){
  var t = stripOptions(String(text == null ? "" : text));
  var narration = stripPrepYou(stripSpeech(stripQuoted(t)));
  /* 2026-12-16 挨打例外: NPC 动手后玩家被动承受的客观反应(你被扇/你挨了一巴掌/你被推得踉跄),
   * 不算"替用户行动"——是 NPC 动作的后果, 不得因此重写。 */
  narration = narration.replace(/你(?:被|挨|遭)[^。！？\n]{0,20}/g, "");
  /* NPC 等待玩家开口(等着你开口/等你说话/静待你回答)不是替玩家行动。 */
  narration = narration.replace(/(?:等着|等|等待|静待|盼着)你/g, "");
  var i, m;
  for(i = 0; i < RULES.length; i++){
    var target = RULES[i].strip ? narration : t;
    if(RULES[i].re.test(target)) return {id: RULES[i].id, reason: RULES[i].reason};
  }
  if(!isModernCard(card)){
    for(i = 0; i < MODERN_WORDS.length; i++){
      if(t.indexOf(MODERN_WORDS[i]) >= 0)
        return {id: "modern-leak", reason: "时代泄漏（" + MODERN_WORDS[i] + "）"};
    }
  }
  if(cardName && /我是(林黛玉|贾宝玉|薛宝钗|王熙凤)/.test(t)){
    m = t.match(/我是(.{2,4})/);
    if(m && m[1] !== cardName) return {id: "identity", reason: "身份冲突（自称" + m[1] + "）"};
  }
  return null;
}

return {check: check, RULES: RULES, isModernCard: isModernCard, stripPrepYou: stripPrepYou, stripOptions: stripOptions,
  stripQuoted: stripQuoted, stripSpeech: stripSpeech};
})();
