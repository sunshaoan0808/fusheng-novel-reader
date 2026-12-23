/* sapiB 转换器骨架：先固定公共 API 与结果形状。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const ctx = {console};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/cardconvert.js", "utf8"), ctx, {filename: "rp/cardconvert.js"});
const C = ctx.RP_CARDCONVERT;
let pass = 0, fail = 0;
const t = (name, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", name); } };

t("转换器可加载", !!C && C.VERSION === 1);
t("五类转换入口存在", ["convertWorldbook", "convertPromptSlots", "convertOpenings", "convertMacros", "convertQuickReplies"]
  .every(k => typeof C[k] === "function"));
const out = C.convert({name: "骨架卡"});
t("统一结果有五类输出", out && Array.isArray(out.worldbook) && Array.isArray(out.promptSlots) &&
  Array.isArray(out.openings) && Array.isArray(out.macros) && Array.isArray(out.quickReplies));
t("统一结果带可追踪报告", out && out.report && Array.isArray(out.report.entries) && out.report.counts.converted === 0);

/* 世界书：对象/数组两种容器、键、顺序、开关和未知字段都要可追踪。 */
const wb = C.convertWorldbook({entries: {
  late: {name: "后条目", content: "后文", insertion_order: 20, keys: "乙, 丙", disable: true},
  first: {name: "前条目", content: "前文", insertion_order: 3, keysecondary: ["暗号"], constant: true,
    extensions: {author_only: true}}
}});
t("世界书按 insertion_order 稳定排序", wb.items.length === 2 && wb.items[0].name === "前条目" && wb.items[1].name === "后条目");
t("世界书字段映射", wb.items[0].keysecondary[0] === "暗号" && wb.items[1].key.join("|") === "乙|丙" && wb.items[1].enabled === false);
t("世界书未知字段有路径报告", wb.report.entries.some(e => e.path === "character_book.entries.first.extensions.author_only" && e.status === "manual"));
/* 条目 id 是稳定身份: 只由条目在书内的位置决定, 不随整卡/data 包装层漂移。 */
const idPacked = C.convert({data: {character_book: {entries: {a: {name: "A", content: "正文"}}}}}).worldbook[0];
const idFlat = C.convert({character_book: {entries: {a: {name: "A", content: "正文"}}}}).worldbook[0];
t("世界书条目 id 不随包装层变化", idPacked.id === idFlat.id && idPacked.id === "character_book.entries.a");
t("世界书条目显式 id 优先", C.convert({character_book: {entries: {a: {id: "my-id", content: "正文"}}}}).worldbook[0].id === "my-id");
/* ST 的 extensions.useProbability === false 表示"不掷骰"(概率按 100 算)。
 * 运行时 RP_LOREBOOK.importST 就是这么做的, 转换层必须同口径, 否则卡片在报告里
 * 显示 20% 而运行时实际 100%, 属不一致的谎报。 */
const noRoll = C.convertWorldbook({entries: {a: {content: "正文", probability: 20, extensions: {useProbability: false}}}});
const rollOff = C.convertWorldbook({entries: {a: {content: "正文", probability: 20, extensions: {useProbability: true}}}});
t("useProbability=false 等价 100", noRoll.items[0].probability === 100 &&
  rollOff.items[0].probability === 20 && rollOff.report.counts.degraded === 0);
const absentProb = C.convertWorldbook({entries: {a: {content: "正文"}}});
t("缺 probability 保持未声明", absentProb.items[0].probability === null);
const emptyWb = C.convertWorldbook({entries: [{name: "空", content: ""}]});
t("空世界书条目安全剥离", emptyWb.items.length === 0 && emptyWb.report.entries.some(e => e.status === "stripped"));

