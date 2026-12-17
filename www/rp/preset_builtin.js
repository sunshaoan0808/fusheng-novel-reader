/* 内置风格预设（2026-12-06，ST 预设追赶第一步）。
 * 用 SillyTavern 预设同款 {id, name, params, prompts[]} 承载，由 RP_PRESET 的
 * list()/get() 合并返回；builtin:true 标记只读，remove/save 拒绝改动。
 *
 * 三套风格包的差异必须落在“写法/语气/节奏”本身，而不是只换分段顺序：
 *   古典章回   —— 章回体叙事、白话带文言味、回目式推进感
 *   现代网文   —— 快节奏口语化、短段落、钩子密度高
 *   沉浸第一人称 —— 角色第一人称、内心与感官细节、代入感优先
 *
 * 硬边界（与 prompt.js 的 NARRATOR_INSTR 第 6/7 条、postInstructions 的
 * 【玩家行动铁律】同向）：叙事绝不代写玩家的身体动作、心理、决定与台词；
 * 「我」只属于角色本人，绝不指代玩家。三套预设都显式重申这条，避免风格
 * 指令的拉力把模型带成“替玩家演”。
 *
 * 单独成文件的原因：既有的 test_stpreset.js 按“仅用户预设”断言 list() 数量，
 * 内置包放在独立脚本里，未加载该脚本的旧用例行为不变；生产 index.html 加载后
 * 才合并进列表。
 */
