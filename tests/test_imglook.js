/* RP_IMGLOOK（www/rp/imglook.js）纯 Node 单测：特征门控 / 以后不画 / 身高关系 / 提示词约束。 */
const fs = require("fs");
const path = require("path");

function makeStorage() {
  const store = Object.create(null);
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
    clear() { for (const k of Object.keys(store)) delete store[k]; },
    _raw: store
  };
}
global.localStorage = makeStorage();

const WWW = fs.existsSync(path.join(__dirname, "..", "assets", "www"))
  ? path.join(__dirname, "..", "assets", "www")
  : path.join(__dirname, "..", "www");
const A = require(path.join(WWW, "rp", "imglook.js"));

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL:", name)); };
const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const clone = (v) => JSON.parse(JSON.stringify(v));
const byId = (arr, id) => arr.find((x) => x.id === id);

/* ── 导出与特征表 ── */
{
  t("UMD/CommonJS 与 globalThis 导出一致", !!A && globalThis.RP_IMGLOOK === A);
  const apiNames = ["TRAITS", "parseTraits", "gateTraits", "isTraitExplicit",
    "exclKey", "loadExcl", "saveExcl", "clearExcl", "excludedFor",
    "toggleExcluded", "setExcluded", "restoreExcluded", "hasExcluded",
    "parseHeightRelation", "normalizeDiff", "heightConstraint", "heightForScene",
    "promptConstraint"];
  t("全部接口导出", apiNames.every((n) => A[n] !== undefined));
  t("TRAITS 至少 7 类且含指定 id", A.TRAITS.length >= 7 &&
    ["glasses", "animal_ears", "tail", "horns", "wings", "fangs", "heterochromia"]
      .every((id) => A.TRAITS.some((tr) => tr.id === id)));
  t("TRAITS 每项含 id/name/aliases 数组", A.TRAITS.every((tr) =>
    tr.id && tr.name && Array.isArray(tr.aliases) && tr.aliases.length > 0));
  t("眼镜别名含眼镜/镜片/戴镜",
    ["眼镜", "镜片", "戴镜"].every((x) => byId(A.TRAITS, "glasses").aliases.includes(x)));
  t("兽耳别名含常见耳形",
    ["兽耳", "狐耳", "猫耳", "兔耳", "狼耳", "狗耳"].every((x) => byId(A.TRAITS, "animal_ears").aliases.includes(x)));
  t("尾巴别名含尾巴/狐尾/猫尾/尾尖",
    ["尾巴", "狐尾", "猫尾", "尾尖"].every((x) => byId(A.TRAITS, "tail").aliases.includes(x)));
}