/* 提示槽位: system / post_history / depth_prompt 映射到受控槽位, 不做脚本语义。 */
const ps = C.convertPromptSlots({data: {
  system_prompt: "你是{{char}}。", post_history_instructions: "保持冷淡",
  depth_prompt: {prompt: "别忘了雨天", depth: 4, role: "system"}, creator_notes: "作者留"
}});
t("提示槽位按序映射", ps.items.map(i => i.slot).join("|") === "system|post_history|depth");
t("提示槽位字段", ps.items[0].text === "你是{{char}}。" && ps.items[2].depth === 4 && ps.items[2].role === "system");
t("提示槽位报告到路径", ps.report.entries.some(e => e.path === "data.system_prompt" && e.status === "converted"));
const badPs = C.convertPromptSlots({depth_prompt: "不是对象", system_prompt: "  "});
t("坏提示槽位降级并报告", badPs.items.length === 0 && badPs.report.entries.some(e => e.status === "manual" && e.path === "depth_prompt"));
const clampPs = C.convertPromptSlots({depth_prompt: {prompt: "x", depth: 999, role: "robot"}});
t("depth 越界与未知 role 降级", clampPs.items[0].depth === 10 && clampPs.items[0].role === "system" && clampPs.report.counts.degraded >= 2);

/* 多开场: first_mes 恒为第 0 项且默认, alternate_greetings 保序; 空/重复/非字符串逐项报告。 */
const op = C.convertOpenings({first_mes: "主开场", alternate_greetings: ["备选一", "备选一", "", 42, "备选二"]});
t("多开场保序且默认首项", op.items.length === 3 && op.items[0].text === "主开场" && op.items[0].isDefault === true &&
  op.items[1].text === "备选一" && op.items[2].text === "备选二" && op.items[2].isDefault === false);
t("多开场报告重复与空项", op.report.entries.some(e => e.rule === "duplicate_opening" && e.status === "stripped") &&
  op.report.entries.some(e => e.rule === "empty_opening") &&
  op.report.entries.some(e => e.path === "alternate_greetings.3" && e.status === "degraded"));
const op2 = C.convertOpenings(["甲", "乙"]);
t("数组输入按序转开场", op2.items.length === 2 && op2.items[0].isDefault === true && op2.items[1].text === "乙");
const op3 = C.convertOpenings({first_mes: "  ", alternate_greetings: "不是数组"});
t("空主开场与非数组备选安全降级", op3.items.length === 0 && op3.report.counts.degraded >= 1 && op3.report.entries.some(e => e.status === "stripped"));

/* 宏: 逐项识别、已知项映射、未知项原样保留并追踪, 转换期不改写文本。 */
const mac = C.convertMacros("{{char}} 对 {{user}} 说 {{unknownng:x}} {{getvar::hp}} {{char}}");
t("宏逐项识别且保序", mac.items.map(i => i.name).join("|") === "char|user|unknownng|getvar|char");
t("已知宏映射到浮生替换位", mac.items[0].replacement === "charName" && mac.items[1].replacement === "userName");
t("变量宏带参数", mac.items[3].action === "var" && mac.items[3].args[0] === "hp");
t("未知宏待人工且保留字面", mac.items[2].status === "manual" &&
  mac.report.entries.some(e => e.path === "macros[2]" && e.status === "manual" && e.raw === "{{unknownng:x}}"));
t("未知宏不改写原文", mac.text === "{{char}} 对 {{user}} 说 {{unknownng:x}} {{getvar::hp}} {{char}}");
/* 未知项只留指纹 (hash/size/type), 不把原值带进结果 —— 大值/敏感值不外泄同时可追踪。 */
const unknownExt = C.convertWorldbook({entries: {a: {content: "正文", extensions: {blob: {deep: [1, 2, 3]}}}}});
const extEntry = unknownExt.report.entries.find(e => e.rule === "unknown_worldbook_extension");
t("未知扩展带值指纹", !!extEntry && extEntry.value && /^[0-9a-f]{8}$/.test(extEntry.value.hash) &&
  extEntry.value.type === "object" && extEntry.value.size > 0);
t("未知扩展不带原值", !!extEntry && JSON.stringify(extEntry).indexOf("deep") < 0 &&
  !(extEntry.value && extEntry.value.deep));
const unknownField = C.convertWorldbook({entries: {a: {content: "正文", exotic: "很长的未知值"}}});
const fieldEntry = unknownField.report.entries.find(e => e.rule === "unknown_worldbook_field");
t("未知字段带值指纹", !!fieldEntry && !!fieldEntry.value && /^[0-9a-f]{8}$/.test(fieldEntry.value.hash) &&
  JSON.stringify(fieldEntry).indexOf("很长的未知值") < 0);