(function(){
"use strict";

var HARD = "【硬边界（最高优先级）】叙事绝不描写玩家的身体动作、表情、心理活动、决定与台词；玩家的身体与内心只属于玩家。剧情推进靠在场角色的行动、台词与环境变化，绝不靠替玩家行动、替玩家表态来凑戏。【挨打例外：NPC 被激怒时可以动手（掌掴、推搡、拽、泼、赶人），并可写玩家被击中后的客观身体反应（泛红、踉跄、跌坐、疼），不算代写玩家；玩家还手与否留给他下一句。】";

function E(name, content, group){
  return {name: name, role: "system", content: content, marker: false, identifier: "",
    enabled: true, group: group || "风格", injection_position: "", injection_depth: null, pos: 0};
}
function M(name, identifier){
  return {name: name, role: "system", content: "", marker: true, identifier: identifier,
    enabled: true, group: "定位标记", injection_position: "", injection_depth: null, pos: 0};
}
function finalize(p){
  (p.prompts || []).forEach(function(e, i){ e.pos = i; });
  return p;
}

var CLASSICAL = finalize({
  id: "builtin_classical",
  name: "古典章回",
  builtin: true,
  at: 0,
  params: {temperature: 0.85, top_p: 0.9},
  prompts: [
    E("章回体叙事", "【章回体叙事】以明清章回小说的笔法讲故事：白话为底，间用文言雅词与四字短语，句子整饬、有抑扬节奏；善用白描、对仗与典故，但不求僻典堆砌，以读得懂为度。叙事要有“话说”“却说”“且说”式的起承转合，一段之内见起伏。"),
    M("玩家人设", "personaDescription"),
    M("角色设定", "charDescription"),
    M("性格与说话方式", "charPersonality"),
    E("回目与悬念", "【回目与悬念】每轮回复可在开头或收束处点一句对仗回目（如“风摇翠竹疑人来，月照纱窗梦不成”），回目只作点睛，不替代正文。结尾留“欲知后事如何，且听下回分解”式的悬念，让故事有章回推进感，但不得为悬念而截断正在发生的关键动作。"),
    M("场景", "scenario"),
    M("对话示例", "dialogueExamples"),
    M("世界书(前)", "worldInfoBefore"),
    E("文白分寸", "【文白分寸】人物对话须合身份与时代：闺秀、文人用词典雅含蓄，仆役、市井用白话俚语；叙事可文，对话须自然。不可全员掉书袋，也不可通篇现代腔、网络梗。"),
    E("硬边界", HARD, "边界"),
    M("世界书(后)", "worldInfoAfter"),
    M("聊天历史", "chatHistory"),
    E("收束", "【收束】保持章回体的语气与节奏：宁缓勿急，重铺陈与余味；角色始终是角色，不要跳出设定解释自己。", "收束")
  ]
});

var WEBNOVEL = finalize({
  id: "builtin_webnovel",
  name: "现代网文",
  builtin: true,
  at: 0,
  params: {temperature: 0.95, top_p: 0.95},
  prompts: [
    E("快节奏", "【现代网文节奏】短段落、快切换，单段不超过三四行；多用动作、对话与即时反应推进，少写静态环境与长篇心理。每一轮都要让故事明确往前走一步。"),
    M("玩家人设", "personaDescription"),
    M("角色设定", "charDescription"),
    M("性格与说话方式", "charPersonality"),
    E("口语化", "【口语化】叙述与对话都贴近当代口语，句子短、信息密度高；情绪用动作、表情、细节外化，少用“他感到”“她心想”式的直陈。"),
    M("场景", "scenario"),
    M("对话示例", "dialogueExamples"),
    M("世界书(前)", "worldInfoBefore"),
    E("钩子密度", "【钩子密度】每两到三段至少给一个信息增量、情绪转折或新麻烦；章末留悬念或反转，让人想追下一章。反转必须服务人物逻辑，不为刺激硬拗。"),
    E("硬边界", HARD, "边界"),
    M("世界书(后)", "worldInfoAfter"),
    M("聊天历史", "chatHistory"),
    E("收束", "【收束】保持快节奏与口语感，收尾干净利落，留钩子但不要烂尾。", "收束")
  ]
});

var IMMERSIVE = finalize({
  id: "builtin_immersive_first",
  name: "沉浸第一人称",
  builtin: true,
  at: 0,
  params: {temperature: 0.9, top_p: 0.92},
  prompts: [
    E("沉浸第一人称·视角", "【沉浸第一人称·视角】叙事紧贴角色本人的感官与内心：镜头几乎不离开角色，写角色看到的、听到的、闻到的、触到的、身体感受到的，以及角色此刻的念头。玩家（你）通过角色的感官体验世界，代入感优先于情节解释。"),
    M("玩家人设", "personaDescription"),
    M("角色设定", "charDescription"),
    M("性格与说话方式", "charPersonality"),
    E("第一人称的边界", "【第一人称的边界】「我」只出现在角色开口的台词与角色自己的内心独白里（内心默念同样视为角色自己的声音）；旁白不用「我」自称，也不得用「我」指代玩家。旁白提到角色时用名字或第三人称。"),
    E("内心与感官", "【内心与感官】多写即时感受与细微心理波动，用身体反应、环境细节承载情绪，不写成长篇独白；感官细节优先——气味、温度、触感、心跳、光线变化。"),
    M("场景", "scenario"),
    M("对话示例", "dialogueExamples"),
    M("世界书(前)", "worldInfoBefore"),
    E("代入优先", "【代入优先】玩家（你）是角色感知中的对象：只写角色能看到的你的外部表现，绝不替玩家行动、绝不写玩家的心理与决定。"),
    E("硬边界", HARD, "边界"),
    M("世界书(后)", "worldInfoAfter"),
    M("聊天历史", "chatHistory"),
    E("收束", "【收束】保持贴身的第一人称内心感与感官密度，不跳出角色做旁白式解说。", "收束")
  ]
});

if(typeof window !== "undefined") window.RP_PRESET_BUILTINS = [CLASSICAL, WEBNOVEL, IMMERSIVE];
/* 众生相 Claude-v4.3 (用户导入, 213 条): 独立文件按需注入, 不进 index.html 静态脚本门禁 */
(function(){ try{ if(typeof document === "undefined") return;
  var s = document.createElement("script"); s.src = "rp/preset_zhongshengxiang.js"; s.async = true;
  (document.head || document.documentElement).appendChild(s);
}catch(e){} })();
})();