/* ── parseTraits ── */
{
  t("空文本/null/空白返回 []",
    eq(A.parseTraits(""), []) && eq(A.parseTraits(null), []) && eq(A.parseTraits("   "), []));
  t("无异瞳不误报", eq(A.parseTraits("无异瞳"), []));
  t("没有异瞳不误报", eq(A.parseTraits("她没有异瞳"), []));
  t("角色/角度/角落不误报角",
    eq(A.parseTraits("角色角度角落都是普通词"), []) &&
    eq(A.parseTraits("主角站在墙角看角度"), []));

  const book = A.parseTraits("看书时才戴眼镜");
  t("看书时才戴眼镜 → conditional", book.length === 1 && book[0].id === "glasses" &&
    book[0].always === false);
  t("看书时才戴眼镜 triggers=[\"看书\"]", eq(book[0].triggers, ["看书"]));
  t("condition 保留原句", book[0].condition === "看书时才戴眼镜");

  const work = A.parseTraits("工作时戴眼镜，平时不戴");
  t("工作时戴眼镜，平时不戴 → 单条 glasses conditional",
    work.length === 1 && work[0].id === "glasses" && work[0].always === false);
  t("工作时戴眼镜 triggers 只取工作", eq(work[0].triggers, ["工作"]));
  const workNeg = A.parseTraits("工作时戴眼镜，平时不戴眼镜");
  t("否定子句不产生 always/额外特征", workNeg.length === 1 &&
    workNeg[0].always === false && eq(workNeg[0].triggers, ["工作"]));
  t("单独平时不戴眼镜不产生特征", eq(A.parseTraits("平时不戴眼镜"), []));

  const occ = A.parseTraits("偶尔戴眼镜");
  t("偶尔戴眼镜 → conditional 且 triggers 可空", occ.length === 1 &&
    occ[0].always === false && eq(occ[0].triggers, []));

  const alwaysGlasses = A.parseTraits("一直戴眼镜");
  t("一直戴眼镜 → always", alwaysGlasses.length === 1 && alwaysGlasses[0].always === true);
  t("always 时 triggers 为空数组", eq(alwaysGlasses[0].triggers, []));
  t("从不摘眼镜 → always", A.parseTraits("从不摘眼镜")[0].always === true);
  t("总是戴着镜片 → always", A.parseTraits("总是戴着镜片")[0].always === true);
  t("天生有狐耳 → always", A.parseTraits("天生有狐耳")[0].always === true);
  t("戴黑框眼镜 无触发词默认 always", A.parseTraits("戴黑框眼镜")[0].always === true);
  t("有狐耳 默认 always", A.parseTraits("有狐耳")[0].always === true);

  const fox = A.parseTraits("情绪激动时才露出狐耳和尾巴");
  t("情绪激动时才露出狐耳和尾巴 → 两类特征",
    fox.length === 2 && fox[0].id === "animal_ears" && fox[1].id === "tail");
  t("狐耳/尾巴均 conditional", fox.every((x) => x.always === false));
  t("狐耳/尾巴 triggers 均为情绪激动",
    fox.every((x) => eq(x.triggers, ["情绪激动"])));

  const wings = A.parseTraits("变身后才长出翅膀");
  t("变身后才长出翅膀 → wings conditional triggers=[变身]",
    wings.length === 1 && wings[0].id === "wings" && wings[0].always === false &&
    eq(wings[0].triggers, ["变身"]));

  const earsTail = A.parseTraits("耳朵尾巴平时收着");
  t("耳朵尾巴平时收着 → ears+tail 且 conditional",
    earsTail.length === 2 && earsTail[0].id === "animal_ears" &&
    earsTail[1].id === "tail" && earsTail.every((x) => x.always === false));
  t("收着子句 triggers 为空（只看正文显式）",
    earsTail.every((x) => eq(x.triggers, [])));

  t("只有耳朵无耳形/收露上下文不算兽耳", eq(A.parseTraits("她有一双耳朵"), []));
  t("露出耳朵 上下文可触发兽耳", byId(A.parseTraits("她露出耳朵"), "animal_ears") !== undefined);
  t("头上长着犄角 → horns always",
    byId(A.parseTraits("头上长着犄角"), "horns").always === true);
  t("头上长着角（长出/长着上下文）→ horns",
    byId(A.parseTraits("头上长着角"), "horns") !== undefined);
  t("生气时长出兽角 → horns conditional",
    byId(A.parseTraits("生气时长出兽角"), "horns").always === false);
  t("獠牙：生气时才露出獠牙 → conditional triggers=[生气]",
    byId(A.parseTraits("生气时才露出獠牙"), "fangs").always === false &&
    eq(byId(A.parseTraits("生气时才露出獠牙"), "fangs").triggers, ["生气"]));
  t("虎牙默认 always", byId(A.parseTraits("笑起来有虎牙"), "fangs").always === true);
  t("异瞳命中：一蓝一金异瞳", byId(A.parseTraits("一蓝一金异瞳"), "heterochromia").always === true);

  const merge1 = A.parseTraits("一直戴眼镜，平时不戴");
  t("always 与平时不戴矛盾 → always 优先", merge1.length === 1 &&
    merge1[0].id === "glasses" && merge1[0].always === true);
  const merge2 = A.parseTraits("一直戴眼镜，偶尔戴眼镜");
  t("always 与偶尔矛盾 → always 优先", merge2[0].always === true);
  const merge3 = A.parseTraits("平时戴眼镜，工作时戴眼镜");
  t("无触发子句与有触发子句合并 → 采有 triggers 的 conditional",
    merge3.length === 1 && merge3[0].always === false && eq(merge3[0].triggers, ["工作"]));

  t("出门时戴上眼镜 triggers=[出门]",
    eq(A.parseTraits("出门时才戴上眼镜")[0].triggers, ["出门"]));
  t("战斗时才有翅膀 triggers=[战斗]",
    eq(A.parseTraits("战斗时才有翅膀")[0].triggers, ["战斗"]));
  t("夜里才露出狐耳 triggers=[夜里]",
    eq(A.parseTraits("夜里才露出狐耳")[0].triggers, ["夜里"]));
  t("白天戴眼镜 triggers=[白天]",
    eq(A.parseTraits("白天戴眼镜")[0].triggers, ["白天"]));

  const all = A.parseTraits("戴眼镜，有狐耳，长着尾巴，头上有犄角，背生翅膀，露出獠牙，一蓝一金异瞳");
  t("多特征按 TRAITS 顺序返回", eq(all.map((x) => x.id),
    ["glasses", "animal_ears", "tail", "horns", "wings", "fangs", "heterochromia"]));
}