function fieldHash(v){
  const r = C.convertWorldbook({entries: {a: {content: "正文", exotic: v}}}).report.entries.find(e => e.rule === "unknown_worldbook_field");
  return r && r.value ? r.value.hash : null;
}
t("指纹同值同号异值异号", !!fieldEntry && !!fieldEntry.value && fieldHash("很长的未知值") === fieldEntry.value.hash &&
  fieldHash("另一个值") !== fieldEntry.value.hash);
/* 未知条目字段进 item.unknown 时也只留指纹, 不把原值复制进转换结果。 */
const unknownItem = C.convertWorldbook({entries: {a: {content: "正文", exotic: {secret: "do-not-copy"}}}});
const iu = unknownItem.items[0].unknown && unknownItem.items[0].unknown.exotic;
t("转换结果里的未知字段不含原值", JSON.stringify(unknownItem).indexOf("do-not-copy") < 0 &&
  !!iu && /^[0-9a-f]{8}$/.test(iu.hash) && iu.type === "object");
const unknownPack = C.convert({data: {name: "卡", extensions: {unknown_pack: {version: 3}}}});
const packEntry = unknownPack.report.entries.find(e => e.rule === "unknown_extension");
t("未知整卡扩展带值指纹", !!packEntry && !!packEntry.value && /^[0-9a-f]{8}$/.test(packEntry.value.hash) && packEntry.category === "extensions");

/* "没有按钮字段" 不是错误: 多数卡就没有 QuickReply, 不得记成拒绝污染整卡报告。 */
const qrAbsent = C.convertQuickReplies({label: "普通文本"});
t("无按钮字段不报拒绝", qrAbsent.items.length === 0 && qrAbsent.report.counts.rejected === 0 &&
  qrAbsent.report.entries.length === 0);
/* 键存在但类型不对: 降级可追踪, 不静默丢弃。 */
const qrBadBox = C.convertQuickReplies({quick_replies: "不是数组"});
t("坏 QuickReply 容器降级可追踪", qrBadBox.items.length === 0 &&
  qrBadBox.report.entries.some(e => e.status === "degraded" && e.rule === "invalid_qr_container" &&
    e.path === "quick_replies"));
t("非对象输入仍拒绝", C.convertQuickReplies("不是数组").report.counts.rejected === 1);
const macBad = C.convertMacros({x: 1});
t("非文本宏输入安全降级", macBad.items.length === 0 && macBad.report.counts.rejected === 1 && macBad.text === "");
const macNone = C.convertMacros("没有宏的文本");
t("无宏文本空结果", macNone.items.length === 0 && macNone.text === "没有宏的文本");

/* QuickReply: 保留按钮文本与发送内容; 脚本/斜杠命令不进入可执行通道, 逐项追踪。 */
const qr = C.convertQuickReplies({qrList: [
  {label: " 问候 ", message: "{{char}} 好"},
  {message: "没有标签的按钮消息内容"},
  {label: "脚本", message: "被脚本污染的按钮", script: "alert(1)"},
  {label: "命令", message: "/echo hi"},
  {label: "空", message: ""},
  {label: "重复", message: "同文"},
  {label: "重复", message: "同文"}
]});
t("QuickReply 保序且标签归一", qr.items.length === 5 && qr.items[0].label === "问候" && qr.items[0].message === "{{char}} 好");
t("QuickReply 缺标签降级派生", qr.items[1].label.length > 0 && qr.items[1].status === "degraded" &&
  qr.report.entries.some(e => e.path === "qrList[1].label" && e.status === "degraded"));
t("QuickReply 脚本字段剥离", qr.items[2].scripts.join("|") === "script" && qr.items[2].enabled === true &&
  qr.report.entries.some(e => e.path === "qrList[2].script" && e.status === "stripped" && e.rule === "qr_script_stripped"));
t("QuickReply 斜杠命令禁用", qr.items[3].enabled === false && qr.items[3].message === "" &&
  qr.items[3].command === "/echo hi" &&
  qr.report.entries.some(e => e.path === "qrList[3].message" && e.status === "manual" && e.rule === "slash_command_blocked"));
t("QuickReply 空与重复剥离", qr.report.entries.some(e => e.path === "qrList[4].message" && e.rule === "empty_qr_message") &&
  qr.report.entries.some(e => e.path === "qrList[6].label" && e.rule === "duplicate_qr"));
t("QuickReply 报告带发送内容", qr.items[0].reportRef && qr.report.entries.some(e => e.path === "qrList[0].message" && e.output === "{{char}} 好"));

const qrArr = C.convertQuickReplies([{label: "一", message: "甲"}, {label: "二", message: "乙"}]);
t("QuickReply 数组输入", qrArr.items.length === 2 && qrArr.items[1].label === "二");
const qrBad = C.convertQuickReplies("不是数组");
t("QuickReply 非容器安全拒绝", qrBad.items.length === 0 && qrBad.report.counts.rejected === 1);

/* 统一转换: 一张整卡喂进去, 五类各自出结果, 报告合并计数, 未知扩展可追踪。 */
const full = C.convert({spec: "chara_card_v2", spec_version: "2.0",
  data: {name: "整卡", first_mes: "开场", alternate_greetings: ["备选"],
    system_prompt: "系统", post_history_instructions: "历史后",
    character_book: {entries: [{name: "条目", content: "正文", keys: ["甲"]}]},
    extensions: {quick_replies: [{label: "按钮", message: "发送"}]}}});
t("统一转换五类均有产出", full.worldbook.length === 1 && full.openings.length === 2 &&
  full.promptSlots.length === 2 && full.quickReplies.length === 1 &&
  full.macros.length === 0);
t("统一报告是合并计数", full.report.counts.converted >= 5 && full.report.entries.length >= 5);
t("统一结果可序列化且无函数", JSON.stringify(full).indexOf("function") < 0);
const reportText = (function(out){
  var lines = out.report.entries.map(function(e){ return "[" + e.status + "] " + e.path; });
  return lines.join("\n");
})(full);
t("每条报告都带状态与路径", full.report.entries.every(function(e){
  return e.status && typeof e.path === "string" && e.reason;
}) && reportText.indexOf("[converted]") >= 0);
/* 整卡没装 QuickReply 是常态: 报告状态不能被它拉到 rejected。 */
const noQr = C.convert({data: {name: "无按钮卡", first_mes: "开场"}});
t("无 QuickReply 的卡不报拒绝", noQr.quickReplies.length === 0 && noQr.report.counts.rejected === 0 &&
  noQr.report.status === "converted" &&
  !noQr.report.entries.some(e => e.rule === "invalid_qr_container"));
const noQrV1 = C.convert({name: "v1 无按钮", first_mes: "开场"});
t("v1 扁平卡无 QuickReply 同样干净", noQrV1.report.counts.rejected === 0 &&
  noQrV1.report.entries.every(e => (e.category || "") !== "quickReplies"));

/* golden: 整卡转换结果逐项对比且可复现; 未知项可追踪。 */
const path = require("path");
const goldenDir = "tests/fixtures/cardconvert";
const fixtureCard = JSON.parse(fs.readFileSync(path.join(goldenDir, "full-card.json"), "utf8"));
const conv1 = C.convert(fixtureCard);
const conv2 = C.convert(JSON.parse(fs.readFileSync(path.join(goldenDir, "full-card.json"), "utf8")));
t("同一整卡转换结果稳定", JSON.stringify(conv1) === JSON.stringify(conv2));
const goldenPath = path.join(goldenDir, "expected.json");
const snapshot = {
  worldbook: conv1.worldbook,
  promptSlots: conv1.promptSlots,
  openings: conv1.openings,
  macros: conv1.macros,
  quickReplies: conv1.quickReplies,
  report: conv1.report
};
const goldenText = JSON.stringify(snapshot, null, 2) + "\n";
if(!fs.existsSync(goldenPath) && process.env.UPDATE_GOLDEN === "1") fs.writeFileSync(goldenPath, goldenText);
t("整卡 golden 匹配", fs.existsSync(goldenPath) && fs.readFileSync(goldenPath, "utf8") === goldenText);
const g = JSON.parse(fs.readFileSync(goldenPath, "utf8"));
t("golden 世界书顺序与映射", g.worldbook.length === 2 && g.worldbook[0].name === "雪" && g.worldbook[1].name === "山门" &&
  g.worldbook[1].constant === true && g.worldbook[1].keysecondary[0] === "约定");