/* ── gateTraits / isTraitExplicit ── */
{
  const alwaysT = A.parseTraits("戴黑框眼镜");
  const condT = A.parseTraits("看书时才戴眼镜");
  const foxT = A.parseTraits("情绪激动时才露出狐耳");
  const excludedT = A.parseTraits("一直有尾巴");

  const g1 = A.gateTraits(alwaysT, "");
  t("always 场景为空仍 active", g1.active.length === 1 && g1.active[0].id === "glasses" &&
    g1.skipped.length === 0);

  const g2 = A.gateTraits(condT, "她安静地坐着");
  t("conditional 未命中 → skipped reason=condition",
    g2.active.length === 0 && g2.skipped.length === 1 &&
    g2.skipped[0].id === "glasses" && g2.skipped[0].reason === "condition");

  const g3 = A.gateTraits(condT, "她正在看书");
  t("trigger 命中（大小写无关/子串）→ active", g3.active.length === 1 &&
    g3.active[0].id === "glasses");

  const g4 = A.gateTraits(condT, "她戴上眼镜翻书");
  t("场景显式写眼镜 → active 且 explicit", g4.active.length === 1 &&
    eq(g4.explicit, ["glasses"]));
  t("isTraitExplicit 显式匹配", A.isTraitExplicit(condT[0], "她戴着眼镜") === true &&
    A.isTraitExplicit(condT[0], "她安静坐着") === false);
  t("isTraitExplicit 支持 trait 字符串 id/name", A.isTraitExplicit("glasses", "一副眼镜") === true &&
    A.isTraitExplicit("眼镜", "佩戴眼镜") === true);
  t("isTraitExplicit 否定句不算显式", A.isTraitExplicit("glasses", "她没有戴眼镜") === false);
  t("isTraitExplicit 角不误判角度", A.isTraitExplicit("horns", "这个角度很怪") === false &&
    A.isTraitExplicit("horns", "她长着犄角") === true);

  const g5 = A.gateTraits(foxT, "她情绪激动地喊了出来");
  t("兽耳 conditional trigger 情绪激动命中", g5.active.length === 1 &&
    g5.active[0].id === "animal_ears");

  const g6 = A.gateTraits(excludedT, "", { excluded: ["tail"] });
  t("excluded id 未显式提及 → skipped reason=excluded",
    g6.active.length === 0 && g6.skipped.length === 1 && g6.skipped[0].reason === "excluded");

  const g7 = A.gateTraits(excludedT, "", { excluded: ["尾巴"] });
  t("excluded 支持中文 name", g7.skipped.length === 1 && g7.skipped[0].id === "tail");

  const g8 = A.gateTraits(excludedT, "她身后露出尾巴", { excluded: ["tail"] });
  t("excluded 但正文显式提到 → 恢复 active 且进 explicit",
    g8.active.length === 1 && g8.active[0].id === "tail" &&
    eql(g8.explicit, ["tail"]) && g8.skipped.length === 0);

  const cParsed = A.parseTraits("后台工作时才戴眼镜");
  const g9 = A.gateTraits(cParsed, "DeBug 工作模式开启", { excluded: ["glasses"] });
  t("excluded 条件特征未显式仍跳过",
    g9.active.length === 0 && g9.skipped[0].reason === "excluded");
  const g10 = A.gateTraits(cParsed, "她戴着眼镜上班", { excluded: ["glasses"] });
  t("excluded 条件特征显式提到仍画", g10.active.length === 1 &&
    eq(g10.explicit, ["glasses"]));

  const raw = A.parseTraits("看书时才戴眼镜");
  const before = clone(raw);
  const g11 = A.gateTraits(raw, "她正在看书", { excluded: [] });
  t("gateTraits 不原地改输入", eq(raw, before) && !eq(g11.active[0].triggers, null));
  g11.active[0].triggers.push("篡改");
  t("gateTraits 输出 trait 为副本", eq(raw, before));

  const g12 = A.gateTraits([], "", {});
  t("空 traits 返回空结构", eq(g12, { active: [], skipped: [], explicit: [] }));
  t("explicit 数组包含显式提及的 always 特征",
    eq(A.gateTraits(alwaysT, "她戴着眼镜", { excluded: [] }).explicit, ["glasses"]));
}