t("golden 开场含空项剥离", g.openings.length === 3 && g.openings[0].isDefault === true &&
  g.report.entries.some(e => e.rule === "empty_opening"));
t("golden QuickReply 脚本与命令被处置", g.quickReplies.length === 4 &&
  g.quickReplies.some(q => q.command === "/roll 1d20" && q.enabled === false) &&
  g.report.entries.some(e => e.rule === "qr_script_stripped"));
t("golden 未知项可追踪", g.report.entries.some(e => e.rule === "unknown_worldbook_extension" && e.path === "data.character_book.entries.gate.extensions.author_only") &&
  g.report.entries.some(e => e.rule === "unknown_extension" && e.path === "data.extensions.unknown_pack") &&
  g.report.entries.some(e => e.rule === "unknown_macro" && e.status === "manual"));

/* 报告路径必须对应真实输入位置 (含 data. 前缀), 类别只作标签, 不拼前缀。 */
const paths = conv1.report.entries.map(e => e.path);
t("报告路径对应真实输入位置", paths.every(p => p.indexOf("data.") === 0 || p.indexOf("first_mes") === 0) &&
  paths.indexOf("data.system_prompt") >= 0 && paths.indexOf("data.extensions.quick_replies[1].message") >= 0 &&
  paths.every(p => p.indexOf("prompt.") !== 0 && p.indexOf("quickReplies.") !== 0));
t("QuickReply 来源指向真实容器", conv1.quickReplies[0].sourcePath === "data.extensions.quick_replies[0]" &&
  conv1.quickReplies.every(q => q.sourcePath.indexOf("data.extensions.") === 0));

/* sapirecheck: 重复噪音聚合（ST标准扩展汇总、未知键/字段跨条目计数、同字段重复宏计数） */
const noisyCard = C.convert({
  data: {
    name: "噪音卡",
    first_mes: "{{user}} {{user}} {{user}} {{bad_x}} {{bad_x}}",
    character_book: {
      entries: [
        { name: "e0", content: "正文0", exotic_flag: 1, extensions: { sticky: 1, cooldown: 2, custom_k: "a" } },
        { name: "e1", content: "正文1", exotic_flag: 2, extensions: { sticky: 3, cooldown: 4, custom_k: "b" } },
        { name: "e2", content: "正文2", exotic_flag: 3, extensions: { sticky: 5, cooldown: 6, custom_k: "c" } }
      ]
    }
  }
});
const stPass = noisyCard.report.entries.filter(e => e.rule === "st_ext_passthrough");
const unkExt = noisyCard.report.entries.filter(e => e.rule === "unknown_worldbook_extension");
const unkFld = noisyCard.report.entries.filter(e => e.rule === "unknown_worldbook_field");
const noisyMacUser = noisyCard.report.entries.filter(e => e.rule === "macro_mapped" && e.raw === "{{user}}");
const noisyMacBad = noisyCard.report.entries.filter(e => e.rule === "unknown_macro" && e.raw === "{{bad_x}}");
t("ST标准扩展多键多条目汇总为单条", stPass.length === 1 && stPass[0].count === 6 &&
  Array.isArray(stPass[0].fields) && stPass[0].fields.length === 2);
t("未知世界书扩展与字段按名聚合带计数", unkExt.length === 1 && unkExt[0].status === "manual" && unkExt[0].count === 3 &&
  unkFld.length === 1 && unkFld[0].status === "manual" && unkFld[0].count === 3);
t("同字段重复宏聚合计数且不丢 macros 明细", noisyMacUser.length === 1 && noisyMacUser[0].count === 3 &&
  noisyMacBad.length === 1 && noisyMacBad[0].status === "manual" && noisyMacBad[0].count === 2 &&
  noisyCard.macros.length === 5);

console.log(`cardconvert golden: ${pass} pass, ${fail} fail`);






process.exit(fail ? 1 : 0);