function eql(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

/* ── 以后不画（排除状态） ── */
{
  t("exclKey 前缀与键", A.exclKey("chat1") === "nd_rp_img_excl_v1::chat1" &&
    A.PREFIX === "nd_rp_img_excl_v1::");
  t("loadExcl 空存储返回空状态", eq(A.loadExcl("none"), { version: 1, byName: {}, updatedAt: "" }));

  global.localStorage.setItem(A.exclKey("corrupt"), "{bad json");
  t("loadExcl 坏 JSON 容错为空状态", eq(A.loadExcl("corrupt"), { version: 1, byName: {}, updatedAt: "" }));
  global.localStorage.setItem(A.exclKey("badshape"), JSON.stringify({
    version: 99, byName: { A: ["glasses", "bad", "glasses"], B: "not-array" }, updatedAt: 123
  }));
  const loadedBad = A.loadExcl("badshape");
  t("loadExcl 过滤非法 entry/去重", eq(loadedBad.byName, { A: ["glasses"] }) &&
    loadedBad.version === 1 && loadedBad.updatedAt === "");

  let st = { version: 1, byName: { A: ["glasses"] }, updatedAt: "" };
  const saved = A.saveExcl("chatA", st);
  t("saveExcl 写入并补 updatedAt", typeof saved.updatedAt === "string" && saved.updatedAt.length > 0);
  t("saveExcl 后 loadExcl 读回（chat 隔离）", eq(A.excludedFor(A.loadExcl("chatA"), "A"), ["glasses"]) &&
    eq(A.loadExcl("chatB").byName, {}));
  A.saveExcl("chatB", { version: 1, byName: { A: ["wings"] }, updatedAt: "" });
  t("不同 chat 键互不影响", eq(A.excludedFor(A.loadExcl("chatA"), "A"), ["glasses"]) &&
    eq(A.excludedFor(A.loadExcl("chatB"), "A"), ["wings"]));
  A.clearExcl("chatA");
  t("clearExcl 只清当前 chat", eq(A.loadExcl("chatA").byName, {}) &&
    eq(A.excludedFor(A.loadExcl("chatB"), "A"), ["wings"]));
  A.clearExcl("chatB");

  const base = { version: 1, byName: { A: ["glasses"], B: ["wings"] }, updatedAt: "" };
  const baseSnap = clone(base);
  const toggled = A.toggleExcluded(base, "A", "tail");
  t("toggleExcluded 添加", eq(A.excludedFor(toggled, "A"), ["glasses", "tail"]));
  t("toggleExcluded 不影响其他人物", eq(A.excludedFor(toggled, "B"), ["wings"]));
  t("toggleExcluded 不改原 state", eq(base, baseSnap));
  const toggled2 = A.toggleExcluded(toggled, "A", "glasses");
  t("toggleExcluded 已有则删", eq(A.excludedFor(toggled2, "A"), ["tail"]));
  const toggledBad = A.toggleExcluded(base, "A", "not_a_trait");
  t("toggleExcluded 非法 id 不变", eq(A.excludedFor(toggledBad, "A"), ["glasses"]));
  t("toggleExcluded 非法 id 仍返回新对象", toggledBad !== base);
  const toggledEmpty = A.toggleExcluded({ version: 1, byName: { A: ["glasses"] }, updatedAt: "" }, "A", "glasses");
  t("删空后不保留空人物键", !("A" in toggledEmpty.byName));

  const setSt = A.setExcluded(base, "A", ["wings", "bad", "wings", "tail"]);
  t("setExcluded 过滤非法 id 且去重", eq(A.excludedFor(setSt, "A"), ["wings", "tail"]));
  t("setExcluded 不改原 state", eq(base, baseSnap));
  const restored = A.restoreExcluded(base, "A");
  t("restoreExcluded 删人物名额且保留其他人",
    !("A" in restored.byName) && eq(A.excludedFor(restored, "B"), ["wings"]));
  t("hasExcluded 三形态", A.hasExcluded(base, "A") === true &&
    A.hasExcluded(base, "A", "glasses") === true &&
    A.hasExcluded(base, "A", "tail") === false &&
    A.hasExcluded(base) === true &&
    A.hasExcluded({ version: 1, byName: {} }, "A") === false);

  const origStorage = global.localStorage;
  global.localStorage = {
    getItem() { throw new Error("boom"); },
    setItem() { throw new Error("boom"); },
    removeItem() { throw new Error("boom"); }
  };
  let threw = false, loadThrew = null, saveThrew = null, clearThrew = null;
  try {
    loadThrew = A.loadExcl("x");
    saveThrew = A.saveExcl("x", base);
    clearThrew = A.clearExcl("x");
  } catch (err) { threw = true; }
  t("存储抛错时 load/save/clear 均静默容错", !threw &&
    eq(loadThrew.byName, {}) && !!saveThrew && eq(clearThrew.byName, {}));
  global.localStorage = origStorage;
}

/* ── 身高关系 ── */
{
  const r1 = A.parseHeightRelation("A比B高半个头", ["A", "B"]);
  t("A比B高半个头", !!r1 && r1.a === "A" && r1.b === "B" &&
    r1.delta === "taller" && r1.diff === "半个头" && r1.unit === "头");
  t("raw 保留原关系片段", r1.raw.includes("A比B高半个头"));

  const r2 = A.parseHeightRelation("B比A矮一个头", ["A", "B"]);
  t("B比A矮一个头", !!r2 && r2.a === "B" && r2.b === "A" &&
    r2.delta === "shorter" && r2.diff === "一个头" && r2.unit === "头");

  const r3 = A.parseHeightRelation("顾沉比林晚矮半头", ["林晚", "顾沉"]);
  t("半头归一为半个头", !!r3 && r3.diff === "半个头" && r3.delta === "shorter");

  const r4 = A.parseHeightRelation("林晚比顾沉高一头", ["林晚", "顾沉"]);
  t("一头归一为一个头", !!r4 && r4.diff === "一个头");

  const r5 = A.parseHeightRelation("她仍旧比他矮", ["她", "他"]);
  t("她仍旧比他矮（代词 names）", !!r5 && r5.a === "她" && r5.b === "他" &&
    r5.delta === "shorter" && r5.diff === "" && r5.unit === "");

  const r6 = A.parseHeightRelation("她终于比他高了", ["她", "他"]);
  t("她终于比他高了", !!r6 && r6.delta === "taller" && r6.diff === "");

  const r7 = A.parseHeightRelation("A is taller than B by 3cm", ["A", "B"]);
  t("英文 taller + 3cm", !!r7 && r7.a === "A" && r7.b === "B" &&
    r7.delta === "taller" && r7.diff === "3厘米" && r7.unit === "厘米");
  t("英文 shorter 方向", (() => {
    const r = A.parseHeightRelation("Alice is shorter than Bob", ["Alice", "Bob"]);
    return !!r && r.a === "Alice" && r.b === "Bob" && r.delta === "shorter" && r.diff === "";
  })());

  const r8 = A.parseHeightRelation("林晚比顾沉高", ["林晚", "顾沉"]);
  t("未写差值不编造 diff/unit", !!r8 && r8.delta === "taller" &&
    r8.diff === "" && r8.unit === "");
  t("未写差值给只按方向约束", A.heightConstraint(r8).includes("只按方向") &&
    A.heightConstraint(r8).includes("不要自行写成半个头/一个头") &&
    !A.heightConstraint(r8).includes("半个头（"));

  t("高马尾/高跟鞋/高工资不误判", A.parseHeightRelation("她扎着高马尾，穿着高跟鞋，拿着高工资", ["她", "他"]) === null);
  t("高出一截工资不误判", A.parseHeightRelation("他比她高出一截工资", ["他", "她"]) === null);
  t("高出一截（非薪资）不产生编造单位", (() => {
    const r = A.parseHeightRelation("他比她高出一截", ["他", "她"]);
    return !!r && r.delta === "taller" && r.diff === "";
  })());
  t("名字不全不解析", A.parseHeightRelation("林晚比顾沉高半个头", ["林晚"]) === null);
  t("names 为空不解析代词", A.parseHeightRelation("她比他高半个头") === null);
  t("names 为空可解析显式中文名", (() => {
    const r = A.parseHeightRelation("林晚比顾沉高半个头");
    return !!r && r.a === "林晚" && r.b === "顾沉" && r.diff === "半个头";
  })());
  t("names 为空解析英文名", (() => {
    const r = A.parseHeightRelation("Alice is taller than Bob by 5cm");
    return !!r && r.a === "Alice" && r.b === "Bob" && r.diff === "5厘米";
  })());

  const multi = A.parseHeightRelation("林晚比顾沉高半个头，顾沉比苏晴矮一个头", ["林晚", "顾沉", "苏晴"]);
  t("多对取第一个", !!multi && multi.a === "林晚" && multi.b === "顾沉" &&
    multi.diff === "半个头");

  t("normalizeDiff 映射", A.normalizeDiff("半头") === "半个头" &&
    A.normalizeDiff("一头") === "一个头" &&
    A.normalizeDiff("两头") === "两个头" &&
    A.normalizeDiff("3cm") === "3厘米" &&
    A.normalizeDiff("3 厘米") === "3厘米" &&
    A.normalizeDiff("5公分") === "5厘米" &&
    A.normalizeDiff("几厘米") === "几厘米" &&
    A.normalizeDiff("") === "");
  t("公分/几厘米解析", (() => {
    const r = A.parseHeightRelation("林晚比顾沉矮5公分", ["林晚", "顾沉"]);
    const r2 = A.parseHeightRelation("林晚比顾沉高几厘米", ["林晚", "顾沉"]);
    return !!r && r.diff === "5厘米" && r.unit === "厘米" &&
      !!r2 && r2.diff === "几厘米" && r2.unit === "厘米";
  })());

  t("heightConstraint 有 diff 文案",
    A.heightConstraint(r1) === "双人身高关系：A比B高半个头（保持该相对身高，勿反转或忽视）");
  t("heightConstraint 无 diff 文案",
    A.heightConstraint(r5) === "双人身高关系：她比他矮（只按方向，未指定差距，不要自行写成半个头/一个头）");
  t("heightConstraint null → 空串", A.heightConstraint(null) === "" && A.heightConstraint(undefined) === "");

  t("heightForScene 双方都在 present 才返回",
    !!A.heightForScene("林晚比顾沉高半个头", ["林晚", "顾沉"]));
  t("heightForScene 串人保护：缺一方返回 null",
    A.heightForScene("林晚比顾沉高半个头", ["林晚", "苏晴"]) === null);
  t("heightForScene present 为空返回 null",
    A.heightForScene("林晚比顾沉高半个头", []) === null);
}

/* ── promptConstraint ── */
{
  const app1 = {
    A: "一直戴眼镜；偶尔露出狐耳",
    B: "变身后才长出翅膀"
  };
  const p1 = A.promptConstraint(["A", "B"], app1, "A正在工作", {});
  t("promptConstraint active 文案", p1.includes("本轮人物特征显现：A=眼镜"));
  t("active 后附仅此声明与全部特征列表",
    p1.includes("仅此，不要额外添加未列出的眼镜/兽耳/尾巴/角/翅膀/獠牙/异瞳"));
  t("promptConstraint skipped 文案", p1.includes("本轮不画特征：") &&
    p1.includes("A=兽耳（正文未写到）") && p1.includes("B=翅膀（正文未写到）"));
  t("promptConstraint 无特征文本返回空串",
    A.promptConstraint(["A"], { A: "黑色长发" }, "", {}) === "" &&
    A.promptConstraint(["A"], {}, "", undefined) === "" &&
    A.promptConstraint([], {}, "", {}) === "");

  const app2 = { A: "一直有翅膀", B: "一直有眼镜" };
  const p2 = A.promptConstraint(["A", "B"], app2, "", { A: ["wings"], B: ["wings"] });
  t("exclusions 对象生效：A 全排除且无 active → 明确不加任何附加特征",
    p2.includes("本轮不画特征：A=翅膀（已设以后不画）") &&
    p2.includes("本轮不要给 A 添加任何附加特征") &&
    !p2.includes("本轮人物特征显现：A"));
  t("未排除的 B 仍 active 且不受 A 影响", p2.includes("本轮人物特征显现：B=眼镜"));

  const p3 = A.promptConstraint(["A"], { A: "一直戴眼镜；偶尔露出狐耳" }, "她戴着眼镜",
    { A: ["glasses", "animal_ears"] });
  t("excluded 但正文显式提到仍画（眼镜恢复）",
    p3.includes("A=眼镜") && p3.includes("A=兽耳（已设以后不画）"));

  const p4 = A.promptConstraint(["林晚", "顾沉"], { 林晚: "", 顾沉: "" }, "林晚比顾沉高半个头", {});
  t("promptConstraint 拼接身高约束",
    p4 === "双人身高关系：林晚比顾沉高半个头（保持该相对身高，勿反转或忽视）");
  const p5 = A.promptConstraint(["林晚"], { 林晚: "" }, "林晚比顾沉高半个头", {});
  t("promptConstraint 身高只认 present 双方（防串人）", p5 === "");

  const p6 = A.promptConstraint(["林晚", "顾沉"], { 林晚: "戴黑框眼镜", 顾沉: "" },
    "林晚比顾沉高半个头", {});
  t("promptConstraint 同时有特征与身高（换行拼接）",
    p6.includes("本轮人物特征显现：林晚=眼镜") && p6.includes("双人身高关系：林晚比顾沉高半个头"));

  // 支持 state 形态 exclusions（byName）
  const p7 = A.promptConstraint(["A"], { A: "一直有尾巴" }, "", {
    version: 1, byName: { A: ["tail"] }, updatedAt: ""
  });
  t("promptConstraint 兼容排除 state.byName", p7.includes("A=尾巴（已设以后不画）"));

  const manyNames = [];
  const manyApp = {};
  for (let i = 0; i < 100; i++) {
    const n = "人物" + i;
    manyNames.push(n);
    manyApp[n] = "一直戴眼镜";
  }
  const huge = A.promptConstraint(manyNames, manyApp, "", {});
  t("promptConstraint 超长截断 ≤600", huge.length <= 600 && huge.length === 600);

  const appSnap = clone(app1);
  A.promptConstraint(["A", "B"], app1, "A正在工作", {});
  t("promptConstraint 不修改 appearanceMap", eq(app1, appSnap));
}

/* ── 静态扫描与约束 ── */
{
  const src = fs.readFileSync(path.join(WWW, "rp", "imglook.js"), "utf8");
  t("静态扫描：无 fetch/document/window/navigator 等浏览器对象",
    !/\b(fetch|document|window|navigator|XMLHttpRequest|WebSocket|HTMLCanvasElement|Image)\b/.test(src));
  t("静态扫描：无定时器 setTimeout/setInterval/requestAnimationFrame",
    !/\b(setTimeout|setInterval|requestAnimationFrame|clearTimeout|clearInterval)\b/.test(src));
  t("静态扫描：无外部依赖 require/import",
    !/\brequire\s*\(|\bimport\s+[\w{*]/.test(src));
  t("静态扫描：localStorage 仅用于排除状态（带 typeof 守卫）",
    /typeof localStorage/.test(src) && !/localStorage\[/.test(src));
  t("静态扫描：globalThis.RP_IMGLOOK 导出", /globalThis\.RP_IMGLOOK\s*=\s*api/.test(src) &&
    /module\.exports\s*=\s*api/.test(src));
  t("静态扫描：不包含 truth / 不写死模型调用",
    !/\btruth\b/i.test(src) && !/chat\/completions|api\/chat|deepseek|openai|model\s*:/i.test(src));
  t("静态扫描：纯函数模块可直接 require（无副作用写盘）", typeof A.parseTraits === "function");
}

console.log(`imglook: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
